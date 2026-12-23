import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-extra-condensed';
import '@fontsource/young-serif/latin.css';
import '@fontsource/young-serif/latin-ext.css';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Router } from 'wouter';
import { ApiError, signedOut } from './api.ts';
import { App } from './App.tsx';
import { restWhenIdle } from './idle.ts';
import { prepareInstall } from './install.ts';
import { forget, rememberFrontPage } from './remember.ts';
import { aroundNav, rememberPressed } from './transitions.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/book.css';
import './styles/home.css';
import './styles/pages.css';
import './styles/motion.css';

const client = new QueryClient({
  defaultOptions: { queries: {
    staleTime: 30_000, retry: false, refetchOnWindowFocus: false,
    // Whatever could not reach the server tries again by itself while it is on screen.
    refetchInterval: (query) => (query.state.error instanceof ApiError && query.state.error.status === 0 ? 5000 : false),
  } },
});

// It only hears of changes. Opened without a connection, it has to be told, or it gives up instead of waiting.
onlineManager.setOnline(navigator.onLine);
signedOut.addEventListener('signed-out', () => { forget(); client.setQueryData(['me'], { user: null }); });
rememberFrontPage(client);

// A page left open across a release asks for files that are gone. Load the new release, but never in a loop.
window.addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem('reloaded-at')) < 60_000) return;
  sessionStorage.setItem('reloaded-at', String(Date.now()));
  window.location.reload();
});
prepareInstall();
restWhenIdle();
rememberPressed();

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><Router aroundNav={aroundNav}><App /></Router></QueryClientProvider></StrictMode>,
);
