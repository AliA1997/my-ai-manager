import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import { authHeaders, createServer, rawFetch, tokenFor } from "./helpers/authed-server.js";
import { capFor } from "../src/auth.js";
import { SessionStore } from "../src/session-store.js";
import { DataHub } from "../helpers/data-hub.js";
import { LocalErrorStore } from "../src/error-store.js";

async function setup(t, opts = {}) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-loop-"));
  const stateDir = path.join(tmp, "state");
  const art = path.join(tmp, "art");
  await fs.promises.mkdir(art, { recursive: true });
  const file = path.join(art, "a.html");
  await fs.promises.writeFile(file, "<html><body><h1 id=t>hi</h1></body></html>");
  await fs.promises.writeFile(path.join(art, "style.css"), "h1{color:red}");
  const srv = createServer({ store: new SessionStore(stateDir), stateDir, port: 0, version: "0.1.0", presenceGraceMs: 0, ...opts });
  const { port, baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });
  const opened = await fetch(baseUrl + "/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file }),
  });
  const { key } = await opened.json();

  const postJson = (p, body, headers = {}) =>
    fetch(baseUrl + p, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const postPrompts = (k, body) => postJson(`/api/${k}/prompts`, body, { Origin: baseUrl });
  const poll = (timeoutMs, init = {}) =>
    fetch(`${baseUrl}/api/poll?file=${encodeURIComponent(file)}&timeoutMs=${timeoutMs}`, init);
  return { srv, tmp, art, file, port, baseUrl, key, postJson, postPrompts, poll };
}

let seq = 0;
const note = (text) => ({ prompt_id: `p-${++seq}`, prompt: text, tag: "h1", selector: "#t", text: "hi" });

function connectWs(port, key) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/events/${key}`, { headers: authHeaders(port) });
    const messages = [];
    const checks = new Set();
    ws.on("message", (d) => {
      messages.push(JSON.parse(String(d)));
      for (const c of [...checks]) c();
    });
    const waitFor = (pred, ms = 3000, from = 0) =>
      new Promise((res, rej) => {
        const check = () => {
          const m = messages.slice(from).find(pred);
          if (!m) return false;
          clearTimeout(timer);
          checks.delete(check);
          res(m);
          return true;
        };
        const timer = setTimeout(() => {
          checks.delete(check);
          rej(new Error(`no matching ws message; got ${JSON.stringify(messages)}`));
        }, ms);
        if (!check()) checks.add(check);
      });
    ws.once("open", () => resolve({ ws, messages, waitFor }));
    ws.once("error", reject);
  });
}

function wsAttempt(port, p, headers = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`, { headers: { ...authHeaders(port), ...headers } });
    ws.on("unexpected-response", (req, res) => {
      resolve(res.statusCode);
      req.destroy();
    });
    ws.on("error", (e) => resolve(e.message));
    ws.on("open", () => {
      resolve("open");
      ws.terminate();
    });
  });
}

async function bootstrap(baseUrl, key) {
  return (await fetch(`${baseUrl}/api/${key}/page`)).json();
}

test("prompts require same origin and return the chat", async (t) => {
  const { key, postJson, postPrompts } = await setup(t);
  const bare = await postJson(`/api/${key}/prompts`, { prompts: [note("x")] });
  assert.equal(bare.status, 403);
  const r = await postPrompts(key, { prompts: [note("make it blue")] });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.accepted, 1);
  assert.equal(j.chat[0].text, "make it blue");
  assert.equal((await postPrompts("ffffffffffffffff", { prompts: [note("x")] })).status, 404);
});

test("feedback queued before poll returns at once", async (t) => {
  const { key, postPrompts, poll } = await setup(t);
  await postPrompts(key, { prompts: [note("queued")], dom_snapshot: "<h1>hi</h1>" });
  const started = Date.now();
  const j = await (await poll(2000)).json();
  assert.equal(j.status, "feedback");
  assert.equal(j.prompts[0].prompt, "queued");
  assert.equal(j.dom_snapshot, "<h1>hi</h1>");
  assert.ok(Date.now() - started < 1000);
});

test("waiting poll resolves when prompts arrive", async (t) => {
  const { key, postPrompts, poll } = await setup(t);
  const started = Date.now();
  const pending = poll(5000).then((r) => r.json());
  await delay(100);
  await postPrompts(key, { prompts: [note("live")] });
  const j = await pending;
  assert.equal(j.status, "feedback");
  assert.equal(j.prompts[0].prompt, "live");
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
});

test("poll times out with waiting", async (t) => {
  const { poll } = await setup(t);
  const r = await poll(200);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: "waiting" });
});

test("poll without timeout waits until close, and close does not hang", async (t) => {
  const { srv, baseUrl, file } = await setup(t);
  let settled = false;
  const pending = fetch(`${baseUrl}/api/poll?file=${encodeURIComponent(file)}`)
    .then((r) => r.json(), (e) => e)
    .finally(() => (settled = true));
  await delay(500);
  assert.equal(settled, false, "no timer when timeoutMs is omitted");
  const started = Date.now();
  await srv.close();
  await pending;
  assert.ok(Date.now() - started < 2000, `close took ${Date.now() - started} ms`);
});

