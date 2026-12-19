// Workflow 10: Confirm Game rules: league profiles (seed, saved, cloned) and the run cap, mercy, time and absence settings that become the game's frozen rules.
// Games are started through the real screens; expectations read the saved game and saved profiles back out of IndexedDB.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dialog, halfStat, storedGame, storedProfiles, tap } from './support.ts';
import { openRules, openSetup, startGame, toConfirm } from './setup-helpers.ts';
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const profileSelect = (page: Page) => page.getByLabel('League profile');
const snapshot = (page: Page) => page.locator('section.rule-field', { has: page.getByRole('heading', { name: 'Immutable game snapshot' }) }).locator('.summary-list li');
async function confirmScreen(page: Page, profile?: string) {
  await openSetup(page);
  await toConfirm(page);
  if (profile) await profileSelect(page).selectOption({ label: profile });
  await openRules(page); // these specs exercise the detailed editor
}
test.describe('Confirm game · league profiles', () => {
  test('the built-in profiles are listed (draft, never certified) and choosing one loads its rules', async ({ page }) => {
    await confirmScreen(page);
    await expect(profileSelect(page).locator('option')).toHaveText([
      'Generic baseline (no association) · v1 · draft', 'MLS Coed · v1 · partly confirmed', 'MLS Mens · v1 · partly confirmed', 'NSA template · v1 · draft',
      'SNL (Sunday Night Lights) · v1 · draft', 'SPN template · v1 · draft', 'USSSA template · v1 · draft', 'Whitby Coed · v1 · draft']);
    await expect(page.locator('.info').first()).toContainText('never an official rulebook');
    await profileSelect(page).selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
    await expect(page.getByRole('group', { name: 'Fence mode' }).getByRole('button', { name: 'Match, then lead by K' })).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page, 'Mercy / run-ahead').getByLabel('Mercy / run-ahead enabled')).toBeChecked();
    await expect(section(page, 'Mercy / run-ahead').getByLabel('Lead of at least')).toHaveValue('12');
    await expect(section(page, 'Mercy / run-ahead').getByLabel('After inning')).toHaveValue('5');
    await profileSelect(page).selectOption({ label: 'SNL (Sunday Night Lights) · v1 · draft' });
    await expect(page.getByRole('group', { name: 'Fence mode' }).getByRole('button', { name: 'No fence (N/A)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page, 'Mercy / run-ahead').getByLabel('Mercy / run-ahead enabled')).not.toBeChecked();
  });
  test('Start is blocked until ROE is chosen for this game; the saved game records the profile and the choice', async ({ page }) => {
    await confirmScreen(page, 'MLS Coed · v1 · partly confirmed');
    await expect(page.getByRole('alert').filter({ hasText: 'Before Start:' })).toContainText('Choose whether ROE is enabled for this game');
    await expect(page.getByRole('button', { name: 'Start game →' })).toBeDisabled();
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE ON' }).click();
    await expect(page.getByRole('button', { name: 'Start game →' })).toBeEnabled();
    await tap(page, 'Start game →');
    await expect(page.getByText('● Saved on this device')).toBeVisible();
    const saved = await storedGame(page);
    expect(saved.config.league).toMatchObject({ profileId: 'seed-mls-coed', profileVersion: 1, profileName: 'MLS Coed' });
    expect(saved.config.league.gameplay.roeEnabled).toBe(true);
    expect(saved.events).toHaveLength(0);
  });
  test('Save as new profile clones the edited rules: it is listed and selected, saved on the device, survives a reload, and the seed is untouched', async ({ page }) => {
    await confirmScreen(page, 'MLS Coed · v1 · partly confirmed');
    await section(page, 'Scheduled innings').getByLabel('Run cap / half').fill('8');
    await section(page, 'Mercy / run-ahead').getByLabel('Lead of at least').fill('10');
    await page.getByText('Save these rules as a profile version').click();
    await page.getByLabel('New profile name (clone)').fill('Friday Rec');
    await tap(page, 'Save as new profile');
    await expect(page.getByRole('status').filter({ hasText: 'Saved Friday Rec v1.' })).toHaveText('Saved Friday Rec v1. Existing games keep their own frozen snapshots.');
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^Friday Rec · v1/);
    await expect(section(page, 'Scheduled innings').getByLabel('Run cap / half')).toHaveValue('8');
    const stored = await storedProfiles(page);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ name: 'Friday Rec', version: 1 });
    expect(stored[0].profileId).toMatch(/^local-/);
    expect(stored[0].gameplay.runCap).toBe(8);
    expect(stored[0].gameplay.mercy).toMatchObject({ enabled: true, threshold: 10, afterInning: 5 });
    // A new session finds the clone, and choosing it reloads the edited values.
    await page.reload();
    await openSetup(page);
    await toConfirm(page);
    await openRules(page); // v0.6: the detailed editor is behind Edit rules
    await expect(profileSelect(page).locator('option')).toHaveCount(9); // 8 built-in + the new one
    await profileSelect(page).selectOption({ label: 'Friday Rec · v1 · partly confirmed' });
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^Friday Rec/);
    await expect(section(page, 'Scheduled innings').getByLabel('Run cap / half')).toHaveValue('8');
    await expect(section(page, 'Mercy / run-ahead').getByLabel('Lead of at least')).toHaveValue('10');
    // The seed profile still has its own values.
    await profileSelect(page).selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
    await expect(section(page, 'Mercy / run-ahead').getByLabel('Lead of at least')).toHaveValue('12');
    // A game started from the clone carries the clone's identity and values.
    await profileSelect(page).selectOption({ label: 'Friday Rec · v1 · partly confirmed' });
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.league.profileName).toBe('Friday Rec');
    expect(saved.config.league.profileId).toBe(stored[0].profileId);
    expect(saved.config.rules.runCap).toBe(8);
    expect(saved.config.league.gameplay.mercy.threshold).toBe(10);
  });
  test('Save as vN+1 adds a new version of the profile; the old one stays stored and only the new one is listed (v0.9.3, F8)', async ({ page }) => {
    await confirmScreen(page, 'Generic baseline (no association) · v1 · draft');
    await section(page, 'Scheduled innings').getByLabel('Run cap / half').fill('6');
    await page.getByText('Save these rules as a profile version').click();
    await tap(page, 'Save as Generic baseline (no association) v2');
    await expect(page.getByRole('status').filter({ hasText: 'Saved Generic baseline (no association) v2.' })).toBeVisible();
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/v2/);
    const stored = await storedProfiles(page);
    expect(stored.map(p => [p.profileId, p.version])).toEqual([['seed-generic', 2]]);
    expect(stored[0].gameplay.runCap).toBe(6);
    // v0.9.3 (F8): only the current version is listed. Version 1 (the built-in seed) stays in the app, unchanged and hidden; games played under it keep their own copy.
    const labels = await profileSelect(page).locator('option').allTextContents();
    expect(labels.filter(l => l.startsWith('Generic baseline'))).toEqual(['Generic baseline (no association) · v2 · draft']);
  });
});
test.describe('Confirm game · run cap, mercy, time and absence', () => {
  test('innings and run cap set here become the game rules, the header cap, and the summary', async ({ page }) => {
    await confirmScreen(page);
    const basics = section(page, 'Scheduled innings');
    await basics.getByLabel('Innings', { exact: true }).fill('5');
    await basics.getByLabel('Run cap / half').fill('8');
    await expect(snapshot(page).nth(1)).toContainText('5 innings · cap 8');
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.rules).toMatchObject({ innings: 5, runCap: 8, openLastInning: false, outsPerHalf: 3 });
    await expect(page.locator('.half-label')).toContainText('TOP 1 of 5');
    expect(await halfStat(page, 2)).toBe('8');
  });
  test('an open final inning removes the cap only for that inning', async ({ page }) => {
    await confirmScreen(page);
    const basics = section(page, 'Scheduled innings');
    await basics.getByLabel('Innings', { exact: true }).fill('1');
    await basics.getByLabel(/open/i).check();
    await expect(snapshot(page).nth(1)).toContainText('final inning open');
    await startGame(page);
    expect((await storedGame(page)).config.rules).toMatchObject({ innings: 1, openLastInning: true });
    await expect(page.locator('.half-label')).toContainText('LAST INNING');
    expect(await halfStat(page, 2)).toBe('OPEN');
  });
  test('mercy: enabling it with a lead and inning is saved in the game rules', async ({ page }) => {
    await confirmScreen(page);
    const mercy = section(page, 'Mercy / run-ahead');
    await expect(mercy.getByLabel('Lead of at least')).toHaveCount(0);
    await mercy.getByLabel('Mercy / run-ahead enabled').check();
    await mercy.getByLabel('Lead of at least').fill('15');
    await mercy.getByLabel('After inning').fill('4');
    await mercy.getByLabel(/Home leading after the visitors/).check();
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.league.gameplay.mercy).toEqual({ enabled: true, threshold: 15, afterInning: 4, homeLeadAfterTop: true, homeBattingEnds: false });
  });
  test('mercy enabled without a lead or inning is flagged before Start', async ({ page }) => {
    await confirmScreen(page);
    const mercy = section(page, 'Mercy / run-ahead');
    await mercy.getByLabel('Mercy / run-ahead enabled').check();
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Before Start:' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start game →' })).toBeDisabled();
    await mercy.getByLabel('Lead of at least').fill('12');
    await mercy.getByLabel('After inning').fill('5');
    await expect(page.getByRole('button', { name: 'Start game →' })).toBeEnabled();
  });
  test('time limit: minutes and the expiry action are saved and shown with the timer controls', async ({ page }) => {
    await confirmScreen(page);
    const time = section(page, 'Time limit');
    await time.getByLabel(/^Minutes/).fill('45');
    await time.getByLabel('When time is reached').selectOption('hard-stop');
    await startGame(page);
    expect((await storedGame(page)).config.league.gameplay.time).toEqual({ minutes: 45, expiry: 'hard-stop' });
    await tap(page, 'Game ⋯');
    await page.getByRole('dialog').getByRole('button', { name: /^Timer/, exact: true }).click();
    await expect(dialog(page)).toContainText('45 min · when reached: umpire hard stop.');
    await expect(dialog(page).getByRole('button', { name: 'Start timer' })).toBeVisible();
  });
  test('a blank time limit stays unconfigured: no timer is invented', async ({ page }) => {
    await confirmScreen(page);
    await startGame(page);
    expect((await storedGame(page)).config.league.gameplay.time.minutes).toBeNull();
    await expect(page.getByRole('timer')).toHaveCount(0);
    await tap(page, 'Game ⋯');
    await page.getByRole('dialog').getByRole('button', { name: /^Timer/, exact: true }).click();
    await expect(dialog(page)).toContainText('Time limit unconfigured for this game; no period is guessed.');
  });
  test('absence: an auto-out policy chosen here drives the due-turn card and adds exactly one out', async ({ page }) => {
    await confirmScreen(page);
    const absence = section(page, 'Absent batter policy');
    await absence.locator('label').filter({ hasText: /^Absent batter/ }).locator('select').selectOption('auto-out');
    await absence.getByLabel('Auto-out repeats').selectOption('once');
    await absence.getByLabel('Auto-out statistics').selectOption('team-only');
    await startGame(page);
    expect((await storedGame(page)).config.league.gameplay.absence).toEqual({ policy: 'auto-out', repeat: 'once', stat: 'team-only' });
    await tap(page, 'Manage lineup / substitutes');
    await dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').first().getByLabel(/^Actions for/).click();
    await dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').first().getByRole('button', { name: 'Mark unavailable', exact: true }).click();
    await tap(page, 'Mark unavailable');
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toContainText('Profile: auto-out (once per slot); team-only, player PA 0 / AB 0.');
    await tap(page, /Confirm absent-slot auto-out/);
    expect(await halfStat(page, 0)).toBe('1/3');
    const after = await storedGame(page);
    expect(after.view.outs).toBe(1);
    expect(after.view.stats['mike-12'].PA).toBe(0);
  });
  test('the default absence policy is unresolved: the umpire’s ruling is required each time', async ({ page }) => {
    await confirmScreen(page);
    await expect(section(page, 'Absent batter policy').locator('label').filter({ hasText: /^Absent batter/ }).locator('select')).toHaveValue('unresolved');
    await expect(section(page, 'Absent batter policy').getByLabel('Auto-out repeats')).toHaveCount(0);
    await startGame(page);
    expect((await storedGame(page)).config.league.gameplay.absence.policy).toBe('unresolved');
  });
});
