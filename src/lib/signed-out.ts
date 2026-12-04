/** Keeps every open tab honest about sign-in: a tab of a signed-out browser reloads, and the server shows its sign-in page. */

export const SIGN_OUT_KEY = 'my-lavish:sign-out';
const RETRIES_MS = [300, 1000, 2500];

/** True when the server no longer accepts this browser. A server that does not answer is not a sign-out. */
export async function isSignedOut(): Promise<boolean> {
  try {
    return (await fetch('/api/data/config', { cache: 'no-store' })).status === 401;
  } catch {
    return false;
  }
}

async function reloadIfSignedOut(): Promise<boolean> {
  if (!(await isSignedOut())) return false;
  window.location.reload();
  return true;
}

/** Tells the other tabs that this one is signing out. */
export function announceSignOut(): void {
  try {
    window.localStorage.setItem(SIGN_OUT_KEY, String(Date.now()));
  } catch {
    // storage blocked: the other tabs notice when they are shown again
  }
}

async function onStorage(event: StorageEvent): Promise<void> {
  if (event.key !== SIGN_OUT_KEY) return;
  // The other tab is only starting to sign out: ask a few times.
  for (const ms of RETRIES_MS) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (await reloadIfSignedOut()) return;
  }
}

/** Started once, by main.tsx. */
export function watchSignOut(): void {
  window.addEventListener('storage', (event) => void onStorage(event));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void reloadIfSignedOut(); // the Back button kept the old page
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void reloadIfSignedOut();
  });
}