test("GET poll refuses cross-site loads and ignores agent_reply", async (t) => {
  const { baseUrl, key, file, postPrompts, poll } = await setup(t);
  await postPrompts(key, { prompts: [note("keep me")] });
  const url = `${baseUrl}/api/poll?file=${encodeURIComponent(file)}&timeoutMs=200`;
  assert.equal((await fetch(url, { headers: { Referer: "http://evil.example/" } })).status, 403);
  assert.equal((await fetch(url, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  const j = await (await poll(200)).json();
  assert.equal(j.status, "feedback", "refused polls took nothing");
  await fetch(`${url}&agent_reply=${encodeURIComponent("injected")}`);
  const data = await bootstrap(baseUrl, key);
  assert.ok(!data.chat.some((e) => e.role === "agent"));
});

test("unknown file polls as missing", async (t) => {
  const { baseUrl, art } = await setup(t);
  const other = path.join(art, "other.html");
  await fs.promises.writeFile(other, "<p>x</p>");
  const r = await fetch(`${baseUrl}/api/poll?file=${encodeURIComponent(other)}&timeoutMs=200`);
  assert.equal(r.status, 404);
  assert.equal((await r.json()).status, "missing");
  const gone = await fetch(`${baseUrl}/api/poll?file=${encodeURIComponent(path.join(art, "nope.html"))}`);
  assert.equal(gone.status, 404);
});

test("second concurrent poll is refused", async (t) => {
  const { key, postPrompts, poll } = await setup(t);
  const first = poll(3000).then((r) => r.json());
  await delay(100);
  const second = await poll(3000);
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error.code, "LISTENER_ACTIVE");
  await postPrompts(key, { prompts: [note("release")] });
  assert.equal((await first).status, "feedback");
});

test("killed poll frees the listener and loses nothing", async (t) => {
  const { srv, key, postPrompts, poll } = await setup(t);
  const ac = new AbortController();
  const killed = poll(5000, { signal: ac.signal }).catch((e) => e);
  await delay(100);
  ac.abort();
  await killed;
  // The disconnect alone (no new event) must remove the listener and free the slot.
  const deadline = Date.now() + 2000;
  while (srv.events.listenerCount("feedback") > 0 && Date.now() < deadline) await delay(20);
  assert.equal(srv.events.listenerCount("feedback"), 0, "listener removed on disconnect");
  assert.deepEqual(await (await poll(200)).json(), { status: "waiting" });
  await postPrompts(key, { prompts: [note("after kill")] });
  const r = await poll(2000);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.status, "feedback");
  assert.deepEqual(j.prompts.map((p) => p.prompt), ["after kill"]);
  assert.equal(srv.events.listenerCount("feedback"), 0);
  assert.equal(srv.events.listenerCount("ended"), 0);
});

test("feedback taken by a poll whose client vanished is restored", async (t) => {
  const { srv, key, port, file, postPrompts, poll } = await setup(t);
  const req = http.request({
    host: "127.0.0.1",
    port,
    agent: false,
    headers: authHeaders(port),
    path: `/api/poll?file=${encodeURIComponent(file)}&timeoutMs=5000`,
  });
  req.on("error", () => {});
  req.end();
  await delay(150);
  // Runs before the poll's own listener: the client is gone while feedback is taken.
  srv.events.prependOnceListener("feedback", () => req.destroy());
  await postPrompts(key, { prompts: [note("not lost")] });
  const r = await poll(2000);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.status, "feedback");
  assert.deepEqual(j.prompts.map((p) => p.prompt), ["not lost"]);
});

test("poll with agent_reply adds a rendered agent chat entry", async (t) => {
  const { baseUrl, key, file, postJson } = await setup(t);
  const r = await postJson("/api/poll", { file, agent_reply: "Done **ok**", timeoutMs: 200 });
  assert.deepEqual(await r.json(), { status: "waiting" });
  const data = await bootstrap(baseUrl, key);
  const agent = data.chat.find((e) => e.role === "agent");
  assert.ok(agent, "agent entry present");
  assert.ok(agent.html.includes("<strong>ok</strong>"));
});

test("agent-reply route validates text", async (t) => {
  const { baseUrl, key, postJson } = await setup(t);
  assert.equal((await postJson(`/api/${key}/agent-reply`, { text: "   " })).status, 400);
  const ok = await postJson(`/api/${key}/agent-reply`, { text: "hello" });
  assert.deepEqual(await ok.json(), { ok: true });
  const data = await bootstrap(baseUrl, key);
  assert.equal(data.chat.at(-1).html, "<p>hello</p>");
  assert.equal((await postJson("/api/ffffffffffffffff/agent-reply", { text: "x" })).status, 404);
});

test("browser end wakes the poll; later prompts are refused", async (t) => {
  const { baseUrl, key, postJson, postPrompts, poll } = await setup(t);
  const pending = poll(5000).then((r) => r.json());
  await delay(100);
  const end = await postJson(`/api/${key}/end`, { ended_by: "agent" }, { Origin: baseUrl });
  assert.equal(end.status, 200);
  assert.deepEqual(await pending, { status: "ended", ended_by: "user" });
  const late = await postPrompts(key, { prompts: [note("too late")] });
  assert.equal(late.status, 409);
  assert.equal((await late.json()).error.code, "ENDED");
});

test("header-less end records the agent", async (t) => {
  const { key, postJson, poll } = await setup(t);
  assert.equal((await postJson(`/api/${key}/end`, {})).status, 200);
  assert.deepEqual(await (await poll(200)).json(), { status: "ended", ended_by: "agent" });
});

test("prompts with end deliver feedback then ended", async (t) => {
  const { key, postPrompts, poll } = await setup(t);
  await postPrompts(key, { prompts: [note("last word")], end: true });
  const first = await (await poll(200)).json();
  assert.equal(first.status, "feedback");
  assert.equal(first.session_ended, true);
  assert.deepEqual(await (await poll(200)).json(), { status: "ended", ended_by: "user" });
});

test("websocket gets presence, chat, and reload on file change", async (t) => {
  const { port, key, file, postPrompts, poll } = await setup(t);
  const { ws, messages, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "presence" && m.listening === false);
  await waitFor((m) => m.type === "chat" && Array.isArray(m.chat));

  const ac = new AbortController();
  const killed = poll(5000, { signal: ac.signal }).catch((e) => e);
  await waitFor((m) => m.type === "presence" && m.listening === true);
  const mark = messages.length;
  ac.abort();
  await killed;
  await waitFor((m) => m.type === "presence" && m.listening === false, 3000, mark);

  await postPrompts(key, { prompts: [note("over ws")] });
  await waitFor((m) => m.type === "chat" && m.chat.some((e) => e.text === "over ws"));

  await fs.promises.writeFile(file, "<html><body><h1>changed</h1></body></html>");
  const reload = await waitFor((m) => m.type === "reload", 3000);
  assert.equal(reload.revision, 1);
});

