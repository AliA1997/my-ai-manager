import fs from "node:fs";
import path from "node:path";

/** The four stored domains (BE-3): each gets its own folder under `data/`. */
export const DOMAINS = Object.freeze(["errors", "notifications", "sessions", "plans"]);

/** Where the data folder lives: MY_LAVISH_DATA_DIR, else `data/` in the project the server runs from (BE-2). */
export function dataDirFor({ env = process.env, cwd = process.cwd() } = {}) {
  return path.resolve(env.MY_LAVISH_DATA_DIR || path.join(cwd, "data"));
}

/**
 * Creates `data/` and one folder per domain, only for what is missing. Never touches existing files.
 * New folders are 0700 (an existing folder keeps its mode). A new `data/` gets a .gitignore, so review data is
 * never committed by accident.
 * Returns { dir, created } where `created` is true when `data/` did not exist before this call.
 */
export function ensureDataDir(dir) {
  const created = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const domain of DOMAINS) fs.mkdirSync(path.join(dir, domain), { recursive: true, mode: 0o700 });
  if (created) {
    try {
      fs.writeFileSync(path.join(dir, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e; // another process made it first
    }
  }
  return { dir, created };
}
