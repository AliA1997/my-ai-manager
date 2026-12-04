#!/usr/bin/env node
// Builds the React app into public/app/: main.js (+ code-split chunks), app.css (Tailwind) and manifest.json.
// The manifest lists every file here, so the server and build-sea.js know what to serve and embed (PUBLIC_ASSETS),
// and the chunks of each route, so the server can preload them (src/app-shell.js).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "app");
const tailwind = path.join(ROOT, "node_modules", "@tailwindcss", "cli", "dist", "index.mjs");

/** The lazy page component of each route in src/routes (the keys match APP_ROUTES in src/app-shell.js). */
export const ROUTE_PAGES = {
  "/": "src/components/home/HomePage.tsx",
  "/claude": "src/components/logs/LogsPage.tsx",
  "/errors": "src/components/errors/ErrorsPage.tsx",
  "/notifications": "src/components/notifications/NotificationsPage.tsx",
  "/session/$key": "src/components/session/SessionPage.tsx",
  "/help": "src/components/help/HelpPage.tsx",
};

/** The esbuild options of the app bundle. */
export const BUILD_OPTIONS = {
  absWorkingDir: ROOT, // the metafile's paths are relative to this
  metafile: true,
  entryPoints: { main: path.join(ROOT, "src", "main.tsx") },
  outdir: OUT,
  bundle: true,
  splitting: true, // PERF-3: each route is its own chunk
  format: "esm",
  target: "es2022",
  platform: "browser",
  jsx: "automatic",
  minify: true,
  chunkNames: "chunks/[name]-[hash]",
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none",
  logLevel: "warning",
};

/**
 * { route: ["app/chunks/..."] }: the page's chunk and everything it and main.js import statically.
 * A page that is not in the metafile is left out: its route is then served without preloads.
 */
export function routeChunksOf(metafile) {
  const outputs = metafile.outputs;
  const byEntry = (file) => Object.keys(outputs).find((o) => outputs[o].entryPoint === file);
  const main = byEntry("src/main.tsx");
  const routes = {};
  for (const [route, page] of Object.entries(ROUTE_PAGES)) {
    const entry = byEntry(page);
    if (!entry) continue;
    const seen = new Set();
    const visit = (o) => {
      if (!o || seen.has(o)) return;
      seen.add(o);
      for (const i of outputs[o]?.imports ?? []) if (i.kind === "import-statement" && !i.external) visit(i.path);
    };
    visit(entry);
    visit(main);
    seen.delete(main); // the shell already loads it with a script tag
    routes[route] = [...seen].map((o) => o.replace(/^public\//, ""));
  }
  return routes;
}

async function run() {
  fs.rmSync(OUT, { recursive: true, force: true }); // no stale chunks
  fs.mkdirSync(OUT, { recursive: true });

  const { metafile } = await build(BUILD_OPTIONS);

  execFileSync(process.execPath, [tailwind, "-i", path.join(ROOT, "src", "styles.css"), "-o", path.join(OUT, "app.css"), "--minify"], {
    cwd: ROOT,
    stdio: "inherit",
  });

  const files = fs
    .readdirSync(OUT, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name !== "manifest.json")
    .map((d) => path.relative(path.join(ROOT, "public"), path.join(d.parentPath, d.name)).split(path.sep).join("/"))
    .sort();
  const routes = routeChunksOf(metafile);
  for (const route of Object.keys(ROUTE_PAGES)) if (!routes[route]) console.warn(`build-app: no chunk found for ${route}; it is served without preloads`);
  fs.writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify({ files, routes }, null, 2)}\n`);
  console.log(`build-app: ${files.length} files in public/app/`);
}

// Only when run as a script: tests import the functions above without touching public/app/.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await run();
