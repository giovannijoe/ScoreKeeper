// v0.9.5 (JF-3): the waiting worker takes over on request; failure leaves the app and saved games untouched.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { oldWorkerFor, startPagesHost } from './pages-host.ts';
import type { PagesHost } from './pages-host.ts';
import { backup, fixture } from './fixtures.ts';
import { play } from '../v05/helpers.ts';
import { storedActiveId } from './support.ts';

const current = readFileSync('dist/sw.js', 'utf8');
const skipHandler = "if (approved) event.waitUntil(self.skipWaiting()); return;";
const withoutTakeover = current.replace(skipHandler, '/* old worker: no skip-waiting message */');
if (withoutTakeover === current) throw new Error('The SKIP_WAITING handler was not found in the built worker.');
// An older worker with the same shell files but a different cache and no JF-3 message. It caches plain copies, so the
// current worker does not consider the older shell broken and does not skip waiting on its own.
const oldWorker = withoutTakeover.replace(/diamond-ledger-shell-[^']+/, 'diamond-ledger-shell-old');
const appVisible = (page: import('@playwright/test').Page) => expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
const controlled = (page: import('@playwright/test').Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller);
const waitingWorker = (page: import('@playwright/test').Page) => page.waitForFunction(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  return r?.waiting?.state ?? null;
}, null, { timeout: 30_000 });

test.describe('Use the new version now', () => {
  test.use({ serviceWorkers: 'allow' });
  let host: PagesHost;
  test.beforeEach(async () => { host = await startPagesHost(); });
  test.afterEach(async () => { await host.close(); });

  async function loadWithWaitingWorker(page: import('@playwright/test').Page, waitingSource: string) {
    host.publishWorker(oldWorker);
    await page.goto(`${host.origin}/`);
    await appVisible(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await appVisible(page);
    await controlled(page);
    const state = play(fixture(), 'K');
    await page.locator('input[type=file]').setInputFiles({ name: 'game.json', mimeType: 'application/json', buffer: Buffer.from(backup(state)) });
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    const id = await storedActiveId(page);
    host.publishWorker(waitingSource);
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r?.update()));
    await waitingWorker(page);
    return id;
  }

  test('the button activates the waiting worker, reloads once, and keeps the saved game', async ({ page }) => {
    const id = await loadWithWaitingWorker(page, current);
    const banner = page.getByRole('status').filter({ hasText: 'Update ready.' });
    await expect(banner).toBeVisible({ timeout: 20_000 });
    const button = banner.getByRole('button', { name: 'Use the new version now' });
    await expect(button).toBeVisible();
    await button.click();
    await expect(page).toHaveURL(new RegExp(`^${host.origin}/`), { timeout: 20_000 });
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => storedActiveId(page), { timeout: 20_000 }).toBe(id);
    await expect(page.getByRole('status').filter({ hasText: 'Update ready.' })).toHaveCount(0);
  });

  test('a waiting worker that does not answer leaves the close-tabs fallback and the saved game', async ({ page }) => {
    test.setTimeout(90_000);
    const ignored = withoutTakeover;
    const id = await loadWithWaitingWorker(page, ignored);
    const banner = page.getByRole('status').filter({ hasText: 'Update ready.' });
    await expect(banner).toBeVisible({ timeout: 20_000 });
    await banner.getByRole('button', { name: 'Use the new version now' }).click();
    // The activation lock blocks scoring immediately, not after a render, so a play cannot start during the update.
    await expect(page.getByRole('button', { name: /^K\b/ })).toBeDisabled();
    await expect(banner).toContainText('The update did not take over', { timeout: 20_000 });
    await expect(banner).toContainText(/close every Diamond Ledger tab/i);
    expect(await storedActiveId(page)).toBe(id);
  });

  test('a rejected activation shows the close-tabs fallback and keeps the saved game', async ({ page }) => {
    test.setTimeout(90_000);
    const id = await loadWithWaitingWorker(page, current);
    const banner = page.getByRole('status').filter({ hasText: 'Update ready.' });
    await expect(banner).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => {
      Object.defineProperty(navigator.serviceWorker, 'getRegistration', { configurable: true, value: () => Promise.reject(new Error('test rejection')) });
    });
    await banner.getByRole('button', { name: 'Use the new version now' }).click();
    await expect(banner).toContainText('The update did not take over', { timeout: 20_000 });
    await expect(banner).toContainText(/close every Diamond Ledger tab/i);
    expect(await storedActiveId(page)).toBe(id);
  });
});