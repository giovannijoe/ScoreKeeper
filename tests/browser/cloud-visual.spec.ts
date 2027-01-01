// v0.9.0 Milestone 4 visual baselines, extended in v0.9.6 (Q-25): Account & sync signed out and signed in, unsynced changes, a
// conflict, the scoring-authority notice, plus the new Home dashboard and Team Overview, at both phone sizes, and the sign-in screen at
// 200% text. Values that differ on every run (emails, times) are masked; the email is one fixed address per screen size (v0.9.2), so the
// masked text and the header line are identical every run.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, device, openAccount, pill, signIn, strikeout } from './cloud-support.ts';
import { visualEmail } from './fixed-email.ts';
import { tap } from './support.ts';

const FULL_PAGE_CSS = 'tests/browser/visual-fullpage.css';
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready); await page.evaluate(() => window.scrollTo(0, 0)); await page.mouse.move(0, 0);
  // Emails, sync times and "Signed in as" differ on every run: masked, so only the layout and fixed text are compared.
  const mask = [page.getByText(/@example\.com/)];
  // Mask whole login-dependent blocks, not only the email span. The header line's team text flows after the email, the avatar
  // shows the email's initials, and the Account email sits inside "Signed in as": all move or change with a different test login.
  mask.push(page.locator('.account-identity').filter({ hasText: /@example\.com/ }));
  mask.push(page.getByRole('button', { name: /^Signed in: / }));
  mask.push(page.locator('p.signed-in'));
  const accountStatus = page.getByRole('region', { name: 'Account and sync' }).locator('p.muted[role="status"]');
  if (await accountStatus.count()) mask.push(accountStatus);
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { fullPage: true, stylePath: FULL_PAGE_CSS, mask });
}

const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') => appNav(page).getByRole('link', { name, exact: true });

/** v0.9.6: create a cloud team through the TEAMS App_Nav destination (the old Setup-only helper no longer reaches it). */
async function makeCloudTeam(page: Page, name: string) {
  await appLink(page, 'TEAMS').click();
  await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
  await page.getByLabel('New team name').fill(name);
  await tap(page, 'Create team');
  for (const [i, [playerName, number]] of [['Ann', '7'], ['Bo', '12'], ['Cy', '3']].entries()) {
    await tap(page, '+ Add player');
    await page.getByLabel(`Player ${i + 1} name`).fill(playerName);
    await page.getByLabel(`Player ${i + 1} number`).fill(number);
  }
  await tap(page, 'Save team');
  // D-94 (1): signed in, Create team opens the team screen; the saved team is then listed in TEAMS.
  await expect(page.getByText('3 active of 3')).toBeVisible();
  await appLink(page, 'TEAMS').click();
  await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: name }).first()).toContainText('Cloud Saved', { timeout: 30_000 });
}

/** Start a game through the signed-in Home's Start Quick Game action. */
async function startForTeam(page: Page, team: string) {
  await appLink(page, 'HOME').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await tap(page, 'Start Quick Game');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  const value = await page.getByLabel('Playing for').locator('option', { hasText: team }).getAttribute('value');
  await page.getByLabel('Playing for').selectOption(value!);
  await page.getByLabel('Opponent').fill('Northside Owls');
  await page.getByLabel('Game date').fill('2026-11-29');
  await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
}

async function openAccountFromAppNav(page: Page) {
  await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await appLink(page, 'ACCOUNT').click();
  await expect(page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
}

test('cloud screens: Home, Team Overview, sign in, account and team access, unsynced changes, a conflict, and scoring on another device', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const viewport = info.project.use.viewport ?? { width: 390, height: 844 };
  const owner = visualEmail(viewport), team = 'Riverside Mavericks';
  const a = await device(browser, viewport), a2 = await device(browser, viewport);
  await allow(a.page, owner);
  await a.page.clock.install();
  // Signed out (also at 200% text).
  await a.page.goto('./'); await openAccount(a.page);
  await shot(a.page, 'cloud-sign-in');
  await a.page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await shot(a.page, 'cloud-sign-in-text200');
  await a.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  // Signed in: a cloud team, the new Home and Team Overview screens, then a game with plays waiting to upload (offline).
  await signIn(a.page, owner);
  await makeCloudTeam(a.page, team);
  await appLink(a.page, 'ACCOUNT').click();
  await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
  await startForTeam(a.page, team);
  await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
  await a.page.locator('a.brand').click();
  await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await expect(a.page.getByRole('list', { name: 'My Teams', exact: true })).toContainText(team);
  await shot(a.page, 'home-dashboard');
  await tap(a.page, `Open ${team}`);
  await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Resume Scoring' })).toBeVisible();
  await shot(a.page, 'team-overview');
  await tap(a.page, 'Resume Scoring');
  await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await a.context.setOffline(true); await strikeout(a.page); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
  await openAccountFromAppNav(a.page);
  const account = a.page.getByRole('region', { name: 'Account and sync' });
  const offlineStatus = account.getByText(/^The cloud cannot be reached\./);
  await expect(offlineStatus).toBeVisible({ timeout: 15_000 });
  // Capture the settled offline Account view (with App_Nav), not a background retry. A retry already in progress may still finish.
  await a.page.clock.pauseAt(await a.page.evaluate(() => new Date(Date.now() + 1_000).toISOString()));
  try {
    await expect(offlineStatus).toBeVisible({ timeout: 15_000 });
    await expect(a.page.getByRole('region', { name: 'Games and sync' })).toContainText('2 plays waiting to upload');
    await shot(a.page, 'cloud-account-unsynced');
  } finally { await a.page.clock.resume(); }
  // Q-22: Team access now lives in the Team_Dashboard. Follow the link and keep the offline access check on its new screen.
  await a.page.getByRole('button', { name: 'Team access' }).click();
  const access = a.page.getByRole('region', { name: 'Access' });
  await expect(access).toBeVisible();
  await expect(access.getByText(/^Members and invitations could not be loaded\./)).toBeVisible({ timeout: 15_000 });
  await appLink(a.page, 'HOME').click();
  await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await tap(a.page, 'Resume');
  await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  // The same owner takes over on a second device; the first device then shows the Conflict and the scoring notice.
  await signIn(a2.page, owner);
  a2.page.once('dialog', d => void d.accept()); await a2.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
  await expect(a2.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await a.context.setOffline(false);
  await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 20_000 });
  await shot(a.page, 'cloud-scoring-elsewhere');
  await openAccountFromAppNav(a.page);
  await expect(a.page.getByRole('region', { name: 'Conflicts' })).toBeVisible();
  await expect(a.page.getByText(/^Last synced/)).toBeVisible();
  await shot(a.page, 'cloud-conflict');
  await a.context.close(); await a2.context.close();
});
