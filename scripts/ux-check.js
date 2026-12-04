#!/usr/bin/env node
// UX rubric browser checks (docs/conventions/UX-RUBRIC.md): UX-1, 2, 4, 8, 11, 12, 13, 14, 16, 17.
// Runs against the installed Chrome (channel "chrome"), else Playwright's Chromium if it is already installed;
// it never downloads a browser. Also: the sign-in page (401), empty states, and a banned-terms check on copy.
// Usage: npm run build:app && npm run test:ux
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "bin", "see-plan.js");
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "phone", width: 390, height: 844 },
];
const SCHEMES = ["light", "dark"];
const TABS = 30;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function cli(env, args) {
  const out = execFileSync(process.execPath, [CLI, ...args, "--json"], { cwd: ROOT, env, encoding: "utf8", timeout: 60_000 });
  return JSON.parse(out);
}

const failures = [];
const passes = new Map();
/** Records a result. A FAIL is sticky: a later PASS for the same id never turns it back into PASS. */
function check(id, ok, where, detail = "") {
  if (!ok) {
    passes.set(id, false);
    failures.push(`${id} ${where}${detail ? `: ${detail}` : ""}`);
  } else if (!passes.has(id)) {
    passes.set(id, true);
  }
}

/** Old names must not appear in user-facing copy: "my-lavish" never, "see-plan" only where the alias is explained. */
function bannedTerms(text) {
  const hits = [];
  for (const line of text.split("\n")) {
    if (/my-lavish/i.test(line)) hits.push(line.trim().slice(0, 80));
    else if (/see-plan/i.test(line) && !/alias/i.test(line)) hits.push(line.trim().slice(0, 80));
  }
  return hits;
}

async function checkCopy(page, label) {
  const hits = bannedTerms(await page.evaluate(() => document.body.innerText));
  check("UX-terms", hits.length === 0, label, `banned terms in: ${hits.slice(0, 3).join(" | ")}`);
}

async function launchBrowser() {
  try {
    return { browser: await chromium.launch({ channel: "chrome", headless: true }), which: "Chrome" };
  } catch (chromeError) {
    try {
      return { browser: await chromium.launch({ headless: true }), which: "Playwright Chromium" };
    } catch {
      throw chromeError;
    }
  }
}

