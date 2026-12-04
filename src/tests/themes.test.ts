import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { createAppHtml, statusPageHtml } from '../app-shell.js';
import { languageTitle, MAX_HIGHLIGHT_CHARS, tokenize } from '../code-highlight.js';
import { AgentHtml } from '../components/session/AgentHtml';
import { CodeBox } from '../components/shared/CodeBox';
import { CopyCode } from '../components/shared/CopyCode';
import { renderAgentMarkdown } from '../markdown.js';
import { parseTheme, setTheme, subscribeTheme, THEME_KEY, THEMES } from '../lib/theme';
import { renderRoute, stubFetch } from './helpers';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('../styles.css');

type Tokens = Map<string, string>;
const tokensOf = (block: string): Tokens =>
  new Map([...block.matchAll(/--([a-z-]+): ([^;]+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
const blockAfter = (marker: string): string => {
  const at = css.indexOf(marker);
  assert.ok(at >= 0, marker);
  return css.slice(at, css.indexOf('}', at));
};

const light = tokensOf(blockAfter(':root {'));
const names = THEMES.map((t) => t.value).filter((v) => v !== 'system');
const palettes = new Map<string, Tokens>([
  ['light', light],
  ['dark system', new Map([...light, ...tokensOf(blockAfter('prefers-color-scheme: dark'))])],
  ...names.map((n): [string, Tokens] => [n, tokensOf(blockAfter(`html[data-theme='${n}']`))]),
]);

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  assert.match(hex, /^#[0-9a-f]{6}$/);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
};
/** `over` at `alpha` painted on `under`. */
const blend = (over: Rgb, under: Rgb, alpha: number): Rgb =>
  over.map((c, i) => c * alpha + (under[i] ?? 0) * (1 - alpha)) as Rgb;
const luminance = (c: Rgb): number => {
  const [r = 0, g = 0, b = 0] = c.map((v) => (v / 255 <= 0.04045 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function ratio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TEXT: [string[], string[]][] = [
  [['fg', 'muted', 'link', 'danger'], ['page', 'surface']],
  [['fg', 'muted', 'log-user'], ['user-bg']],
  [['log-user', 'log-assistant', 'log-system', 'log-error'], ['surface']],
  [['fg', 'muted', 'link', 'danger', 'log-tool', 'log-result'], ['code-bg']],
  [['code-fg', 'tok-keyword', 'tok-string', 'tok-comment', 'tok-number', 'tok-tag', 'tok-inline'], ['code-bg']],
  [['code-bar-fg'], ['code-bar']],
  ...['accent', 'danger', 'approve', 'sev-low', 'sev-medium', 'sev-high', 'sev-send-to-it', 'sev-unrated'].map(
    (n): [string[], string[]] => [[`${n}-fg`], [n]],
  ),
];
const WHITE: Rgb = [255, 255, 255];

test('A11Y-6: in every theme text has 4.5:1 and field borders, focus rings and status dots 3:1', () => {
  const bad: string[] = [];
  for (const [name, t] of palettes) {
    const get = (token: string): Rgb => rgb(t.get(token) ?? '');
    const need = (label: string, a: Rgb, b: Rgb, min: number): void => {
      if (ratio(a, b) < min) bad.push(`${name}: ${label} is ${ratio(a, b).toFixed(2)}, needs ${min}`);
    };
    for (const [fgs, bgs] of TEXT)
      for (const fg of fgs)
        for (const bg of bgs) {
          if (![fg, bg].some((x) => t.get(x)?.startsWith('oklch'))) need(`${fg} on ${bg}`, get(fg), get(bg), 4.5);
        }
    for (const bg of ['page', 'surface']) need(`field border on ${bg}`, get('muted'), get(bg), 3);
    for (const bg of ['page', 'surface', 'code-bg', 'user-bg']) need(`focus ring on ${bg}`, get('accent'), get(bg), 3);
    // Small text inside the person's own chat bubble is drawn at 80%.
    need('faded bubble text', blend(get('accent-fg'), get('accent'), 0.8), get('accent'), 4.5);
    for (const g of ['grad-a', 'grad-b', 'grad-c']) {
      need(`nav text on ${g}`, WHITE, get(g), 4.5);
      // The current page's pill is 25% white. The default colours stay as they were.
      if (names.some((n) => n === name)) need(`current pill on ${g}`, WHITE, blend(WHITE, get(g), 0.25), 4.5);
    }
    if (names.some((n) => n === name)) for (const bg of ['page', 'surface']) need(`ok on ${bg}`, get('ok'), get(bg), 3);
  }
  assert.deepEqual(bad, []);
});

test('every theme sets every token and its color-scheme; the monochrome theme has only greys', () => {
  for (const n of names) {
    assert.deepEqual([...(palettes.get(n)?.keys() ?? [])].sort(), [...light.keys()].sort(), n);
    assert.match(blockAfter(`html[data-theme='${n}']`), /color-scheme: (light|dark);/);
  }
  for (const [token, value] of palettes.get('monochrome') ?? []) assert.match(value, /^#([0-9a-f]{2})\1\1$/, token);
});

test('the status pages use the same default colours as styles.css', () => {
  const html = statusPageHtml({ title: 't', bodyHtml: '' });
  const blocks = [...html.matchAll(/:root\{([^}]*)\}/g)].map((m) => m[1] ?? '');
  assert.equal(blocks.length, 2);
  for (const [i, name] of ['light', 'dark system'].entries())
    for (const m of (blocks[i] ?? '').matchAll(/--([a-z-]+):(#[0-9a-f]+)/g)) {
      const value = (m[2] ?? '').replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
      assert.equal(value, palettes.get(name)?.get(m[1] ?? ''), `${name} --${m[1]}`);
    }
});

// ---- choosing and remembering -------------------------------------------------

const boot = read('../../public/theme.js');

/** Runs public/theme.js on its own, with a fake page. */
function runBoot(getItem: () => string | null): string | null {
  let set: string | null = null;
  const document = { documentElement: { setAttribute: (_: string, v: string) => (set = v) } };
  // The file is our own and has no imports; this is the only way to run a classic script in Node.
  new Function('window', 'document', boot)({ localStorage: { getItem } }, document);
  return set;
}

test('the early script sets only a theme on the list, and blocked storage does nothing', () => {
  for (const n of names) assert.equal(runBoot(() => n), n);
  for (const bad of [null, '', 'system', 'toString', 'dark"><script>'])
    assert.equal(
      runBoot(() => bad),
      null,
    );
  assert.equal(
    runBoot(() => {
      throw new Error('blocked');
    }),
    null,
  );
  assert.deepEqual(JSON.parse(/var THEMES = (\[[^\]]*\])/.exec(boot)?.[1] ?? '[]'), names);
  assert.ok(boot.includes(`"${THEME_KEY}"`));
});

test('the shell loads the theme script first: same origin, not deferred, not inline (CSP)', () => {
  const html = createAppHtml({});
  assert.ok(html.indexOf('<script src="/theme.js"></script>') < html.indexOf('app.css'));
  assert.ok(html.includes('<script src="/theme.js"></script>'));
  assert.ok(!/<script>/.test(html));
});

test('a choice is applied, remembered and synced; blocked storage still shows it', () => {
  const listeners = new Map<string, (event: unknown) => void>();
  let attr: string | null = null;
  let stored: string | null = null;
  let blocked = false;
  const guard = (): void => {
    if (blocked) throw new Error('blocked');
  };
  const g = globalThis as Record<string, unknown>;
  const before = { window: g.window, document: g.document };
  g.document = {
    documentElement: {
      getAttribute: () => attr,
      setAttribute: (_: string, v: string) => (attr = v),
      removeAttribute: () => (attr = null),
    },
  };
  g.window = {
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    localStorage: {
      getItem: () => (guard(), stored),
      setItem: (_: string, v: string) => (guard(), (stored = v)),
      removeItem: () => (guard(), (stored = null)),
    },
  };
  try {
    let told = 0;
    const stop = subscribeTheme(() => told++);
    setTheme('dark');
    assert.deepEqual([attr, stored, told], ['dark', 'dark', 1]);
    stored = 'black-blue';
    listeners.get('storage')?.({ key: THEME_KEY });
    assert.deepEqual([attr, told], ['black-blue', 2]);
    listeners.get('storage')?.({ key: 'something-else' });
    assert.equal(told, 2);
    stored = 'nonsense';
    listeners.get('pageshow')?.({ persisted: true });
    assert.equal(attr, null, 'an unknown value is no choice');
    blocked = true;
    setTheme('white');
    assert.equal(attr, 'white');
    blocked = false;
    setTheme('system');
    assert.deepEqual([attr, stored], [null, null]);
    stop();
    assert.equal(listeners.size, 0);
  } finally {
    Object.assign(g, before);
  }
  assert.equal(parseTheme('dark'), 'dark');
  assert.equal(parseTheme('constructor'), 'system');
});

test('A11Y-5: every page has the labelled theme picker', async () => {
  const stub = stubFetch({ 'GET /api/help': { usage: 'usage: see', version: '1' } });
  try {
    const html = await renderRoute('/help');
    assert.match(html, /<label[^>]*><span[^>]*>Theme<\/span><select/);
    for (const t of THEMES) assert.ok(html.includes(`>${t.label}</option>`), t.label);
    assert.ok(html.includes('id="themes"'));
  } finally {
    stub.restore();
  }
});

// ---- code boxes -----------------------------------------------------------------

const SAMPLES: [string, string][] = [
  ['js', 'const a = `x\n${b}`; // <b>\nfoo("it\\"s", 1.5) /* open'],
  ['bash', "# hi\nnpm install -g 'x' --flag#1"],
  ['html', '<!-- c --><a href="<x>">t</a> "q'],
  ['python', 'def f():\n  """doc\n  """\n  return None # end'],
  ['diff', '@@ 1\n+a\n-b\n c'],
  ['powershell', '$x = "C:\\dir\\" <# c #>'],
  ['sql', "select * from t where a = 'b' -- c"],
  ['nope', 'if <b>'],
];

test('the tokens joined are exactly the code, and an unknown language is plain', () => {
  for (const [lang, code] of SAMPLES)
    assert.equal(
      tokenize(code, lang)
        .map((t) => t.text)
        .join(''),
      code,
      lang,
    );
  assert.deepEqual(tokenize('if x', undefined), [{ kind: 'plain', text: 'if x' }]);
  assert.deepEqual(tokenize('if x', '__proto__'), [{ kind: 'plain', text: 'if x' }]);
  assert.deepEqual(
    tokenize('const x = "a" // b', 'ts')
      .filter((t) => t.kind !== 'plain')
      .map((t) => `${t.kind}:${t.text}`),
    ['keyword:const', 'string:"a"', 'comment:// b'],
  );
  assert.equal(languageTitle('TS'), 'TypeScript');
  assert.equal(languageTitle('nope'), 'Code');
});

test('tokenizing hostile input is quick (linear), and a huge block stays plain', () => {
  const started = performance.now();
  for (const piece of ['"', "'", '`', '/*', '<a "', '<!--', '\\', '#', 'a', '1', ' ', '"""', "\\'", '<#'])
    for (const lang of ['js', 'html', 'python', 'powershell', 'sql', 'json', 'diff']) {
      const code = piece.repeat(Math.floor(MAX_HIGHLIGHT_CHARS / piece.length));
      const text = tokenize(code, lang)
        .map((t) => t.text)
        .join('');
      assert.equal(text, code);
    }
  assert.ok(performance.now() - started < 5000, 'about 100 blocks of 50,000 characters');
  assert.equal(tokenize('if '.repeat(MAX_HIGHLIGHT_CHARS), 'js').length, 1);
});

test('SEC-4: a code box shows markup as text, takes focus and names its language', () => {
  const html = renderToString(
    h(CodeBox, { code: '<img src=x onerror=alert(1)> const "<b>"', label: 'Example', language: 'js' }),
  );
  assert.ok(!html.includes('<img') && !html.includes('<b>'));
  assert.match(html, /<pre tabindex="0" role="group" aria-label="Example"/i);
  assert.ok(html.includes('JavaScript') && html.includes('text-tok-keyword'));
});

test('CopyCode keeps its button and its status line', () => {
  const html = renderToString(h(CopyCode, { code: '# a\nnpm x', label: 'Commands' }));
  assert.match(html, />Copy<\/button>/);
  assert.match(html, /role="status" aria-live="polite" class="sr-only"/);
  assert.ok(html.includes('select-all'));
});

test('an agent code block becomes a code box in its language; inline code stays inline', () => {
  const html = renderToString(
    h(AgentHtml, { html: renderAgentMarkdown('Run `x`:\n\n```js\nconst a = "<b>";\n```') }),
  );
  assert.ok(html.includes('JavaScript') && html.includes('text-tok-keyword'));
  assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b>'));
  assert.match(html, /<code class="rounded px-1 text-xs">x<\/code>/);
  assert.ok(!renderAgentMarkdown('```"><img src=x>\na\n```').includes('<img'), 'an odd language is dropped');
});

// ---- the Connect Claude dialog -----------------------------------------------------

test('the Connect Claude dialog is on / and /? with no agent, not with one, and on no other page', async () => {
  const open = (agent?: string) => ({
    sessions: [
      { key: '0123456789abcdef', file: '/x/p.md', url: '/session/0123456789abcdef', status: 'open', agent },
    ],
    workflows: [],
  });
  const shows = async (path: string, agent?: string): Promise<boolean> => {
    const stub = stubFetch({
      'GET /api/sessions': open(agent),
      'GET /api/help': { usage: 'usage: see', version: '1' },
    });
    try {
      return (await renderRoute(path)).includes('id="connect-claude-title"');
    } finally {
      stub.restore();
    }
  };
  for (const path of ['/', '/?']) {
    assert.equal(await shows(path), true, path);
    assert.equal(await shows(path, 'working'), false, path);
  }
  for (const path of ['/help', '/claude', '/errors', '/notifications']) assert.equal(await shows(path), false, path);
});
