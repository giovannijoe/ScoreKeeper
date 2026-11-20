export type OfflineStatus = { ready: boolean; updateWaiting: boolean; message: string };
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
  void navigator.serviceWorker.register('./sw.js').then(async reg => {
    registration = reg;
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', verify));
    await navigator.serviceWorker.ready; verify();
  }).catch(() => { if (!cancelled) notify({ ready: false, updateWaiting: false, message: 'Offline shell install failed — stay online' }); });
  window.addEventListener('online', verify);
  return () => { cancelled = true; window.removeEventListener('online', verify); };
}
