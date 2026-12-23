import { useSyncExternalStore } from 'react';

/** Chrome's own offer to install, which it hands over to be shown at a better moment. */
interface InstallOffer extends Event { prompt(): Promise<unknown> }

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();
const hold = (next: InstallOffer | null) => { offer = next; listeners.forEach((tell) => tell()); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPhones and iPads never make the offer; there it only works by hand. */
const isApple = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);

/** Call once, early: the offer comes soon after the page opens and is not repeated. */
export function prepareInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); hold(e as InstallOffer); });
  window.addEventListener('appinstalled', () => hold(null));
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/service-worker').catch(() => { /* it still works as a website */ }); });
  }
}

export type InstallWay = { kind: 'button'; install: () => void } | { kind: 'by-hand' } | null;

/** How this device can install the app, or null when it already has or cannot. */
export function useInstall(): InstallWay {
  const current = useSyncExternalStore(subscribe, () => offer);
  if (isInstalled()) return null;
  // An offer works once, whatever the answer was.
  if (current) return { kind: 'button', install: () => { void current.prompt(); hold(null); } };
  return isApple() ? { kind: 'by-hand' } : null;
}

const watchLine = (tell: () => void) => {
  window.addEventListener('online', tell); window.addEventListener('offline', tell);
  return () => { window.removeEventListener('online', tell); window.removeEventListener('offline', tell); };
};
export const useOnline = () => useSyncExternalStore(watchLine, () => navigator.onLine);
