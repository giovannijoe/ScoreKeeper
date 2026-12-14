// v0.9.5 (SK-10): a prepared game keeps its own lineup and opens in Setup with Start Scoring.
import { expect, test } from '@playwright/test';
import { openSetup, importTeams, SLUGGERS, batters } from './setup-helpers.ts';
import { tap, gameTab } from './support.ts';

test.describe('scheduled games', () => {
  test('a Captain prepares a game with its own lineup and starts it from Upcoming', async ({ page }) => {
    await openSetup(page);
    await importTeams(page, [SLUGGERS]);
    await tap(page, 'Manage teams & rosters');
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    await tap(page, '+ Schedule a game');
    const editor = page.getByRole('region', { name: 'Scheduled game' });
    await editor.getByLabel('Opponent').fill('Northside Owls');
    await editor.getByLabel('Game date').fill('2026-12-20');
    await editor.getByLabel('Time (optional)').fill('18:30');
    await editor.getByRole('button', { name: 'Edit lineup' }).click();
    // Move Flo from the bench to the batting order with the accessible row action.
    const flo = page.locator('li.roster-row', { hasText: 'Flo' });
    await flo.locator('summary').click();
    await page.getByRole('button', { name: 'Move Flo to batting order' }).click();
    await tap(page, 'Done');
    await tap(page, 'Save scheduled game');
    await tap(page, 'Save team');
    await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();

    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    const upcoming = page.getByRole('list', { name: 'Upcoming games' });
    await expect(upcoming).toContainText('Northside Owls');
    await expect(upcoming).toContainText('18:30');
    await tap(page, 'Start scoring');

    // Setup opens prefilled from the plan: its opponent, date and the exact prepared lineup.
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(page.getByLabel('Opponent')).toHaveValue('Northside Owls');
    await expect(page.getByLabel('Game date')).toHaveValue('2026-12-20');
    await tap(page, 'Next · lineup →');
    await expect(batters(page).locator('input:not(.jersey)')).toHaveCount(5, { timeout: 5000 });
    await tap(page, 'Next · confirm league rules →');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →');
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();

    // The plan is now Started and opens that game rather than creating a second one.
    await gameTab(page, 'Teams').click();
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    await expect(page.getByRole('list', { name: 'Started scheduled games' })).toContainText('Northside Owls');
  });
});