async function auditPage(page, label, { isSession }) {
  // UX-1: the gradient nav bar with the product name and page links.
  const nav = await page.evaluate(() => {
    const links = document.querySelector('header nav[aria-label="Pages"]');
    const bar = links?.parentElement;
    const bg = bar ? getComputedStyle(bar).backgroundImage : "";
    const brand = bar?.querySelector("a")?.textContent?.trim() ?? "";
    const current = [...(links?.querySelectorAll('[aria-current="page"]') ?? [])];
    const pills = [...(links?.querySelectorAll("a") ?? [])].map((a) => parseFloat(getComputedStyle(a).borderTopLeftRadius));
    return { found: Boolean(links), gradient: bg.includes("linear-gradient"), brand, current: current.length, pills, position: bar ? getComputedStyle(bar.parentElement).position : "" };
  });
  check("UX-1", nav.found && nav.gradient && nav.brand === "My AI Manager", label, JSON.stringify({ found: nav.found, gradient: nav.gradient, brand: nav.brand }));
  check("UX-3", nav.position === "sticky", label, `header position ${nav.position}`);
  if (!isSession) check("UX-2", nav.current === 1, label, `${nav.current} links marked aria-current`);
  // UX-12: nav links are pills.
  check("UX-12", nav.pills.length > 0 && nav.pills.every((r) => r >= 100), label, `nav link radii ${nav.pills.join(",")}`);

  // UX-4: no horizontal page scroll.
  const overflow = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth - window.innerWidth;
    const wide = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest(".overflow-x-auto, .overflow-auto, nav"));
    const el = wide.at(-1);
    return { over, culprit: el ? `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 4).join(".")}` : "" };
  });
  check("UX-4", overflow.over <= 1, label, `page scrolls ${overflow.over}px sideways (${overflow.culprit})`);

  // UX-11: sans UI font; mono log bodies when there are log entries.
  const fonts = await page.evaluate(() => ({
    body: getComputedStyle(document.body).fontFamily,
    log: [...document.querySelectorAll("article .font-mono")].slice(0, 1).map((el) => getComputedStyle(el).fontFamily)[0] ?? null,
  }));
  check("UX-11", /system-ui/.test(fonts.body), label, `body font ${fonts.body}`);
  if (fonts.log) check("UX-11", /monospace|Consolas/.test(fonts.log), label, `log font ${fonts.log}`);

  // UX-17: exactly one h1.
  const h1 = await page.locator("h1").count();
  check("UX-17", h1 === 1, label, `${h1} h1 elements`);

  // UX-13, UX-16 and the rest of axe: no serious or critical issue. The artifact iframe is the agent's page, not ours.
  const axe = await new AxeBuilder({ page }).exclude("iframe").analyze();
  const bad = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  for (const v of bad) {
    const id = v.id === "color-contrast" ? "UX-13" : v.id === "label" || v.id === "select-name" ? "UX-16" : "UX-axe";
    check(id, false, label, `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target?.join(" ")}`);
  }
  if (!bad.some((v) => v.id === "color-contrast")) check("UX-13", true, label);
  if (!bad.some((v) => v.id === "label" || v.id === "select-name")) check("UX-16", true, label);

  // UX-14: Tab moves through distinct elements, each with a visible focus indicator.
  // An open modal <dialog> traps focus on purpose (A11Y-4): then Tab must stay inside it.
  const modal = await page.evaluate(() => Boolean(document.querySelector("dialog[open]:modal")));
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  const seen = new Set();
  for (let i = 0; i < TABS; i++) {
    await page.keyboard.press("Tab");
    const f = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el.tagName === "IFRAME") return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none");
      return { inDialog: Boolean(el.closest("dialog[open]")), key: `${el.tagName}#${el.id}.${el.className}:${el.textContent?.trim().slice(0, 30)}:${[...el.parentNode.children].indexOf(el)}`, ring, name: el.textContent?.trim().slice(0, 40) || el.getAttribute("aria-label") || el.tagName };
    });
    if (!f) continue;
    if (!f.ring) check("UX-14", false, label, `no focus ring on "${f.name}"`);
    if (modal && !f.inDialog) check("UX-14", false, label, `focus left the open dialog for "${f.name}"`);
    seen.add(f.key);
  }
  if (modal) {
    check("UX-14", seen.size >= 1, label, "Tab reached nothing in the open dialog");
  } else {
    check("UX-14", seen.size >= 5, label, `Tab reached only ${seen.size} elements`);
  }
}

/** A Claude folder of our own with one short transcript: the log page still has entries to check (UX-11, UX-13), and the real logs are never read. */
function seedClaudeDir(dir) {
  const project = path.join(dir, "projects", "ux-check");
  fs.mkdirSync(project, { recursive: true });
  const line = (n, role, content) =>
    JSON.stringify({ type: role, uuid: `00000000-0000-4000-8000-00000000000${n}`, timestamp: `2026-01-01T10:00:0${n}.000Z`, cwd: path.join(dir, "demo"), message: { role, content } });
  const lines = [
    line(1, "user", "Check the example plan."),
    line(2, "assistant", [{ type: "text", text: "Reading the plan now." }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "examples/plan.html" } }]),
    line(3, "user", [{ type: "tool_result", tool_use_id: "t1", content: "The plan's text." }]),
    line(4, "user", [{ type: "tool_result", tool_use_id: "t2", content: "File not found.", is_error: true }]),
  ];
  fs.writeFileSync(path.join(project, "00000000-0000-4000-8000-000000000000.jsonl"), `${lines.join("\n")}\n`);
}

