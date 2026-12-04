import fs from "node:fs";
import path from "node:path";
import * as nodeSea from "node:sea";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import zlib from "node:zlib";

const BASE_ASSETS = ["sdk.js", "theme.js", "output-render.js", "vendor/mermaid.min.js", "favicon.ico", "icon.png"];

/** Written by scripts/build-app.js: every file of the React bundle (public/app/). */
const APP_MANIFEST = "app/manifest.json";

/** The files of the built React app, or none when it has not been built. Read from disk, or from the SEA blob. */
function appAssetNames({ files } = {}) {
  return Array.isArray(files) ? [APP_MANIFEST, ...files.filter((f) => typeof f === "string" && f.startsWith("app/") && !f.includes("..") && /^[A-Za-z0-9._/-]+$/.test(f))] : [];
}

function readManifest() {
  try {
    const raw = isSea() ? Buffer.from(nodeSea.getAsset(APP_MANIFEST)) : fs.readFileSync(path.join(publicDir(), APP_MANIFEST));
    return JSON.parse(raw.toString("utf8")) ?? {};
  } catch {
    return {};
  }
}

const manifest = readManifest();

/** The browser files the server serves. In a single-executable build they are SEA assets with these names. */
export const PUBLIC_ASSETS = [...BASE_ASSETS, ...appAssetNames(manifest)];

/** The chunks a route loads (the manifest's `routes`), only names that are served. None when the data is missing. */
export function routeChunks(route, { routes } = manifest) {
  const list = routes && typeof routes === "object" && Object.hasOwn(routes, route) ? routes[route] : null;
  return Array.isArray(list) ? list.filter((f) => typeof f === "string" && f.endsWith(".js") && PUBLIC_ASSETS.includes(f)) : [];
}

export const CONTENT_TYPES = { ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".ico": "image/x-icon", ".png": "image/png" };

/** True inside a Node single executable application. */
export function isSea(sea = nodeSea) {
  try {
    return Boolean(sea?.isSea?.());
  } catch {
    return false;
  }
}

// Resolved only when needed: inside a SEA there is no module file to resolve against.
function publicDir() {
  return fileURLToPath(new URL("../public/", import.meta.url));
}

const cache = new Map();

/** Reads public/<name> from disk, or from the SEA blob when packaged. Refuses names outside PUBLIC_ASSETS. */
export function readAsset(name, { sea = nodeSea } = {}) {
  if (!PUBLIC_ASSETS.includes(name)) throw new Error(`Not a public asset: ${name}`);
  if (isSea(sea)) {
    if (!cache.has(name)) cache.set(name, Buffer.from(sea.getAsset(name)));
    return cache.get(name);
  }
  return fs.readFileSync(path.join(publicDir(), name)); // from disk: edits show up without a restart
}

const gzip = promisify(zlib.gzip);
const gzipCache = new Map(); // name -> { stamp, body: Promise<Buffer | null> }

/** The asset gzipped (once per name and mtime), or null when gzip would not make it smaller. */
export async function gzipAsset(name, { sea = nodeSea } = {}) {
  if (!PUBLIC_ASSETS.includes(name)) throw new Error(`Not a public asset: ${name}`);
  // Stamped before the read: a file that changes in between is compressed again next time, never kept stale.
  const st = isSea(sea) ? null : await fs.promises.stat(path.join(publicDir(), name));
  const stamp = st ? `${st.mtimeMs}:${st.size}` : "sea";
  const hit = gzipCache.get(name);
  if (hit?.stamp === stamp) return hit.body;
  const raw = readAsset(name, { sea });
  const entry = { stamp, body: gzip(raw).then((gz) => (gz.length < raw.length ? gz : null)) };
  gzipCache.set(name, entry);
  entry.body.catch(() => {
    if (gzipCache.get(name) === entry) gzipCache.delete(name);
  });
  return entry.body;
}

/** How the CLI starts its background server: `<node> bin/see-plan.js server`, or `<exe> server` in a SEA. */
export function serverSpawnArgs({ sea = isSea(), binPath } = {}) {
  if (sea) return ["server"];
  return [binPath ?? fileURLToPath(new URL("../bin/see-plan.js", import.meta.url)), "server"];
}
