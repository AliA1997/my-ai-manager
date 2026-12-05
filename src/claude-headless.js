// Connect Claude: each turn is one headless `claude -p` run, signed in with the local `claude` login
// (for example an enterprise SSO login). The environment is passed through unchanged; see never injects credentials.
// The first turn starts the conversation (--session-id), later turns continue it (--resume). Nothing polls:
// the server runs a turn when feedback arrives, and the reply comes back when the run ends.
import { spawn } from "node:child_process";
import path from "node:path";
import { isCmdShim } from "./claude-launcher.js";

export const TURN_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_OUTPUT = 4 * 1024 * 1024;

/** Every Claude run uses Haiku unless the request picks another model from this allowlist. */
export const DEFAULT_MODEL = "claude-haiku-5-5";
export const ALLOWED_MODELS = Object.freeze(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2"]);
export const isAllowedModel = (m) => typeof m === "string" && ALLOWED_MODELS.includes(m);
/** An allowed model id, or DEFAULT_MODEL for anything else (missing, empty, unknown). */
export const resolveModel = (m) => (isAllowedModel(m) ? m : DEFAULT_MODEL);

function headlessError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/**
 * The argv after `claude`. The prompt goes on stdin, never as an argument, so no shell ever reads it.
 * acceptEdits: Claude may edit files in the repo; anything else it asks for (Bash, web) is denied, never bypassed.
 */
export function headlessArgs({ sessionId, resume, model = DEFAULT_MODEL }) {
  return ["-p", "--output-format", "json", resume ? "--resume" : "--session-id", sessionId, "--permission-mode", "acceptEdits", "--model", resolveModel(model)];
}

/**
 * Picks the token counts out of the `--output-format json` result: input, output, cache read and cache write, and
 * the same per model from `modelUsage`. Only tokens are reported, no cost estimate.
 */
export function turnUsage(result) {
  const u = result?.usage ?? {};
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const models = {};
  for (const [model, m] of Object.entries(result?.modelUsage ?? {})) {
    if (!m || typeof m !== "object") continue;
    models[model] = {
      input_tokens: n(m.inputTokens),
      output_tokens: n(m.outputTokens),
      cache_creation_input_tokens: n(m.cacheCreationInputTokens),
      cache_read_input_tokens: n(m.cacheReadInputTokens),
    };
  }
  return {
    input_tokens: n(u.input_tokens),
    output_tokens: n(u.output_tokens),
    cache_creation_input_tokens: n(u.cache_creation_input_tokens),
    cache_read_input_tokens: n(u.cache_read_input_tokens),
    models,
  };
}

/** Messages Claude Code prints when it has no usable login. Word-bounded so "author" or "4031" do not match. */
export const NOT_SIGNED_IN = /not logged in|not signed in|\/login\b|invalid api key|\bauthenticat|\bunauthori[sz]ed\b|\boauth token\b|\bcredentials?\b|\b40[13]\b/i;

/**
 * Runs one turn. Resolves { text, session_id, usage } or rejects with CLAUDE_NOT_SIGNED_IN, CLAUDE_FAILED or
 * CLAUDE_TIMEOUT, or CLAUDE_STOPPED when `signal` aborts (sign out). Uses whatever login `claude` already has on this computer.
 */
export function runHeadlessTurn({ claudePath, sessionId, resume = false, model = DEFAULT_MODEL, prompt, cwd, timeoutMs = TURN_TIMEOUT_MS, signal }, { spawnFn = spawn, platform = process.platform } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(headlessError("CLAUDE_STOPPED", "Claude was stopped"));
    // claude.cmd needs a shell on Windows; every argument here is a fixed flag or a UUID, so that is safe.
    // The shell joins the command line unquoted, so quote the path (e.g. C:\Program Files\...\claude.cmd).
    const useShell = platform === "win32" && isCmdShim(claudePath);
    const child = spawnFn(useShell ? `"${claudePath}"` : claudePath, headlessArgs({ sessionId, resume, model }), {
      cwd,
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      ...(useShell ? { shell: true } : {}),
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(headlessError("CLAUDE_TIMEOUT", `Claude did not finish within ${Math.round(timeoutMs / 60000)} minutes`));
    }, timeoutMs);
    timer.unref?.();
    const stop = () => {
      clearTimeout(timer);
      // Windows: end the whole tree, because the child may be the shell around claude.cmd.
      if (platform === "win32" && child.pid) {
        const killer = spawnFn(path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
        killer.on("error", () => child.kill());
      } else child.kill();
      reject(headlessError("CLAUDE_STOPPED", "Claude was stopped"));
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("close", () => signal?.removeEventListener("abort", stop));
    child.stdout.on("data", (d) => { if (out.length < MAX_OUTPUT) out += d; });
    child.stderr.on("data", (d) => { if (err.length < 16384) err += d; });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(headlessError("CLAUDE_FAILED", `Could not start Claude: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      let result = null;
      try {
        result = JSON.parse(out.trim().split("\n").pop() || "null");
      } catch {
        result = null;
      }
      if (code !== 0 || !result || result.is_error) {
        const why = result?.result || err.trim().split("\n").pop() || `exit code ${code}`;
        if (NOT_SIGNED_IN.test(why)) {
          return reject(headlessError("CLAUDE_NOT_SIGNED_IN", `Claude is not signed in (${why}). Run \`claude\` in a terminal and sign in with your company's Claude account, then connect again.`));
        }
        return reject(headlessError("CLAUDE_FAILED", `Claude failed: ${why}`));
      }
      resolve({ text: String(result.result ?? ""), session_id: result.session_id ?? sessionId, usage: turnUsage(result) });
    });
    child.stdin.on("error", () => {}); // a child that exits early closes stdin
    child.stdin.end(prompt);
  });
}

/** The first message of a headless session: what the session is for and how feedback will arrive. */
export function buildHeadlessPrompt({ label, file, stage, stageTitle, instructions }) {
  return (
    `${label} This is a My AI Manager ${stage ? `${stageTitle ?? stage} stage` : "review session"} for the file ${file}. ` +
    (instructions ? `${instructions} ` : "") +
    "Feedback from the reviewer arrives as later messages in this conversation; you do not need to poll for it. " +
    "Do the work each message asks for, then end with a short summary for the reviewer. It is shown on the review page."
  );
}

/** One message from the notes the page sent. */
export function feedbackMessage({ prompts, session_ended }) {
  const lines = prompts.map((p, i) => {
    const where = p.output ? ` (output: ${typeof p.output === "string" ? p.output : JSON.stringify(p.output)})` : "";
    return `${i + 1}. ${p.prompt}${where}`;
  });
  return `Feedback from the review page:\n${lines.join("\n")}${session_ended ? "\n\nThe reviewer ended the session: finish up and summarize." : ""}`;
}
