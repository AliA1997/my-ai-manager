import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanPlanPaths, defaultPlanPath, detectWsl, expandPlanPath, parseWslList, pathRows, readConfig, resetWslCache, resolvePaths, resolvePlanPaths, writeConfig, xdgDownloadDir,
} from "../src/paths.js";

const none = () => false;
const only = (...present) => (p) => present.includes(p);

test("linux: XDG defaults, set, and relative values ignored", () => {
  const home = "/home/u";
  const d = resolvePaths({ env: {}, platform: "linux", home, exists: none });
  assert.equal(d.stateDir, "/home/u/.local/state/see-plan");
  assert.equal(d.dataDir, "/home/u/.local/share/see-plan");
  assert.equal(d.errorLogFile, "/home/u/.local/share/see-plan/error-log.json");
  assert.equal(d.logDir, d.stateDir);
  assert.equal(d.runtimeDir, d.stateDir, "no XDG_RUNTIME_DIR: the state dir");
  assert.equal(d.configDir, "/home/u/.config/see-plan");
  assert.equal(d.runtimeFile, "/home/u/.local/state/see-plan/server.json");
  assert.ok(Object.values(d.source).every((s) => s === "default"));

  const x = resolvePaths({
    env: { XDG_STATE_HOME: "/s", XDG_DATA_HOME: "/d", XDG_CONFIG_HOME: "/c", XDG_RUNTIME_DIR: "/run/user/1000" },
    platform: "linux", home, exists: none,
  });
  assert.equal(x.stateDir, "/s/see-plan");
  assert.equal(x.errorLogFile, "/d/see-plan/error-log.json");
  assert.equal(x.configDir, "/c/see-plan");
  assert.equal(x.runtimeDir, "/run/user/1000/see-plan");

  const rel = resolvePaths({ env: { XDG_STATE_HOME: "relative/state", XDG_DATA_HOME: "./d" }, platform: "linux", home, exists: none });
  assert.equal(rel.stateDir, "/home/u/.local/state/see-plan", "a relative XDG value is ignored");
  assert.equal(rel.dataDir, "/home/u/.local/share/see-plan");
});

test("macOS: ~/Library by default, explicit XDG wins", () => {
  const home = "/Users/u";
  const d = resolvePaths({ env: {}, platform: "darwin", home, exists: none });
  assert.equal(d.stateDir, "/Users/u/Library/Application Support/see-plan");
  assert.equal(d.dataDir, d.stateDir);
  assert.equal(d.logDir, "/Users/u/Library/Logs/see-plan");
  assert.equal(d.runtimeDir, d.stateDir);
  const x = resolvePaths({ env: { XDG_STATE_HOME: "/x/state", XDG_DATA_HOME: "/x/data" }, platform: "darwin", home, exists: none });
  assert.equal(x.stateDir, "/x/state/see-plan");
  assert.equal(x.errorLogFile, "/x/data/see-plan/error-log.json");
});

test("windows: LOCALAPPDATA, and the fallback when it is missing", () => {
  const home = "C:\\Users\\u";
  const d = resolvePaths({ env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, platform: "win32", home, exists: none });
  assert.equal(d.stateDir, "C:\\Users\\u\\AppData\\Local\\see-plan\\state");
  assert.equal(d.errorLogFile, "C:\\Users\\u\\AppData\\Local\\see-plan\\data\\error-log.json");
  assert.equal(d.logFile, "C:\\Users\\u\\AppData\\Local\\see-plan\\logs\\server.log");
  assert.equal(d.runtimeFile, "C:\\Users\\u\\AppData\\Local\\see-plan\\run\\server.json");
  assert.equal(d.configDir, "C:\\Users\\u\\AppData\\Roaming\\see-plan");
  const missing = resolvePaths({ env: {}, platform: "win32", home, exists: none });
  assert.equal(missing.stateDir, "C:\\Users\\u\\AppData\\Local\\see-plan\\state");
  assert.equal(missing.configDir, "C:\\Users\\u\\AppData\\Roaming\\see-plan");
});

test("a legacy folder is used while the new one is missing", () => {
  const home = "/home/u";
  const legacyState = "/home/u/.my-lavish-axi";
  const legacyLog = "/home/u/claude-errors/error-log.json";
  const p = resolvePaths({ env: {}, platform: "linux", home, exists: only(legacyState, legacyLog) });
  assert.equal(p.stateDir, legacyState);
  assert.equal(p.runtimeDir, legacyState, "the runtime file stays with the legacy state");
  assert.equal(p.logFile, "/home/u/.my-lavish-axi/server.log", "server.log stays where it was");
  assert.equal(p.errorLogFile, legacyLog);
  assert.equal(p.source.stateDir, "legacy");
  assert.equal(p.source.errorLogFile, "legacy");
  assert.equal(p.usesLegacy, true);
  assert.equal(p.defaults.stateDir, "/home/u/.local/state/see-plan", "defaults stay the platform paths (the migrate target)");
  // Once the new folder exists, it wins.
  const both = resolvePaths({ env: {}, platform: "linux", home, exists: only(legacyState, "/home/u/.local/state/see-plan") });
  assert.equal(both.stateDir, "/home/u/.local/state/see-plan");
  assert.equal(both.usesLegacy, false);
});

