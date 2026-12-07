import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The folder name see uses inside each platform's standard locations. */
export const APP_DIR = "see-plan";
export const ERROR_LOG_NAME = "error-log.json";
export const RUNTIME_FILE = "server.json";
export const LOG_FILE = "server.log";

/**
 * Every path see owns, chosen once (P1-P3). Pure apart from `exists`, which only checks whether the
 * legacy folders and the new ones are there, so an upgrade keeps using old data until `see migrate`.
 *
 * Precedence per path: env override -> legacy (exists, and the new one does not) -> platform default.
 * `source` says which rule chose each path; `defaults` are the platform paths with no env or legacy rule,
 * which is where `see migrate` copies to.
 */
export function resolvePaths({ env = process.env, platform = process.platform, home = homeOf(env, platform), exists = fs.existsSync } = {}) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const abs = (v) => (typeof v === "string" && v !== "" && p.isAbsolute(v) ? v : null);
  const xdg = (name) => abs(env[name]); // a relative XDG value is ignored, as the spec requires
  const join = (...parts) => p.join(...parts);

  let def;
  if (platform === "win32") {
    const local = abs(env.LOCALAPPDATA) ?? join(home, "AppData", "Local");
    const roaming = abs(env.APPDATA) ?? join(home, "AppData", "Roaming");
    const base = join(local, APP_DIR);
    def = { stateDir: join(base, "state"), dataDir: join(base, "data"), logDir: join(base, "logs"), runtimeDir: join(base, "run"), configDir: join(roaming, APP_DIR) };
  } else if (platform === "darwin") {
    // Explicit XDG_* variables win over ~/Library (common with dotfile setups).
    const support = join(home, "Library", "Application Support", APP_DIR);
    const stateDir = xdg("XDG_STATE_HOME") ? join(xdg("XDG_STATE_HOME"), APP_DIR) : support;
    def = {
      stateDir,
      dataDir: xdg("XDG_DATA_HOME") ? join(xdg("XDG_DATA_HOME"), APP_DIR) : support,
      logDir: xdg("XDG_STATE_HOME") ? stateDir : join(home, "Library", "Logs", APP_DIR),
      runtimeDir: xdg("XDG_RUNTIME_DIR") ? join(xdg("XDG_RUNTIME_DIR"), APP_DIR) : stateDir,
      configDir: xdg("XDG_CONFIG_HOME") ? join(xdg("XDG_CONFIG_HOME"), APP_DIR) : support,
    };
  } else {
    const stateDir = join(xdg("XDG_STATE_HOME") ?? join(home, ".local", "state"), APP_DIR);
    def = {
      stateDir,
      dataDir: join(xdg("XDG_DATA_HOME") ?? join(home, ".local", "share"), APP_DIR),
      logDir: stateDir,
      runtimeDir: xdg("XDG_RUNTIME_DIR") ? join(xdg("XDG_RUNTIME_DIR"), APP_DIR) : stateDir,
      configDir: join(xdg("XDG_CONFIG_HOME") ?? join(home, ".config"), APP_DIR),
    };
  }
  def.errorLogFile = join(def.dataDir, ERROR_LOG_NAME);

  const legacy = {
    stateDir: join(home, ".my-lavish-axi"),
    errorLogFile: join(home, "claude-errors", ERROR_LOG_NAME),
  };

  const out = { ...def, legacy, defaults: { ...def }, source: {} };
  for (const k of ["stateDir", "dataDir", "logDir", "runtimeDir", "configDir", "errorLogFile"]) out.source[k] = "default";

  // State: MY_LAVISH_STATE_DIR also moves the runtime file and the log (P6: an isolated server never
  // reads another one's token). A legacy state folder does the same, so an old install stays whole.
  const stateEnv = abs(env.MY_LAVISH_STATE_DIR) ?? (env.MY_LAVISH_STATE_DIR ? p.resolve(env.MY_LAVISH_STATE_DIR) : null);
  if (stateEnv) {
    Object.assign(out, { stateDir: stateEnv, runtimeDir: stateEnv, logDir: stateEnv });
    Object.assign(out.source, { stateDir: "env", runtimeDir: "env", logDir: "env" });
  } else if (exists(legacy.stateDir) && !exists(def.stateDir)) {
    Object.assign(out, { stateDir: legacy.stateDir, runtimeDir: legacy.stateDir, logDir: legacy.stateDir });
    Object.assign(out.source, { stateDir: "legacy", runtimeDir: "legacy", logDir: "legacy" });
  }

  const dataEnv = env.MY_LAVISH_DATA_DIR ? p.resolve(env.MY_LAVISH_DATA_DIR) : null;
  if (dataEnv) {
    out.dataDir = dataEnv;
    out.source.dataDir = "env";
    out.errorLogFile = join(dataEnv, ERROR_LOG_NAME);
    out.source.errorLogFile = "env";
  }
  if (env.MY_LAVISH_ERROR_LOG) {
    out.errorLogFile = p.resolve(env.MY_LAVISH_ERROR_LOG);
    out.source.errorLogFile = "env";
  } else if (!dataEnv && exists(legacy.errorLogFile) && !exists(def.errorLogFile)) {
    out.errorLogFile = legacy.errorLogFile;
    out.source.errorLogFile = "legacy";
  }
  out.runtimeFile = join(out.runtimeDir, RUNTIME_FILE);
  out.logFile = join(out.logDir, LOG_FILE);
  out.usesLegacy = Object.values(out.source).includes("legacy");
  return out;
}

