import {
  isStage,
  parseWorkflow,
  type ChatEntry,
  type NextStage,
  type OutputInfo,
  type Presence,
  type WorkflowView,
} from './session';
import type { Stage } from './types';

/**
 * Live changes to the review page, from /events/:key and from the page's own actions, as an external store.
 * useSyncExternalStore subscribes and unsubscribes for us, so no effect hook (FE-10). The socket opens with the first
 * listener and closes shortly after the last. Components read `live.x ?? loaderData.x`.
 */

export type LiveState = {
  chat: ChatEntry[] | null;
  presence: Presence;
  outputs: OutputInfo[] | null;
  added: string[];
  /** The newest revision announced for each output id. */
  revisions: Record<string, number>;
  /** Bumped when the server asks an output to reload, so the frame is loaded again. */
  reloads: Record<string, number>;
  ended: { by: string | null } | null;
  stage: { stage: Stage | null; source: string | null } | null;
  workflow: WorkflowView | null;
  nextStage: NextStage | null;
  claudeSessionId: string | null;
  /** Tokens the headless Claude turns used, pushed after each turn. */
  usage: { total: TurnTotals; last: TurnTotals | null } | null;
  /** The last headless turn failed: why, until the next turn succeeds. */
  agentError: { code: string; message: string } | null;
  /** The socket: 'lost' once it has been closed for a few seconds. `lastMessageAt` is the last update (ms). */
  connection: LiveConnection;
};

export type TurnTotals = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  turns?: number;
  /** The same counts per model id. */
  models?: Record<string, { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number }>;
};

export type LiveConnection = {
  status: 'connecting' | 'open' | 'lost';
  lastMessageAt: number | null;
};

export type LiveBase = { workflow: WorkflowView | null; baseUrl: string };

const noPresence: Presence = {
  listening: false,
  working: false,
  agent: null,
  session_id: null,
  last_poll_at: null,
};

export const initialLive: LiveState = {
  chat: null,
  presence: noPresence,
  outputs: null,
  added: [],
  revisions: {},
  reloads: {},
  ended: null,
  stage: null,
  workflow: null,
  nextStage: null,
  claudeSessionId: null,
  usage: null,
  agentError: null,
  connection: { status: 'connecting', lastMessageAt: null },
};

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object';
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function parseOutputs(raw: unknown): OutputInfo[] | null {
  if (!Array.isArray(raw)) return null;
  const list = raw
    .filter(isRecord)
    .filter((o) => typeof o.id === 'string')
    .map((o) => ({
      id: String(o.id),
      file: String(o.file ?? ''),
      kind: String(o.kind ?? 'html'),
      revision: Number(o.revision) || 0,
    }));
  return list.length ? list : null;
}

/** Folds one message into the live state. Unknown or malformed messages change nothing. */
export function applyEvent(prev: LiveState, msg: unknown, base: LiveBase): LiveState {
  if (!isRecord(msg)) return prev;
  switch (msg.type) {
    case 'usage':
      return isRecord(msg.total)
        ? { ...prev, usage: { total: msg.total as TurnTotals, last: isRecord(msg.last) ? (msg.last as TurnTotals) : null }, agentError: null }
        : prev;
    case 'agent-error':
      return { ...prev, agentError: { code: text(msg.code) ?? 'CLAUDE_FAILED', message: text(msg.message) ?? 'Claude failed' } };
    case 'chat':
      return Array.isArray(msg.chat) ? { ...prev, chat: msg.chat.filter(isRecord) } : prev;
    case 'presence':
      return {
        ...prev,
        presence: {
          listening: msg.listening === true,
          working: msg.listening !== true && msg.working === true,
          agent: text(msg.agent),
          session_id: text(msg.session_id),
          last_poll_at: text(msg.last_poll_at),
        },
      };
    case 'outputs': {
      const list = parseOutputs(msg.outputs);
      if (!list) return prev;
      // A connect snapshot (snapshot:true) is the server's whole state: nothing was "added" by it.
      const added = msg.snapshot !== true && Array.isArray(msg.added)
        ? msg.added.filter((a): a is string => typeof a === 'string')
        : [];
      // Each output's revision rides along. A snapshot is authoritative; a plain update never goes backwards.
      const revisions = { ...prev.revisions };
      for (const o of list) {
        revisions[o.id] = msg.snapshot === true ? o.revision : Math.max(revisions[o.id] ?? 0, o.revision);
      }
      return { ...prev, outputs: list, added, revisions };
    }
    case 'reload':
    case 'revision': {
      const id = text(msg.output) ?? 'main';
      const revision = Number(msg.revision);
      if (!Number.isFinite(revision)) return prev;
      return {
        ...prev,
        revisions: { ...prev.revisions, [id]: revision },
        reloads:
          msg.type === 'reload' ? { ...prev.reloads, [id]: (prev.reloads[id] ?? 0) + 1 } : prev.reloads,
      };
    }
    case 'ended':
      if (msg.snapshot === true && prev.ended) return prev; // already known: no second "ended" effect
      return { ...prev, ended: { by: text(msg.ended_by) ?? text(msg.by) } };
    case 'claude-session':
      return text(msg.id) ? { ...prev, claudeSessionId: text(msg.id) } : prev;
    case 'stage':
      return { ...prev, stage: { stage: isStage(msg.stage) ? msg.stage : null, source: text(msg.source) } };
    case 'stage-ready': {
      const current = prev.workflow ?? base.workflow;
      const next = text(msg.next);
      let workflow = current;
      if (current && next && isStage(next)) {
        const known = current.stages[next];
        workflow = {
          ...current,
          current: next,
          stages: known
            ? {
                ...current.stages,
                [next]: { ...known, status: 'current', url: text(msg.next_url) ?? known.url },
              }
            : current.stages,
        };
      }
      return { ...prev, workflow, nextStage: nextStageOf(msg) };
    }
    case 'workflow': {
      // From the page's own actions (skip, decision): a workflow answer and maybe the next stage.
      const workflow = parseWorkflow(msg.workflow, base.baseUrl);
      return {
        ...prev,
        workflow: workflow ?? prev.workflow,
        nextStage: isRecord(msg.nextStage) ? nextStageOf(msg.nextStage) : prev.nextStage,
      };
    }
    default:
      return prev;
  }
}