test("reload fires again after the file is replaced by rename, unlink+create, or quick edits", async (t) => {
  const { port, key, file, art } = await setup(t);
  const { ws, messages, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "chat");
  assert.equal((await waitFor((m) => m.type === "revision")).revision, 0);
  const count = () => messages.filter((m) => m.type === "reload").length;
  const expectReload = async (label, action) => {
    const before = count();
    await action();
    await waitFor((m) => m.type === "reload", 3000, messages.length > before ? 0 : messages.length)
      .catch(() => {});
    const deadline = Date.now() + 3000;
    while (count() <= before && Date.now() < deadline) await delay(50);
    assert.ok(count() > before, `no reload after: ${label}`);
    await delay(400);
  };
  await expectReload("plain write", () => fs.promises.writeFile(file, "<h1>one</h1>"));
  await expectReload("second plain write", () => fs.promises.writeFile(file, "<h1>two</h1>"));
  await expectReload("replace by rename", async () => {
    const tmpf = path.join(art, "a.html.tmp");
    await fs.promises.writeFile(tmpf, "<h1>three</h1>");
    await fs.promises.rename(tmpf, file);
  });
  await expectReload("unlink then recreate", async () => {
    await fs.promises.unlink(file);
    await delay(300);
    await fs.promises.writeFile(file, "<h1>four</h1>");
  });
  await expectReload("write after recreate", () => fs.promises.writeFile(file, "<h1>five</h1>"));
  await expectReload("quick successive edits", async () => {
    await fs.promises.writeFile(file, "<h1>six</h1>");
    await delay(30);
    await fs.promises.writeFile(file, "<h1>seven</h1>");
  });
});

test("git checkout restoring a freshly watched file always reloads (stress)", async (t) => {
  const run = promisify(execFile);
  try {
    await run("git", ["--version"]);
  } catch {
    t.skip("git is not on PATH");
    return;
  }
  const { tmp, port, baseUrl } = await setup(t);
  const repo = path.join(tmp, "repo");
  const TRIALS = 12;
  const original = "<!doctype html>\n<html><body>\n<h1>Plan</h1>\n<p>Body text.</p>\n</body></html>\n";
  // One file per trial: the miss happened on the first replace a new watcher sees.
  for (let n = 1; n <= TRIALS; n++) {
    await fs.promises.mkdir(path.join(repo, `d${n}`), { recursive: true });
    await fs.promises.writeFile(path.join(repo, `d${n}`, "plan.html"), original);
  }
  const git = (...args) => run("git", args, { cwd: repo });
  await git("init", "-q");
  await git("add", ".");
  await git("-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false",
    "commit", "-q", "--no-verify", "-m", "init");

  const misses = [];
  for (let n = 1; n <= TRIALS; n++) {
    const file = path.join(repo, `d${n}`, "plan.html");
    const opened = await fetch(baseUrl + "/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });
    const { key } = await opened.json();
    const { ws, messages } = await connectWs(port, key);
    const reloads = () => messages.filter((m) => m.type === "reload").length;
    const waitReload = async (before) => {
      const deadline = Date.now() + 3000;
      while (reloads() <= before && Date.now() < deadline) await delay(20);
      return reloads() > before;
    };
    const gap = [0, 50, 300][n % 3];
    let before = reloads();
    await fs.promises.writeFile(file, original.replace("<h1>Plan</h1>", `<h1>EDITED Plan ${n}</h1>`));
    if (!(await waitReload(before))) misses.push(`trial ${n}: edit`);
    await delay(gap);
    before = reloads();
    await git("checkout", "--", `d${n}/plan.html`);
    if (!(await waitReload(before))) misses.push(`trial ${n}: checkout`);
    ws.terminate();
  }
  assert.deepEqual(misses, []);
});

test("rewriting identical content does not reload", async (t) => {
  const { port, key, file } = await setup(t);
  const { ws, messages, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "revision");
  await fs.promises.writeFile(file, "<h1>new</h1>");
  assert.equal((await waitFor((m) => m.type === "reload")).revision, 1);
  await fs.promises.writeFile(file, "<h1>new</h1>");
  await delay(1200); // past chokidar's settle time and two poll ticks
  assert.equal(messages.filter((m) => m.type === "reload").length, 1);
});

test("websocket upgrade is guarded", async (t) => {
  const { port, key } = await setup(t);
  assert.equal(await wsAttempt(port, `/events/${key}`, { Host: "evil.example" }), 403);
  assert.equal(await wsAttempt(port, `/events/${key}`, { Origin: "http://evil.example" }), 403);
  assert.equal(await wsAttempt(port, "/events/ffffffffffffffff"), 404);
  assert.equal(await wsAttempt(port, `/events/${key}`, { Origin: `http://127.0.0.1:${port}` }), "open");
});

test("artifact assets are served with no-cache", async (t) => {
  const { baseUrl, key, port } = await setup(t);
  const r = await fetch(`${baseUrl}/artifact/${key}/${capFor(tokenFor(port), key)}/style.css`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-cache");
});

test("idle server closes itself; a connected websocket keeps it alive", async (t) => {
  const { srv, port, key } = await setup(t, { idleTimeoutMs: 1000 });
  let isClosed = false;
  const closed = new Promise((resolve) => srv.events.once("closed", resolve)).then(() => (isClosed = true));
  const { ws } = await connectWs(port, key);
  await delay(1300);
  assert.equal(isClosed, false, "stays up while a websocket is connected");
  ws.close();
  const started = Date.now();
  await Promise.race([
    closed,
    delay(4000, null, { ref: false }).then(() => assert.fail("did not close when idle")),
  ]);
  assert.ok(Date.now() - started >= 900, "countdown restarts when the last client leaves");
});

test("second end keeps the first ended_by", async (t) => {
  const { baseUrl, key, postJson, poll } = await setup(t);
  assert.equal((await postJson(`/api/${key}/end`, {}, { Origin: baseUrl })).status, 200);
  const again = await postJson(`/api/${key}/end`, {});
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { ok: true, ended_by: "user" });
  assert.deepEqual(await (await poll(200)).json(), { status: "ended", ended_by: "user" });
});

test("oversized timeoutMs is clamped, not collapsed to 1 ms", async (t) => {
  const { poll } = await setup(t);
  const ac = new AbortController();
  let settled = false;
  const p = poll(3000000000, { signal: ac.signal }).then(() => (settled = true), () => {});
  await delay(400);
  assert.equal(settled, false, "poll still waiting");
  ac.abort();
  await p;
});

test("restarted server re-watches existing sessions on websocket connect", async (t) => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-restart-"));
  const stateDir = path.join(tmp, "state");
  const file = path.join(tmp, "a.html");
  await fs.promises.writeFile(file, "<html><body>hi</body></html>");
  const mk = () => createServer({ store: new SessionStore(stateDir), stateDir, port: 0, version: "0.1.0" });
  const first = mk();
  const a = await first.listen();
  const { key } = await (await fetch(a.baseUrl + "/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file }),
  })).json();
  await first.close();
  const second = mk();
  const b = await second.listen();
  t.after(async () => {
    await second.close(); // closes the data folder's SQLite files, which Windows will not delete while open
    await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  const { ws, waitFor } = await connectWs(b.port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "chat");
  await delay(300);
  await fs.promises.writeFile(file, "<html><body>changed</body></html>");
  await waitFor((m) => m.type === "reload", 3000);
});

test("new-session requires same origin", async (t) => {
  const { key, postJson } = await setup(t);
  const res = await postJson(`/api/${key}/new-session`, {});
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, "FORBIDDEN_ORIGIN");
});

