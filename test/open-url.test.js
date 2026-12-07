import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { openCandidates, openUrl } from "../src/open-url.js";

function fakeSpawn(outcomes) {
  const calls = [];
  const spawnFn = (command, args, opts) => {
    calls.push({ command, args, opts });
    const child = new EventEmitter();
    child.unref = () => {};
    const o = outcomes[calls.length - 1] ?? "ok";
    setImmediate(() => {
      if (o === "enoent") child.emit("error", Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
      else if (o === "fail") child.emit("exit", 1);
      else { child.emit("spawn"); child.emit("exit", 0); }
    });
    return child;
  };
  return { calls, spawnFn };
}

const URL_ = "http://127.0.0.1:4388/s?a=1&b=2";

test("Windows uses cmd start first, then rundll32; never explorer", async () => {
  const c = openCandidates(URL_, "win32", { env: { SystemRoot: "C:\Windows" } });
  assert.match(c[0][0], /cmd\.exe$/i);
  assert.deepEqual(c[0][1], ["/d", "/s", "/c", `start "" "${URL_}"`]);
  assert.equal(c[0][2].windowsVerbatimArguments, true);
  assert.match(c[1][0], /rundll32\.exe$/i);
  assert.ok(!c.some(([cmd]) => /explorer/i.test(cmd)));
  const { calls, spawnFn } = fakeSpawn(["fail", "ok"]);
  assert.deepEqual(await openUrl(URL_, { platform: "win32", spawnFn, env: {} }), { opened: true });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].opts.shell, false);
});

test("Windows skips cmd for a URL with %", () => {
  const c = openCandidates("http://127.0.0.1/a%20b", "win32", { env: {} });
  assert.equal(c.length, 1);
  assert.match(c[0][0], /rundll32/);
});

test("Linux tries $BROWSER entries, then sensible-browser, x-www-browser, xdg-open", () => {
  const c = openCandidates(URL_, "linux", { env: { BROWSER: "firefox:chromium --new %s" } });
  assert.deepEqual(c.map(([cmd]) => cmd), ["firefox", "chromium", "sensible-browser", "x-www-browser", "xdg-open"]);
  assert.deepEqual(c[1][1], ["--new", URL_]);
});

test("WSL tries wslview then the Linux chain, never explorer.exe", () => {
  const c = openCandidates(URL_, "linux", { wsl: true, env: {} });
  assert.deepEqual(c.map(([cmd]) => cmd), ["wslview", "sensible-browser", "x-www-browser", "xdg-open"]);
});

test("all launchers failing resolves opened:false with every reason", async () => {
  const { spawnFn } = fakeSpawn(["enoent", "enoent", "enoent", "enoent"]);
  const r = await openUrl(URL_, { platform: "linux", wsl: true, spawnFn, env: {} });
  assert.equal(r.opened, false);
  assert.match(r.reason, /wslview is not installed.*xdg-open is not installed/);
});
