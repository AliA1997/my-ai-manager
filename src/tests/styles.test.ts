import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const tsx = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? tsx(join(dir, d.name)) : d.name.endsWith('.tsx') ? [join(dir, d.name)] : [],
  );

const css = readFileSync(join(SRC, 'styles.css'), 'utf8');
const theme = new Set([...css.matchAll(/--color-([a-z-]+):/g)].map((m) => m[1]));
const CUSTOM =
  /\b(?:bg|text|border|outline|shadow)-((?:page|surface|fg|muted|line|accent|link|danger|sev)[a-z-]*)/g;

test('FE-14: every custom colour class used in src/ exists in the Tailwind theme', () => {
  const missing: string[] = [];
  for (const file of tsx(SRC)) {
    for (const m of readFileSync(file, 'utf8').matchAll(CUSTOM)) {
      if (m[1] && !theme.has(m[1])) missing.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.ok(theme.size >= 10, 'the theme defines the tokens');
});

/** The WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [a, b]
    .map((hex) => {
      const [r = 0, g = 0, bl = 0] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    })
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('A11Y-6: fields use border-muted, which has 3:1 contrast in light and dark mode', () => {
  for (const block of css.split('prefers-color-scheme: dark')) {
    const token = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(block)?.[1] ?? '';
    for (const bg of ['page', 'surface']) {
      const ratio = contrast(token('muted'), token(bg));
      assert.ok(ratio >= 3, `--muted on --${bg}: ${ratio}`);
    }
  }
  // The field style is this class run; none of them may use the faint divider colour.
  const faint = tsx(SRC).filter((f) =>
    /border border-line bg-(?:surface|page) px-2 py-1 text-fg/.test(readFileSync(f, 'utf8')),
  );
  assert.deepEqual(faint, []);
});

test('UX-4: styles honour prefers-reduced-motion', () => {
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('A11Y-6: dark mode swaps the colour variables', () => {
  assert.match(css, /prefers-color-scheme: dark/);
});
