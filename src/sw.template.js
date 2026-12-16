const CACHE = '__CACHE_NAME__';
const FILES = __SHELL_FILES__;
const urls = FILES.map(file => new URL(file, self.registration.scope).href);
const PREFIX = 'diamond-ledger-shell-';
// v0.9.1: a browser refuses to answer a page load with a response that was reached through a redirect, and shows "This site can't be
// reached". Cloudflare Pages redirects /index.html to /, so the shell file must be stored as a plain copy, never as the redirect.
// The copy carries only its type: the body is already decoded, so the original encoding and length headers must not travel with it.
const plain = async response => response.redirected ? new Response(await response.blob(), { status: 200, headers: { 'Content-Type': response.headers.get('Content-Type') ?? 'text/html; charset=utf-8' } }) : response;
const store = async (cache, url) => {
  const response = await fetch(new Request(url, { cache: 'reload' }));
  if (!response.ok) throw new Error(`Shell file ${url} answered ${response.status}`);
  await cache.put(url, await plain(response));
};
const OFFLINE_PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Diamond Ledger</title><body style="font:16px system-ui;margin:2rem;max-width:32rem"><h1>Diamond Ledger cannot open right now</h1><p>The saved app files are not available and the network did not answer. Your games and rosters are stored on this device and have not been changed.</p><p><a href="./">Try again</a></p></body>';
/** Cached copy first, then the network, then any older shell cache, then a plain explanation: a page load is never left to fail. */
async function answer(request, url) {
  try {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url, { ignoreVary: true });
    if (hit) return plain(hit);
  } catch { /* fall through to the network */ }
  try { return await fetch(request); } catch { /* offline or unreachable */ }
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX) || name === CACHE) continue;
      const hit = await (await caches.open(name)).match(url, { ignoreVary: true });
      if (hit) return plain(hit);
    }
  } catch { /* nothing older is usable */ }
  return request.mode === 'navigate'
    ? new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
    : new Response('', { status: 503, statusText: 'Offline' });
}
/** True when the worker being replaced cannot open the app on its own, so replacing it at once loses nothing: an older shell cache holds the redirected
 *  copy of the page, or a worker is active but no older shell cache holds a page at all (a page that opened removed the locking copy first). */
async function olderShellIsBroken() {
  try {
    let usable = 0;
    for (const name of await caches.keys()) {
      if (!name.startsWith(PREFIX) || name === CACHE) continue;
      const hit = await (await caches.open(name)).match(urls[0], { ignoreVary: true });
      if (hit?.redirected) return true;
      if (hit) usable += 1;
    }
    return !!self.registration.active && usable === 0;
  } catch { return false; } // unreadable: treat the older shell as usable and wait
}
self.addEventListener('install', event => {
  // Normally no skipWaiting: an open scorekeeper keeps its current worker and shell. The exception is an older worker that is locking the app out.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(urls.map(url => store(cache, url)));
    if (await olderShellIsBroken()) void self.skipWaiting(); // not awaited: it settles once this install has finished
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  // v0.4: match by URL and ignore Vary. Module scripts are requested in CORS mode (with an Origin header);
  // a cached response carrying `Vary: Origin` otherwise misses and offline reload loses the app code.
  if (event.request.mode === 'navigate') event.respondWith(answer(event.request, urls[0]));
  else if (urls.includes(url.href)) event.respondWith(answer(event.request, url.href));
});
self.addEventListener('message', event => {
  // v0.9.5 (JF-3): only a same-origin app window's approved message may activate the waiting worker.
  const source = event.source;
  let approved = false;
  if (source && source.type === 'window' && typeof source.url === 'string') {
    try { approved = new URL(source.url).origin === self.location.origin; } catch { approved = false; }
  }
  if (event.data?.type === 'SKIP_WAITING') { if (approved) event.waitUntil(self.skipWaiting()); return; }
  if (event.data?.type !== 'CHECK_OFFLINE_READY') return;
  event.waitUntil(caches.open(CACHE).then(async cache => {
    const entries = await Promise.all(urls.map(url => cache.match(url, { ignoreVary: true })));
    event.ports[0]?.postMessage({ ready: entries.every(Boolean) });
  }).catch(() => event.ports[0]?.postMessage({ ready: false })));
});
