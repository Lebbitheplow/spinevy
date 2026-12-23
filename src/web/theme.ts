import { useState } from 'react';
import { calm } from './transitions.ts';

type Theme = 'light' | 'dark';
const systemTheme = (): Theme => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? systemTheme();

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  // The bar around the page on a phone follows the page, whatever the system setting says.
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.setAttribute('content', theme === 'dark' ? '#1a110e' : '#e8dccb');
}

/** The light spreads out from the lamp that was pulled. */
export function useTheme(): [Theme, (from: Element) => void] {
  const [theme, setTheme] = useState(currentTheme);
  const toggle = (from: Element) => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', next); } catch { /* it still changes, just for this visit */ }
    setTheme(next);
    if (!document.startViewTransition || calm()) { apply(next); return; }
    const { left, top, width, height } = from.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.classList.add('theming');
    const change = document.startViewTransition(() => apply(next));
    change.ready.then(() => {
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        { duration: 620, easing: 'cubic-bezier(.3,.7,.2,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => {});
    change.finished.finally(() => root.classList.remove('theming')).catch(() => {});
  };
  return [theme, toggle];
}