test("new-session restarts an ended session", async (t) => {
  const { key, port, baseUrl, postJson } = await setup(t);
  await postJson(`/api/${key}/end`, {}, { Origin: baseUrl });
  const { ws, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  const res = await postJson(`/api/${key}/new-session`, {}, { Origin: baseUrl });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "open");
  await waitFor((m) => m.type === "new-session");
  const page = await (await fetch(`${baseUrl}/api/${key}/page`)).text();
  assert.ok(!page.includes('"status":"ended"'));
  const again = await postJson(`/api/${key}/new-session`, {}, { Origin: baseUrl });
  assert.equal(again.status, 409);
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fakeLauncher() {
  const calls = [];
  return { calls, launchClaude: async (args) => { calls.push(args); } };
}

test("connect-claude refuses while a poll listens", async (t) => {
  const fake = fakeLauncher();
  const { key, poll, postJson, port } = await setup(t, { launchClaude: fake.launchClaude });
  const { ws, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  const pending = poll(0).catch(() => {});
  await waitFor((m) => m.type === "presence" && m.listening === true);
  const res = await postJson(`/api/${key}/connect-claude`, {});
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, "LISTENER_ACTIVE");
  assert.equal(fake.calls.length, 0);
  ws.terminate();
  void pending;
});

test("connect-claude needs json", async (t) => {
  const fake = fakeLauncher();
  const { key, baseUrl } = await setup(t, { launchClaude: fake.launchClaude });
  const res = await fetch(`${baseUrl}/api/${key}/connect-claude`, { method: "POST", headers: { "content-type": "text/plain" }, body: "x" });
  assert.equal(res.status, 415);
  assert.equal(fake.calls.length, 0);
});

const CLAUDE_ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

async function claudeFixture(t) {
  const claudeDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-srv-claude-"));
  t.after(() => fs.promises.rm(claudeDir, { recursive: true, force: true }));
  const dir = path.join(claudeDir, "projects", "C--x");
  await fs.promises.mkdir(dir, { recursive: true });
  const transcript = path.join(dir, `${CLAUDE_ID}.jsonl`);
  const row = (text) => JSON.stringify({ type: "user", message: { content: text }, timestamp: "t" }) + "\n";
  await fs.promises.writeFile(transcript, row("one") + row("two"));
  return { claudeDir, transcript, row };
}

test("claude-log returns entries after attaching", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const { key, baseUrl, postJson } = await setup(t, { claudeDir });
  const none = await (await fetch(`${baseUrl}/api/${key}/claude-log`)).json();
  assert.deepEqual([none.claude_session_id, none.found, none.entries], [null, false, []]);
  const attach = await postJson(`/api/${key}/claude-session`, { id: CLAUDE_ID });
  assert.equal(attach.status, 200);
  const log = await (await fetch(`${baseUrl}/api/${key}/claude-log`)).json();
  assert.equal(log.found, true);
  assert.equal(log.entries.length, 2);
  const again = await (await fetch(`${baseUrl}/api/${key}/claude-log?after=${log.next}`)).json();
  assert.deepEqual(again.entries, []);
});

test("claude-log does not re-read state.json", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const { srv, key, baseUrl, postJson, tmp } = await setup(t, { claudeDir });
  await postJson(`/api/${key}/claude-session`, { id: CLAUDE_ID });
  // Spy on a second server's store would not observe this one, so count reads of state.json instead.
  const stateFile = path.join(tmp, "state", "state.json");
  const originalReadFile = fs.promises.readFile;
  let stateReads = 0;
  fs.promises.readFile = (p, ...rest) => {
    if (String(p) === stateFile) stateReads++;
    return originalReadFile(p, ...rest);
  };
  try {
    for (let i = 0; i < 4; i++) await (await fetch(`${baseUrl}/api/${key}/claude-log`)).json();
  } finally {
    fs.promises.readFile = originalReadFile;
  }
  assert.equal(stateReads, 0);
  void srv;
});

test("claude-log fills its map from the store once", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const { key, baseUrl, tmp } = await setup(t, { claudeDir });
  // Write the id straight into the store, as a previous server run would have.
  const store = new SessionStore(path.join(tmp, "state"));
  await store.setClaudeSession(key, CLAUDE_ID);
  const stateFile = path.join(tmp, "state", "state.json");
  const originalReadFile = fs.promises.readFile;
  let stateReads = 0;
  fs.promises.readFile = (p, ...rest) => {
    if (String(p) === stateFile) stateReads++;
    return originalReadFile(p, ...rest);
  };
  try {
    const first = await (await fetch(`${baseUrl}/api/${key}/claude-log`)).json();
    assert.equal(first.found, true);
    for (let i = 0; i < 3; i++) await (await fetch(`${baseUrl}/api/${key}/claude-log`)).json();
  } finally {
    fs.promises.readFile = originalReadFile;
  }
  assert.equal(stateReads, 1);
});

test("claude-log clamps after", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const { key, baseUrl, postJson } = await setup(t, { claudeDir });
  await postJson(`/api/${key}/claude-session`, { id: CLAUDE_ID });
  const base = await (await fetch(`${baseUrl}/api/${key}/claude-log?after=0`)).json();
  for (const after of ["-5", "abc"]) {
    const r = await (await fetch(`${baseUrl}/api/${key}/claude-log?after=${after}`)).json();
    assert.deepEqual(r, base);
  }
});

