import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { feedbackMessage, headlessArgs, runHeadlessTurn } from "../src/claude-headless.js";
import { ClaudeWatcher, addUsage, emptyUsage } from "../src/claude-watch.js";

const ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

function fakeChild(stdout, code = 0) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), { end: (p) => { child.prompt = p; setImmediate(() => { child.stdout.emit("data", stdout); child.emit("close", code); }); } });
  child.kill = () => {};
  return child;
}

test("a turn needs a token, passes it in the env and the prompt on stdin", async () => {
  await assert.rejects(runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "x" }), { code: "TOKEN_REQUIRED" });
  let seen;
  const spawnFn = (cmd, args, opts) => { seen = { cmd, args, opts, child: fakeChild(JSON.stringify({ type: "result", result: "done", session_id: ID, total_cost_usd: 0.05, usage: { input_tokens: 3, output_tokens: 7, cache_read_input_tokens: 90 } })) }; return seen.child; };
  const out = await runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "do it & more", token: "tok" }, { spawnFn, platform: "linux" });
  assert.deepEqual(seen.args, headlessArgs({ sessionId: ID, resume: false }));
  assert.ok(!seen.args.join(" ").includes("tok") && !seen.args.join(" ").includes("do it"));
  assert.equal(seen.opts.env.CLAUDE_CODE_OAUTH_TOKEN, "tok");
  assert.equal(seen.child.prompt, "do it & more");
  assert.equal(out.text, "done");
  assert.deepEqual([out.usage.input_tokens, out.usage.output_tokens, out.usage.cache_read_input_tokens, out.usage.api_equivalent_usd], [3, 7, 90, 0.05]);
});

test("on Windows a claude.cmd path with spaces is quoted for the shell", async () => {
  let seen;
  const spawnFn = (cmd, args, opts) => { seen = { cmd, opts }; return fakeChild(JSON.stringify({ result: "ok", session_id: ID })); };
  await runHeadlessTurn({ claudePath: "C:\\Program Files\\nodejs\\claude.cmd", sessionId: ID, prompt: "x", token: "tok" }, { spawnFn, platform: "win32" });
  assert.equal(seen.cmd, '"C:\\Program Files\\nodejs\\claude.cmd"');
  assert.equal(seen.opts.shell, true);
});

test("a refused token says how to fix it", async () => {
  const spawnFn = () => fakeChild(JSON.stringify({ type: "result", is_error: true, result: "Invalid API key · Please run /login" }), 1);
  await assert.rejects(runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "x", token: "bad" }, { spawnFn }), /setup-token/);
});

test("resume uses --resume; acceptEdits, never a bypass flag", () => {
  const args = headlessArgs({ sessionId: ID, resume: true });
  assert.ok(args.includes("--resume") && args.includes("acceptEdits"));
  assert.ok(!args.some((a) => /skip-permissions|bypass/i.test(a)));
});

test("feedback becomes one numbered message", () => {
  assert.equal(feedbackMessage({ prompts: [{ prompt: "a" }, { prompt: "b" }] }), "Feedback from the review page:\n1. a\n2. b");
});

test("usage counts each reply once, by message id", () => {
  const line = (id, u) => JSON.stringify({ type: "assistant", message: { id, usage: u } });
  const u = addUsage(emptyUsage(), [line("m1", { input_tokens: 5, output_tokens: 1 }), line("m1", { input_tokens: 5, output_tokens: 1 }), line("m2", { input_tokens: 2, output_tokens: 3, cache_read_input_tokens: 10 }), "{bad"], new Set());
  assert.deepEqual(u, { input_tokens: 7, output_tokens: 4, cache_creation_input_tokens: 0, cache_read_input_tokens: 10, turns: 2 });
});

test("the watcher hears a transcript change without polling", async (t) => {
  const claudeDir = fs.mkdtempSync(path.join(os.tmpdir(), "cw-"));
  const dir = path.join(claudeDir, "projects", "C--x");
  fs.mkdirSync(dir, { recursive: true });
  const w = new ClaudeWatcher({ claudeDir }).start();
  t.after(() => w.stop());
  const changed = new Promise((r) => w.once("change", r));
  const file = path.join(dir, `${ID}.jsonl`);
  fs.writeFileSync(file, JSON.stringify({ type: "assistant", message: { id: "a", usage: { input_tokens: 4, output_tokens: 2 } } }) + "\n");
  // The watcher and its timers are unref'd, so this ref'd interval keeps the test alive; it also re-touches the
  // file in case the first write landed before a recursive watch (async on macOS/Windows) was ready.
  const keepAlive = setInterval(() => fs.utimesSync(file, new Date(), new Date()), 200);
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("no change event within 10s")), 10_000).unref());
  const change = await Promise.race([changed, timeout]).finally(() => clearInterval(keepAlive));
  assert.equal(change.id, ID);
  assert.equal(change.usage.output_tokens, 2);
});
