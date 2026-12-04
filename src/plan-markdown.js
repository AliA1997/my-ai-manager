import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { LANGUAGE_TITLES, tokenize } from "./code-highlight.js";
import { escapeHtml } from "./markdown.js";

const GENERATOR_META = '<meta name="generator" content="see-plan">';

// Fenced code looks like the app's code box (src/components/shared/CodeBox.tsx), light or dark. The title bar is only
// CSS on <pre>, so the selectors and text of notes stay as they were. A mermaid block is left alone: it becomes a
// diagram. The colours are the default tokens of src/styles.css.
function codeStyle() {
  const box = "pre:not(.mermaid,:has(>code.language-mermaid))";
  const names = ["bg", "fg", "line", "bar", "bar-fg", "k", "s", "c", "n", "t"];
  const vars = (values) => values.split(" ").map((v, i) => `--c-${names[i]}:#${v}`).join(";");
  const titles = LANGUAGE_TITLES.map(([name, title]) => `${box}:has(>code.language-${name})::before{content:"${title}"}`).join("\n");
  return `:root{${vars("f3eef6 1e1626 e4dceb e9e1ee 5e5468 7a1fa2 9a3412 4f6f3a 0b6b5d 1d4f9c")}}
@media(prefers-color-scheme:dark){:root{${vars("221a29 f1eaf5 382c42 2c2235 b0a4ba d7a6ff f0a98a 9cbf86 8fe0c8 8fc4ff")}}}
${box}{padding:0 .75rem .75rem;background:var(--c-bg);color:var(--c-fg);border:1px solid var(--c-line);font-size:14px;line-height:1.45}
${box}::before{content:"Code";display:block;position:sticky;left:0;margin:0 0 .75rem;padding:.35rem 0;color:var(--c-bar-fg);font:12px ui-monospace,Consolas,monospace;background:var(--c-bar);border-bottom:1px solid var(--c-line);box-shadow:-.75rem 0 var(--c-bar),.75rem 0 var(--c-bar)}
${titles}
.see-tok{pointer-events:none}.see-k{color:var(--c-k)}.see-s{color:var(--c-s)}.see-c{color:var(--c-c)}.see-n{color:var(--c-n)}.see-t{color:var(--c-t)}`;
}

const TOKEN_CLASS = { keyword: "see-k", string: "see-s", comment: "see-c", number: "see-n", tag: "see-t" };
const FENCE = /(<pre><code class="language-([\w+#-]+)">)([^<]*)(<\/code><\/pre>)/g;
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[n]);

/**
 * Colours the fenced code of rendered Markdown: spans around escaped text, after sanitizing. A block that does not
 * come back as the same text is left as it was. The spans ignore the mouse, so a click still notes the code itself.
 */
function highlightFences(html) {
  return html.replace(FENCE, (all, open, language, body, close) => {
    if (language === "mermaid") return all;
    const tokens = tokenize(unescapeHtml(body), language);
    if (escapeHtml(tokens.map((t) => t.text).join("")) !== body) return all;
    return open + tokens.map((t) => (t.kind === "plain" ? escapeHtml(t.text) : `<span class="see-tok ${TOKEN_CLASS[t.kind]}">${escapeHtml(t.text)}</span>`)).join("") + close;
  });
}

const STYLE = `
body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1b1f24}
h1,h2,h3{line-height:1.25}
table{border-collapse:collapse;width:100%;margin:1rem 0}
th,td{border:1px solid #c8ccd0;padding:.4rem .6rem;text-align:left}
pre{background:#f4f5f6;padding:.75rem;overflow:auto;border-radius:6px}
code{font-family:ui-monospace,Consolas,monospace;font-size:.9em}
li input[type=checkbox]{margin-right:.4rem}
blockquote{border-left:4px solid #c8ccd0;margin-left:0;padding-left:1rem;color:#555}
${codeStyle()}
`.trim();

