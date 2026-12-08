import { expect, test } from '@playwright/test';
import { CLOUD_URL } from './cloud-support.ts';
import { backup, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { openSetup, toConfirm, toLineup } from './setup-helpers.ts';
import { gameTab, openGame, openWithLibrary, storedEventCount, tap } from './support.ts';

const path = (route: string) => new RegExp(`#/${route}$`, 'u');

test('fresh browser history follows Setup steps, Teams and Home without losing the game form', async ({ page }) => {
  await openSetup(page);
  await expect(page).toHaveURL(path('home'));
  await tap(page, 'Manage teams & rosters');
  await expect(page).toHaveURL(path('teams'));
  await page.goBack();
  await expect(page.getByLabel('Opponent')).toHaveValue('Northside Owls');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
  await tap(page, '← Back to setup');
  await toLineup(page);
  await expect(page).toHaveURL(path('setup/lineup'));
  await toConfirm(page);
  await expect(page).toHaveURL(path('setup/confirm'));
  await page.goBack();
  await expect(page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: '3 · League rules' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(path('setup'));
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.locator('a.brand').click();
  await expect(page).toHaveURL(path('home'));
});

test('established browser history follows Score, Teams, Stats and More; Home reload and reopen never change saved games', async ({ page, context }) => {
  await openWithLibrary(page, [seasonGame(SEASON_GAMES[0])], play(fixture(), 'HRI'));
  const count = await storedEventCount(page);
  await gameTab(page, 'Teams').click();
  await gameTab(page, 'Stats').click();
  await gameTab(page, 'More').click();
  await expect(page).toHaveURL(path('game/more'));
  await page.goBack();
  await expect(gameTab(page, 'Stats')).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(path('game/teams'));
  await page.goForward();
  await expect(page).toHaveURL(path('game/stats'));
  await page.goForward();
  await expect(page).toHaveURL(path('game/more'));
  await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume game' })).toBeVisible();
  const url = page.url();
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(reopened.getByRole('heading', { name: 'Home' })).toBeVisible();
  await tap(reopened, /Season stats and past games \(2\)/);
  await expect(reopened).toHaveURL(path('stats'));
  await reopened.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true }).click();
  await expect(reopened.locator('.game-list .game-row')).toHaveCount(2);
  await reopened.goBack();
  await tap(reopened, 'Resume game');
  await expect(reopened.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  expect(await storedEventCount(reopened)).toBe(count);
  await reopened.goto(url.replace('#/home', '#/unknown'));
  await expect(reopened).toHaveURL(path('home'));
  await expect(reopened.getByRole('button', { name: 'Resume game' })).toBeVisible();
  await reopened.close();
});

test('More and Account are independently reloadable and follow browser Back and Forward', async ({ page }) => {
  await page.goto(CLOUD_URL);
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await tap(page, /^Account & sync/);
  await expect(page).toHaveURL(path('account'));
  await page.goBack();
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
  await tap(page, '← Back');
  await page.locator('input[type=file]').setInputFiles({ name: 'game.json', mimeType: 'application/json', buffer: Buffer.from(backup(fixture())) });
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await gameTab(page, 'More').click();
  await tap(page, /^Account & sync/);
  await expect(page).toHaveURL(path('game/account'));
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Export' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(path('game/account'));
  await tap(page, '← Back');
  await expect(page).toHaveURL(path('game/more'));
});

test('a corrupt active slot recovers to Home without writing over the corrupt record', async ({ page }) => {
  await openGame(page, fixture());
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').put({ revision: 3, json: '{broken' }, 'active');
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await expect(page).toHaveURL(path('home'));
  await expect(page.getByRole('alert')).toContainText('Local data has not been overwritten.');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume game' })).toHaveCount(0);
  const raw = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').get('active');
      get.onsuccess = () => { open.result.close(); resolve(get.result); };
      get.onerror = () => reject(get.error);
    };
  }));
  expect(raw).toEqual({ revision: 3, json: '{broken' });
});

test.describe('offline production shell', () => {
  test.use({ serviceWorkers: 'allow' });
  test('installed service worker serves a nested reload and Home/Resume with the device offline', async ({ page, context }) => {
    await openGame(page, play(fixture(), 'HRI'));
    await expect(page.getByText('Offline shell cached')).toBeVisible({ timeout: 20_000 });
    await page.reload(); // The first activation intentionally does not claim the existing client.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const count = await storedEventCount(page);
    await gameTab(page, 'More').click();
    await context.setOffline(true);
    await page.reload();
    await expect(page).toHaveURL(path('game/more'));
    await expect(page.getByRole('region', { name: 'Export' })).toBeVisible();
    await page.locator('a.brand').click();
    await page.reload();
    await expect(page).toHaveURL(path('home'));
    await tap(page, 'Resume game');
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect(await storedEventCount(page)).toBe(count);
  });
});