test("env overrides beat legacy and defaults", () => {
  const home = "/home/u";
  const all = () => true;
  const p = resolvePaths({ env: { MY_LAVISH_STATE_DIR: "/iso/state", MY_LAVISH_ERROR_LOG: "/iso/errors.json" }, platform: "linux", home, exists: all });
  assert.equal(p.stateDir, "/iso/state");
  assert.equal(p.runtimeDir, "/iso/state", "an isolated state dir also moves the runtime file (P6)");
  assert.equal(p.logDir, "/iso/state");
  assert.equal(p.errorLogFile, "/iso/errors.json");
  assert.equal(p.source.stateDir, "env");
  assert.equal(p.source.errorLogFile, "env");
  const data = resolvePaths({ env: { MY_LAVISH_DATA_DIR: "/iso/data" }, platform: "linux", home, exists: all });
  assert.equal(data.errorLogFile, "/iso/data/error-log.json");
  assert.equal(data.source.errorLogFile, "env");
});

test("pathRows lists every path with its source; readConfig tolerates junk", () => {
  const p = resolvePaths({ env: {}, platform: "linux", home: "/h", exists: none });
  assert.deepEqual(pathRows(p).map((r) => r.name), ["state", "data", "error_log", "logs", "runtime", "config"]);
  assert.deepEqual(readConfig(p, { readFile: () => "[1]" }), {});
  assert.deepEqual(readConfig(p, { readFile: () => "nope" }), {});
  assert.deepEqual(readConfig(p, { readFile: () => '{"launcher":"copy"}' }), { launcher: "copy" });
});

test("no file under src/ hardcodes a see-plan folder except paths.js", async () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const offenders = [];
  for (const name of await fs.promises.readdir(src)) {
    if (!name.endsWith(".js") || name === "paths.js") continue;
    const text = await fs.promises.readFile(path.join(src, name), "utf8");
    if (/["'`]\.my-lavish-axi["'`]|["'`]claude-errors["'`]|os\.homedir\(\)[^\n]*error-log/.test(text)) offenders.push(name);
  }
  assert.deepEqual(offenders, []);
});

test("resolvePaths with the real env never throws", () => {
  const p = resolvePaths({ env: { ...process.env, MY_LAVISH_STATE_DIR: os.tmpdir() } });
  assert.equal(p.stateDir, os.tmpdir());
});

test("readConfig returns clean planPaths; writeConfig merges keys atomically", async (t) => {
  const configDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-config-"));
  t.after(() => fs.promises.rm(configDir, { recursive: true, force: true }));
  const paths = { configDir };
  assert.deepEqual(readConfig(paths), {});
  await fs.promises.writeFile(path.join(configDir, "config.json"), JSON.stringify({ launcher: "off", planPaths: [" ~/a ", "", 5, "~/a", "b"] }));
  assert.deepEqual(readConfig(paths), { launcher: "off", planPaths: ["~/a", "b"] });
  const next = await writeConfig(paths, { planPaths: ["/x"] });
  assert.deepEqual(next, { launcher: "off", planPaths: ["/x"] });
  assert.deepEqual(readConfig(paths), { launcher: "off", planPaths: ["/x"] });
  assert.deepEqual(fs.readdirSync(configDir), ["config.json"], "no temp file left behind");
  await fs.promises.writeFile(path.join(configDir, "config.json"), JSON.stringify({ planPaths: "nope" }));
  assert.deepEqual(readConfig(paths), {});
  assert.equal(cleanPlanPaths(Array.from({ length: 40 }, (_, i) => `p${i}`)).length, 32);
});

