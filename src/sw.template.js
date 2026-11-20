const CACHE = '__CACHE_NAME__';
const FILES = __SHELL_FILES__;
const urls = FILES.map(file => new URL(file, self.registration.scope).href);
self.addEventListener('install', event => {
  // No skipWaiting: an open scorekeeper keeps its current worker and shell.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(urls)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('diamond-ledger-shell-') && name !== CACHE).map(name => caches.delete(name)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  // v0.4: match by URL and ignore Vary. Module scripts are requested in CORS mode (with an Origin header);
  // a cached response carrying `Vary: Origin` otherwise misses and offline reload loses the app code.
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(urls[0], { ignoreVary: true })) ?? fetch(event.request)));
  } else if (urls.includes(url.href)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.href, { ignoreVary: true })) ?? fetch(event.request)));
  }
});
self.addEventListener('message', event => {
  if (event.data?.type !== 'CHECK_OFFLINE_READY') return;
  event.waitUntil(caches.open(CACHE).then(async cache => {
    const entries = await Promise.all(urls.map(url => cache.match(url, { ignoreVary: true })));
    event.ports[0]?.postMessage({ ready: entries.every(Boolean) });
  }).catch(() => event.ports[0]?.postMessage({ ready: false })));
});