async function main() {
  const port = await freePort();
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "mla-ux-"));
  const claudeDir = path.join(stateDir, "claude");
  seedClaudeDir(claudeDir);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: claudeDir,MY_LAVISH_PORT: String(port), MY_LAVISH_STATE_DIR: stateDir, MY_LAVISH_DATA_DIR: path.join(stateDir, "data"), MY_LAVISH_NO_OPEN: "1" };
  delete env.PINECONE_API_KEY; // never write test data to a real Pinecone index
  delete env.USE_PINECONE;
  let browser;
  try {
    // UX rubric Q15: seed one session from the example plan.
    const opened = cli(env, ["open", "examples/plan.html", "--no-open"]);
    const sessionPath = new URL(opened.session.url).pathname;
    const pages = [
      { path: "/", isSession: false },
      { path: "/claude", isSession: false },
      { path: "/errors", isSession: false },
      { path: "/notifications", isSession: false },
      { path: "/help", isSession: false },
      { path: sessionPath, isSession: true },
    ];

    try {
      const launched = await launchBrowser();
      browser = launched.browser;
      console.log(`Browser: ${launched.which}`);
    } catch (e) {
      console.error(`FAIL: could not start Chrome (channel "chrome") or Playwright's Chromium (npx playwright install chromium). No checks ran.\n${e.message.split("\n")[0]}`);
      process.exitCode = 1;
      return;
    }

    // The sign-in page: a browser without the cookie gets 401 and a page that says how to sign in.
    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    for (const p of ["/", "/errors"]) {
      const res = await anonPage.goto(`http://127.0.0.1:${port}${p}`, { waitUntil: "domcontentloaded" });
      check("UX-auth", res?.status() === 401, `sign-in ${p}`, `HTTP ${res?.status()}`);
      const text = await anonPage.evaluate(() => document.body.innerText);
      check("UX-auth", /see url/.test(text), `sign-in ${p}`, "the 401 page does not say to run `see url`");
      await checkCopy(anonPage, `sign-in ${p}`);
      const axe = await new AxeBuilder({ page: anonPage }).analyze();
      const bad = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      check("UX-auth", bad.length === 0, `sign-in ${p}`, bad.map((v) => v.id).join(","));
    }
    await anon.close();

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(cli(env, ["url", "dashboard"]).url, { waitUntil: "networkidle" });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const scheme of SCHEMES) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const p of pages) {
          const label = `${p.isSession ? "/session" : p.path} @${vp.width} ${scheme}`;
          await page.goto(`http://127.0.0.1:${port}${p.path}`, { waitUntil: "networkidle" });
          await page.waitForSelector('header nav[aria-label="Pages"]', { timeout: 15_000 }).catch(() => {});
          // UX-8: dark mode swaps the page background.
          const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
          const dark = bg === "rgb(18, 13, 23)";
          check("UX-8", scheme === "dark" ? dark : !dark, label, `body background ${bg}`);
          await auditPage(page, label, p);
          await checkCopy(page, label);
          // Empty states: the data folder is new, so errors and notifications must explain themselves, not render blank.
          if (p.path === "/errors" || p.path === "/notifications") {
            const words = await page.evaluate(() => (document.querySelector("main")?.innerText ?? "").trim().split(/\s+/).length);
            check("UX-empty", words >= 5, label, `main shows only ${words} word(s) with no data`);
          }
        }
      }
    }
  } finally {
    await browser?.close();
    try {
      cli(env, ["stop"]);
    } catch {
      /* already stopped */
    }
    fs.rmSync(stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // the stopping server may still watch it
  }

  if (process.exitCode) return;
  for (const [id, ok] of [...passes].sort()) console.log(`${ok ? "PASS" : "FAIL"} ${id}`);
  if (failures.length) {
    console.log(`\n${failures.length} problem(s):`);
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log("\nAll UX browser checks passed.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