test("claude-session rejects a non-uuid", async (t) => {
  const { key, postJson } = await setup(t);
  const res = await postJson(`/api/${key}/claude-session`, { id: "../../etc/passwd" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
});

test("claude-sessions lists recent transcripts and refuses cross-site loads", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const { baseUrl } = await setup(t, { claudeDir });
  const body = await (await fetch(`${baseUrl}/api/claude-sessions`)).json();
  assert.deepEqual(body.sessions.map((s) => [s.id, s.project, s.title]), [[CLAUDE_ID, "C--x", "one"]]);
  const cross = await fetch(`${baseUrl}/api/claude-sessions`, { headers: { "Sec-Fetch-Site": "cross-site" } });
  assert.equal(cross.status, 403);
});

test("presence names a Claude agent and shows it working after it takes feedback", async (t) => {
  const { key, file, port, postJson, postPrompts } = await setup(t);
  const { ws, waitFor, messages } = await connectWs(port, key);
  t.after(() => ws.terminate());
  assert.deepEqual(await waitFor((m) => m.type === "presence"), {
    type: "presence", listening: false, agent: null, session_id: null, working: false, cycling: false, last_poll_at: null,
  });
  const pending = postJson("/api/poll", { file, agent: "claude", claude_session_id: CLAUDE_ID });
  const listening = await waitFor((m) => m.type === "presence" && m.listening === true);
  assert.deepEqual([listening.agent, listening.session_id, listening.working], ["claude", CLAUDE_ID, false]);
  let from = messages.length;
  await postPrompts(key, { prompts: [note("go")] });
  assert.equal((await (await pending).json()).status, "feedback");
  const working = await waitFor((m) => m.type === "presence", 3000, from);
  assert.deepEqual([working.listening, working.working, working.agent], [false, true, "claude"]);

  from = messages.length;
  const next = postJson("/api/poll", { file, timeoutMs: 100 });
  const back = await waitFor((m) => m.type === "presence" && m.listening === true, 3000, from);
  assert.deepEqual([back.agent, back.working], [null, false], "a new listener replaces the working state");
  assert.equal((await (await next).json()).status, "waiting");
});

test("feedback taken without listening still reports the agent working", async (t) => {
  const { key, file, port, postJson, postPrompts } = await setup(t);
  await postPrompts(key, { prompts: [note("queued")] });
  const { ws, waitFor, messages } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "presence");
  const from = messages.length;
  assert.equal((await (await postJson("/api/poll", { file, agent: "claude" })).json()).status, "feedback");
  const working = await waitFor((m) => m.type === "presence", 3000, from);
  assert.deepEqual([working.working, working.agent], [true, "claude"]);
});

test("poll attaches the agent's own Claude session only when none is set", async (t) => {
  const { key, file, baseUrl, postJson } = await setup(t);
  const poll = (id) => postJson("/api/poll", { file, timeoutMs: 50, agent: "claude", claude_session_id: id });
  assert.equal((await poll(CLAUDE_ID)).status, 200);
  assert.equal((await bootstrap(baseUrl, key)).claude_session_id, CLAUDE_ID);
  const picked = "2b4e28ba-2fa1-11d2-883f-0016d3cca427";
  assert.equal((await postJson(`/api/${key}/claude-session`, { id: picked })).status, 200);
  assert.equal((await poll(CLAUDE_ID)).status, 200);
  assert.equal((await bootstrap(baseUrl, key)).claude_session_id, picked, "the user's pick is kept");
});

