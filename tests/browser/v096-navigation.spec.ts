// v0.9.6 (B-206): guest/signed-in landing, App_Nav and Game_Nav, browser Back, sign-out and offline Home.
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { CLOUD_URL, allow, device, email, makeTeam, openAccount, phone, signIn } from './cloud-support.ts';
import { fixture } from './fixtures.ts';
import { openSetup, startGame, toConfirm, toLineup } from './setup-helpers.ts';
import { gameTab, offlineReady, openGame, tap } from './support.ts';

const path = (route: string) => new RegExp(`#/${route}$`, 'u');
const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
const gameNav = (page: Page) => page.getByRole('navigation', { name: 'Game views' });
const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') => appNav(page).getByRole('link', { name, exact: true });

async function expectNoBottomNav(page: Page) {
  await expect(appNav(page)).toHaveCount(0);
  await expect(gameNav(page)).toHaveCount(0);
}

async function expectAppNav(page: Page, current: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') {
  await expect(appNav(page)).toBeVisible();
  await expect(appNav(page).getByRole('link')).toHaveText(['HOME', 'TEAMS', 'STATS', 'ACCOUNT']);
  await expect(appLink(page, current)).toHaveAttribute('aria-current', 'page');
  for (const name of ['HOME', 'TEAMS', 'STATS', 'ACCOUNT'] as const) {
    if (name !== current) await expect(appLink(page, name)).not.toHaveAttribute('aria-current', 'page');
  }
}

/** Start Quick Game is the signed-in route into the existing Setup flow (a bare signed-in launch opens Home). */
async function startQuickGame(page: Page) {
  await appLink(page, 'HOME').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await tap(page, 'Start Quick Game');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.getByLabel('Opponent').fill('Northside Owls');
  await page.getByLabel('Game date').fill('2026-11-18');
  await toLineup(page);
  await toConfirm(page);
  await startGame(page);
}

async function signedInDevice(browser: Browser) {
  const d = await device(browser);
  const address = email('navigation');
  await allow(d.page, address);
  await signIn(d.page, address);
  return { ...d, address };
}

