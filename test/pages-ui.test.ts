import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderRoute, stubFetch } from '../src/tests/helpers.tsx';

const empty = { 'GET /api/sessions': { sessions: [], workflows: [] } };

test('pages: the header uses in-app links, marks the current tab on filtered URLs, and keeps sign-out apart', async () => {
  const stub = stubFetch({ ...empty, 'GET /api/help': { version: '9.9.9', usage: 'see stop' } });
  try {
    const html = await renderRoute('/help?x=1');
    assert.match(html, /aria-current="page"[^>]*>Help</);
    assert.doesNotMatch(html, /aria-current="page"[^>]*>Dashboard</);
    assert.match(html, /Sign out this browser/);
    assert.match(html, /disconnects Claude/);
    const nav = html.slice(html.indexOf('aria-label="Pages"'), html.indexOf('</nav>'));
    assert.doesNotMatch(nav, /Sign out/, 'sign-out is not one of the page links');
  } finally {
    stub.restore();
  }
});

test('pages: the 404 page renders inside the header with links to the dashboard and Help', async () => {
  const stub = stubFetch(empty);
  try {
    const html = await renderRoute('/no-such-page');
    assert.match(html, /<h1[^>]*>Page not found<\/h1>/);
    assert.match(html, /aria-label="Pages"/);
    assert.match(html, /href="\/help"/);
    assert.match(html, /Back to the dashboard/);
  } finally {
    stub.restore();
  }
});

test('pages: a missing session shows "Session not found or archived" with a Dashboard link', async () => {
  const stub = stubFetch(empty); // the session page request gets a 404
  try {
    const html = await renderRoute('/session/0123456789abcdef');
    assert.match(html, /Session not found or archived/);
    assert.match(html, /Back to the Dashboard/);
    assert.match(html, /aria-label="Pages"/);
  } finally {
    stub.restore();
  }
});

test('pages: the empty dashboard shows one onboarding message linking to Help, and the Overview is folded', async () => {
  const stub = stubFetch(empty);
  try {
    const html = await renderRoute('/');
    assert.match(html, /Start your first piece of work/);
    assert.match(html, /href="\/help"/);
    assert.match(html, /<details[^>]*>\s*<summary/);
    assert.ok(html.indexOf('features-title') < html.indexOf('Overview'), 'features lead, overview follows');
  } finally {
    stub.restore();
  }
});

test('pages: the Help page explains the dashboard with anchors, severities and the keyboard', async () => {
  const stub = stubFetch({ ...empty, 'GET /api/help': { version: '9.9.9', usage: 'see stop' } });
  try {
    const html = await renderRoute('/help');
    for (const id of ['claude-log', 'logging-errors', 'severity', 'error-tabs', 'notifications'])
      assert.ok(html.includes(`id="${id}"`), id);
    assert.match(html, /Send to IT/);
    assert.ok(html.includes('Session Error Logs') && html.includes('Plan Error Logs'), 'the real tab names');
    assert.ok(html.includes('see feature start &lt;name&gt; --requirements &lt;file&gt;'));
    assert.doesNotMatch(html, /New feature/);
    assert.match(html, /Ctrl/);
    assert.equal(html.split('see-plan').length - 1, 1, 'the see-plan alias is mentioned once');
  } finally {
    stub.restore();
  }
});
