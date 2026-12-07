// Security hardening of the server: shared headers, the generic 500, the sign-in and not-built pages,
// the artifact frame CSP, the WebSocket snapshot and Markdown sanitising.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { authHeaders, createServer, rawFetch } from "./helpers/authed-server.js";
import { isLoopbackAddress } from "../src/server.js";
import { SessionStore } from "../src/session-store.js";
import { appNotBuiltHtml } from "../src/app-shell.js";
import { renderPlanHtml, sanitizePlanHtml } from "../src/plan-markdown.js";

const SECRET = "sk-ant-abcdefghijklmnopqrstuvwxyz0123";

async function setup(t, { failPage = false } = {}) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-sec-"));
  const stateDir = path.join(tmp, "state");
  const file = path.join(tmp, "a.html");
  await fs.promises.writeFile(file, "<html><body><h1>hi</h1></body></html>");
  const store = new SessionStore(stateDir);
  const lines = [];
  const srv = createServer({ store, stateDir, port: 0, version: "t", errorLogFile: path.join(tmp, "e.json"), claudeDir: path.join(tmp, "claude"), log: (l) => lines.push(l) });
  const { port, baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });
  const { key } = await (await fetch(`${baseUrl}/api/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file }) })).json();
  if (failPage) {
    const real = store.getSession.bind(store);
    store.getSession = async (k) => {
      if (k === key) throw new Error(`database exploded with token=${SECRET}`);
      return real(k);
    };
  }
  return { srv, port, baseUrl, key, file, tmp, lines };
}

test("every response carries nosniff, no-referrer and same-origin CORP, including API and 401", async (t) => {
  const { baseUrl, key } = await setup(t);
  for (const res of [await fetch(`${baseUrl}/api/${key}/status`), await rawFetch(`${baseUrl}/api/${key}/status`), await rawFetch(`${baseUrl}/`), await fetch(`${baseUrl}/health`)]) {
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(res.headers.get("x-powered-by"), null);
  }
});

test("app pages let their own forms send Origin; a null or foreign Origin is still refused", async (t) => {
  const { baseUrl, key } = await setup(t);
  for (const p of ["/", "/help", "/notifications", `/session/${key}`]) {
    const { headers } = await fetch(`${baseUrl}${p}`);
    assert.equal(headers.get("referrer-policy"), "same-origin", p);
    assert.equal(headers.get("cache-control"), "no-store", p);
  }
  for (const origin of ["null", "http://evil.example"]) {
    assert.equal((await fetch(`${baseUrl}/api/auth/signout`, { method: "POST", headers: { origin } })).status, 403, origin);
    assert.equal((await fetch(`${baseUrl}/api/data/errors/export`, { method: "POST", headers: { origin } })).status, 403, origin);
  }
});

test("a 500 says only 'Internal error' with an id; the logged stack is redacted", async (t) => {
  const { baseUrl, key, lines } = await setup(t, { failPage: true });
  const res = await fetch(`${baseUrl}/api/${key}/page`);
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error.code, "INTERNAL");
  assert.match(body.error.message, /^Internal error \(see server log, id [0-9a-f]{8}\)$/);
  assert.doesNotMatch(JSON.stringify(body), /exploded|sk-ant/);
  const logged = lines.find((l) => l.includes(body.error.id));
  assert.ok(logged, "the log line carries the same id");
  assert.ok(!logged.includes(SECRET), "secrets are redacted from the log");
  const bad = await fetch(`${baseUrl}/api/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: "{nope" });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "BAD_REQUEST");
});

