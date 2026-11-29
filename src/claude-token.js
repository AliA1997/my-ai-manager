// A long-lived Claude Code token (`claude setup-token`) for the Claude windows Connect Claude starts.
// The env var wins over the saved file. The token is only ever passed through the child's environment,
// never on a command line or in a copy-and-paste command.
import fs from "node:fs";
import path from "node:path";

export const TOKEN_ENV = "CLAUDE_CODE_OAUTH_TOKEN";
export const TOKEN_FILE = "claude-oauth-token";

const fileOf = (stateDir) => path.join(stateDir, TOKEN_FILE);

/** A token is one line with no spaces; `claude setup-token` prints one starting with sk-ant-oat. */
export function validateClaudeToken(raw) {
  const token = String(raw ?? "").trim();
  if (!token || /\s/.test(token) || token.length > 4096) {
    const e = new Error("The token must be one line with no spaces. Run `claude setup-token` and copy the token it prints.");
    e.code = "VALIDATION_ERROR";
    throw e;
  }
  return token;
}

/** { token, source: "env" | "file" } or { token: null, source: null }. */
export async function readClaudeToken(stateDir, env = process.env) {
  if (env[TOKEN_ENV]) return { token: env[TOKEN_ENV], source: "env" };
  try {
    const token = (await fs.promises.readFile(fileOf(stateDir), "utf8")).trim();
    return token ? { token, source: "file" } : { token: null, source: null };
  } catch {
    return { token: null, source: null };
  }
}

/** Saves it readable by this user only (0600; on Windows the user profile's ACL applies). */
export async function saveClaudeToken(stateDir, raw) {
  const token = validateClaudeToken(raw);
  await fs.promises.mkdir(stateDir, { recursive: true });
  const file = fileOf(stateDir);
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, token + "\n", { mode: 0o600 });
  await fs.promises.rename(tmp, file);
  return file;
}

export async function clearClaudeToken(stateDir) {
  await fs.promises.rm(fileOf(stateDir), { force: true });
}

/** The extra environment for a Claude child: the token, or nothing. */
export async function claudeEnv(stateDir, env = process.env) {
  const { token } = await readClaudeToken(stateDir, env);
  return token ? { [TOKEN_ENV]: token } : {};
}
