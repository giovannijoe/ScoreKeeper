// v0.9.0 shared helpers for the cloud specs (cloud.spec.ts and cloud-visual.spec.ts): devices as browser contexts on the cloud build,
// email-code sign-in with the code read from the simulated cloud, and the few screens the flows go through.
import { expect } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { gameTab, tap } from './support.ts';

export const SIM_URL = 'http://127.0.0.1:54399', CLOUD_URL = 'http://127.0.0.1:4174', LOCAL_URL = 'http://127.0.0.1:4173'; // as in playwright.config.ts
export const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'block' as const, timezoneId: 'UTC', locale: 'en-US' };
let seq = 0;
export const nextSeq = () => ++seq;
export { fixedEmail } from './fixed-email.ts';
export const email = (label: string) => `${label}-${Date.now().toString(36)}-${nextSeq()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
export async function allow(page: Page, address: string, teamAdmin = true) { const r = await page.request.post(`${SIM_URL}/__sim/allow`, { data: { email: address, teamAdmin } }); expect(r.ok()).toBe(true); }
export async function makeAppAdmin(page: Page, address: string) { const r = await page.request.post(`${SIM_URL}/__sim/app-admin`, { data: { email: address } }); expect(r.ok()).toBe(true); }
export async function device(browser: Browser, viewport = phone.viewport): Promise<{ context: BrowserContext; page: Page }> { const context = await browser.newContext({ ...phone, viewport, baseURL: CLOUD_URL }); return { context, page: await context.newPage() }; }

export const pill = (page: Page) => page.locator('.status-strip .status-pill').first();
export const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') =>
  page.getByRole('navigation', { name: 'App views' }).getByRole('link', { name, exact: true });
/** v0.9.6: signed-in Home has no Setup-only Manage teams button; use App_Nav TEAMS (guest Setup keeps the old path). */
export async function openTeams(page: Page) {
  if (await page.getByRole('navigation', { name: 'App views' }).isVisible()) {
    await appLink(page, 'TEAMS').click();
  } else {
    if (await page.getByRole('heading', { name: 'Account & sync' }).isVisible()) await back(page);
    if (await page.getByRole('heading', { name: 'Home', exact: true }).isVisible()) await tap(page, 'Start Quick Game');
    await tap(page, 'Manage teams & rosters');
  }
  await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
}
/** v0.9.6: return a signed-in account from Account/dashboard/Home to the existing Game Setup flow. */
export async function openSetupFromHome(page: Page) {
  if (await page.getByRole('navigation', { name: 'App views' }).isVisible()) await appLink(page, 'HOME').click();
  else if (await page.getByRole('heading', { name: 'Account & sync' }).isVisible()) await back(page);
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await tap(page, 'Start Quick Game');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
}
export async function openAccount(page: Page) {
  if (await page.getByRole('heading', { name: 'Account & sync' }).isVisible()) return;
  const appNav = page.getByRole('navigation', { name: 'App views' });
  if (await appNav.isVisible()) {
    await appNav.getByRole('link', { name: 'ACCOUNT', exact: true }).click();
  } else {
    if (await page.getByRole('navigation', { name: 'Game views' }).isVisible()) await gameTab(page, 'More').click();
    await page.getByRole('button', { name: /^Account & sync/ }).first().click();
  }
  await expect(page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
}
export const back = (page: Page) => page.getByRole('region', { name: 'Account and sync' }).getByRole('button', { name: '← Back' }).click();
export async function signIn(page: Page, address: string) {
  await page.goto('./'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await openAccount(page);
  await page.getByLabel('Email').fill(address); await tap(page, 'Email me a code');
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  const code = (await (await page.request.get(`${SIM_URL}/__sim/otp?email=${encodeURIComponent(address)}`)).json()).code as string;
  await page.getByLabel('6-digit code').fill(code); await tap(page, 'Sign in', { exact: true });
  await expect(page.getByText(`Signed in as ${address}`)).toBeVisible();
}
export async function makeTeam(page: Page, name: string) {
  const appNav = page.getByRole('navigation', { name: 'App views' });
  if (await appNav.isVisible()) {
    await appNav.getByRole('link', { name: 'TEAMS', exact: true }).click();
  } else {
    if (await page.getByRole('heading', { name: 'Account & sync' }).isVisible()) await back(page);
    if (await page.getByRole('heading', { name: 'Home', exact: true }).isVisible()) await tap(page, 'Start Quick Game');
    await tap(page, 'Manage teams & rosters');
  }
  await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
  const signedIn = await appNav.isVisible(); // signed-in TEAMS always has App_Nav
  await page.getByLabel('New team name').fill(name); await tap(page, 'Create team');
  // D-94 (1): signed in, Create team saves the team and opens its team screen on Roster; a guest gets the older editor.
  if (signedIn) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  for (const [i, [n, no]] of [['Ann', '7'], ['Bo', '12'], ['Cy', '3']].entries()) { await tap(page, '+ Add player'); await page.getByLabel(`Player ${i + 1} name`).fill(n); await page.getByLabel(`Player ${i + 1} number`).fill(no); }
  await tap(page, 'Save team');
  const setup = page.getByRole('heading', { name: '1 · Game' });
  if (signedIn) {
    // The roster is saved when the draft note clears; then Home → Start Quick Game opens the existing Setup, as Back to setup did.
    await expect(page.getByText('3 active of 3')).toBeVisible();
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await appNav.getByRole('link', { name: 'HOME', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    await tap(page, 'Start Quick Game');
  } else {
    await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
    await tap(page, '← Back to setup');
    const home = page.getByRole('heading', { name: 'Home', exact: true });
    await expect(home.or(setup)).toBeVisible();
    if (await home.isVisible()) await tap(page, 'Start Quick Game');
  }
  await expect(setup).toBeVisible();
}
export async function startFor(page: Page, team: string, options?: { courtesy?: boolean; opponent?: string; date?: string }) {
  await page.goto('./');
  // A signed-in bare launch lands on Home; wait for it instead of racing the local-data render.
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await tap(page, 'Start Quick Game');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  const value = await page.getByLabel('Playing for').locator('option', { hasText: team }).getAttribute('value');
  await page.getByLabel('Playing for').selectOption(value!);
  await page.getByLabel('Opponent').fill(options?.opponent ?? 'Northside Owls'); await page.getByLabel('Game date').fill(options?.date ?? '2026-11-29');
  await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
  if (options?.courtesy) {
    await tap(page, 'Edit rules');
    await page.getByRole('region', { name: 'Courtesy runners' }).getByLabel('Courtesy runners').selectOption('unlimited');
    await tap(page, 'Done editing rules');
  }
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →'); await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
}
export const strikeout = async (page: Page) => { await page.getByRole('button', { name: /^K\b/ }).click(); await expect(page.locator('.saved-play-bar')).toBeVisible(); };
export const cloudEvents = async (page: Page, gameId: string): Promise<number> => page.evaluate(async ([sim, id]) => {
  const s = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
  const r = await fetch(`${sim}/rest/v1/game_events?select=seq&game_id=eq.${id}&seq=gt.0&order=seq.asc&limit=1000`, { headers: { apikey: 'x', Authorization: `Bearer ${s.accessToken}` } });
  return (await r.json()).length;
}, [SIM_URL, gameId] as const);
export const activeId = (page: Page): Promise<string> => page.evaluate(() => new Promise<string>((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4'); open.onerror = () => reject(open.error);
  open.onsuccess = () => { const r = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').get('active'); r.onsuccess = () => { open.result.close(); resolve(JSON.parse(r.result.json).config.id); }; };
}));

