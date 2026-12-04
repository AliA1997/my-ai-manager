import { useSyncExternalStore } from 'react';

/** The themes of the app. "system" is no choice: the default colours, following the system's light or dark mode. */
export const THEMES = [
  { value: 'system', label: 'Default (system)' },
  { value: 'white', label: 'White' },
  { value: 'dark', label: 'Dark' },
  { value: 'monochrome', label: 'Monochrome' },
  { value: 'black-blue', label: 'Black Blue' },
] as const;

export type Theme = (typeof THEMES)[number]['value'];

/** Also read by public/theme.js, which sets the theme before the first paint. */
export const THEME_KEY = 'my-lavish:theme';

/** Anything that is not on the list (an old name, an edited value) counts as no choice. */
export const parseTheme = (value: unknown): Theme => THEMES.find((t) => t.value === value)?.value ?? 'system';

function apply(theme: Theme): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

const current = (): Theme => parseTheme(document.documentElement.getAttribute('data-theme'));

const listeners = new Set<() => void>();

const notifyAll = (): void => {
  for (const notify of listeners) notify();
};

function reread(): void {
  try {
    apply(parseTheme(window.localStorage.getItem(THEME_KEY)));
  } catch {
    return; // storage blocked: keep what this page shows
  }
  notifyAll();
}

/** Another tab chose a theme, or cleared the storage (a null key). */
const onStorage = (event: StorageEvent): void => {
  if (event.key === null || event.key === THEME_KEY) reread();
};

/** The page came back from the browser's back/forward cache, where it hears no storage events. */
const onPageShow = (event: PageTransitionEvent): void => {
  if (event.persisted) reread();
};

export function subscribeTheme(notify: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size > 0) return;
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onPageShow);
  };
}

/** Shows the theme at once and remembers it. With blocked storage it lasts until the page is reloaded. */
export function setTheme(theme: Theme): void {
  apply(theme);
  try {
    if (theme === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage blocked or full: not remembered
  }
  notifyAll();
}

const onServer = (): Theme => 'system';

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, current, onServer);
}
