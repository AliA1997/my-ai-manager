#!/usr/bin/env node
// Checks examples/ for external resource loads that the plan-page sandbox CSP (4.3.2) blocks.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(root, "examples");
const EXTS = new Set([".html", ".md", ".mmd", ".svg", ".csv", ".css", ".js"]);
const EXT = String.raw`(?:https?:)?//`;

// Markup attributes that load a resource. <a href> is navigation, not a load, so it is skipped.
const TAG_ATTR = new RegExp(String.raw`<(script|link|img|iframe|frame|source|video|audio|embed|object|track|image|use|input)\b[^>]*?\s(?:src|href|xlink:href|data|poster|srcset)\s*=\s*["']?\s*` + EXT, "i");
const PATTERNS = [
  TAG_ATTR,
  new RegExp(String.raw`url\(\s*["']?\s*` + EXT, "i"),
  new RegExp(String.raw`@import\s+(?:url\()?\s*["']?\s*` + EXT, "i"),
  new RegExp(String.raw`\bfetch\(\s*[\x60"']\s*` + EXT, "i"),
  new RegExp(String.raw`\.open\(\s*["'][A-Z]+["']\s*,\s*[\x60"']\s*` + EXT, "i"),
  new RegExp(String.raw`new\s+(?:WebSocket|EventSource|Worker)\(\s*[\x60"']\s*(?:wss?:|https?:)?//`, "i"),
  new RegExp(String.raw`\bimport\s*(?:\(|[^;]*?\bfrom)\s*[\x60"']\s*` + EXT, "i"),
];

function walk(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXTS.has(extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

const violations = [];
for (const file of walk(dir)) {
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
    if (PATTERNS.some((re) => re.test(line))) {
      violations.push(`${relative(root, file).replaceAll("\\", "/")}:${i + 1}: ${line.trim().slice(0, 160)}`);
    }
  });
}

if (violations.length) {
  console.error(`External resource loads found (blocked by the sandbox CSP since 4.3.2; keep everything inline):`);
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log(`OK: no external resource loads in ${relative(root, dir).replaceAll("\\", "/") || "."}`);
