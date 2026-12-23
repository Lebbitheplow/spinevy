import { lazy, useState, type ComponentType } from 'react';

/**
 * Like React's lazy, but once the code has arrived the page renders straight away. Plain lazy always blanks for
 * a moment on first use, which would show as a flash in the middle of a page transition.
 */
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null;
  const fetch = () => load().then((m) => { ready = m.default; return m; });
  const Later = lazy(fetch) as unknown as ComponentType<P>;
  // Chosen once per visit, so the code arriving mid-visit does not restart the page.
  const Page = (props: P) => { const [Chosen] = useState(() => ready ?? Later); return <Chosen {...props} />; };
  return Object.assign(Page, { preload: () => { fetch().catch(() => {}); } });
}
