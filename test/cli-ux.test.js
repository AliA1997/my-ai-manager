import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closest, editDistance, run, shellQuote } from "../src/cli.js";
import { pineconeNamespace } from "../src/error-store.js";
import { HOME_USAGE } from "../src/guidance.js";
import { toToon } from "../src/toon.js";
import { VERSION } from "../src/version.js";

function fakeIo(env = {}) {
  const out = [];
  const err = [];
  return {
    io: { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) }, env: { MY_LAVISH_NO_OPEN: "1", MY_LAVISH_SERVER_WINDOW: "hidden", ...env } },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}

test("--help is readable grouped text for people; --json keeps the agent list", async () => {
  const h = fakeIo();
  assert.equal(await run(["--help"], h.io), 0);
  for (const group of ["Core loop", "Multi-file", "Features", "Errors", "Diagnostics", "Server", "Environment"]) assert.match(h.stdout(), new RegExp(`^${group}$`, "m"), group);
  assert.match(h.stdout(), /see url/);
  assert.match(h.stdout(), /MY_LAVISH_LAUNCHER/);
  assert.match(h.stdout(), /MY_LAVISH_TERMINAL/);
  assert.doesNotMatch(h.stdout(), /\\n/, "no escaped newlines");
  const j = fakeIo();
  assert.equal(await run(["-h", "--json"], j.io), 0);
  assert.equal(JSON.parse(j.stdout()).usage, HOME_USAGE);
  assert.ok(HOME_USAGE.includes("see url"));
});

test("see <cmd> --help prints that command's usage", async () => {
  const h = fakeIo();
  assert.equal(await run(["poll", "--help"], h.io), 0);
  assert.match(h.stdout(), /^Usage: see poll <file>/);
  const j = fakeIo();
  assert.equal(await run(["remove", "--help", "--json"], j.io), 0);
  assert.equal(JSON.parse(j.stdout()).usage, "see remove <primary> <output-id>");
});

test("-v and -V print the version", async () => {
  for (const flag of ["-v", "-V", "--version"]) {
    const a = fakeIo();
    assert.equal(await run([flag], a.io), 0);
    assert.equal(a.stdout().trim(), VERSION);
  }
});

test("typos get Did you mean for commands and flags", async () => {
  assert.equal(editDistance("pol", "poll"), 1);
  assert.equal(closest("stauts", ["status", "stage"]), "status");
  assert.equal(closest("zzzzzz", ["status"]), undefined);
  const c = fakeIo();
  assert.equal(await run(["stauts", "--json"], c.io), 1);
  assert.match(JSON.parse(c.stdout()).next_step, /Did you mean `see status`\?/);
  const f = fakeIo();
  assert.equal(await run(["poll", "x.html", "--agnet", "--json"], f.io), 1);
  assert.match(JSON.parse(f.stdout()).next_step, /Did you mean --agent\?/);
});

test("a non-path first argument shows the usage line, not File not found", async () => {
  const state = await fs.promises.mkdtemp(path.join(os.tmpdir(), "mla-cliux-"));
  try {
    const a = fakeIo({ MY_LAVISH_STATE_DIR: state });
    assert.equal(await run(["stage", "verification", "plan.html", "--json"], a.io), 1);
    const out = JSON.parse(a.stdout());
    assert.doesNotMatch(out.error.message, /File not found/);
    assert.match(out.next_step, /Usage: see stage <file>/);
    const b = fakeIo({ MY_LAVISH_STATE_DIR: state });
    assert.equal(await run(["status", "--json"], b.io), 1);
    assert.match(JSON.parse(b.stdout()).next_step, /Usage: see status <file>/);
  } finally {
    await fs.promises.rm(state, { recursive: true, force: true });
  }
});

test("a missing requirements file is named plainly, without ENOENT", async () => {
  const a = fakeIo({ MY_LAVISH_PORT: "1" });
  // --requirements is read before the server is needed only after ensureServer; call the reader path through feature start.
  const missing = path.join(os.tmpdir(), "mla-no-such-reqs.md");
  const code = await run(["feature", "start", "x", "--requirements", missing, "--json"], a.io).catch(() => 1);
  assert.equal(code, 1);
  const out = JSON.parse(a.stdout());
  assert.doesNotMatch(out.error.message, /ENOENT/);
});

test("next_step commands keep Windows paths readable", () => {
  assert.equal(shellQuote("C:\\Users\\me\\my plan.html"), '"C:\\Users\\me\\my plan.html"');
  const text = toToon({ next_step: 'Run `see poll "C:\\x y\\p.html"` now.' });
  assert.equal(text, 'next_step: Run `see poll "C:\\x y\\p.html"` now.');
});

test("a custom data folder gets its own Pinecone namespace unless one is set", () => {
  assert.deepEqual(pineconeNamespace({}), { namespace: "errors", shared: true });
  assert.deepEqual(pineconeNamespace({ PINECONE_NAMESPACE: "team" }), { namespace: "team", shared: true });
  const own = pineconeNamespace({ MY_LAVISH_DATA_DIR: path.join(os.tmpdir(), "x") });
  assert.match(own.namespace, /^errors-[0-9a-f]{8}$/);
  assert.equal(own.shared, false);
});
