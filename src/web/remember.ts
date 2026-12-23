import type { QueryClient } from '@tanstack/react-query';

const SLOT = 'last-seen';
/** The few answers the front page is made of. */
const KEPT = [['me'], ['status'], ['library', 'stats'], ['library', 'recent'], ['library', 'recommendations', 0]];
/** The script's own file name changes with every release, so one release never reads what another one wrote. */
const RELEASE = import.meta.url;

export function forget(): void {
  try { localStorage.removeItem(SLOT); } catch { /* nothing was kept then */ }
}

/** Opens on the shelves as they were last seen, and asks the server for the current ones at the same time. */
export function rememberFrontPage(client: QueryClient): void {
  try {
    const { release, answers } = JSON.parse(localStorage.getItem(SLOT) ?? '{}');
    if (release === RELEASE) for (const [key, data] of answers) client.setQueryData(key, data);
    void client.invalidateQueries({ refetchType: 'none' });
  } catch { forget(); }
  // Phones often never say that a page is closing, only that it went out of sight.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    if (!client.getQueryData<{ user: unknown }>(['me'])?.user) { forget(); return; }
    const answers = KEPT.map((key) => [key, client.getQueryData(key)]).filter(([, data]) => data !== undefined);
    try { localStorage.setItem(SLOT, JSON.stringify({ release: RELEASE, answers })); } catch { /* full or blocked: the next visit just starts empty */ }
  });
}
