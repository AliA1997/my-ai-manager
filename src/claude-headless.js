// Connect Claude: each turn is one headless `claude -p` run, signed in with the local `claude` login
// (for example an enterprise SSO login). The environment is passed through unchanged; see never injects credentials.
// The first turn starts the conversation (--session-id), later turns continue it (--resume). Nothing polls:
// the server runs a turn when feedback arrives, and the reply comes back when the run ends.
import { spawn } from "node:child_process";
import path from "node:path";
import { isCmdShim } from "./claude-launcher.js";

export const TURN_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_OUTPUT = 4 * 1024 * 1024;

function headlessError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/**
 * The argv after `claude`. The prompt goes on stdin, never as an argument, so no shell ever reads it.
 * acceptEdits: Claude may edit files in the repo; anything else it asks for (Bash, web) is denied, never bypassed.
 */
export function headlessArgs({ sessionId, resume }) {
  return ["-p", "--output-format", "json", resume ? "--resume" : "--session-id", sessionId, "--permission-mode", "acceptEdits"];
}

/** Picks the cost and token numbers out of the `--output-format json` result. */
export function turnUsage(result) {
  const u = result?.usage ?? {};
  return {
    input_tokens: u.input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    // What the same tokens would cost on the pay-as-you-go API. On a Claude plan (enterprise, team, Pro, Max)
    // nothing is charged per token: the turn counts toward the plan's usage instead.
    api_equivalent_usd: typeof result?.total_cost_usd === "number" ? result.total_cost_usd : null,
    duration_ms: result?.duration_ms ?? null,
    num_turns: result?.num_turns ?? null,
  };
}

/** Messages Claude Code prints when it has no usable login. Word-bounded so "author" or "4031" do not match. */
export const NOT_SIGNED_IN = /not logged in|not signed in|\/login\b|invalid api key|\bauthenticat|\bunauthori[sz]ed\b|\boauth token\b|\bcredentials?\b|\b40[13]\b/i;

/**
 * Runs one turn. Resolves { text, session_id, usage } or rejects with CLAUDE_NOT_SIGNED_IN, CLAUDE_FAILED or
 * CLAUDE_TIMEOUT, or CLAUDE_STOPPED when `signal` aborts (sign out). Uses whatever login `claude` already has on this computer.
 */
export function runHeadlessTurn({ claudePath, sessionId, resume = false, prompt, cwd, timeoutMs = TURN_TIMEOUT_MS, signal }, { spawnFn = spawn, platform = process.platform } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(headlessError("CLAUDE_STOPPED", "Claude was stopped"));
    // claude.cmd needs a shell on Windows; every argument here is a fixed flag or a UUID, so that is safe.
    // The shell joins the command line unquoted, so quote the path (e.g. C:\Program Files\...\claude.cmd).
    const useShell = platform === "win32" && isCmdShim(claudePath);
    const child = spawnFn(useShell ? `"${claudePath}"` : claudePath, headlessArgs({ sessionId, resume }), {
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
