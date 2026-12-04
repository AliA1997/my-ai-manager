import { escapeHtml } from "./markdown.js";
import { readAsset, routeChunks } from "./assets.js";

/** The pages that are React routes (src/routes). The server answers each with the same small shell. */
export const APP_ROUTES = ["/", "/claude", "/errors", "/notifications", "/session/$key", "/help"];

/** The bundle is built by `npm run build:app` (scripts/build-app.js); until then a checkout has no React pages. */
export function appBuilt() {
  try {
    readAsset("app/main.js");
    return true;
  } catch {
    return false;
  }
}

/**
 * The HTML every React route is served with: an empty #root, the Tailwind stylesheet and the module bundle.
 * The page content is rendered by React in the browser, from the loaders in src/routes.
 * `route` (one of APP_ROUTES) adds modulepreload links, so its chunks load in parallel with main.js.
 * @param {{ baseUrl?: string, title?: string, errorLogFile?: string, route?: string, chunks?: string[] }} [options]
 */
export function createAppHtml({ baseUrl, title = "My AI Manager", errorLogFile, route, chunks = route ? routeChunks(route) : [] } = {}) {
  const preloads = chunks.map((f) => `<link rel="modulepreload" href="/${escapeHtml(f)}">\n`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/icon.png">
<script src="/theme.js"></script>
<link rel="stylesheet" href="/app/app.css">
${preloads}<script type="module" src="/app/main.js"></script>
</head>
<body data-base-url="${escapeHtml(baseUrl ?? "")}" data-error-log="${escapeHtml(errorLogFile ?? "")}">
<div id="root"></div>
<noscript><p>My AI Manager needs JavaScript for this page.</p></noscript>
</body>
</html>
`;
}

export const APP_BUILD_HINT = "The My AI Manager pages are not built yet. Run `npm run build:app` in this project's folder, then reload.";

/**
 * The brand tokens of src/styles.css, copied inline: pages served before sign-in or before the bundle is
 * built cannot load /app/app.css. Keep these values in step with styles.css.
 */
const STATUS_STYLE = `:root{color-scheme:light dark;--page:#faf7fb;--surface:#fff;--fg:#1e1626;--muted:#5e5468;--line:#e4dceb;--accent:#9b2c7a;--accent-fg:#fff;--link:#8a1f6b;--code-bg:#f3eef6;--grad-a:#4a1a7a;--grad-b:#b0174f;--grad-c:#b5500a}
@media(prefers-color-scheme:dark){:root{--page:#120d17;--surface:#1b1422;--fg:#f1eaf5;--muted:#b0a4ba;--line:#382c42;--accent:#f07ac8;--accent-fg:#1a0f1a;--link:#f59ad4;--code-bg:#221a29;--grad-a:#3b1366;--grad-b:#8e1240;--grad-c:#96420a}}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--fg);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{display:flex;align-items:center;min-height:64px;padding:10px 24px;color:#fff;font-weight:700;font-size:20px;background:linear-gradient(100deg,var(--grad-a),var(--grad-b) 55%,var(--grad-c));box-shadow:0 2px 10px rgba(30,22,38,.18)}
main{max-width:640px;margin:32px auto;padding:0 16px}
.card{padding:20px 22px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
h1{margin:0 0 12px;font-size:22px;line-height:1.3}p{margin:0 0 12px}.muted{color:var(--muted);font-size:14px}
ol{margin:0 0 12px;padding-left:22px}li{margin:4px 0}a{color:var(--link)}
code{font-family:ui-monospace,Consolas,monospace;background:var(--code-bg);padding:2px 6px;border-radius:4px}
.cmd{display:block;margin:4px 0 12px;padding:10px 12px;border:1px solid var(--line);user-select:all;-webkit-user-select:all;overflow-wrap:anywhere}
button{font:inherit;font-weight:600;padding:8px 16px;border:0;border-radius:8px;background:var(--accent);color:var(--accent-fg);cursor:pointer}
button:focus-visible,a:focus-visible,.cmd:focus-visible{outline:3px solid var(--accent);outline-offset:2px}`;

/**
 * A small branded page for the states before the React app can run (sign-in, not built). `bodyHtml` is
 * trusted markup written in this repo; the title is escaped.
 * @param {{ title: string, bodyHtml: string }} options
 */
export function statusPageHtml({ title, bodyHtml }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>${STATUS_STYLE}</style>
</head>
<body>
<header><span>My AI Manager</span></header>
<main><div class="card">
${bodyHtml}
</div></main>
</body>
</html>
`;
}

/** The 503 page while the React bundle is missing: the command to copy and a Reload button (no script needed). */
export function appNotBuiltHtml() {
  return statusPageHtml({
    title: "My AI Manager is not built yet",
    bodyHtml: `<h1>The pages are not built yet</h1>
<p>This copy of My AI Manager has no built web pages. In a terminal, in this project's folder, run:</p>
<code class="cmd" tabindex="0" aria-label="Command to copy">npm run build:app</code>
<p class="muted">Click the command to select it, then copy it. When the build finishes, reload this page.</p>
<form method="get"><button type="submit">Reload</button></form>`,
  });
}
