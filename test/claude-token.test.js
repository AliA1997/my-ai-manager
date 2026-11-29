import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeEnv, clearClaudeToken, readClaudeToken, saveClaudeToken, validateClaudeToken } from "../src/claude-token.js";
import { launchClaude } from "../src/claude-launcher.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ctok-"));

test("save, read, clear; env wins over the file", async () => {
  const dir = tmp();
  assert.deepEqual(await readClaudeToken(dir, {}), { token: null, source: null });
  await saveClaudeToken(dir, "  sk-ant-oat01-abc\n");
  assert.deepEqual(await readClaudeToken(dir, {}), { token: "sk-ant-oat01-abc", source: "file" });
  assert.deepEqual(await readClaudeToken(dir, { CLAUDE_CODE_OAUTH_TOKEN: "envtok" }), { token: "envtok", source: "env" });
  assert.deepEqual(await claudeEnv(dir, {}), { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-abc" });
  await clearClaudeToken(dir);
  assert.deepEqual(await claudeEnv(dir, {}), {});
});

test("rejects empty or multi-word tokens", () => {
  assert.throws(() => validateClaudeToken(""), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateClaudeToken("a b"), { code: "VALIDATION_ERROR" });
});

test("the token reaches the Claude window's environment, never its arguments", async () => {
  let seen;
  const spawnFn = (command, args, opts) => { seen = { command, args, opts }; return { on() {}, unref() {} }; };
  await launchClaude(
    { file: "plan.md", cwd: ".", sessionId: "11111111-1111-4111-8111-111111111111", prompt: "hi", environment: { gui: true }, extraEnv: { CLAUDE_CODE_OAUTH_TOKEN: "secret-tok" } },
    { spawnFn, platform: "win32", findClaude: async () => "C:\claude.exe" },
  );
  assert.equal(seen.opts.env.CLAUDE_CODE_OAUTH_TOKEN, "secret-tok");
  assert.ok(!JSON.stringify(seen.args).includes("secret-tok"));
});

test("copy mode never puts the token in the command", async () => {
  const out = await launchClaude(
    { file: "plan.md", cwd: ".", sessionId: "11111111-1111-4111-8111-111111111111", prompt: "hi", config: { launcher: "copy" }, extraEnv: { CLAUDE_CODE_OAUTH_TOKEN: "secret-tok" } },
    { platform: "win32", findClaude: async () => "C:\claude.exe" },
  );
  assert.equal(out.mode, "copy");
  assert.ok(!out.command.includes("secret-tok"));
  assert.ok(out.strategy_reasons.some((r) => r.includes("token")));
});
