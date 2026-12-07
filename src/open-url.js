import { spawn } from "node:child_process";
import path from "node:path";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

function systemExe(env, name) {
  return path.win32.join(env.SystemRoot ?? env.windir ?? "C:\\Windows", "System32", name);
}

/**
 * The browser launchers to try, in order, for a platform: [command, args, options]. Every launcher opens the
 * default web browser, never a file manager (no explorer.exe). The URL is one argv item for all but cmd.exe,
 * whose verbatim command line quotes it; cmd.exe is skipped for a URL with % (variable expansion) or ".
 */
export function openCandidates(href, platform = process.platform, { wsl = false, env = process.env } = {}) {
  if (platform === "win32") {
    const list = [];
    if (!/["%]/.test(href)) {
      list.push([systemExe(env, "cmd.exe"), ["/d", "/s", "/c", `start "" "${href}"`], { windowsVerbatimArguments: true, waitExit: true }]);
    }
    list.push([systemExe(env, "rundll32.exe"), ["url.dll,FileProtocolHandler", href], {}]);
    return list;
  }
  if (platform === "darwin") return [["/usr/bin/open", [href], {}]];
  const list = [];
  if (wsl) list.push(["wslview", [href], {}]);
  for (const b of String(env.BROWSER ?? "").split(":").map((s) => s.trim()).filter(Boolean)) {
    // Convention: %s in an entry is replaced by the URL; otherwise the URL is appended.
    const parts = b.split(/\s+/);
    const args = parts.slice(1);
    if (args.some((a) => a.includes("%s"))) list.push([parts[0], args.map((a) => a.replaceAll("%s", href)), {}]);
    else list.push([parts[0], [...args, href], {}]);
  }
  for (const cmd of ["sensible-browser", "x-www-browser", "xdg-open"]) list.push([cmd, [href], {}]);
  return list;
}

/** The first browser launcher for a platform (kept for callers that want one command). */
export function openCommand(href, platform = process.platform, opts = {}) {
  const [command, args] = openCandidates(href, platform, opts)[0];
  return [command, args];
}

function trySpawn(spawnFn, command, args, { waitExit = false, windowsVerbatimArguments = false } = {}) {
  const name = path.basename(command.replaceAll("\\", "/"));
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnFn(command, args, { detached: !waitExit, stdio: "ignore", shell: false, windowsHide: true, ...(windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) });
    } catch (e) {
      resolve({ opened: false, reason: `${name}: ${e.message}` });
      return;
    }
    if (typeof child?.once !== "function") {
      child?.unref?.();
      resolve({ opened: true });
      return;
    }
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    child.once("error", (e) => finish({ opened: false, reason: e.code === "ENOENT" ? `${name} is not installed` : `${name}: ${e.message}` }));
    if (waitExit) {
      child.once("exit", (code) => finish(code === 0 ? { opened: true } : { opened: false, reason: `${name} exited with code ${code}` }));
    } else {
      child.once("spawn", () => {
        child.unref?.();
        finish({ opened: true });
      });
    }
  });
}

/**
 * Opens a local see page in the default web browser (H4). Never throws: resolves to { opened: true } or
 * { opened: false, reason }. Refuses anything but http://127.0.0.1 or http://localhost.
 */
export async function openUrl(url, { platform = process.platform, spawnFn = spawn, wsl = false, env = process.env } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return { opened: false, reason: `not a URL: ${url}` };
  }
  if (u.protocol !== "http:" || !LOCAL_HOSTS.has(u.hostname)) {
    return { opened: false, reason: `refusing to open a non-local URL: ${url}` };
  }
  const reasons = [];
  for (const [command, args, opts] of openCandidates(u.href, platform, { wsl, env })) {
    const r = await trySpawn(spawnFn, command, args, opts);
    if (r.opened) return r;
    reasons.push(r.reason);
  }
  return { opened: false, reason: reasons.join("; ") };
}
