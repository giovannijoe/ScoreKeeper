// v0.9.2: team type (SK-08), roster status (SK-07), the team's Roster / Lineups / Games sections (SK-09), call-ups and "Add to team roster"
// in game setup (SK-07, SK-08), the games library filters (SK-13), and the About / status-strip copy (SK-14).
// Everything runs through the real screens and real IndexedDB, on the build without cloud settings.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { freezeClock, openGame, openGameStats, openWithLibrary, tap } from './support.ts';
import { importTeams, openSetup, toLineup } from './setup-helpers.ts';
import { withBases } from '../v05/helpers.ts';
import type { Team } from '../../src/domain/teams.ts';

const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
async function newTeam(page: Page, name: string, type?: string): Promise<void> {
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('New team name').fill(name);
  if (type) await page.getByLabel('Team type').selectOption(type);
  await tap(page, 'Create team');
  await expect(page.getByRole('region', { name: 'Edit team' })).toBeVisible();
}
async function addPlayer(page: Page, n: number, name: string, number: string): Promise<void> {
  await tap(page, '+ Add player');
  await page.getByLabel(`Player ${n} name`).fill(name); await page.getByLabel(`Player ${n} number`).fill(number);
}
const pressed = (page: Page, n: number, sex: 'male' | 'female') => page.getByRole('button', { name: `Player ${n} ${sex}` });

test.describe('Team type and roster status', () => {
  test('the team type decides what a new player starts as; changing it never rewrites a player already on the roster', async ({ page }) => {
    await openSetup(page); await newTeam(page, 'Pioneers', 'womens');
    await page.getByText('Team settings', { exact: true }).click();
    await expect(page.getByLabel('Team type')).toHaveValue('womens');
    await addPlayer(page, 1, 'Ann', '7');
    await expect(pressed(page, 1, 'female')).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Team type').selectOption('mens');
    await addPlayer(page, 2, 'Bo', '12');
    await expect(pressed(page, 2, 'male')).toHaveAttribute('aria-pressed', 'true');
    await tap(page, /^Edit player 1,/);
    await expect(pressed(page, 1, 'female'), 'Ann was not rewritten by the type change').toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Team type').selectOption('coed');
    await addPlayer(page, 3, 'Cy', '3');
    await expect(pressed(page, 3, 'male')).toHaveAttribute('aria-pressed', 'true');
    await pressed(page, 3, 'female').click(); await expect(pressed(page, 3, 'female')).toHaveAttribute('aria-pressed', 'true');
    await tap(page, 'Save team'); await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
    const [team] = await storedTeams(page);
    expect(team.teamType).toBe('coed');
    expect(team.players.map(p => [p.name, p.category])).toEqual([['Ann', 'F'], ['Bo', 'M'], ['Cy', 'F']]);
  });

  test('a team made without a type assumes nothing: new players start with no M or F', async ({ page }) => {
    await openSetup(page); await newTeam(page, 'Plain');
    await addPlayer(page, 1, 'Dee', '4');
    await expect(pressed(page, 1, 'male')).toHaveAttribute('aria-pressed', 'false'); await expect(pressed(page, 1, 'female')).toHaveAttribute('aria-pressed', 'false');
    await tap(page, 'Save team'); await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
    const [team] = await storedTeams(page); expect(team.teamType).toBeUndefined();
  });

  test('Regular, Call-up and Inactive are saved on the roster; a call-up is active, marked in game setup, and an untouched player keeps no status', async ({ page }) => {
    await openSetup(page); await newTeam(page, 'Pioneers', 'coed');
    await addPlayer(page, 1, 'Ann', '7'); await addPlayer(page, 2, 'Bo', '12'); await addPlayer(page, 3, 'Cy', '3');
    await tap(page, /^Edit player 2,/);
    await page.getByLabel('Player 2 roster status').selectOption('call_up');
    await tap(page, /^Edit player 3,/);
    await page.getByLabel('Player 3 roster status').selectOption('inactive');
    await tap(page, /^Edit player 1,/);
    await expect(page.getByLabel('Player 1 roster status')).toHaveValue('regular');
    await tap(page, 'Save team'); await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
    const [team] = await storedTeams(page);
    expect(team.players.map(p => [p.name, p.active, p.rosterStatus ?? null])).toEqual([['Ann', true, null], ['Bo', true, 'call_up'], ['Cy', false, 'inactive']]);
    await tap(page, '← Back to setup');
    await page.getByLabel('Playing for').selectOption({ label: 'Pioneers · 2 active' });
    await toLineup(page);
    await expect(page.getByLabel('Bo is a call-up')).toBeVisible();
    await expect(page.getByLabel('Ann is a call-up')).toHaveCount(0);
    await expect(page.getByText('Starter: in the batting order.')).toBeVisible();
  });
});

test.describe('Team sections', () => {
  test('Lineups lists the saved lineups and removes them with Save team; Games says when the team has none', async ({ page }) => {
    await openSetup(page); await importTeams(page);
    await tap(page, 'Manage teams & rosters'); await tap(page, 'Edit Sluggers');
    await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
    const lineups = page.getByRole('region', { name: 'Saved lineups' });
    await expect(lineups).toContainText('Default lineup'); await expect(lineups).toContainText('Bats: Bo, Ann, Cy, Di. Bench: Ed, Flo.'); await expect(lineups).toContainText('Night');
    await page.getByRole('button', { name: 'Remove lineup Night' }).click();
    await tap(page, 'Remove default lineup'); await expect(lineups).toContainText('None saved');
    await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Team games' })).toContainText('No saved games for this team on this device yet.');
    await tap(page, 'Save team');
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect.poll(async () => {
      const sluggers = (await storedTeams(page)).find(t => t.name === 'Sluggers');
      return [sluggers?.defaultLineup, sluggers?.presets];
    }).toEqual([undefined, undefined]);
  });
});

