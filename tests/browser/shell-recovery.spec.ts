// v0.9.1: the offline shell must never leave a device unable to open the app ("This site can't be reached" / ERR_FAILED).
// Root cause: the v0.9.0 worker stored the redirected answer for /index.html (Cloudflare Pages redirects it to /) and returned it for page
// loads, which browsers refuse. These tests run the production build behind a host that redirects the same way.
import { offlineReady } from './support.ts';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { oldWorkerFor, startPagesHost } from './pages-host.ts';
import type { PagesHost } from './pages-host.ts';

test.use({ serviceWorkers: 'allow' });
let host: PagesHost;
test.beforeEach(async () => { host = await startPagesHost(); });
test.afterEach(async () => { await host.close(); });

const appVisible = (page: Page) => expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller);

test('the installed worker opens the app on every reload and history move behind a host that redirects /index.html', async ({ page }) => {
  await page.goto(`${host.origin}/`); await appVisible(page);
  await offlineReady(page);
  await page.reload(); await controlled(page); await appVisible(page); // the first activation does not claim the open page
  await page.goto(`${host.origin}/#/teams`); await page.goBack(); await page.goForward(); await page.reload(); await page.reload();
  await page.goto(`${host.origin}/`); await appVisible(page);
  expect(await page.evaluate(async () => { const r = await caches.open((await caches.keys())[0]); return (await r.match(new URL('index.html', location.href).href))?.redirected; })).toBe(false);
});

test('a device whose shell copy is missing still opens the app from the network, and says so plainly when it cannot', async ({ page, context }) => {
  await page.goto(`${host.origin}/`); await offlineReady(page);
  await page.reload(); await controlled(page);
  await page.evaluate(async () => { for (const name of await caches.keys()) await caches.delete(name); });
  await page.reload(); await appVisible(page); // network fallback
  await context.setOffline(true);
  await page.goto(`${host.origin}/`).catch(() => {});
  await expect(page.getByRole('heading', { name: 'Diamond Ledger cannot open right now' })).toBeVisible();
  await expect(page.getByText('have not been changed')).toBeVisible();
});

test('a browser stuck on the v0.9.0 worker is recovered by publishing this build, with its saved games untouched', async ({ page: first, context }) => {
  let page = first;
  test.setTimeout(120_000);
  const current = readFileSync('dist/sw.js', 'utf8');
  host.publishWorker(oldWorkerFor(current, readFileSync('tests/fixtures/sw-v0.9.0.template.js', 'utf8')));
  await page.goto(`${host.origin}/`); await appVisible(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4'); open.onerror = () => reject(open.error);
    open.onsuccess = () => { const tx = open.result.transaction('settings', 'readwrite'); tx.objectStore('settings').put({ marker: 'kept' }, 'recovery-marker'); tx.oncomplete = () => { open.result.close(); resolve(); }; };
  }));
  // The old worker answers the next page load with the redirected copy and the browser refuses it.
  const broken = await page.reload().then(() => page.getByRole('heading', { name: '1 · Game' }).isVisible()).catch(() => false);
  expect(broken, 'the old worker should reproduce the lock-out').toBe(false);
  host.publishWorker(null); // the deploy publishes this build's worker
  // A hard reload (Shift+Reload, or DevTools "Bypass for network") skips the worker once, so the page and its update check run.
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable'); await session.send('Network.setBypassServiceWorker', { bypass: true });
  await page.goto(`${host.origin}/`); await appVisible(page);
  // The page that opened removes the locking shell copy, so the old worker fetches the page from the network again at once.
  await expect.poll(() => page.evaluate(async () => {
    let locking = 0;
    for (const name of (await caches.keys()).filter(n => n.includes('v090'))) if ((await (await caches.open(name)).match(new URL('index.html', location.href).href))?.redirected) locking += 1;
    return locking;
  }), { timeout: 15_000 }).toBe(0);
  await session.send('Network.setBypassServiceWorker', { bypass: false });
  // The deployed worker installs its own plain copy of the page at once. It takes over when the browser retires the old worker: when the old
  // worker is idle, or when every window is closed.
  await expect.poll(() => page.evaluate(async () => {
    for (const name of await caches.keys()) {
      if (name.includes('v090')) continue;
      const hit = await (await caches.open(name)).match(new URL('index.html', location.href).href);
      if (hit && !hit.redirected && hit.ok) return true;
    }
    return false;
  }), { timeout: 20_000 }).toBe(true);
  // The poll above sees the page copy while the deployed worker may still be fetching the other shell files. skipWaiting below only acts
  // on a worker that has reached `waiting`; sent earlier it does nothing and the old worker stays active (v1.2.4 CI run 52371481888). So wait
  // for the install to finish first: the worker is then waiting, already active, or redundant, and the poll after the swap reports which.
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.installing?.state ?? null),
    { timeout: 20_000, message: 'the deployed worker should finish installing' }).toBeNull();
  // v0.9.4 (B-117): "idle" is not guaranteed. The old worker can stay busy with the page load it answered with the refused copy, and the browser
  // then holds the swap, and any reload or page load behind it, until it retires that worker: up to minutes. Main CI run 48901082567 hung on
  // the reload for 118 s; closing the window first still hung on the next page load in K3 on macOS. So, in this test only, do at once what the
  // browser eventually does: DevTools "skipWaiting" (Application > Service workers). The swap's effects stay the product's: the deployed
  // worker's own activate step must remove the v0.9.0 shell cache, and the poll below fails with the states reached if it does not.
  await page.close(); page = await context.newPage();
  const retire = await context.newCDPSession(page);
  await retire.send('ServiceWorker.enable'); await retire.send('ServiceWorker.skipWaiting', { scopeURL: `${host.origin}/` }); await retire.detach();
  await page.goto(`${host.origin}/`); await appVisible(page);
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      oldShellCache: (await caches.keys()).some(name => name.includes('v090')),
      installing: registration?.installing?.state ?? null, waiting: registration?.waiting?.state ?? null, active: registration?.active?.state ?? null,
    };
  }), { timeout: 20_000, message: 'the deployed worker should have replaced the v0.9.0 worker once its window was closed' })
    .toEqual({ oldShellCache: false, installing: null, waiting: null, active: 'activated' });
  await page.reload(); await appVisible(page);
  await page.reload(); await appVisible(page);
  const marker = await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onsuccess = () => { const r = open.result.transaction('settings', 'readonly').objectStore('settings').get('recovery-marker'); r.onsuccess = () => { open.result.close(); resolve(r.result); }; };
  }));
  expect(marker).toEqual({ marker: 'kept' });
});
