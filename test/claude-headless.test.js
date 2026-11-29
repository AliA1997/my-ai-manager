import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NOT_SIGNED_IN, feedbackMessage, headlessArgs, runHeadlessTurn } from "../src/claude-headless.js";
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

test("a turn uses the local login: env passed through, no token injected, prompt on stdin", async () => {
  let seen;
  const spawnFn = (cmd, args, opts) => { seen = { cmd, args, opts, child: fakeChild(JSON.stringify({ type: "result", result: "done", session_id: ID, total_cost_usd: 0.05, usage: { input_tokens: 3, output_tokens: 7, cache_read_input_tokens: 90 } })) }; return seen.child; };
  const out = await runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "do it & more" }, { spawnFn, platform: "linux" });
  assert.deepEqual(seen.args, headlessArgs({ sessionId: ID, resume: false }));
  assert.ok(!seen.args.join(" ").includes("do it"));
  assert.equal(seen.opts.env, process.env, "the environment is passed through unchanged");
  assert.equal(seen.child.prompt, "do it & more");
  assert.equal(out.text, "done");
  assert.deepEqual([out.usage.input_tokens, out.usage.output_tokens, out.usage.cache_read_input_tokens, out.usage.api_equivalent_usd], [3, 7, 90, 0.05]);
});

test("a signed-out claude says to sign in with the company account", async () => {
  const spawnFn = () => fakeChild(JSON.stringify({ type: "result", is_error: true, result: "Invalid API key · Please run /login" }), 1);
  await assert.rejects(runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "x" }, { spawnFn }), (e) => e.code === "CLAUDE_NOT_SIGNED_IN" && /sign in with your company/.test(e.message) && !/setup-token/.test(e.message));
});

test("other failures stay CLAUDE_FAILED", async () => {
  const spawnFn = () => fakeChild("", 2);
  await assert.rejects(runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "x" }, { spawnFn }), { code: "CLAUDE_FAILED" });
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
  const line = JSON.stringify({ type: "assistant", message: { id: "a", usage: { input_tokens: 4, output_tokens: 2 } } }) + "\n";
  fs.writeFileSync(file, line);
  // The watcher unrefs its handles, so a ref'd timer keeps this test alive; macOS FSEvents can miss writes made
  // just after the watch starts, so the same reply (counted once, by id) is appended until the watcher hears it.
  const keepAlive = setInterval(() => fs.appendFileSync(file, line), 300);
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("no change event within 10s")), 10000); });
  let change;
  try {
    change = await Promise.race([changed, timeout]);
  } finally {
    clearInterval(keepAlive);
    clearTimeout(timer);
  }
  assert.equal(change.id, ID);
  assert.equal(change.usage.output_tokens, 2);
});

test("the signed-out check matches real auth errors and nothing else", () => {
  for (const m of ["Invalid API key · Please run /login", "Not logged in · Please run /login", "OAuth token has expired", "API Error: 401 authentication_error", "403 Forbidden"]) assert.ok(NOT_SIGNED_IN.test(m), m);
  for (const m of ["Edited AUTHORS file", "Prompt is too long: 4031 tokens", "Added a login page to the app", "Cannot read the sign in form"]) assert.ok(!NOT_SIGNED_IN.test(m), m);
});
