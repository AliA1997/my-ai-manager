// Listens to every Claude Code session on this computer: one recursive fs.watch on ~/.claude/projects, no polling.
// Each change to a <session-id>.jsonl transcript is read from where the last read stopped, and its token usage is
// added up, so the page can show what each session has spent.
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

const SESSION_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
const DEBOUNCE_MS = 150;

export const TOKEN_KEYS = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"];
const emptyTokens = () => ({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
export const emptyUsage = () => ({ ...emptyTokens(), turns: 0, models: {} });

/** Adds token counts `u` to `target`, and to `target.models[model]` when a model is named. */
export function addTokens(target, u, model) {
  const add = (t) => {
    for (const k of TOKEN_KEYS) t[k] += typeof u?.[k] === "number" ? u[k] : 0;
  };
  add(target);
  if (model) {
    target.models ??= {};
    add((target.models[model] ??= emptyTokens()));
  }
  return target;
}

/**
 * Adds the usage of transcript lines to `usage`. Claude Code writes one line per content block of a reply, each
 * carrying the reply's full usage, so a reply counts once, by message id (`seen`).
 */
export function addUsage(usage, lines, seen) {
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // a half-written last line: read again with the next change
    }
    const msg = entry?.message;
    const u = msg?.usage;
    if (entry?.type !== "assistant" || !u) continue;
    const id = msg.id ?? entry.uuid;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    addTokens(usage, u, typeof msg.model === "string" && msg.model !== "<synthetic>" ? msg.model : null);
    usage.turns += 1;
  }
  return usage;
}

/** Emits "change" with { id, file, usage, updated_at } whenever a session's transcript grows. */
export class ClaudeWatcher extends EventEmitter {
  #dir;
  #watcher = null;
  #timers = new Map();
  #files = new Map(); // id -> { file, offset, rest, usage, seen, updated_at }

  constructor({ claudeDir }) {
    super();
    this.#dir = path.join(claudeDir, "projects");
  }

  start() {
    if (this.#watcher) return this;
    try {
      fs.mkdirSync(this.#dir, { recursive: true });
      this.#watcher = fs.watch(this.#dir, { recursive: true }, (_event, name) => {
        if (!name) return;
        const base = path.basename(String(name));
        const m = SESSION_FILE.exec(base);
        if (m) this.#schedule(m[1].toLowerCase(), path.join(this.#dir, String(name)));
      });
      this.#watcher.on("error", (e) => this.emit("error", e));
      this.#watcher.unref?.(); // never keeps the process alive on its own
    } catch (e) {
      this.emit("error", e); // no recursive watch here (old Linux Node): the page still reads logs on demand
    }
    return this;
  }

  stop() {
    this.#watcher?.close();
    this.#watcher = null;
    for (const t of this.#timers.values()) clearTimeout(t);
    this.#timers.clear();
  }

  /** The usage counted so far for a session, reading its file first when it was never read. */
  async usage(id, file) {
    if (!this.#files.has(id) && file) await this.#read(id, file);
    const f = this.#files.get(id);
    return f ? structuredClone(f.usage) : emptyUsage();
  }

  #schedule(id, file) {
    clearTimeout(this.#timers.get(id));
    const t = setTimeout(() => {
      this.#timers.delete(id);
      this.#read(id, file).then((changed) => {
        const f = this.#files.get(id);
        if (changed && f) this.emit("change", { id, file, usage: structuredClone(f.usage), updated_at: f.updated_at });
      }, (e) => { if (e?.code !== "ENOENT") this.emit("error", e); });
    }, DEBOUNCE_MS);
    t.unref?.();
    this.#timers.set(id, t);
  }

  /** Reads only the bytes added since the last read. A file that shrank (rewritten) is read again from the start. */
  async #read(id, file) {
    let f = this.#files.get(id);
    if (!f || f.file !== file) {
      f = { file, offset: 0, rest: "", usage: emptyUsage(), seen: new Set(), updated_at: null };
      this.#files.set(id, f);
    }
    const stat = await fs.promises.stat(file);
    if (stat.size < f.offset) Object.assign(f, { offset: 0, rest: "", usage: emptyUsage(), seen: new Set() });
    if (stat.size === f.offset) return false;
    const handle = await fs.promises.open(file, "r");
    try {
      const buf = Buffer.alloc(stat.size - f.offset);
      await handle.read(buf, 0, buf.length, f.offset);
      f.offset = stat.size;
      const lines = (f.rest + buf.toString("utf8")).split("\n");
      f.rest = lines.pop() ?? "";
      addUsage(f.usage, lines, f.seen);
      f.updated_at = stat.mtime.toISOString();
      return true;
    } finally {
      await handle.close();
    }
  }
}