test("poll rejects a malformed claude_session_id", async (t) => {
  const { file, postJson } = await setup(t);
  const res = await postJson("/api/poll", { file, claude_session_id: "../x" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
});

test("a claude-log entry reaches the poll without wiping the page snapshot", async (t) => {
  const { key, postPrompts, poll } = await setup(t);
  await postPrompts(key, { prompts: [note("blue")], dom_snapshot: "<h1>hi</h1>" });
  const entry = {
    prompt_id: "claude-log:u-1:0",
    prompt: "Add this Claude log entry to ~/claude-errors/error-log.json.",
    tag: "claude-log",
    selector: "",
    text: "",
    target: {
      error_log: "~/claude-errors/error-log.json",
      entry: { claude_session_id: CLAUDE_ID, uuid: "u-1", role: "user", kind: "tool_result", at: "t", text: "boom" },
    },
  };
  const sent = await (await postPrompts(key, { prompts: [entry], dom_snapshot: "" })).json();
  assert.equal(sent.chat.at(-1).anchor, "Claude log entry");
  assert.equal(sent.chat.at(-1).prompt_id, "claude-log:u-1:0");
  const j = await (await poll(2000)).json();
  assert.equal(j.dom_snapshot, "<h1>hi</h1>");
  assert.equal(j.prompts.at(-1).target.entry.text, "boom");
  assert.equal((await (await postPrompts(key, { prompts: [entry] })).json()).accepted, 0, "a resend of the same entry is dropped");
});

test("ending a session clears the working state", async (t) => {
  const { key, file, port, baseUrl, postJson, postPrompts } = await setup(t);
  await postPrompts(key, { prompts: [note("queued")] });
  assert.equal((await (await postJson("/api/poll", { file, agent: "claude" })).json()).status, "feedback");
  assert.equal((await postJson(`/api/${key}/end`, {}, { Origin: baseUrl })).status, 200);
  assert.equal((await postJson("/api/sessions", { file, reopen: true })).status, 200);
  const { ws, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  const p = await waitFor((m) => m.type === "presence");
  assert.deepEqual([p.working, p.agent], [false, null]);
});

async function logPage(t) {
  const { claudeDir, transcript } = await claudeFixture(t);
  const errorDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-errlog-"));
  const errorLogFile = path.join(errorDir, "claude-errors", "error-log.json");
  const hub = new DataHub(path.join(errorDir, "data"));
  const errorStore = new LocalErrorStore(hub, { legacyFile: errorLogFile });
  const ctx = await setup(t, { claudeDir, errorLogFile, hub, errorStore });
  // After setup's own cleanup, which closes the server and with it the data folder.
  t.after(() => fs.promises.rm(errorDir, { recursive: true, force: true, maxRetries: 5 }));
  const entry = { claude_session_id: CLAUDE_ID, uuid: "u-9", part: 0, role: "user", kind: "text", at: "2026-10-25T23:32:00.000Z", text: "three", severity: "low" };
  return { ...ctx, transcript, errorLogFile, errorStore, entry };
}

test("the Claude log page reads a session by id, with its last prompt time", async (t) => {
  const { baseUrl, transcript } = await logPage(t);
  const line = (o) => JSON.stringify(o) + "\n";
  await fs.promises.appendFile(transcript,
    line({ type: "user", uuid: "u-9", timestamp: "2026-10-25T23:32:00.000Z", message: { content: "three" } }) +
    line({ type: "assistant", uuid: "a-1", timestamp: "2026-10-25T23:33:00.000Z", message: { content: [{ type: "text", text: "ok" }] } }));
  const page = await fetch(`${baseUrl}/claude`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.match(await page.text(), /id="root"/);

  const log = await (await fetch(`${baseUrl}/api/claude-sessions/${CLAUDE_ID}/log`)).json();
  assert.equal(log.found, true);
  assert.deepEqual(log.entries.map((e) => e.text), ["one", "two", "three", "ok"]);
  assert.equal(log.last_prompt_at, "2026-10-25T23:32:00.000Z");
  assert.deepEqual(log.reported, []);
  const later = await (await fetch(`${baseUrl}/api/claude-sessions/${CLAUDE_ID}/log?after=${log.next}`)).json();
  assert.deepEqual([later.entries, later.reported], [[], undefined]);

  const unknown = await (await fetch(`${baseUrl}/api/claude-sessions/00000000-0000-4000-8000-000000000000/log`)).json();
  assert.equal(unknown.found, false);
  assert.equal((await fetch(`${baseUrl}/api/claude-sessions/not-a-uuid/log`)).status, 400);
  const cross = await fetch(`${baseUrl}/api/claude-sessions/${CLAUDE_ID}/log`, { headers: { "Sec-Fetch-Site": "cross-site" } });
  assert.equal(cross.status, 403);
});

test("a log page click appends the entry to the error log once", async (t) => {
  const { baseUrl, postJson, errorStore, entry } = await logPage(t);
  const page = { Origin: baseUrl };
  assert.equal((await postJson("/api/claude-errors", { entry })).status, 403, "only the page may write");
  const first = await postJson("/api/claude-errors", { entry }, page);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).duplicate, false);
  assert.equal((await (await postJson("/api/claude-errors", { entry }, page)).json()).duplicate, true);
  await postJson("/api/claude-errors", { entry: { ...entry, part: 1, role: "assistant", kind: "tool_use" } }, page);

  const records = errorStore.records();
  assert.deepEqual(records.map((r) => [r.claude_session_id, r.uuid, r.part, r.text]), [[CLAUDE_ID, "u-9", 0, "three"], [CLAUDE_ID, "u-9", 1, "three"]]);
  assert.ok(!Number.isNaN(Date.parse(records[0].reported_at)));
  const log = await (await fetch(`${baseUrl}/api/claude-sessions/${CLAUDE_ID}/log`)).json();
  assert.deepEqual(log.reported, ["u-9:0", "u-9:1"]);

  for (const bad of [{ ...entry, claude_session_id: "x" }, { ...entry, role: "system" }, { ...entry, part: -1 }, { ...entry, uuid: "" }, { ...entry, text: "x".repeat(20001) }]) {
    assert.equal((await postJson("/api/claude-errors", { entry: bad }, page)).status, 400);
  }
});

test("a logged entry keeps an optional reason; a duplicate keeps the first one", async (t) => {
  const { baseUrl, postJson, errorStore, entry } = await logPage(t);
  const page = { Origin: baseUrl };
  const post = async (e) => {
    const res = await postJson("/api/claude-errors", { entry: e }, page);
    return { status: res.status, body: await res.json() };
  };

  const withReason = await post({ ...entry, reason: "  wrong file edited  " });
  assert.equal(withReason.status, 200);
  assert.deepEqual([withReason.body.status, withReason.body.duplicate, withReason.body.reason], ["logged", false, "wrong file edited"]);

  const without = await post({ ...entry, part: 1 });
  assert.deepEqual([without.body.status, without.body.reason], ["logged", null]);
  const blank = await post({ ...entry, part: 2, reason: "   " });
  assert.equal(blank.body.reason, null, "an empty reason is stored as null");

  const again = await post({ ...entry, reason: "a second opinion" });
  assert.deepEqual([again.status, again.body.status, again.body.duplicate, again.body.reason], [200, "already_logged", true, "wrong file edited"]);

  const tooLong = await post({ ...entry, part: 3, reason: "x".repeat(2001) });
  assert.deepEqual([tooLong.status, tooLong.body.error.code], [400, "VALIDATION_ERROR"]);
  assert.equal((await post({ ...entry, part: 3, reason: "x".repeat(2000) })).status, 200, "2,000 characters is allowed");
  for (const bad of [42, ["x"], { text: "x" }, true]) {
    const res = await post({ ...entry, part: 4, reason: bad });
    assert.deepEqual([res.status, res.body.error.code], [400, "VALIDATION_ERROR"], JSON.stringify(bad));
  }

  const records = errorStore.records();
  assert.deepEqual(records.map((r) => [r.part, r.reason === null ? null : r.reason.length > 20 ? "long" : r.reason]), [[0, "wrong file edited"], [1, null], [2, null], [3, "long"]]);
  assert.ok(records.every((r) => "reason" in r), "every new record has a reason field");

  const log = await (await fetch(`${baseUrl}/api/claude-sessions/${CLAUDE_ID}/log`)).json();
  assert.deepEqual(log.reported, ["u-9:0", "u-9:1", "u-9:2", "u-9:3"]);
  assert.deepEqual(Object.keys(log.reasons), ["u-9:0", "u-9:3"], "only refs with a reason are listed");
  assert.equal(log.reasons["u-9:0"], "wrong file edited");
});

test("session routes refuse keys that are not 16 hex digits, __proto__ included", async (t) => {
  const { baseUrl, postJson } = await logPage(t);
  for (const key of ["__proto__", "constructor", "ABCDEF0123456789", "abc"]) {
    const res = await postJson(`/api/${encodeURIComponent(key)}/archive`, { archived: true }, { Origin: baseUrl });
    assert.equal(res.status, 404, key);
    assert.equal((await res.json()).error.code, "NOT_FOUND", key);
  }
  assert.equal(Object.prototype.archived, undefined, "nothing was written to Object.prototype");
  assert.equal((await fetch(`${baseUrl}/api/__proto__/status`)).status, 404);
});

test("the error log keeps existing records, and an unreadable legacy error-log.json is left alone", async (t) => {
  const { baseUrl, postJson, errorLogFile, errorStore, entry } = await logPage(t);
  errorStore.importRecords([{ claude_session_id: CLAUDE_ID, uuid: "kept", part: 0, text: "kept", reported_at: "2026-10-01T00:00:00.000Z" }]);
  assert.equal((await postJson("/api/claude-errors", { entry }, { Origin: baseUrl })).status, 200);
  assert.deepEqual(errorStore.records().map((r) => r.uuid), ["kept", "u-9"]);

  await fs.promises.mkdir(path.dirname(errorLogFile), { recursive: true });
  await fs.promises.writeFile(errorLogFile, "{ not json");
  const res = await postJson("/api/claude-errors", { entry: { ...entry, uuid: "u-10" } }, { Origin: baseUrl });
  assert.equal(res.status, 200, "new errors go to data/errors, so a bad legacy file cannot block them");
  assert.equal(await fs.promises.readFile(errorLogFile, "utf8"), "{ not json");
});

test("a new error adds a notification", async (t) => {
  const { baseUrl, postJson, entry } = await logPage(t);
  assert.equal((await postJson("/api/claude-errors", { entry }, { Origin: baseUrl })).status, 200);
  const list = await (await fetch(`${baseUrl}/api/data/notifications?filter=error`)).json();
  assert.equal(list.total, 1);
  assert.equal(list.items[0].kind, "error");
  const errors = await (await fetch(`${baseUrl}/api/data/errors?filter=low&q=three`)).json();
  assert.equal(errors.total, 1);
  assert.deepEqual(errors.options, ["low", "medium", "high", "send_to_it", "unrated"]);
});

test("agent polls are capped at agentPollMs; non-agent polls are not", async (t) => {
  const { file, postJson } = await setup(t, { agentPollMs: 150 });
  const started = Date.now();
  const j = await (await postJson("/api/poll", { file, agent: "claude" })).json();
  assert.deepEqual(j, { status: "waiting", reconnect: true });
  assert.ok(Date.now() - started < 2000);
  const big = await (await postJson("/api/poll", { file, agent: "claude", timeoutMs: 60000 })).json();
  assert.equal(big.reconnect, true);
  const ac = new AbortController();
  const human = postJson("/api/poll", { file }, {}).catch(() => "aborted");
  const raced = await Promise.race([human.then(() => "returned"), delay(500).then(() => "still waiting")]);
  assert.equal(raced, "still waiting");
  void ac;
});

test("a reconnect cycle is invisible to the user", async (t) => {
  const { key, file, port, postJson } = await setup(t, { agentPollMs: 100, presenceGraceMs: 2000 });
  const first = postJson("/api/poll", { file, agent: "claude" });
  const { ws, messages, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "presence" && m.listening === true);
  await first;
  for (let i = 0; i < 2; i++) await (await postJson("/api/poll", { file, agent: "claude" })).json();
  await delay(100);
  const all = messages.filter((m) => m.type === "presence");
  const presences = all.slice(all.findIndex((m) => m.listening === true));
  assert.ok(presences.length >= 1);
  assert.ok(presences.every((m) => m.listening === true), JSON.stringify(presences));
});

test("after the grace period presence says not listening", async (t) => {
  const { key, file, port, postJson } = await setup(t, { agentPollMs: 50, presenceGraceMs: 200 });
  const { ws, messages, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await waitFor((m) => m.type === "presence");
  const from = messages.length;
  await (await postJson("/api/poll", { file, agent: "claude" })).json();
  const off = await waitFor((m) => m.type === "presence" && m.listening === false, 3000, from);
  assert.ok(off.last_poll_at);
});

test("a note sent during the gap reaches the next poll; connect is refused while reconnecting", async (t) => {
  const fake = fakeLauncher();
  const { key, file, postJson, postPrompts } = await setup(t, { agentPollMs: 50, presenceGraceMs: 5000, launchClaude: fake.launchClaude });
  await (await postJson("/api/poll", { file, agent: "claude" })).json();
  const sent = await (await postPrompts(key, { prompts: [note("in the gap")] })).json();
  assert.equal(sent.delivered, "queued-for-agent");
  const connect = await postJson(`/api/${key}/connect-claude`, {});
  assert.equal(connect.status, 409);
  assert.equal((await connect.json()).error.code, "AGENT_RECONNECTING");
  assert.equal(fake.calls.length, 0);
  const j = await (await postJson("/api/poll", { file, agent: "claude" })).json();
  assert.equal(j.status, "feedback");
  assert.equal(j.prompts[0].prompt, "in the gap");
});

test("notes sent with no agent around are only queued", async (t) => {
  const { key, postPrompts } = await setup(t);
  assert.equal((await (await postPrompts(key, { prompts: [note("x")] })).json()).delivered, "queued");
});

test("claude-status reports how Connect Claude would launch", async (t) => {
  let calls = 0;
  const status = { platform: "linux", launch: "copy", claude_found: true, claude_path: "/usr/bin/claude", strategy: "copy", strategy_reasons: ["neither DISPLAY nor WAYLAND_DISPLAY is set"] };
  const seen = [];
  const { baseUrl, key, file, postJson } = await setup(t, { claudeStatus: async (o) => { calls++; seen.push(o); return status; }, launcherConfig: { launcher: "auto" } });
  assert.deepEqual(await (await fetch(`${baseUrl}/api/claude-status`)).json(), status);
  // H2: the session's newest caller decides the strategy: here, a CLI that ran over SSH.
  const sshEnv = JSON.stringify({ gui: false, remote: true, container: false, wsl: false, tmux: false, ci: false, platform: "linux", reasons: ["SSH_CONNECTION or SSH_TTY is set (an SSH session)"], tmux_socket: null });
  await postJson("/api/sessions", { file }, { "x-see-plan-env": sshEnv });
  await fetch(`${baseUrl}/api/claude-status?key=${key}`);
  assert.equal(seen.at(-1).environment.remote, true);
  assert.deepEqual(seen.at(-1).settings, { launcher: "auto" });
  // A malformed or oversized header is ignored, never stored.
  await postJson("/api/sessions", { file }, { "x-see-plan-env": JSON.stringify({ gui: "yes" }) });
  await postJson("/api/sessions", { file }, { "x-see-plan-env": "x".repeat(3000) });
  await fetch(`${baseUrl}/api/claude-status?key=${key}`);
  assert.equal(seen.at(-1).environment.remote, true, "the last valid environment is kept");
  assert.equal(calls, 3);
  assert.equal((await fetch(`${baseUrl}/api/claude-status`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
});

test("claude-token: the page saves and removes it, and never gets it back", async (t) => {
  const { baseUrl } = await setup(t, { claudeTokenEnv: {} });
  const call = (method, body) => fetch(`${baseUrl}/api/claude-token`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.deepEqual(await (await fetch(`${baseUrl}/api/claude-token`)).json(), { token: "none" });
  const saved = await (await call("PUT", { token: "sk-ant-oat01-secret" })).json();
  assert.deepEqual(saved, { ok: true, token: "set", source: "file" });
  assert.ok(!JSON.stringify(await (await fetch(`${baseUrl}/api/claude-token`)).json()).includes("secret"));
  assert.equal((await call("PUT", { token: "has a space" })).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/claude-token`, { method: "PUT", headers: { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }, body: "{}" })).status, 403);
  assert.deepEqual(await (await call("DELETE", {})).json(), { ok: true, token: "none" });
});

// Headless Connect Claude: a fake runTurn stands in for `claude -p`.
function headlessOpts({ token = "sk-ant-oat01-tok", fail = null } = {}) {
  const calls = [];
  let release = null;
  const opts = {
    claudeTokenEnv: token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {},
    findClaudePath: async () => "claude",
    runTurn: async (args) => {
      calls.push(args);
      if (fail) throw Object.assign(new Error(fail), { code: "CLAUDE_FAILED" });
      if (calls.length === 2 && opts.holdSecond) await new Promise((r) => (release = r));
      return { text: `reply ${calls.length}`, usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 100, api_equivalent_usd: 0.01, duration_ms: 1, num_turns: 1 } };
    },
  };
  return { opts, calls, release: () => release?.() };
}
const until = async (check) => { for (let i = 0; i < 200 && !(await check()); i++) await new Promise((r) => setTimeout(r, 10)); };

test("connect-claude without a token is refused, and nothing runs", async (t) => {
  const h = headlessOpts({ token: null });
  const { key, postJson } = await setup(t, h.opts);
  const res = await postJson(`/api/${key}/connect-claude`, {});
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, "TOKEN_REQUIRED");
  assert.equal(h.calls.length, 0);
});

test("connect-claude starts a headless session; feedback runs the next turn with no poll", async (t) => {
  const h = headlessOpts();
  const { key, port, baseUrl, postJson, postPrompts, file } = await setup(t, h.opts);
  const { ws, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  const body = await (await postJson(`/api/${key}/connect-claude`, {})).json();
  assert.equal(body.mode, "headless");
  assert.match(body.claude_session_id, UUID);
  await until(() => h.calls.length === 1);
  const first = h.calls[0];
  assert.deepEqual([first.sessionId, first.resume, first.token], [body.claude_session_id, false, "sk-ant-oat01-tok"]);
  assert.ok(first.prompt.includes(await fs.promises.realpath(file)));
  assert.ok(!/see poll/.test(first.prompt), "the headless prompt never asks Claude to poll");
  await waitFor((m) => m.type === "usage" && m.total.turns === 1);
  await waitFor((m) => m.type === "presence" && m.listening === true && m.working === false);
  assert.equal((await postJson(`/api/${key}/connect-claude`, {})).status, 409, "already connected");

  await postPrompts(key, { prompts: [note("make the title bigger")] });
  await until(() => h.calls.length === 2);
  assert.equal(h.calls[1].resume, true);
  assert.match(h.calls[1].prompt, /make the title bigger/);
  const usage = await waitFor((m) => m.type === "usage" && m.total.turns === 2);
  assert.deepEqual([usage.total.input_tokens, usage.total.output_tokens, usage.total.cache_read_input_tokens], [20, 10, 200]);
  assert.ok(Math.abs(usage.total.api_equivalent_usd - 0.02) < 1e-9);
  const chat = await waitFor((m) => m.type === "chat" && m.chat.some((c) => c.role === "agent" && String(c.html).includes("reply 2")));
  assert.ok(chat);
  const summary = await (await fetch(`${baseUrl}/api/${key}/usage`)).json();
  assert.equal(summary.headless.total.turns, 2);
  assert.match(summary.billing, /usage limits/);
});

test("a failed turn puts the notes back and reports the error", async (t) => {
  const h = headlessOpts({ fail: "The Claude token was refused" });
  const { key, port, postJson } = await setup(t, h.opts);
  const { ws, waitFor } = await connectWs(port, key);
  t.after(() => ws.terminate());
  await postJson(`/api/${key}/connect-claude`, {});
  const err = await waitFor((m) => m.type === "agent-error");
  assert.match(err.message, /refused/);
  assert.equal((await postJson(`/api/${key}/connect-claude`, {})).status, 200, "a session that never started can be connected again");
});

test("connect-claude resume continues a session that has a transcript", async (t) => {
  const { claudeDir } = await claudeFixture(t);
  const h = headlessOpts();
  const { key, postJson, postPrompts } = await setup(t, { claudeDir, ...h.opts });
  const none = await postJson(`/api/${key}/connect-claude`, { resume: true });
  assert.equal((await none.json()).error.code, "NOTHING_TO_RESUME");
  await postJson(`/api/${key}/claude-session`, { id: CLAUDE_ID });
  const res = await postJson(`/api/${key}/connect-claude`, { resume: true });
  assert.equal((await res.json()).claude_session_id, CLAUDE_ID);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(h.calls.length, 0, "resume sends no opening prompt");
  await postPrompts(key, { prompts: [note("carry on")] });
  await until(() => h.calls.length === 1);
  assert.deepEqual([h.calls[0].sessionId, h.calls[0].resume], [CLAUDE_ID, true]);
});
