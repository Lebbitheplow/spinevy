// Keeps the app itself on the device, so it opens at once and also without a connection.
// Nothing from a library is ever stored here: everything under /api goes straight to the server.
// The build fills in the two values below.
const RELEASE = '__RELEASE__';
const FILES = __FILES__;
const SHELL = `spinevy-${RELEASE}`;
const PATIENCE = 4000;

self.addEventListener('install', (event) => {
  // Files under /assets were just downloaded by the page, so those come out of the browser's own cache.
  const requests = FILES.map((url) => new Request(url, { cache: url.startsWith('/assets/') ? 'default' : 'no-cache' }));
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name.startsWith('spinevy-') && name !== SHELL).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

/** The newest page when the server answers in time, otherwise the one kept here. */
async function page(request) {
  const kept = await caches.match('/', { cacheName: SHELL });
  if (!kept) return fetch(request);
  const fresh = fetch(request).then((res) => (res.status >= 500 ? kept : res), () => kept);
  return Promise.race([fresh, new Promise((resolve) => { setTimeout(resolve, PATIENCE, kept); })]);
}

/** Names under /assets change with their contents, so a kept copy is always the right one. */
async function asset(request) {
  const cache = await caches.open(SHELL);
  const kept = await cache.match(request);
  if (kept) return kept;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (pathname.startsWith('/assets/')) event.respondWith(asset(request));
  else event.respondWith(caches.match(pathname, { cacheName: SHELL }).then((kept) => kept ?? fetch(request)));
});