test.describe('Add to team roster', () => {
  test('a player typed in for today joins the roster once; a same-name player is never added twice', async ({ page }) => {
    await openSetup(page); await importTeams(page);
    await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 6 active' });
    await toLineup(page);
    await expect(page.getByRole('region', { name: 'New players' })).toHaveCount(0);
    await tap(page, '+ Add batter');
    await page.getByLabel('Batting order 5 name').fill('Zed'); await page.getByLabel('Batting order 5 number').fill('99');
    const panel = page.getByRole('region', { name: 'New players' });
    await expect(panel).toContainText('Zed is only in today’s lineup');
    await tap(page, 'Add to team roster');
    await expect(page.getByRole('status').filter({ hasText: 'Added Zed to Sluggers’s roster as a Call-up.' })).toBeVisible();
    await expect(panel).toHaveCount(0);
    let sluggers = (await storedTeams(page)).find(t => t.name === 'Sluggers')!;
    expect(sluggers.players.filter(p => p.name === 'Zed')).toHaveLength(1);
    expect(sluggers.players.find(p => p.name === 'Zed')?.rosterStatus, 'v0.9.4 (D-07): promoted as a Call-up').toBe('call_up');
    expect(sluggers.defaultLineup).toBeDefined(); // saving the roster did not disturb the saved lineups
    // The same name again (different capitalization) is reported, not added.
    await tap(page, '+ Add batter');
    await page.getByLabel('Batting order 6 name').fill('ann'); await page.getByLabel('Batting order 6 number').fill('70');
    await tap(page, 'Add to team roster');
    await expect(page.getByRole('status').filter({ hasText: 'already on the roster under the same name' })).toBeVisible();
    sluggers = (await storedTeams(page)).find(t => t.name === 'Sluggers')!;
    expect(sluggers.players.filter(p => p.name.toLowerCase() === 'ann')).toHaveLength(1);
  });
});

test.describe('Games library filters', () => {
  const PAST = SEASON_GAMES.map(seasonGame);
  const current = () => play(play(withBases(fixture(), 0b001), 'HRI'), 'K');
  test('pick an opponent from a list, or a date range, instead of typing; Clear filters resets', async ({ page }) => {
    await freezeClock(page); await openWithLibrary(page, PAST, current()); await openGameStats(page);
    await page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true }).click();
    const rows = page.locator('.game-list .game-row'); await expect(rows).toHaveCount(4);
    const opponent = page.getByLabel('Opponent');
    await expect(opponent.locator('option')).toHaveText(['All opponents', 'Harbour Hawks', 'Lakeview Lumber', 'Northside Owls', 'Riverside Rally']);
    await opponent.selectOption('Lakeview Lumber'); await expect(rows).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: 'Showing 1 of 4 games.' })).toBeVisible();
    await opponent.selectOption(''); await expect(rows).toHaveCount(4);
    await page.getByLabel('From date').fill('2026-11-08'); await page.getByLabel('To date').fill('2026-11-12'); await expect(rows).toHaveCount(2);
    await tap(page, 'Clear filters'); await expect(rows).toHaveCount(4);
    await expect(page.getByLabel('From date')).toHaveValue('');
  });
});

test.describe('Copy that follows the real state', () => {
  test('About points to the game file in the scoring menu', async ({ page }) => {
    await openGame(page, fixture());
    const about = page.locator('details.about');
    await about.locator('summary').click();
    await expect(about).toContainText('Save game file (JSON)');
    await tap(page, 'Game ⋯');
    await expect(page.getByRole('button', { name: 'Save game file (JSON)' })).toBeVisible();
  });
  test('the status strip no longer carries the offline-shell message; About says what is true about saving and offline use', async ({ page }) => {
    await openSetup(page);
    await expect(page.locator('.status-strip')).not.toContainText('Offline shell');
    await page.locator('details.about > summary').click();
    const about = page.locator('details.about');
    await expect(about).toContainText('Games and teams are saved on this device only.');
    await expect(about).toContainText('Works offline:');
    await expect(about).not.toContainText('in this browser');
    await expect(about).toContainText('Use Left early for a tag-up appeal.');
    await expect(about).toContainText('interference, obstruction or other unsupported appeals');
    await expect(about).toContainText('Back up all games');
    // v0.9.3 (F7): the version is inside About, never on the closed summary that every screenshot shows.
    await expect(about.locator('summary')).toHaveText('About Diamond Ledger');
    await expect(about).toContainText(/Version: v\d+\.\d+\.\d+/);
  });
});

test.describe('Rule profiles', () => {
  test('built-in profiles are listed as protected; signed out, nothing can be shared; Back returns to setup', async ({ page }) => {
    await openSetup(page); await tap(page, 'Rule profiles');
    const region = page.getByRole('region', { name: 'Rule profiles' });
    // v0.9.3 (F8): the protection note is said once for the section, not on every row.
    await expect(region).toContainText('Built into the app and protected: they cannot be edited or replaced.');
    await expect(region.getByRole('list', { name: 'Built-in profiles' }).getByRole('listitem').first()).not.toContainText('protected');
    await expect(region.getByRole('button', { name: /^Share/ })).toHaveCount(0);
    await expect(region).toContainText('None yet.');
    await expect(page).toHaveURL(/#\/rules$/);
    await tap(page, '← Back'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  });
});
