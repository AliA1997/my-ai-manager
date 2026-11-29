// The review page's live connection, labels and small helpers (src/lib/session-live.ts, session-ui.ts, session.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorLabel, snippet, tagName } from '../src/lib/session.ts';
import {
  applyEvent,
  createLiveStore,
  initialLive,
  LOST_AFTER_MS,
  withConnection,
} from '../src/lib/session-live.ts';
import { isTypingTarget, lostConnectionText } from '../src/lib/session-ui.ts';

const base = { workflow: null, baseUrl: '' };

test('an outputs snapshot never moves a revision backwards', () => {
  let s = applyEvent(initialLive, { type: 'revision', output: 'main', revision: 5 }, base);
  s = applyEvent(s, { type: 'outputs', outputs: [{ id: 'main', revision: 3 }, { id: 'o2', revision: 2 }] }, base);
  assert.deepEqual(s.revisions, { main: 5, o2: 2 });
  const snap = applyEvent(
    s,
    { type: 'outputs', snapshot: true, added: ['x'], outputs: [{ id: 'main', revision: 4 }] },
    base,
  );
  assert.deepEqual([snap.revisions.main, snap.added], [4, []], 'a snapshot is authoritative, not "added"');
});

test('withConnection keeps the same state object when nothing changed', () => {
  const same = withConnection(initialLive, { status: 'connecting' });
  assert.equal(same, initialLive);
  const open = withConnection(initialLive, { status: 'open', lastMessageAt: 1 });
  assert.deepEqual(open.connection, { status: 'open', lastMessageAt: 1 });
});

test('queued notes are labelled in words, not with a CSS selector', () => {
  const label = anchorLabel({ tag: 'h2', selector: 'body > h2:nth-of-type(3)', text: 'Rollout   plan' });
  assert.equal(label, 'Heading: “Rollout plan”');
  assert.ok(!label.includes('nth-of-type'));
  assert.equal(anchorLabel({ tag: 'img', selector: '#x', text: '' }), 'Image');
  assert.equal(anchorLabel({ tag: 'text', selector: '#x' }), 'Text selection');
  assert.equal(tagName('custom-el'), 'custom-el');
  assert.equal(snippet('a'.repeat(100), 10).length, 10);
});

test('the lost-connection text names the last update, and typing targets need a DOM', () => {
  assert.match(lostConnectionText(null), /^Lost connection to My AI Manager — retrying…$/);
  assert.match(lostConnectionText(Date.now()), /Last update at /);
  assert.equal(isTypingTarget(null), false);
});

type Handler = (event?: unknown) => void;
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  handlers: Record<string, Handler[]> = {};
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  emit(type: string, event?: unknown): void {
    if (type === 'open') this.readyState = 1;
    if (type === 'close') this.readyState = 3;
    for (const fn of this.handlers[type] ?? []) fn(event);
  }
  close(): void {
    this.emit('close');
  }
}

test('the live store reports a lost socket after a few seconds and refetches on reconnect', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const g = globalThis as Record<string, unknown>;
  const saved = { WebSocket: g.WebSocket, location: g.location };
  g.WebSocket = FakeSocket;
  g.location = { protocol: 'http:', host: '127.0.0.1:1' };
  FakeSocket.all = [];
  try {
    let reconnects = 0;
    const store = createLiveStore('0123456789abcdef', base, { onReconnect: () => reconnects++ });
    const stop = store.subscribe(() => undefined);
    const first = FakeSocket.all[0];
    assert.ok(first, 'the socket opens with the first listener');
    first.emit('open');
    assert.equal(store.get().connection.status, 'open');
    first.emit('message', { data: JSON.stringify({ type: 'stage', stage: 'plan', source: 'human' }) });
    assert.equal(store.get().stage?.stage, 'plan');

    first.emit('close');
    assert.equal(store.get().connection.status, 'connecting', 'a blip shows nothing yet');
    t.mock.timers.tick(LOST_AFTER_MS);
    assert.equal(store.get().connection.status, 'lost');

    store.retry();
    const second = FakeSocket.all.at(-1);
    assert.ok(second && second !== first, 'Retry opens a new socket at once');
    second.emit('open');
    assert.equal(store.get().connection.status, 'open');
    assert.equal(reconnects, 1, 'the session is read again after a reconnect');
    stop();
    t.mock.timers.tick(200);
  } finally {
    g.WebSocket = saved.WebSocket;
    g.location = saved.location;
  }
});
