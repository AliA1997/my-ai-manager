import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DataHub } from "../helpers/data-hub.js";
import { LocalErrorStore } from "../src/error-store.js";
import { SessionStore } from "../src/session-store.js";
import { createServer } from "./helpers/authed-server.js";

async function world(t) {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-dr-"));
  const hub = new DataHub(path.join(tmp, "data"));
  const errorStore = new LocalErrorStore(hub);
  const stateDir = path.join(tmp, "state");
  const srv = createServer({ store: new SessionStore(stateDir), stateDir, port: 0, version: "t", claudeDir: path.join(tmp, "c"), hub, errorStore, presenceGraceMs: 0 });
  const { baseUrl } = await srv.listen();
  // The server closes the SQLite files; only then can the folder be removed on Windows.
  t.after(async () => {
    await srv.close();
    await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  const put = (p, body, headers = { Origin: baseUrl }) =>
    fetch(baseUrl + p, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { baseUrl, hub, errorStore, put };
}

const rec = (n, severity = null) => ({ claude_session_id: "s", uuid: `u${n}`, part: 0, text: `database timeout ${n}`, severity, reported_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString() });

test("the errors list searches the vector index, filters by severity and paginates", async (t) => {
  const { baseUrl, errorStore } = await world(t);
  for (let i = 0; i < 6; i++) await errorStore.append(rec(i, i % 2 ? "high" : "low"));
  await errorStore.append({ ...rec(9), text: "css colour contrast" });
  const page2 = await (await fetch(`${baseUrl}/api/errors?q=database&pageSize=4&page=2`)).json();
  assert.deepEqual([page2.total, page2.page, page2.pages, page2.items.length], [6, 2, 2, 2]);
  const high = await (await fetch(`${baseUrl}/api/errors?severity=high&page=1&pageSize=10`)).json();
  assert.equal(high.total, 3);
  assert.equal((await fetch(`${baseUrl}/api/data/nope`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/data/errors?filter=${encodeURIComponent("a b;--")}`)).status, 400);
});

test("config is read and saved through the API, and bad settings are refused", async (t) => {
  const { baseUrl, put } = await world(t);
  assert.equal((await (await fetch(`${baseUrl}/api/data/config`)).json()).config.deletionRule.type, "notify-only");
  assert.equal((await put("/api/data/config", { deletionRule: { type: "delete-oldest", threshold: 10, deleteCount: 2 } }, {})).status, 403, "page origin required");
  assert.equal((await put("/api/data/config", { deletionRule: { type: "delete-oldest", threshold: 10, deleteCount: 2 } })).status, 200);
  assert.equal((await put("/api/data/config", { deletionRule: { type: "nope", threshold: 10 } })).status, 400);
  assert.equal((await (await fetch(`${baseUrl}/api/data/config`)).json()).config.deletionRule.deleteCount, 2);
});

test("download-then-delete: the export deletes what it sent and notifies", async (t) => {
  const { baseUrl, hub, errorStore, put } = await world(t);
  assert.equal((await put("/api/data/config", { deletionRule: { type: "download-then-delete", threshold: 3 } })).status, 200);
  for (let i = 0; i < 3; i++) await errorStore.append(rec(i));
  assert.equal(hub.store("errors").count(), 3, "nothing is deleted before the download");
  assert.equal((await (await fetch(`${baseUrl}/api/data/notifications?filter=pending-download`)).json()).total, 1);
  const old = await fetch(`${baseUrl}/api/data/errors/export`);
  assert.equal(old.status, 405, "a GET never deletes");
  assert.match((await old.json()).error.message, /POST/);
  assert.equal(hub.store("errors").count(), 3);
  assert.equal((await fetch(`${baseUrl}/api/data/errors/export`, { method: "POST" })).status, 403, "page origin required");
  const res = await fetch(`${baseUrl}/api/data/errors/export`, { method: "POST", headers: { Origin: baseUrl } });
  assert.equal(JSON.parse(await res.text()).records.length, 3);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(hub.store("errors").count(), 0);
  assert.equal((await (await fetch(`${baseUrl}/api/data/notifications?filter=deleted`)).json()).total, 1);
  assert.equal((await fetch(`${baseUrl}/api/data/notifications/export`, { method: "POST", headers: { Origin: baseUrl } })).status, 404, "notifications are never exported or deleted");
});

async function planWorld(t, env = {}) {
  const tmp = await fs.promises.realpath(await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-pp-")));
  const home = path.join(tmp, "home");
  await fs.promises.mkdir(path.join(home, "Downloads"), { recursive: true });
  const hub = new DataHub(path.join(tmp, "data"));
  const stateDir = path.join(tmp, "state");
  const configDir = path.join(tmp, "config");
  const planEnv = { HOME: home, USERPROFILE: home, ...env };
  const srv = createServer({
    store: new SessionStore(stateDir), stateDir, port: 0, version: "t", claudeDir: path.join(tmp, "c"), hub, errorStore: new LocalErrorStore(hub),
    presenceGraceMs: 0, configPaths: { configDir }, planEnv, planWsl: false, wslInfo: async () => null,
  });
  const { baseUrl } = await srv.listen();
  t.after(async () => {
    await srv.close();
    await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  const put = (body, headers = { Origin: baseUrl }) =>
    fetch(`${baseUrl}/api/plan-paths`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { tmp, home, baseUrl, configDir, put };
}

test("GET /api/plan-paths defaults to Downloads; PUT saves the list to config.json and returns the same shape", async (t) => {
  const { home, baseUrl, configDir, put } = await planWorld(t);
  const first = await (await fetch(`${baseUrl}/api/plan-paths`)).json();
  const downloads = path.join(home, "Downloads");
  assert.deepEqual(first.paths, [{ raw: downloads, resolved: downloads, exists: true }]);
  assert.equal(first.defaultPath, downloads);
  assert.ok(["windows", "wsl", "linux", "darwin"].includes(first.origin));
  assert.ok("linuxDefaultPath" in first && "wslDistro" in first);
  const res = await put({ paths: ["~/plans", "~/plans", downloads] });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.deepEqual(saved.paths.map((p) => [p.raw, p.resolved, p.exists]), [["~/plans", path.join(home, "plans"), false], [downloads, downloads, true]], "deduped, ~ expanded");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(configDir, "config.json"), "utf8")).planPaths, ["~/plans", downloads]);
  assert.deepEqual(Object.keys(saved).sort(), ["defaultPath", "linuxDefaultPath", "origin", "paths", "wslDistro"]);
  for (const bad of [{}, { paths: [] }, { paths: [""] }, { paths: ["  "] }, { paths: [5] }, { paths: "x" }, { paths: Array.from({ length: 33 }, (_, i) => `p${i}`) }]) {
    assert.equal((await put(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  }
});

test("MY_LAVISH_PLAN_PATHS wins over config.json planPaths", async (t) => {
  const { baseUrl, put } = await planWorld(t, { MY_LAVISH_PLAN_PATHS: JSON.stringify(["/srv/plans"]) });
  const empty = await (await fetch(`${baseUrl}/api/errors/summary`)).json();
  assert.deepEqual([empty.session_errors, empty.plan_errors, empty.total_errors, empty.has_errors], [0, 0, 0, false], "no error logs at all");
  assert.equal((await put({ paths: ["~/x"] })).status, 200);
  const view = await (await fetch(`${baseUrl}/api/plan-paths`)).json();
  assert.deepEqual(view.paths.map((p) => p.raw), ["/srv/plans"]);
});

test("GET /api/folders lists only visible sub-folders under allowed roots", async (t) => {
  const { home, baseUrl, tmp } = await planWorld(t);
  await fs.promises.mkdir(path.join(home, "b-dir"));
  await fs.promises.mkdir(path.join(home, "A-dir"));
  await fs.promises.mkdir(path.join(home, ".hidden"));
  await fs.promises.writeFile(path.join(home, "file.md"), "x");
  const root = await (await fetch(`${baseUrl}/api/folders`)).json();
  assert.equal(root.path, home);
  assert.deepEqual(root.folders.map((f) => f.name), ["A-dir", "b-dir", "Downloads"]);
  assert.equal(root.folders[0].path, path.join(home, "A-dir"));
  assert.ok(root.roots.some((r) => r.label === "Home" && r.path === home));
  const sub = await (await fetch(`${baseUrl}/api/folders?path=${encodeURIComponent(path.join(home, "A-dir"))}`)).json();
  assert.deepEqual([sub.path, sub.parent, sub.folders], [path.join(home, "A-dir"), home, []]);
  assert.equal((await fetch(`${baseUrl}/api/folders?path=${encodeURIComponent(path.join(home, "nope"))}`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/folders?path=relative`)).status, 400);
  if (process.platform !== "win32") {
    assert.equal((await fetch(`${baseUrl}/api/folders?path=${encodeURIComponent(tmp)}`)).status, 403, "outside home");
    assert.equal(root.parent, null, "no parent above home");
  }
});