test("resolvePlanPaths: env JSON > config.planPaths > Downloads; ~ and relative entries expanded", () => {
  const env = { HOME: "/home/u" };
  const noXdg = () => { throw new Error("ENOENT"); };
  const def = resolvePlanPaths({ env, platform: "linux", home: "/home/u", readFile: noXdg });
  assert.deepEqual(def, { paths: [{ raw: "/home/u/Downloads", resolved: "/home/u/Downloads" }], defaultPath: "/home/u/Downloads", source: "default" });
  const cfg = resolvePlanPaths({ config: { planPaths: ["~/plans", "docs/plans"] }, env, platform: "linux", home: "/home/u", projectRoot: "/repo", readFile: noXdg });
  assert.deepEqual(cfg.paths, [{ raw: "~/plans", resolved: "/home/u/plans" }, { raw: "docs/plans", resolved: "/repo/docs/plans" }]);
  assert.equal(cfg.source, "config");
  const fromEnv = resolvePlanPaths({ config: { planPaths: ["~/plans"] }, env: { ...env, MY_LAVISH_PLAN_PATHS: JSON.stringify(["/srv/p"]) }, platform: "linux", home: "/home/u", readFile: noXdg });
  assert.deepEqual([fromEnv.source, fromEnv.paths[0].resolved], ["env", "/srv/p"]);
  const badEnv = resolvePlanPaths({ config: { planPaths: ["~/plans"] }, env: { ...env, MY_LAVISH_PLAN_PATHS: "not json" }, platform: "linux", home: "/home/u", readFile: noXdg });
  assert.equal(badEnv.source, "config", "a malformed env value is ignored");
  assert.equal(expandPlanPath("~", { platform: "linux", home: "/home/u" }), "/home/u");
});

test("default plan folder per platform", () => {
  const B = String.fromCharCode(92);
  const win = (...parts) => parts.join(B);
  assert.equal(defaultPlanPath({ env: { USERPROFILE: win("C:", "Users", "me") }, platform: "win32" }), win("C:", "Users", "me", "Downloads"));
  const uncRoot = B + B + win("wsl$", "Ubuntu-22.04", "home", "bob", "repo");
  assert.equal(defaultPlanPath({ env: { USERPROFILE: win("C:", "Users", "me") }, platform: "win32", projectRoot: uncRoot }), B + B + win("wsl.localhost", "Ubuntu-22.04", "home", "bob", "Downloads"));
  const uncNoUser = B + B + win("wsl.localhost", "Debian", "srv", "repo");
  assert.equal(defaultPlanPath({ env: { USERPROFILE: win("C:", "Users", "me") }, platform: "win32", projectRoot: uncNoUser, wslInfo: { distro: "Debian", user: "deb" } }), B + B + win("wsl.localhost", "Debian", "home", "deb", "Downloads"));
  assert.equal(defaultPlanPath({ env: { HOME: "/home/u" }, platform: "linux", wsl: true, home: "/home/u", readFile: () => 'XDG_DOWNLOAD_DIR="$HOME/Dl"' }), "/home/u/Downloads", "WSL ignores user-dirs");
  assert.equal(defaultPlanPath({ env: { HOME: "/home/u" }, platform: "linux", home: "/home/u", readFile: () => 'XDG_DOWNLOAD_DIR="$HOME/Dl"' }), "/home/u/Dl");
  assert.equal(defaultPlanPath({ env: { HOME: "/Users/u" }, platform: "darwin", home: "/Users/u" }), "/Users/u/Downloads");
  assert.equal(xdgDownloadDir("/home/u", { env: {}, readFile: () => "# nothing" }), null);
});

test("wsl.exe -l -q output (UTF-16LE) is parsed; detectWsl prefers Ubuntu, caches, and never throws", async () => {
  const utf16 = Buffer.from("docker-desktop\r\nUbuntu-24.04\r\n", "utf16le");
  assert.deepEqual(parseWslList(utf16), ["docker-desktop", "Ubuntu-24.04"]);
  assert.deepEqual(parseWslList(Buffer.from("Debian\n")), ["Debian"]);
  resetWslCache();
  const calls = [];
  const execFileFn = (file, args, opts, cb) => {
    calls.push(args.join(" "));
    if (args[0] === "-l") cb(null, utf16);
    else cb(null, Buffer.from("ali\n"));
  };
  assert.deepEqual(await detectWsl({ platform: "win32", execFileFn, now: 1000 }), { distro: "Ubuntu-24.04", user: "ali" });
  assert.deepEqual(calls, ["-l -q", "-d Ubuntu-24.04 -e whoami"]);
  await detectWsl({ platform: "win32", execFileFn, now: 2000 });
  assert.equal(calls.length, 2, "cached");
  resetWslCache();
  assert.equal(await detectWsl({ platform: "win32", execFileFn: () => { throw new Error("no wsl"); }, now: 1 }), null);
  resetWslCache();
  assert.equal(await detectWsl({ platform: "win32", execFileFn: (f, a, o, cb) => cb(new Error("ENOENT")), now: 1 }), null);
  assert.equal(await detectWsl({ platform: "linux" }), null);
  resetWslCache();
});
