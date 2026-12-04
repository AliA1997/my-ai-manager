// Frame assets, page policy, refused-request log, private files, caching, gzip, preloads and the friendly 404.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { build } from "esbuild";
import WebSocket from "ws";
import { authHeaders, createServer, rawFetch } from "./helpers/authed-server.js";
import { SessionStore } from "../src/session-store.js";
import { createRefusedLog, refusedPath } from "../src/server.js";
import { APP_ROUTES, createAppHtml } from "../src/app-shell.js";
import { gzipAsset, PUBLIC_ASSETS, readAsset, routeChunks } from "../src/assets.js";
import { loadBrowserKey, rotateBrowserKey } from "../src/auth.js";
import { ensureDataDir } from "../helpers/data-dir.js";
import { BUILD_OPTIONS, ROUTE_PAGES, routeChunksOf } from "../scripts/build-app.js";

async function tempDir(t) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-hard-"));
  t.after(() => fs.promises.rm(tmp, { recursive: true, force: true }));
  return tmp;
}

async function setup(t) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-hard-"));
  const stateDir = path.join(tmp, "state");
  const file = path.join(tmp, "a.html");
  await fs.promises.writeFile(file, "<html><body><h1>hi</h1></body></html>");
  const lines = [];
  const srv = createServer({ store: new SessionStore(stateDir), stateDir, port: 0, version: "t", errorLogFile: path.join(tmp, "e.json"), claudeDir: path.join(tmp, "claude"), log: (l) => lines.push(l) });
  const { port, baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });
  const { key } = await (await fetch(`${baseUrl}/api/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file }) })).json();
  return { port, baseUrl, key, tmp, lines };
}

/** A plain HTTP request: unlike fetch it does not add or undo Accept-Encoding. */
function get(port, p, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

const refusedLines = (lines) => lines.filter((l) => l.startsWith("refused"));

test("only the three scripts of the sandboxed frame may be loaded cross-origin", async (t) => {
  const { port } = await setup(t);
  for (const name of PUBLIC_ASSETS.filter((n) => n !== "app/manifest.json")) {
    const expected = ["sdk.js", "output-render.js", "vendor/mermaid.min.js"].includes(name) ? "cross-origin" : "same-origin";
    assert.equal((await get(port, `/${name}`)).headers["cross-origin-resource-policy"], expected, name);
  }
});

test("a plan's own files load in the sandboxed frame; API answers stay same-origin", async (t) => {
  const { port, baseUrl, key } = await setup(t);
  const page = await (await fetch(`${baseUrl}/api/${key}/page`)).json();
  const frame = await get(port, `${page.artifact_base}/index.html`);
  assert.equal(frame.status, 200);
  assert.equal(frame.headers["cross-origin-resource-policy"], "cross-origin");
  const api = await fetch(`${baseUrl}/api/${key}/page`);
  assert.equal(api.headers.get("cross-origin-resource-policy"), "same-origin");
});

test("S1: the review page has the frame's policy without the sandbox, and cannot be framed", async (t) => {
  const { baseUrl, key } = await setup(t);
  const parse = (csp) => csp.split("; ").sort();
  const page = await (await fetch(`${baseUrl}/api/${key}/page`)).json();
  const frame = parse((await rawFetch(`${baseUrl}${page.artifact_base}/index.html`)).headers.get("content-security-policy"));
  const csp = (await fetch(`${baseUrl}/session/${key}`)).headers.get("content-security-policy");
  if (!PUBLIC_ASSETS.includes("app/main.js")) return; // not built: the 503 page has its own policy
  const expected = frame.filter((d) => !d.startsWith("sandbox") && !d.startsWith("frame-ancestors"));
  assert.deepEqual(parse(csp), [...expected, "frame-ancestors 'none'"].sort());
  assert.ok(expected.includes("connect-src 'self'"));
  assert.doesNotMatch(csp, /form-action/);
});

test("S7: refused requests are logged without query, control characters or capabilities", async (t) => {
  const { port, key, lines } = await setup(t);
  await get(port, `/api/${key}/status?secret=hunter2`);
  await get(port, "/api/x%0aFAKE%1b%5b31m%E2%80%AE");
  await get(port, "/health", { headers: { host: "evil.example" } });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/events/${key}?q=hunter2`);
  await new Promise((r) => ws.on("error", r));
  await get(port, `/ARTIFACT/${key}/${"a1".repeat(16)}/index.html`);
  const got = refusedLines(lines);
  assert.deepEqual(got, [
    `refused 401 GET /api/${key}/status`,
    "refused 401 GET /api/xFAKE[31m",
    "refused 403 GET /health",
    `refused 401 GET /events/${key}`,
    "refused 401 GET /artifact/[redacted]",
  ]);
  const before = lines.length;
  await get(port, `/api/${key}/status`, { headers: authHeaders(port) });
  assert.equal(refusedLines(lines.slice(before)).length, 0, "allowed requests are not logged");
});

