import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ALLOWED_MODELS, DEFAULT_MODEL, NOT_SIGNED_IN, feedbackMessage, headlessArgs, resolveModel, runHeadlessTurn } from "../src/claude-headless.js";
import { createServer } from "./helpers/authed-server.js";
import { SessionStore } from "../src/session-store.js";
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
  const spawnFn = (cmd, args, opts) => { seen = { cmd, args, opts, child: fakeChild(JSON.stringify({ type: "result", result: "done", session_id: ID, total_cost_usd: 0.05, usage: { input_tokens: 3, output_tokens: 7, cache_read_input_tokens: 90 }, modelUsage: { "claude-opus-4-1": { inputTokens: 3, outputTokens: 7, cacheReadInputTokens: 90, cacheCreationInputTokens: 0, costUSD: 0.05 } } })) }; return seen.child; };
  const out = await runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "do it & more" }, { spawnFn, platform: "linux" });
  assert.deepEqual(seen.args, headlessArgs({ sessionId: ID, resume: false }));
  assert.ok(!seen.args.join(" ").includes("do it"));
  assert.equal(seen.opts.env, process.env, "the environment is passed through unchanged");
  assert.equal(seen.child.prompt, "do it & more");
  assert.equal(out.text, "done");
  assert.deepEqual([out.usage.input_tokens, out.usage.output_tokens, out.usage.cache_read_input_tokens], [3, 7, 90]);
  assert.equal("api_equivalent_usd" in out.usage, false, "no cost estimate, tokens only");
  assert.deepEqual(out.usage.models, { "claude-opus-4-1": { input_tokens: 3, output_tokens: 7, cache_creation_input_tokens: 0, cache_read_input_tokens: 90 } });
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

test("every run passes --model, Haiku by default; unknown models fall back to Haiku", () => {
  assert.equal(DEFAULT_MODEL, "claude-haiku-5-5");
  const at = (args) => args[args.indexOf("--model") + 1];
  assert.equal(at(headlessArgs({ sessionId: ID, resume: false })), "claude-haiku-5-5");
  assert.equal(at(headlessArgs({ sessionId: ID, resume: true, model: "claude-opus-5-5" })), "claude-opus-5-5");
  assert.equal(at(headlessArgs({ sessionId: ID, model: "gpt-4; rm -rf /" })), "claude-haiku-5-5");
  assert.deepEqual(ALLOWED_MODELS, ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2"]);
  assert.equal(resolveModel(undefined), DEFAULT_MODEL);
  assert.equal(resolveModel("claude-fable-5-2"), "claude-fable-5-2");
});

test("connect-claude takes an optional model: allowlisted, Haiku when missing, 400 when unknown", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mla-model-"));
  const file = path.join(tmp, "a.html");
  fs.writeFileSync(file, "<html><body>hi</body></html>");
  const models = [];
  const srv = createServer({
    store: new SessionStore(path.join(tmp, "state")), stateDir: path.join(tmp, "state"), port: 0, version: "t", presenceGraceMs: 0,
    claudeDir: path.join(tmp, "claude"), errorLogFile: path.join(tmp, "e.json"),
    findClaudePath: async () => "claude",
    runTurn: async ({ model }) => { models.push(model); return { text: "hi", usage: emptyUsage() }; },
  });
  const { baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const post = (p, body = {}) => fetch(baseUrl + p, { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: JSON.stringify(body) });
  const a = (await (await post("/api/sessions", { file })).json()).key;
  assert.equal((await post(`/api/${a}/connect-claude`, { model: "not-a-model" })).status, 400);
  const ok = await (await post(`/api/${a}/connect-claude`, {})).json();
  assert.equal(ok.model, "claude-haiku-5-5");
  const file2 = path.join(tmp, "b.html");
  fs.writeFileSync(file2, "<html><body>b</body></html>");
  const b = (await (await post("/api/sessions", { file: file2 })).json()).key;
  assert.equal((await (await post(`/api/${b}/connect-claude`, { model: "claude-sonnet-5-5" })).json()).model, "claude-sonnet-5-5");
  const deadline = Date.now() + 5000;
  while (models.length < 2 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(models.sort(), ["claude-haiku-5-5", "claude-sonnet-5-5"]);
});

test("feedback becomes one numbered message", () => {
  assert.equal(feedbackMessage({ prompts: [{ prompt: "a" }, { prompt: "b" }] }), "Feedback from the review page:\n1. a\n2. b");
});

test("usage counts each reply once, by message id", () => {
  const line = (id, u) => JSON.stringify({ type: "assistant", message: { id, usage: u } });
  const u = addUsage(emptyUsage(), [line("m1", { input_tokens: 5, output_tokens: 1 }), line("m1", { input_tokens: 5, output_tokens: 1 }), line("m2", { input_tokens: 2, output_tokens: 3, cache_read_input_tokens: 10 }), "{bad"], new Set());
  assert.deepEqual(u, { input_tokens: 7, output_tokens: 4, cache_creation_input_tokens: 0, cache_read_input_tokens: 10, turns: 2, models: {} });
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

test("the dashboard still shows Claude as connected between turns", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mla-idle-"));
  const file = path.join(tmp, "a.html");
  fs.writeFileSync(file, "<html><body>hi</body></html>");
  let turns = 0;
  const srv = createServer({
    store: new SessionStore(path.join(tmp, "state")), stateDir: path.join(tmp, "state"), port: 0, version: "t", presenceGraceMs: 0,
    claudeDir: path.join(tmp, "claude"), errorLogFile: path.join(tmp, "e.json"),
    findClaudePath: async () => "claude",
    runTurn: async () => { turns++; return { text: "hi", usage: emptyUsage() }; },
  });
  const { baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const post = async (p, body) => (await fetch(baseUrl + p, { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: JSON.stringify(body) })).json();
  const { key } = await post("/api/sessions", { file });
  const agent = async () => (await (await fetch(`${baseUrl}/api/sessions`)).json()).sessions.find((x) => x.key === key)?.agent ?? null;
  assert.equal(await agent(), null);
  assert.equal((await post(`/api/${key}/connect-claude`, {})).ok, true);
  const deadline = Date.now() + 5000;
  while ((turns === 0 || (await agent()) === "working") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 200)); // the turn has wound down
  assert.equal(turns, 1);
  assert.equal(await agent(), "claude");
});

test("sign out stops the running turn, and Claude can be connected again", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mla-out-"));
  const file = path.join(tmp, "a.html");
  fs.writeFileSync(file, "<html><body>hi</body></html>");
  const signals = [];
  const srv = createServer({
    store: new SessionStore(path.join(tmp, "state")), stateDir: path.join(tmp, "state"), port: 0, version: "t", presenceGraceMs: 0,
    claudeDir: path.join(tmp, "claude"), errorLogFile: path.join(tmp, "e.json"),
    findClaudePath: async () => "claude",
    runTurn: ({ signal }) => new Promise((resolve, reject) => {
      signals.push(signal);
      signal.addEventListener("abort", () => reject(new Error("stopped")));
      if (signals.length > 1) resolve({ text: "again", usage: emptyUsage() });
    }),
  });
  const { baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const post = (p, body = {}) => fetch(baseUrl + p, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: baseUrl }, body: JSON.stringify(body) });
  const { key } = await (await post("/api/sessions", { file })).json();
  assert.equal((await post(`/api/${key}/connect-claude`)).status, 200);
  assert.equal(signals.length, 1);
  assert.equal((await post("/api/auth/signout")).status, 200);
  assert.equal(signals[0].aborted, true);
  const summary = async () => (await (await fetch(`${baseUrl}/api/sessions`)).json()).sessions.find((x) => x.key === key);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([(await summary()).status, (await summary()).agent], ["ended", null]);
  assert.equal((await post("/api/sessions", { file, reopen: true })).status, 200);
  assert.equal((await post(`/api/${key}/connect-claude`)).status, 200, "not ALREADY_CONNECTED");
  assert.equal(signals.length, 2);
});

test("End session only ends: the running turn stops and queued notes start no new turn", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mla-end-"));
  const file = path.join(tmp, "a.html");
  fs.writeFileSync(file, "<html><body>hi</body></html>");
  const signals = [];
  const srv = createServer({
    store: new SessionStore(path.join(tmp, "state")), stateDir: path.join(tmp, "state"), port: 0, version: "t", presenceGraceMs: 0,
    claudeDir: path.join(tmp, "claude"), errorLogFile: path.join(tmp, "e.json"),
    findClaudePath: async () => "claude",
    runTurn: ({ signal }) => new Promise((resolve, reject) => {
      signals.push(signal);
      signal.addEventListener("abort", () => reject(new Error("stopped")));
    }),
  });
  const { baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const post = (p, body = {}) => fetch(baseUrl + p, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: baseUrl }, body: JSON.stringify(body) });
  const { key } = await (await post("/api/sessions", { file })).json();
  assert.equal((await post(`/api/${key}/connect-claude`)).status, 200);
  assert.equal(signals.length, 1);
  assert.equal((await post(`/api/${key}/end`)).status, 200);
  assert.equal(signals[0].aborted, true, "the plan update in progress is stopped");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(signals.length, 1, "no further Claude turn is started");
  const s = (await (await fetch(`${baseUrl}/api/sessions`)).json()).sessions.find((x) => x.key === key);
  assert.deepEqual([s.status, s.agent], ["ended", null]);
});