function nextStageOf(msg: Record<string, unknown>): NextStage {
  return {
    from: text(msg.from),
    next: text(msg.next),
    next_url: text(msg.next_url),
    next_key: text(msg.next_key),
    skipped: msg.skipped === true,
    reopened: msg.reopened === true,
  };
}

const RECONNECT_DELAYS_MS = [1000, 2000, 5000];
const CLOSE_GRACE_MS = 100; // a re-render swaps the listener: do not drop the socket for it
/** A socket closed this long shows the "Lost connection" banner; a blip shorter than this shows nothing. */
export const LOST_AFTER_MS = 3000;

export type LiveStore = {
  subscribe: (listener: () => void) => () => void;
  get: () => LiveState;
  push: (msg: unknown) => void;
  /** Reconnect now instead of waiting for the next scheduled attempt. */
  retry: () => void;
};

export type LiveHooks = {
  /** Every message after it is applied: the page uses it for what must happen once (tell the frame). */
  onEvent?: (msg: unknown, state: LiveState) => void;
  /** The socket opened again after it had been closed: read the session again, messages may have been missed. */
  onReconnect?: () => void;
};

/** Folds a socket open or close into the connection part of the state. */
export function withConnection(prev: LiveState, change: Partial<LiveConnection>): LiveState {
  const connection = { ...prev.connection, ...change };
  if (
    connection.status === prev.connection.status &&
    connection.lastMessageAt === prev.connection.lastMessageAt
  )
    return prev;
  return { ...prev, connection };
}

export function createLiveStore(
  key: string,
  base: LiveBase,
  hooks: LiveHooks | ((msg: unknown, state: LiveState) => void) = {},
): LiveStore {
  const { onEvent, onReconnect } = typeof hooks === 'function' ? { onEvent: hooks, onReconnect: undefined } : hooks;
  let state = initialLive;
  let socket: WebSocket | null = null;
  let reconnect: ReturnType<typeof setTimeout> | null = null;
  let closing: ReturnType<typeof setTimeout> | null = null;
  let lost: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let wasClosed = false; // a socket closed after it had opened, or never opened: the next open is a reconnect
  const listeners = new Set<() => void>();

  const set = (next: LiveState): void => {
    if (next === state) return;
    state = next;
    for (const l of listeners) l();
  };

  const push = (msg: unknown): void => {
    if (isRecord(msg) && msg.type === 'new-session') {
      window.location.reload();
      return;
    }
    set(applyEvent(state, msg, base));
    onEvent?.(msg, state);
  };

  const markLostLater = (): void => {
    if (lost) return;
    lost = setTimeout(() => {
      lost = null;
      if (state.connection.status !== 'open') set(withConnection(state, { status: 'lost' }));
    }, LOST_AFTER_MS);
  };

  const connect = (): void => {
    reconnect = null;
    if (typeof WebSocket === 'undefined') return;
    markLostLater();
    let ws: WebSocket;
    try {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${location.host}/events/${encodeURIComponent(key)}`);
    } catch {
      wasClosed = true;
      return schedule();
    }
    socket = ws;
    ws.addEventListener('open', () => {
      attempt = 0;
      if (lost) clearTimeout(lost);
      lost = null;
      set(withConnection(state, { status: 'open', lastMessageAt: Date.now() }));
      if (wasClosed) onReconnect?.();
      wasClosed = false;
    });
    ws.addEventListener('message', (event: MessageEvent) => {
      set(withConnection(state, { lastMessageAt: Date.now() }));
      try {
        push(JSON.parse(String(event.data)));
      } catch {
        // not JSON: ignore it
      }
    });
    ws.addEventListener('close', () => {
      if (socket !== ws) return; // an old socket, replaced by a retry
      socket = null;
      wasClosed = true;
      if (listeners.size === 0) return;
      if (state.connection.status === 'open') set(withConnection(state, { status: 'connecting' }));
      markLostLater();
      schedule();
    });
  };

  const schedule = (): void => {
    const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)] ?? 5000;
    attempt += 1;
    reconnect = setTimeout(connect, delay);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (closing) clearTimeout(closing);
      closing = null;
      if (!socket && !reconnect) connect();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0 || closing) return;
        closing = setTimeout(() => {
          closing = null;
          if (listeners.size > 0) return;
          if (reconnect) clearTimeout(reconnect);
          if (lost) clearTimeout(lost);
          reconnect = null;
          lost = null;
          const ws = socket;
          socket = null;
          ws?.close();
        }, CLOSE_GRACE_MS);
      };
    },
    get: () => state,
    push,
    retry() {
      if (socket && socket.readyState <= 1) return; // connecting or open already
      if (reconnect) clearTimeout(reconnect);
      reconnect = null;
      attempt = 0;
      connect();
    },
  };
}