test("S7: the log is rate-limited and paths are safe in any encoding", () => {
  let now = 0;
  const lines = [];
  const refused = createRefusedLog((l) => lines.push(l), { now: () => now });
  for (let i = 0; i < 50; i++) refused(401, "GET", "/x");
  assert.equal(lines.length, 10);
  now = 60000;
  refused(403, "POST", "/y");
  assert.deepEqual(lines.slice(10), ["refused: 40 more request(s) not shown", "refused 403 POST /y"]);
  const cap = "0f".repeat(16);
  for (const p of [`/artifact/k/${cap}/i`, `/%61rtifact/k/${cap}`, `/%2561rtifact/k/${cap}`, `/z/${cap}`, `/z/%30${cap.slice(1)}`]) assert.ok(!refusedPath(p).includes(cap), p);
  assert.equal(refusedPath("/a%3Ft=1"), "/a");
  assert.equal(refusedPath("/%zz"), "/%zz");
  assert.ok(refusedPath(`/${"b/".repeat(500)}`).length <= 200);
});

test("S9: an icacls failure is reported, but not as the failed save that stops `see logout`", async (t) => {
  const dir = await tempDir(t);
  const execFileFn = (c, a, o, cb) => cb(new Error("Command failed: icacls C:\\Users\\someone"));
  const opts = { platform: "win32", execFileFn };
  const start = [];
  await loadBrowserKey(dir, { ...opts, onWarning: (m) => start.push(m) });
  assert.equal(start.length, 1);
  assert.match(start[0], /browser-key saved, but .*icacls failed/);
  assert.doesNotMatch(start[0], /someone/);
  const failed = [];
  const acl = [];
  const key = await rotateBrowserKey(dir, { ...opts, onWarning: (m) => failed.push(m), onAclWarning: (m) => acl.push(m) });
  assert.deepEqual([failed.length, acl.length], [0, 1]);
  assert.equal(await fs.promises.readFile(path.join(dir, "browser-key"), "utf8"), key, "the key is saved");
  // The way `see logout` calls it: only onWarning. The signal goes to Node's process warnings.
  const warned = new Promise((resolve) => process.once("warning", resolve));
  await rotateBrowserKey(dir, { ...opts, onWarning: (m) => failed.push(m) });
  assert.equal((await warned).name, "SeePlanWarning");
  assert.equal(failed.length, 0);
});

test("S10: state.json is written 0600 in a new 0700 folder", async (t) => {
  const dir = path.join(await tempDir(t), "state");
  const { mkdir, writeFile } = fs.promises;
  const modes = [];
  t.mock.method(fs.promises, "mkdir", (p, o) => (modes.push(o.mode), mkdir(p, o)));
  t.mock.method(fs.promises, "writeFile", (p, d, o) => (modes.push(o.mode), writeFile(p, d, o)));
  await new SessionStore(dir).transact((s) => [s, true]);
  assert.deepEqual(modes, [0o700, 0o600]);
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dir, "state.json")).mode & 0o777, 0o600);
  }
});

test("S10: a new data folder is private and ignored by git; an existing one is left alone", async (t) => {
  const tmp = await tempDir(t);
  const made = t.mock.method(fs, "mkdirSync");
  const chmod = t.mock.method(fs, "chmodSync");
  const dir = path.join(tmp, "data");
  ensureDataDir(dir);
  assert.ok(made.mock.calls.length >= 5 && made.mock.calls.every((c) => c.arguments[1].mode === 0o700));
  const ignore = path.join(dir, ".gitignore");
  assert.equal(fs.readFileSync(ignore, "utf8"), "*\n");
  if (process.platform !== "win32") assert.equal(fs.statSync(ignore).mode & 0o777, 0o600);
  fs.writeFileSync(ignore, "mine\n");
  ensureDataDir(dir);
  assert.equal(fs.readFileSync(ignore, "utf8"), "mine\n");
  const old = path.join(tmp, "old");
  fs.mkdirSync(old, { mode: 0o755 });
  ensureDataDir(old);
  assert.ok(!fs.existsSync(path.join(old, ".gitignore")), "a folder we did not create gets no .gitignore");
  assert.equal(chmod.mock.callCount(), 0);
});

test("P4: only the hashed chunks are cached for good", async (t) => {
  const { port } = await setup(t);
  for (const name of PUBLIC_ASSETS.filter((n) => n !== "app/manifest.json")) {
    const expected = name.startsWith("app/chunks/") ? "public, max-age=31536000, immutable" : "no-cache";
    assert.equal((await get(port, `/${name}`)).headers["cache-control"], expected, name);
  }
});

