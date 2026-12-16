const SHELL_PREFIX = 'diamond-ledger-shell-';
/** v0.9.1: the worker shipped in v0.9.0 and the first v0.9.1 kit stored the redirected copy of the page (Cloudflare Pages redirects /index.html to /),
 *  and a browser refuses to open a page with one ("This site can't be reached"). A page that does open (after a hard reload, which skips the worker)
 *  removes those shell copies only: the worker then fetches the page from the network again and the replacement installs. Games and teams live in
 *  IndexedDB and are never touched. Returns how many shell copies it removed. */
export async function removeLockingShellCopies(): Promise<number> {
  try {
    const page = new URL('index.html', (await navigator.serviceWorker.getRegistration())?.scope ?? new URL('./', window.location.href)).href;
    let removed = 0;
    for (const name of (await caches.keys()).filter(n => n.startsWith(SHELL_PREFIX))) {
      if ((await (await caches.open(name)).match(page, { ignoreVary: true }))?.redirected && await caches.delete(name)) removed += 1;
    }
    return removed;
  } catch { return 0; }
}
export type OfflineStatus = { ready: boolean; updateWaiting: boolean; message: string };
export type UpdateActivation = 'activated' | 'no-waiting' | 'timeout';
/** v0.9.5 (JF-3): ask the waiting worker to skip waiting. Resolves when it controls the page, or on timeout so the
 *  existing close-tabs advice remains available. Nothing is cleared and no game data is touched. */
export async function activateWaitingUpdate(timeoutMs = 10000): Promise<UpdateActivation> {
  if (!('serviceWorker' in navigator)) return 'no-waiting';
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const waiting = registration?.waiting;
    if (!waiting) return 'no-waiting';
    return await new Promise<UpdateActivation>(resolve => {
      let done = false;
      const finish = (result: UpdateActivation) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
        resolve(result);
      };
      const onController = () => finish('activated');
      const timer = setTimeout(() => finish('timeout'), timeoutMs);
      navigator.serviceWorker.addEventListener('controllerchange', onController);
      waiting.postMessage({ type: 'SKIP_WAITING' });
    });
  } catch { return 'timeout'; }
}
export function watchOfflineStatus(notify: (status: OfflineStatus) => void): () => void {
  let cancelled = false;
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    notify({ ready: false, updateWaiting: false, message: import.meta.env.PROD ? 'Offline cache unavailable' : 'Offline shell is production-only' });
    return () => { cancelled = true; };
  }
  let registration: ServiceWorkerRegistration | undefined;
  const verify = () => {
    if (!registration?.active) return;
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => { channel.port1.close(); if (!cancelled) notify({ ready: false, updateWaiting: !!registration?.waiting, message: 'Offline shell readiness unverified' }); }, 5000);
    channel.port1.onmessage = event => {
      window.clearTimeout(timeout); channel.port1.close();
      if (!cancelled) notify({ ready: event.data?.ready === true, updateWaiting: !!registration?.waiting,
        message: event.data?.ready === true ? 'Offline shell cached' : 'Offline shell cache incomplete — go online and reload' });
    };
    registration.active.postMessage({ type: 'CHECK_OFFLINE_READY' }, [channel.port2]);
  };
  void removeLockingShellCopies().then(() => navigator.serviceWorker.register('./sw.js')).then(async reg => {
    registration = reg;
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', verify));
    await navigator.serviceWorker.ready; verify();
  }).catch(() => { if (!cancelled) notify({ ready: false, updateWaiting: false, message: 'Offline shell install failed — stay online' }); });
  window.addEventListener('online', verify);
  return () => { cancelled = true; window.removeEventListener('online', verify); };
}