function validationError(message) {
  const err = new Error(message);
  err.code = "VALIDATION_ERROR";
  return err;
}

export function isMarkdownPath(p) {
  return /\.(md|markdown)$/i.test(p);
}

export function htmlPathFor(mdPath) {
  const { dir, name } = path.parse(mdPath);
  return path.join(dir, `${name}.html`);
}

// Markdown output never needs scripts: Mermaid is added by the server from ```mermaid blocks (withMermaid).
const DROPPED_ELEMENTS = "script|iframe|frame|frameset|object|embed|applet|base|meta|link";
const DROPPED_PAIR = new RegExp(`<(${DROPPED_ELEMENTS})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, "gi");
const DROPPED_TAG = new RegExp(`<\\/?(?:${DROPPED_ELEMENTS})\\b[^>]*>?`, "gi");
const EVENT_ATTR = /(<[a-z][^>]*?)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const URL_ATTR = /(\s(?:href|src|action|formaction|xlink:href|data|poster|background|srcdoc)\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/gi;

/** True for a URL that would run script once decoded (javascript:, vbscript:, data:text/html), allowing for entities and spaces. */
function scriptUrl(raw) {
  const decoded = raw
    .replace(/^["']|["']$/g, "")
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(colon|tab|newline);/gi, (_, n) => ({ colon: ":", tab: "\t", newline: "\n" })[n.toLowerCase()])
    .replace(/[\s\u0000-\u001f]+/g, "")
    .toLowerCase();
  return /^(?:javascript|vbscript):/.test(decoded) || /^data:text\/html/.test(decoded);
}

/**
 * Removes what could run script from rendered Markdown: <script> and other active elements, on* handlers,
 * and javascript: URLs. Markdown outputs are documents; they never need any of these.
 */
export function sanitizePlanHtml(html) {
  let out = String(html);
  let prev;
  do {
    prev = out;
    out = out.replace(DROPPED_PAIR, "").replace(DROPPED_TAG, "").replace(EVENT_ATTR, "$1");
  } while (out !== prev);
  return out.replace(URL_ATTR, (m, attr, value) => (scriptUrl(value) ? `${attr}"#"` : m));
}

export function renderPlanHtml(markdown, { title }) {
  const heading = /^# +(.+)$/m.exec(markdown);
  const docTitle = (heading ? heading[1] : title).trim();
  const body = highlightFences(sanitizePlanHtml(marked.parse(markdown, { gfm: true })));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${GENERATOR_META}
<title>${escapeHtml(docTitle)}</title>
<style>
${STYLE}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

async function statOrNull(p) {
  return fs.promises.stat(p).catch(() => null);
}

async function isGenerated(htmlPath) {
  try {
    return (await fs.promises.readFile(htmlPath, "utf8")).includes(GENERATOR_META);
  } catch {
    return false;
  }
}

export async function ensurePlanHtml(mdPath) {
  const mdStat = await statOrNull(mdPath);
  if (!mdStat?.isFile()) throw validationError(`File not found: ${mdPath}`);
  const htmlPath = htmlPathFor(mdPath);
  const htmlStat = await statOrNull(htmlPath);
  const stale = htmlStat && mdStat.mtimeMs > htmlStat.mtimeMs && (await isGenerated(htmlPath));
  if (htmlStat && !stale) return { htmlPath, wrote: false };
  const markdown = await fs.promises.readFile(mdPath, "utf8");
  await fs.promises.writeFile(htmlPath, renderPlanHtml(markdown, { title: path.parse(mdPath).name }));
  return { htmlPath, wrote: true };
}

export async function generatedSourceFor(htmlPath) {
  if (!(await isGenerated(htmlPath))) return null;
  const { dir, name } = path.parse(htmlPath);
  for (const ext of [".md", ".markdown"]) {
    const candidate = path.join(dir, name + ext);
    if ((await statOrNull(candidate))?.isFile()) return candidate;
  }
  return null;
}