test("the not-built page is branded, names this project's folder, offers the command and a Reload button", () => {
  const html = appNotBuiltHtml();
  assert.match(html, /npm run build:app/);
  assert.match(html, /this project's folder/);
  assert.doesNotMatch(html, /see-plan/);
  assert.match(html, /<button type="submit">Reload<\/button>/);
  assert.match(html, /My AI Manager/);
  assert.match(html, /--accent:#9b2c7a/);
});

test("artifact frames get a CSP with connect-src and img-src limits, and images get script-src 'none' only", async (t) => {
  const { baseUrl, key } = await setup(t);
  const page = await (await fetch(`${baseUrl}/api/${key}/page`)).json();
  const res = await rawFetch(`${baseUrl}${page.artifact_base}/index.html`);
  assert.equal(res.status, 200);
  const csp = res.headers.get("content-security-policy");
  assert.match(csp, /sandbox allow-scripts/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.match(csp, /script-src 'self' 'unsafe-inline'/);
  assert.equal(csp.match(/script-src/g).length, 1, "one script-src only");
});

test("sign out says it signs out this browser and disconnects Claude", async (t) => {
  const { baseUrl } = await setup(t);
  const res = await fetch(`${baseUrl}/api/auth/signout`, { method: "POST", headers: { accept: "application/json", origin: baseUrl } });
  const body = await res.json();
  assert.equal(body.signed_out, true);
  assert.equal(body.scope, "this_browser");
  assert.match(body.message, /this browser/);
  assert.match(body.message, /disconnected Claude/);
});

test("a (re)connecting WebSocket gets a full snapshot: stage, outputs with revisions, revision and the end", async (t) => {
  const { baseUrl, port, key } = await setup(t);
  await fetch(`${baseUrl}/api/${key}/end`, { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: "{}" });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/events/${key}`, { headers: authHeaders(port) });
  t.after(() => ws.terminate());
  const got = [];
  await new Promise((resolve, reject) => {
    ws.on("message", (m) => {
      got.push(JSON.parse(String(m)));
      if (got.some((x) => x.type === "revision") && (got.some((x) => x.type === "ended") || got.length > 8)) resolve();
    });
    ws.on("error", reject);
    setTimeout(resolve, 1500).unref();
  });
  const types = got.map((m) => m.type);
  assert.ok(types.includes("stage"), types.join());
  const stage = got.find((m) => m.type === "stage");
  assert.ok(!("next_stage" in stage), "no next stage: stages are labels only");
  const outputs = got.find((m) => m.type === "outputs");
  assert.ok(Array.isArray(outputs.outputs) && outputs.outputs.every((o) => typeof o.revision === "number"));
  assert.ok(types.includes("revision"));
  assert.ok(types.includes("ended"), "an ended session says so on connect");
});

test("Markdown output loses scripts, event handlers and javascript: URLs but keeps mermaid blocks", () => {
  const html = renderPlanHtml(
    [
      "# T",
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(2)">',
      "[x](javascript:alert(3))",
      '<a href="jav&#x61;script:alert(4)">y</a>',
      '<iframe srcdoc="<script>alert(5)</script>"></iframe>',
      "```mermaid",
      "graph TD; A-->B",
      "```",
      "`<script>` in code stays as text",
    ].join("\n\n"),
    { title: "T" },
  );
  assert.doesNotMatch(html, /<script|onerror|javascript:|jav&#x61;script|<iframe/i);
  assert.match(html, /class="language-mermaid"/);
  assert.match(html, /&lt;script&gt;/);
  assert.equal(sanitizePlanHtml('<a href="https://x.test/a">ok</a>'), '<a href="https://x.test/a">ok</a>');
});

test("PUT /api/plan-paths needs loopback, the token, the page Origin and JSON; folders refuse cross-site", async (t) => {
  const { baseUrl } = await setup(t);
  const body = JSON.stringify({ paths: ["~/plans"] });
  const put = (headers, init = {}) => fetch(`${baseUrl}/api/plan-paths`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body, ...init });
  assert.equal((await rawFetch(`${baseUrl}/api/plan-paths`, { method: "PUT", headers: { "content-type": "application/json", Origin: baseUrl }, body })).status, 401, "no token");
  assert.equal((await put({})).status, 403, "no Origin");
  assert.equal((await put({ Origin: "http://evil.test" })).status, 403, "foreign Origin");
  assert.equal((await put({ Origin: "null" })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/plan-paths`, { method: "PUT", headers: { "content-type": "text/plain", Origin: baseUrl }, body })).status, 415);
  assert.equal((await fetch(`${baseUrl}/api/plan-paths`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/folders`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await rawFetch(`${baseUrl}/api/folders`)).status, 401, "no token");
  const outside = process.platform === "win32" ? "\\\\evil.example\\share" : "/etc";
  assert.equal((await fetch(`${baseUrl}/api/folders?path=${encodeURIComponent(outside)}`)).status, 403, "outside the allowed roots");
  for (const addr of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isLoopbackAddress(addr), true, addr);
  for (const addr of ["10.0.0.2", "192.168.1.5", "::ffff:10.0.0.2", "", undefined]) assert.equal(isLoopbackAddress(addr), false, String(addr));
});

test("the staged-workflow routes are gone", async (t) => {
  const { baseUrl } = await setup(t);
  for (const p of ["/api/workflows", "/api/workflows/x"]) {
    const text = await (await fetch(baseUrl + p)).text();
    assert.ok(!text.includes('"workflows"') && !text.includes('"workflow"'), p);
  }
  const sessions = await (await fetch(`${baseUrl}/api/sessions`)).json();
  assert.ok(!("workflows" in sessions));
});
