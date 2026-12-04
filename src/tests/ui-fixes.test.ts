import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { LogEntryDialog } from '../components/logs/LogEntryDialog';
import { SessionSkeleton } from '../components/session/SessionSkeleton';
import { scrollPanelToEnd } from '../lib/scroll';

test('the log dialog shows a failed save next to the reason field', () => {
  const html = renderToString(
    h(LogEntryDialog, {
      dialogRef: { current: null },
      entry: { seq: 1, role: 'assistant', kind: 'text', text: 'boom', uuid: 'u1', part: 0 },
      saved: { logged: false, severity: undefined, reason: '' },
      error: 'disk full',
      saving: false,
      onCancel: () => undefined,
      onSave: () => undefined,
    }),
  );
  assert.match(html, /role="alert"[^>]*>disk full</);
  assert.match(html, /<textarea[^>]*border-muted/);
});

test('UX-1: the session skeleton has the real page header, so the page does not jump', () => {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const page = h(RouterContextProvider, { router: router as never, children: h(SessionSkeleton) });
  const html = renderToString(h(QueryClientProvider, { client: new QueryClient() }, page));
  assert.match(html, /aria-label="Pages"/);
  assert.ok(html.indexOf('</header>') < html.indexOf('aria-label="Loading the review"'));
});

test('scrollPanelToEnd moves only the panel around the node', () => {
  const panel = { scrollTop: 0, scrollHeight: 500 };
  scrollPanelToEnd({ closest: () => panel } as unknown as Element);
  assert.equal(panel.scrollTop, 500);
  scrollPanelToEnd(null);
});