test("an aborted turn ends the process: the whole tree on Windows", async () => {
  for (const platform of ["win32", "linux"]) {
    const started = [];
    let killed = 0;
    const spawnFn = (cmd, args) => {
      const child = fakeChild("");
      child.stdin.end = () => {};
      child.pid = 4321;
      child.kill = () => killed++;
      started.push([cmd, args]);
      return child;
    };
    const c = new AbortController();
    const turn = runHeadlessTurn({ claudePath: "claude", sessionId: ID, prompt: "x", signal: c.signal }, { spawnFn, platform });
    c.abort();
    await assert.rejects(turn, { code: "CLAUDE_STOPPED" });
    if (platform === "win32") {
      assert.match(started[1][0], /\\System32\\taskkill\.exe$/);
      assert.deepEqual(started[1][1], ["/pid", "4321", "/t", "/f"]);
    }
    else assert.equal(killed, 1);
  }
});

test("transcript usage is split per model, tokens only", () => {
  const line = (id, model, u) => JSON.stringify({ type: "assistant", message: { id, model, usage: u } });
  const u = addUsage(emptyUsage(), [
    line("a", "claude-opus-5-5", { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }),
    line("b", "claude-haiku-5-5", { input_tokens: 2, output_tokens: 3 }),
    line("c", "<synthetic>", { input_tokens: 0, output_tokens: 0 }),
  ], new Set());
  assert.deepEqual([u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens, u.turns], [7, 4, 100, 20, 3]);
  assert.deepEqual(Object.keys(u.models), ["claude-opus-5-5", "claude-haiku-5-5"]);
  assert.deepEqual(u.models["claude-opus-5-5"], { input_tokens: 5, output_tokens: 1, cache_creation_input_tokens: 20, cache_read_input_tokens: 100 });
});
