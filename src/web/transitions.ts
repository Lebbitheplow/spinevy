import { useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import type { AroundNavHandler } from 'wouter';

export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let pressed: HTMLElement | null = null;
/** Notes which book was pressed, so that very book can travel to the next page. */
export function rememberPressed(): void {
  window.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a') : null;
    pressed = link?.querySelector<HTMLElement>('.book3d') ?? link?.closest('li')?.querySelector<HTMLElement>('.book3d') ?? null;
  }, { capture: true });
}

const pathOf = (to: string) => to.split('?')[0];

/** Cross-fades between pages. Going to a book, its cover flies from the shelf to its place on the new page. */
export const aroundNav: AroundNavHandler = (navigate, to, options) => {
  const samePage = pathOf(String(to)) === window.location.pathname;
  if (samePage || !document.startViewTransition || calm() || document.hidden) { navigate(to, options); return; }
  const book = pathOf(String(to))!.startsWith('/book/') && pressed?.isConnected ? pressed : null;
  pressed = null;
  if (book) book.style.viewTransitionName = 'hero-book';
  const change = document.startViewTransition(() => {
    flushSync(() => navigate(to, options));
    if (book) book.style.viewTransitionName = '';
  });
  // Skipped when another one starts first, which is fine: the page itself has changed either way.
  change.ready.catch(() => {});
  change.finished.catch(() => {});
};

const positions = new Map<string, number>();
let current = '';
let goingBack = false;
window.history.scrollRestoration = 'manual';
window.addEventListener('popstate', () => { goingBack = true; });
window.addEventListener('scroll', () => { positions.set(current, window.scrollY); }, { passive: true });

/** A new page starts at the top; going back returns to the spot that was left. */
export function useScrollMemory(path: string): void {
  useLayoutEffect(() => {
    const y = goingBack ? positions.get(path) ?? 0 : 0;
    goingBack = false;
    current = path;
    window.scrollTo(0, y);
  }, [path]);
}
