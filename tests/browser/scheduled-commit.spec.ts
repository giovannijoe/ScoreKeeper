// D-68: "Save scheduled game" saves the team at once, so a scheduled game and its lineup upload and reach the account's other
// devices without a separate Save team (Giovanni's lineup edits stayed in a device-only draft). Cancelling a game does the same.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, appLink, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor } from './cloud-support.ts';
import { gameTab, tap } from './support.ts';

async function cloudTeam(page: Page, team: string) {
  await makeTeam(page, team);
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
async function openDashboardGames(page: Page, team: string) {
  await appLink(page, 'HOME').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('listitem').filter({ hasText: team }).getByRole('button', { name: `Open ${team}` }).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
}
async function schedule(page: Page, opponent: string, date: string) {
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill(opponent);
  await editor.getByLabel('Game date').fill(date);
  await tap(page, 'Save scheduled game');
}
const upcoming = (page: Page) => page.getByRole('list', { name: 'Upcoming games' });
const noDraft = async (page: Page) => {
  await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
  await expect(page.getByText('Device draft', { exact: true })).toHaveCount(0);
};
/** The second device: sync, then the team's Games on its dashboard. */
async function syncAndOpen(page: Page, team: string) {
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(team, { timeout: 30_000 });
  await openDashboardGames(page, team);
}

test.describe('Scheduled games save for the whole team (D-68)', () => {
  test('dashboard: a scheduled game, its lineup change and a cancellation reach the other device without Save team', async ({ browser }) => {
    test.setTimeout(180_000);
    const captain = email('plan-commit'), team = `Planners ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, captain);
    await signIn(a.page, captain);
    await cloudTeam(a.page, team);
    await openDashboardGames(a.page, team);
    await schedule(a.page, 'Lakeside Larks', '2026-12-27');
    await expect(upcoming(a.page)).toContainText('Lakeside Larks');
    await expect(upcoming(a.page)).toContainText('3 batting · 0 bench');
    await noDraft(a.page);
    await expect(a.page.getByRole('button', { name: 'Save team' })).toBeDisabled();
    // Change the prepared lineup: Cy to the bench.
    await a.page.getByLabel(/^Manage game against Lakeside Larks/).click();
    await tap(a.page, 'Edit game and lineup');
    await a.page.getByRole('region', { name: 'Scheduled game' }).getByRole('button', { name: /^Edit lineup/ }).click();
    await a.page.locator('li.roster-row', { hasText: 'Cy' }).locator('summary').click();
    await a.page.getByRole('button', { name: 'Move Cy to bench' }).click();
    await tap(a.page, 'Done');
    await tap(a.page, 'Save scheduled game');
    await expect(upcoming(a.page)).toContainText('2 batting · 1 bench');
    await noDraft(a.page);
    await signIn(b.page, captain);
    await syncAndOpen(b.page, team);
    await expect(upcoming(b.page)).toContainText('Lakeside Larks', { timeout: 30_000 });
    await expect(upcoming(b.page)).toContainText('2 batting · 1 bench');
    // Cancelling on the other device saves at once too, and the first device sees it after a sync.
    await b.page.getByLabel(/^Manage game against Lakeside Larks/).click();
    await tap(b.page, 'Cancel game');
    await expect(b.page.getByText('No upcoming games.', { exact: false })).toBeVisible();
    await noDraft(b.page);
    await syncAndOpen(a.page, team);
    await expect(a.page.getByText('No upcoming games.', { exact: false })).toBeVisible({ timeout: 30_000 });
    await a.context.close(); await b.context.close();
  });

  // D-94 (2): in-game Teams is the game's team screen inside the game shell (it was the older editor, reached through Edit <team>).
  test('in-game Teams: Save scheduled game saves the team and keeps the team screen open on Games', async ({ browser }) => {
    test.setTimeout(180_000);
    const captain = email('plan-editor'), team = `Editors ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, captain);
    await signIn(a.page, captain);
    await cloudTeam(a.page, team);
    await startFor(a.page, team);
    await gameTab(a.page, 'Teams').click();
    await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
    const games = a.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true });
    await games.click();
    await schedule(a.page, 'Hilltop Herons', '2026-12-28');
    await expect(games).toHaveAttribute('aria-pressed', 'true');
    await expect(a.page.getByRole('navigation', { name: 'Game views' })).toBeVisible();
    await expect(upcoming(a.page)).toContainText('Hilltop Herons');
    await noDraft(a.page);
    await expect(a.page.getByText('The saved team changed since this draft began')).toHaveCount(0);
    await signIn(b.page, captain);
    await syncAndOpen(b.page, team);
    await expect(upcoming(b.page)).toContainText('Hilltop Herons', { timeout: 30_000 });
    await a.context.close(); await b.context.close();
  });
});