test("P5: gzip with Vary, its own ETag, 304 and HEAD; plain when not accepted; images are never gzipped", async (t) => {
  const { port } = await setup(t);
  const gzip = { "accept-encoding": "gzip, br" };
  const zipped = await get(port, "/sdk.js", { headers: gzip });
  assert.equal(zipped.headers["content-encoding"], "gzip");
  assert.equal(zipped.headers.vary, "Accept-Encoding");
  assert.match(zipped.headers["content-type"], /^application\/javascript/);
  assert.equal(Number(zipped.headers["content-length"]), zipped.body.length);
  assert.deepEqual(zlib.gunzipSync(zipped.body), readAsset("sdk.js"));
  for (const headers of [{}, { "accept-encoding": "gzip;q=0" }, { "accept-encoding": "br" }]) {
    const plain = await get(port, "/sdk.js", { headers });
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.headers.vary, "Accept-Encoding");
    assert.deepEqual(plain.body, readAsset("sdk.js"));
    assert.notEqual(plain.headers.etag, zipped.headers.etag);
  }
  const again = await get(port, "/sdk.js", { headers: { ...gzip, "if-none-match": zipped.headers.etag } });
  assert.deepEqual([again.status, again.body.length, again.headers.vary], [304, 0, "Accept-Encoding"]);
  assert.equal((await get(port, "/sdk.js", { headers: { "if-none-match": zipped.headers.etag } })).status, 200, "the gzip ETag does not match the plain file");
  const head = await get(port, "/sdk.js", { method: "HEAD", headers: gzip });
  assert.deepEqual([head.status, head.body.length, head.headers["content-length"], head.headers.etag], [200, 0, zipped.headers["content-length"], zipped.headers.etag]);
  assert.equal((await get(port, "/icon.png", { headers: gzip })).headers["content-encoding"], undefined);
  assert.equal(await gzipAsset("sdk.js"), await gzipAsset("sdk.js"), "compressed once");
  await assert.rejects(gzipAsset("../package.json"), /Not a public asset/);
});

test("P5: a single-executable build gzips from its blob", async () => {
  const text = "x".repeat(5000);
  const sea = { isSea: () => true, getAsset: () => new TextEncoder().encode(text).buffer };
  assert.equal(zlib.gunzipSync(await gzipAsset("output-render.js", { sea })).toString(), text);
});

test("P6: the build finds each route's chunks", async () => {
  assert.deepEqual(Object.keys(ROUTE_PAGES).sort(), [...APP_ROUTES].sort());
  const { metafile } = await build({ ...BUILD_OPTIONS, write: false }); // in memory: public/app is not touched
  const routes = routeChunksOf(metafile);
  assert.deepEqual(Object.keys(routes), Object.keys(ROUTE_PAGES));
  const files = Object.keys(metafile.outputs).map((o) => o.replace(/^public\//, ""));
  for (const [route, chunks] of Object.entries(routes)) {
    const page = path.basename(ROUTE_PAGES[route], ".tsx");
    assert.ok(chunks.some((c) => c.startsWith(`app/chunks/${page}-`)), route);
    assert.ok(chunks.every((c) => files.includes(c) && c.startsWith("app/chunks/")), route);
    const others = Object.values(ROUTE_PAGES).map((p) => path.basename(p, ".tsx")).filter((p) => p !== page);
    assert.ok(!chunks.some((c) => others.some((o) => c.startsWith(`app/chunks/${o}-`))), `${route} does not load other pages`);
  }
  assert.deepEqual(routeChunksOf({ outputs: {} }), {});
});

test("P6: the shell preloads the route's chunks, and works without manifest data", async (t) => {
  assert.match(createAppHtml({ chunks: ["app/chunks/a-1.js"] }), /<link rel="modulepreload" href="\/app\/chunks\/a-1\.js">\n<script type="module"/);
  assert.doesNotMatch(createAppHtml({ route: "/nope" }), /modulepreload/);
  for (const manifest of [{}, { routes: null }, { routes: [] }, { routes: "x" }, { routes: { "/": "x" } }, { routes: { "/": [1, "app/chunks/not-served.js", "../x.js"] } }]) assert.deepEqual(routeChunks("/", manifest), []);
  assert.deepEqual(routeChunks("/", { routes: { "/": ["sdk.js"] } }), ["sdk.js"]);
  assert.deepEqual(routeChunks("constructor", { routes: {} }), []);
  const { baseUrl, key } = await setup(t);
  for (const [url, route] of [["/", "/"], ["/help", "/help"], [`/session/${key}`, "/session/$key"]]) {
    const html = await (await fetch(`${baseUrl}${url}`)).text();
    if (PUBLIC_ASSETS.includes("app/main.js")) assert.equal((html.match(/modulepreload/g) ?? []).length, routeChunks(route).length, url);
  }
});

test("UX6: an unknown session link is a friendly 404 in a browser, JSON for everything else", async (t) => {
  const { baseUrl } = await setup(t);
  const url = `${baseUrl}/session/0000000000000000`;
  const page = await fetch(url, { headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
  assert.equal(page.status, 404);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(await page.text(), /<a href="\/">Go to the dashboard<\/a>/);
  assert.doesNotMatch(page.headers.get("content-security-policy"), /form-action/);
  for (const accept of ["*/*", "application/json", "application/json, text/html"]) {
    const res = await fetch(url, { headers: { accept } });
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: { code: "NOT_FOUND", message: "Unknown session" } });
  }
});