test.describe('v0.9.6 navigation', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a guest lands on Game Setup and has no bottom navigation through Setup, lineup and confirm', async ({ page }) => {
    await openSetup(page);
    await expect(page).toHaveURL(path('home'));
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expectNoBottomNav(page);

    await toLineup(page);
    await expect(page).toHaveURL(path('setup/lineup'));
    await expectNoBottomNav(page);

    await toConfirm(page);
    await expect(page).toHaveURL(path('setup/confirm'));
    await expectNoBottomNav(page);
  });

  test('a signed-in account lands on Home with HOME current in App_Nav', async ({ browser }) => {
    const d = await signedInDevice(browser);
    try {
      await d.page.goto('./');
      await expect(d.page).toHaveURL(path('home'));
      await expect(d.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await expect(d.page.getByRole('button', { name: 'Start Quick Game' })).toBeVisible();
      await expectAppNav(d.page, 'HOME');
      await expect(gameNav(d.page)).toHaveCount(0);
    } finally {
      await d.context.close();
    }
  });

  test('a bare launch with an open game returns to Score and keeps Game_Nav, never App_Nav', async ({ page, browser }) => {
    // Guest, unchanged v0.9.5 resume behavior.
    await openGame(page, fixture());
    await page.goto('./');
    await expect(page).toHaveURL(path('game/score'));
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    await expect(appNav(page)).toHaveCount(0);

    // Signed in: Q-21 keeps the same resume behavior; the game route's navigation is unchanged.
    const d = await signedInDevice(browser);
    try {
      await startQuickGame(d.page);
      await d.page.goto('./');
      await expect(d.page).toHaveURL(path('game/score'));
      await expect(d.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await expect(appNav(d.page)).toHaveCount(0);
      await expect(gameNav(d.page).getByRole('button')).toHaveText(['Score', 'Box Score', 'Scorebook', 'Teams', 'More']);

      await gameTab(d.page, 'Score').click();
      await expect(d.page).toHaveURL(path('game/score'));
      await expect(d.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await expect(gameTab(d.page, 'Score')).toHaveAttribute('aria-pressed', 'true');
      await expect(appNav(d.page)).toHaveCount(0);

      await gameTab(d.page, 'Box Score').click();
      await expect(d.page).toHaveURL(path('game/box-score'));
      await expect(d.page.getByRole('heading', { name: 'Box Score' })).toBeVisible();
      await expect(gameTab(d.page, 'Box Score')).toHaveAttribute('aria-pressed', 'true');
      await expect(appNav(d.page)).toHaveCount(0);

      await gameTab(d.page, 'Scorebook').click();
      await expect(d.page).toHaveURL(path('game/book'));
      await expect(d.page.getByRole('heading', { name: 'Scorebook' })).toBeVisible();
      await expect(gameTab(d.page, 'Scorebook')).toHaveAttribute('aria-pressed', 'true');
      await expect(appNav(d.page)).toHaveCount(0);

      await gameTab(d.page, 'Teams').click();
      await expect(d.page).toHaveURL(path('game/teams'));
      await expect(d.page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
      await expect(gameTab(d.page, 'Teams')).toHaveAttribute('aria-pressed', 'true');
      await expect(appNav(d.page)).toHaveCount(0);

      await gameTab(d.page, 'More').click();
      await expect(d.page).toHaveURL(path('game/more'));
      await expect(d.page.getByRole('region', { name: 'Export' })).toBeVisible();
      await expect(gameTab(d.page, 'More')).toHaveAttribute('aria-pressed', 'true');
      await expect(appNav(d.page)).toHaveCount(0);

      await d.page.getByRole('button', { name: 'Season stats & past games' }).click();
      await expect(d.page).toHaveURL(path('game/stats'));
      await expect(gameTab(d.page, 'More')).toHaveAttribute('aria-pressed', 'true');
      await expect(d.page.getByRole('group', { name: 'Stats views' }).getByRole('button')).toHaveText(['Season', 'Games']);
      await expect(appNav(d.page)).toHaveCount(0);
    } finally {
      await d.context.close();
    }
  });

  test('App_Nav routes, current destination and browser Back stay in sync, and Rule profiles sits under ACCOUNT', async ({ browser }) => {
    const d = await signedInDevice(browser);
    try {
      await appLink(d.page, 'HOME').click();
      await expect(d.page).toHaveURL(path('home'));
      await expect(d.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await expectAppNav(d.page, 'HOME');

      await appLink(d.page, 'TEAMS').click();
      await expect(d.page).toHaveURL(path('teams'));
      await expect(d.page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
      await expectAppNav(d.page, 'TEAMS');

      await appLink(d.page, 'STATS').click();
      await expect(d.page).toHaveURL(path('stats'));
      await expect(d.page.getByRole('heading', { name: 'Season stats and past games' })).toBeVisible();
      await expectAppNav(d.page, 'STATS');
      await expect(d.page.getByRole('group', { name: 'Stats views' }).getByRole('button')).toHaveText(['Season', 'Games']);
      await expect(d.page.getByRole('button', { name: 'Season', exact: true })).toHaveAttribute('aria-pressed', 'true');

      await appLink(d.page, 'ACCOUNT').click();
      await expect(d.page).toHaveURL(path('account'));
      await expect(d.page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
      await expectAppNav(d.page, 'ACCOUNT');

      await d.page.goBack();
      await expect(d.page).toHaveURL(path('stats'));
      await expectAppNav(d.page, 'STATS');
      await d.page.goBack();
      await expect(d.page).toHaveURL(path('teams'));
      await expectAppNav(d.page, 'TEAMS');
      await d.page.goBack();
      await expect(d.page).toHaveURL(path('home'));
      await expectAppNav(d.page, 'HOME');

      await tap(d.page, 'Start Quick Game');
      await expect(d.page).toHaveURL(path('setup'));
      await expectNoBottomNav(d.page);
      await tap(d.page, 'Rule profiles');
      await expect(d.page).toHaveURL(path('rules'));
      await expect(d.page.getByRole('heading', { name: 'Rule templates' })).toBeVisible();
      await expectAppNav(d.page, 'ACCOUNT');
    } finally {
      await d.context.close();
    }
  });

  test('sign-out removes the signed-in Home and App_Nav and returns to the guest experience', async ({ browser }) => {
    const d = await signedInDevice(browser);
    try {
      await appLink(d.page, 'HOME').click();
      await expectAppNav(d.page, 'HOME');
      await appLink(d.page, 'ACCOUNT').click();
      await expect(d.page.getByText(`Signed in as ${d.address}`)).toBeVisible();

      d.page.once('dialog', dialog => void dialog.accept());
      await tap(d.page, 'Sign out');
      await expect(d.page.getByRole('region', { name: 'Sign in' })).toBeVisible();
      await expect(appNav(d.page)).toHaveCount(0);
      await expect(d.page.getByRole('heading', { name: 'Home', exact: true })).toHaveCount(0);

      await d.page.locator('a.brand').click();
      await expect(d.page).toHaveURL(path('home'));
      await expect(d.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await expectNoBottomNav(d.page);
    } finally {
      await d.context.close();
    }
  });

  test('offline Home renders from the stored session and local team and game data', async ({ browser }) => {
    // Unlike cloud-support.device, this context allows the production service worker so the shell can reload offline.
    const context = await browser.newContext({ ...phone, serviceWorkers: 'allow', baseURL: CLOUD_URL });
    const page = await context.newPage();
    try {
      const team = `Offline team ${Date.now().toString(36)}`;
      const address = email('offline-navigation');
      // Build a Device_Team through the existing helpers while signed out; it must remain visible after sign-in and offline.
      await page.goto('./');
      await openAccount(page);
      await makeTeam(page, team);
      await allow(page, address);
      await signIn(page, address);
      await startQuickGame(page);

      await page.locator('a.brand').click();
      await expect(page).toHaveURL(path('home'));
      await expect(page.getByRole('list', { name: 'My Teams', exact: true })).toContainText(team);
      await expect(page.getByRole('list', { name: 'Scoring here' })).toContainText('Northside Owls');

      await offlineReady(page);
      await page.reload(); // first activation does not claim the existing client
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await context.setOffline(true);
      await page.reload();

      await expect(page).toHaveURL(path('home'));
      await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await expectAppNav(page, 'HOME');
      await expect(page.getByRole('list', { name: 'My Teams', exact: true })).toContainText(team);
      await expect(page.getByRole('list', { name: 'Scoring here' })).toContainText('Northside Owls');
      await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});