/** The home folder of the env passed in (as os.homedir() reads it), so an injected env is authoritative. */
export function homeOf(env = process.env, platform = process.platform) {
  const v = platform === "win32" ? env.USERPROFILE : env.HOME;
  return typeof v === "string" && v !== "" ? v : os.homedir();
}

export const MAX_PLAN_PATHS = 32;
const MAX_PLAN_PATH_LENGTH = 4096;

/** A clean plan-path list: trimmed non-empty strings without NULs, deduped, at most 32; null when not an array. */
export function cleanPlanPaths(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const v of list) {
    if (typeof v !== "string") continue;
    const s = v.trim();
    if (!s || s.length > MAX_PLAN_PATH_LENGTH || s.includes("\0") || out.includes(s)) continue;
    out.push(s);
    if (out.length >= MAX_PLAN_PATHS) break;
  }
  return out;
}

/**
 * The optional `config.json` in the config dir: {} when missing or not a JSON object. `planPaths` is always
 * either a clean string array or absent.
 */
export function readConfig(paths, { readFile = fs.readFileSync } = {}) {
  let data;
  try {
    data = JSON.parse(readFile(path.join(paths.configDir, "config.json"), "utf8"));
  } catch {
    return {};
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const planPaths = cleanPlanPaths(data.planPaths);
  const out = { ...data };
  delete out.planPaths;
  if (planPaths) out.planPaths = planPaths;
  return out;
}

/** Merges `patch` into config.json (other keys kept) with an atomic write (temp file + rename). Returns the result. */
export async function writeConfig(paths, patch) {
  const file = path.join(paths.configDir, "config.json");
  await fs.promises.mkdir(paths.configDir, { recursive: true });
  let current = {};
  try {
    const data = JSON.parse(await fs.promises.readFile(file, "utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) current = data;
  } catch {}
  const next = { ...current, ...patch };
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  try {
    await fs.promises.rename(tmp, file);
  } catch (e) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  return next;
}

/** The distro in a \\wsl$\<distro>\... or \\wsl.localhost\<distro>\... path, or null. */
export function wslUncDistro(p) {
  const m = /^[\\/]{2}(?:wsl\$|wsl\.localhost)[\\/]([^\\/]+)/i.exec(String(p ?? ""));
  return m ? m[1] : null;
}

/** The Linux user in a \\wsl...\<distro>\home\<user>\... path, or null. */
function wslUncUser(p) {
  const m = /^[\\/]{2}(?:wsl\$|wsl\.localhost)[\\/][^\\/]+[\\/]home[\\/]([^\\/]+)/i.exec(String(p ?? ""));
  return m ? m[1] : null;
}

export const wslDownloadsPath = (distro, user) => `\\\\wsl.localhost\\${distro}\\home\\${user}\\Downloads`;

/** XDG_DOWNLOAD_DIR from ~/.config/user-dirs.dirs with $HOME expanded, or null. */
export function xdgDownloadDir(home, { readFile = fs.readFileSync, env = process.env } = {}) {
  const base = env.XDG_CONFIG_HOME && path.posix.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.posix.join(home, ".config");
  let text;
  try {
    text = readFile(path.posix.join(base, "user-dirs.dirs"), "utf8");
  } catch {
    return null;
  }
  const m = /^\s*XDG_DOWNLOAD_DIR\s*=\s*"?([^"\n]*)"?\s*$/m.exec(text);
  if (!m) return null;
  const v = m[1].replace(/^\$HOME(?=\/|$)/, home).replace(/^\$\{HOME\}(?=\/|$)/, home);
  return path.posix.isAbsolute(v) && v !== home ? v : null;
}

const WSL_TTL_MS = 5 * 60 * 1000;
const WSL_MISS_TTL_MS = 30 * 1000; // a miss (often a cold WSL start timing out) is retried sooner
let wslCache = null; // { at, value: { distro, user } | null }

function run(file, args, { execFileFn = execFile, timeout = 8000, encoding = "buffer" } = {}) {
  return new Promise((resolve) => {
    try {
      execFileFn(file, args, { timeout, windowsHide: true, encoding }, (err, stdout) => resolve(err ? null : stdout));
    } catch {
      resolve(null);
    }
  });
}

/** `wsl.exe -l -q` output (UTF-16LE, sometimes UTF-8) -> distro names. */
export function parseWslList(out) {
  if (out == null) return [];
  const buf = Buffer.isBuffer(out) ? out : Buffer.from(String(out));
  const looksUtf16 = buf.length > 1 && buf.subarray(0, Math.min(buf.length, 64)).includes(0);
  const text = (looksUtf16 ? buf.toString("utf16le") : buf.toString("utf8")).replace(/\0/g, "").replace(/^\uFEFF/, "");
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/**
 * On Windows: the preferred WSL distro (Ubuntu* first, else the first listed) and its user, or null when WSL is
 * not there. Cached for five minutes; never throws.
 */
export async function detectWsl({ platform = process.platform, execFileFn = execFile, now = Date.now(), refresh = false } = {}) {
  if (platform !== "win32") return null;
  if (!refresh && wslCache && now - wslCache.at < (wslCache.value ? WSL_TTL_MS : WSL_MISS_TTL_MS)) return wslCache.value;
  let value = null;
  try {
    const distros = parseWslList(await run("wsl.exe", ["-l", "-q"], { execFileFn }));
    const distro = distros.find((d) => /^ubuntu/i.test(d)) ?? distros[0];
    if (distro && !/[\\/]/.test(distro)) {
      const who = await run("wsl.exe", ["-d", distro, "-e", "whoami"], { execFileFn });
      const user = who == null ? "" : parseWslList(who)[0] ?? "";
      if (/^[a-z_][a-z0-9_.-]*\$?$/i.test(user)) value = { distro, user };
    }
  } catch {
    value = null;
  }
  wslCache = { at: now, value };
  return value;
}

/** Clears the WSL cache (tests). */
export function resetWslCache() {
  wslCache = null;
}

/** linuxDefaultPath on Windows: \\wsl.localhost\<distro>\home\<user>\Downloads, or null without WSL. */
export async function linuxDefaultPath(opts = {}) {
  const w = await detectWsl(opts);
  return w ? wslDownloadsPath(w.distro, w.user) : null;
}

/** The default plan folder: the Downloads folder for this platform (see resolvePlanPaths). */
export function defaultPlanPath({ env = process.env, platform = process.platform, wsl = false, projectRoot = null, home = homeOf(env, platform), wslInfo = null, readFile = fs.readFileSync } = {}) {
  if (platform === "win32") {
    const distro = wslUncDistro(projectRoot);
    if (distro) {
      const user = wslUncUser(projectRoot) ?? (wslInfo && wslInfo.distro.toLowerCase() === distro.toLowerCase() ? wslInfo.user : null);
      if (user) return wslDownloadsPath(distro, user);
    }
    return path.win32.join(env.USERPROFILE || home, "Downloads");
  }
  if (platform === "linux" && !wsl) return xdgDownloadDir(home, { readFile, env }) ?? path.posix.join(home, "Downloads");
  return path.posix.join(home, "Downloads");
}

/** One plan-path entry -> an absolute path: ~ is the home folder, a relative entry is under the project root. */
export function expandPlanPath(raw, { platform = process.platform, home, projectRoot = null } = {}) {
  const p = platform === "win32" ? path.win32 : path.posix;
  if (raw === "~") return home;
  if (/^~[\\/]/.test(raw)) return p.join(home, raw.slice(2));
  if (p.isAbsolute(raw)) return p.normalize(raw);
  return p.resolve(projectRoot ?? home, raw);
}

/**
 * The plan folders, in order (P-plans): MY_LAVISH_PLAN_PATHS (a JSON array) > config.json planPaths > the
 * default [Downloads]. Returns { paths: [{ raw, resolved }], defaultPath, source: "env" | "config" | "default" }.
 */
export function resolvePlanPaths({ config = {}, env = process.env, platform = process.platform, wsl = false, projectRoot = null, home = homeOf(env, platform), wslInfo = null, readFile = fs.readFileSync } = {}) {
  const defaultPath = defaultPlanPath({ env, platform, wsl, projectRoot, home, wslInfo, readFile });
  let list = null;
  let source = "default";
  if (typeof env.MY_LAVISH_PLAN_PATHS === "string" && env.MY_LAVISH_PLAN_PATHS.trim()) {
    try {
      const parsed = cleanPlanPaths(JSON.parse(env.MY_LAVISH_PLAN_PATHS));
      if (parsed?.length) {
        list = parsed;
        source = "env";
      }
    } catch {}
  }
  if (!list) {
    const fromConfig = cleanPlanPaths(config?.planPaths);
    if (fromConfig?.length) {
      list = fromConfig;
      source = "config";
    }
  }
  if (!list) list = [defaultPath];
  const paths = list.map((raw) => ({ raw, resolved: expandPlanPath(raw, { platform, home, projectRoot }) }));
  return { paths, defaultPath, source };
}

/** `see paths` rows: every path with the rule that chose it. */
export function pathRows(paths) {
  const rows = [
    ["state", paths.stateDir, paths.source.stateDir],
    ["data", paths.dataDir, paths.source.dataDir],
    ["error_log", paths.errorLogFile, paths.source.errorLogFile],
    ["logs", paths.logFile, paths.source.logDir],
    ["runtime", paths.runtimeFile, paths.source.runtimeDir],
    ["config", paths.configDir, paths.source.configDir],
  ];
  return rows.map(([name, p, source]) => ({ name, path: p, source }));
}
