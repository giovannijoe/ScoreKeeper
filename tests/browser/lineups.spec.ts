// v0.6 Task 2: reusable batting lineups in game setup. Teams are seeded through the real Import control (deterministic ids), everything else
// is driven through the real screens and read back from real IndexedDB.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dialog, storedGame, tap, gameTab, rowAction } from './support.ts';
import { batters, bench, names, openSetup, startGame, toConfirm, toLineup, coedOn } from './setup-helpers.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';

const AT = '2026-11-01T10:00:00.000Z';
const player = (id: string, name: string, number: string, category?: 'M' | 'F', active = true) => ({ id, name, number, ...(category ? { category } : {}), active });
/** Six active players and one inactive (Gus). */
const SLUGGERS: Team = { teamId: 'team-sluggers', name: 'Sluggers', createdAt: AT, updatedAt: AT, players: [
  player('a', 'Ann', '7', 'F'), player('b', 'Bo', '12', 'M'), player('c', 'Cy', '3', 'M'), player('d', 'Di', '9', 'F'), player('e', 'Ed', '21', 'M'), player('f', 'Flo', '5', 'F'), player('g', 'Gus', '44', 'M', false)] };
const OPTION = 'Sluggers · 6 active';

async function seed(page: Page, teams: Team[] = [SLUGGERS]): Promise<void> {
  await openSetup(page);
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson(teams, AT)) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
  await tap(page, '← Back to setup');
}
const pick = async (page: Page) => {
  const game = page.getByRole('heading', { name: '1 · Game' });
  const lineup = page.getByRole('heading', { name: '2 · Lineup' });
  await expect(game.or(lineup)).toBeVisible();
  if (await lineup.isVisible()) await tap(page, '← Game');
  await expect(game).toBeVisible();
  await page.getByLabel('Playing for').selectOption({ label: OPTION });
  await toLineup(page);
};
const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
const toBench = (page: Page, name: string) => rowAction(page, `Move ${name} to bench`);
const toBatting = (page: Page, name: string) => rowAction(page, `Move ${name} to batting order`);
const up = (page: Page, name: string) => rowAction(page, `Move ${name} up`);
const lineupNames = (page: Page) => names(batters(page)); const benchNames = (page: Page) => names(bench(page));
const note = (page: Page) => page.locator('p.info[role=status]');
const rosterOf = async (page: Page) => (await storedTeams(page))[0].players;

test.describe('Lineup selection', () => {
  test('choosing a team without a saved lineup bats every active player in roster order, with numbers and M/F carried over', async ({ page }) => {
    await seed(page); await pick(page);
    expect(await lineupNames(page)).toEqual(['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo']);
    expect(await benchNames(page)).toEqual([]);
    await expect(page.getByLabel('Lineup')).toContainText('All active players (no default saved)');
    await expect(batters(page).nth(3).locator('input.jersey')).toHaveValue('9');
    await tap(page, '← Game'); await coedOn(page); await toLineup(page);
    await expect(batters(page).nth(0).getByRole('button', { name: 'F', pressed: true })).toBeVisible();
    await expect(batters(page).nth(1).getByRole('button', { name: 'M', pressed: true })).toBeVisible();
    await toConfirm(page); await startGame(page); // coed is satisfied without tapping a single M/F
  });
});

test.describe('Reordering and bench moves (temporary until saved)', () => {
  test('reorder, move to bench and back; positions renumber; the team record is never touched', async ({ page }) => {
    await seed(page); await pick(page);
    const before = await storedTeams(page);
    await up(page, 'Di'); await up(page, 'Di');
    expect((await lineupNames(page)).slice(0, 4)).toEqual(['Ann', 'Di', 'Bo', 'Cy']);
    await toBench(page, 'Cy'); await toBench(page, 'Flo');
    expect(await lineupNames(page)).toEqual(['Ann', 'Di', 'Bo', 'Ed']);
    expect(await benchNames(page)).toEqual(['Cy', 'Flo']);
    await expect(batters(page).nth(3).locator('.order-number')).toHaveText('4');
    await expect(batters(page).nth(3).locator('input.jersey')).toHaveValue('21');
    await toBatting(page, 'Flo');
    expect(await lineupNames(page)).toEqual(['Ann', 'Di', 'Bo', 'Ed', 'Flo']); expect(await benchNames(page)).toEqual(['Cy']);
    await expect(bench(page).nth(0).locator('input.jersey'), 'jersey number travels with the player').toHaveValue('3');
    expect(await storedTeams(page)).toEqual(before);
  });


  test('a game-only lineup starts with exactly that order and bench; the saved team and a fresh selection are unchanged', async ({ page }) => {
    await seed(page); await pick(page);
    const before = await storedTeams(page);
    await up(page, 'Flo'); await toBench(page, 'Bo');
    await toConfirm(page); await startGame(page);
    const game = await storedGame(page);
    expect(game.config.lineup.map(l => l.slotId)).toEqual(['slot-a', 'slot-c', 'slot-d', 'slot-f', 'slot-e']);
    expect(game.config.roster.map(p => p.id)).toEqual(['a', 'c', 'd', 'f', 'e', 'b']); // batters in order, then the bench
    expect(await storedTeams(page)).toEqual(before);
    page.once('dialog', d => void d.accept());
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game'); await pick(page);
    expect(await lineupNames(page), 'a new game starts from the saved lineup, not the last game').toEqual(['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo']);
  });
});

test.describe('Default lineup and presets', () => {
  test('save a default lineup: it loads next time (also after a reload) with the roster’s numbers and M/F; the roster itself is unchanged', async ({ page }) => {
    await seed(page); await pick(page);
    const rosterBefore = await rosterOf(page);
    await up(page, 'Di'); await up(page, 'Di'); await toBench(page, 'Ed'); await toBench(page, 'Flo');
    await page.getByText('Save this lineup').click();
    await tap(page, 'Save as default lineup');
    await expect(note(page).filter({ hasText: 'Saved as the default lineup for Sluggers.' })).toBeVisible();
    const saved = (await storedTeams(page))[0];
    expect(saved.defaultLineup).toEqual({ lineup: ['a', 'd', 'b', 'c'], bench: ['e', 'f'] });
    expect(saved.players).toEqual(rosterBefore);
    await page.reload();
    await pick(page);
    await expect(page.getByLabel('Lineup')).toContainText('Default lineup');
    expect(await lineupNames(page)).toEqual(['Ann', 'Di', 'Bo', 'Cy']);
    expect(await benchNames(page)).toEqual(['Ed', 'Flo']);
    await expect(batters(page).nth(1).locator('input.jersey')).toHaveValue('9');
    await coedOn(page);
    await expect(batters(page).nth(1).getByRole('button', { name: 'F', pressed: true })).toBeVisible();
    await expect(bench(page).nth(1).getByRole('button', { name: 'F', pressed: true })).toBeVisible();
  });

  test('named presets: save, switch, reset, replace by name, delete; all survive a reload', async ({ page }) => {
    await seed(page); await pick(page);
    const preset = async (name: string) => { await page.getByLabel('Preset name').fill(name); await tap(page, 'Save as preset'); await expect(note(page).filter({ hasText: `Saved preset “${name}”` })).toBeVisible(); };
    await toBench(page, 'Flo'); await toBench(page, 'Ed');
    await page.getByText('Save this lineup').click();
    await preset('Short bench');
    expect(await lineupNames(page)).toEqual(['Ann', 'Bo', 'Cy', 'Di']);
    await up(page, 'Di'); await up(page, 'Di'); await up(page, 'Di');
    await preset('Speed first');
    expect((await storedTeams(page))[0].presets!.map(x => x.name)).toEqual(['Short bench', 'Speed first']);
    // Switching loads each lineup; Reset undoes a temporary change.
    await page.getByLabel('Lineup').selectOption({ label: 'Short bench' });
    expect(await lineupNames(page)).toEqual(['Ann', 'Bo', 'Cy', 'Di']); expect(await benchNames(page)).toEqual(['Flo', 'Ed']);
    await toBench(page, 'Ann');
    expect(await lineupNames(page)).toEqual(['Bo', 'Cy', 'Di']);
    await tap(page, 'Reset to saved lineup');
    expect(await lineupNames(page)).toEqual(['Ann', 'Bo', 'Cy', 'Di']);
    await page.getByLabel('Lineup').selectOption({ label: 'Speed first' });
    expect(await lineupNames(page)).toEqual(['Di', 'Ann', 'Bo', 'Cy']);
    // Same name (any case) replaces; it does not add a second preset.
    await toBench(page, 'Cy');
    await preset('speed FIRST'); // the Save this lineup section is still open
    const stored = (await storedTeams(page))[0];
    expect(stored.presets!.map(x => x.name)).toEqual(['Short bench', 'speed FIRST']);
    expect(stored.presets![1]).toMatchObject({ lineup: ['d', 'a', 'b'] });
    await page.reload(); await pick(page);
    await page.getByLabel('Lineup').selectOption({ label: 'speed FIRST' });
    expect(await lineupNames(page)).toEqual(['Di', 'Ann', 'Bo']);
    // Delete the selected preset; the batting order on screen is left as is.
    await tap(page, 'Delete this preset');
    await expect(page.getByLabel('Lineup')).not.toContainText('speed FIRST');
    expect(await lineupNames(page)).toEqual(['Di', 'Ann', 'Bo']);
    expect((await storedTeams(page))[0].presets!.map(x => x.name)).toEqual(['Short bench']);
    expect((await storedTeams(page))[0].players).toEqual(SLUGGERS.players);
  });

  test('saving is explained when it cannot be done: empty preset name, empty batting order, and players typed in for this game only', async ({ page }) => {
    await seed(page); await pick(page);
    await page.getByText('Save this lineup').click();
    await tap(page, 'Save as preset');
    await expect(note(page).filter({ hasText: 'Name the preset first.' })).toBeVisible();
    await tap(page, '+ Add batter');
    await page.getByLabel('Batting order 7 name').fill('Guest');
    await tap(page, 'Save as default lineup');
    await expect(note(page)).toContainText('1 player added only for this game was left out');
    expect((await storedTeams(page))[0].defaultLineup).toEqual({ lineup: ['a', 'b', 'c', 'd', 'e', 'f'], bench: [] });
    for (const n of ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Guest']) await rowAction(page, `Remove ${n}`);
    await tap(page, 'Save as default lineup');
    await expect(note(page)).toContainText('Put at least one saved player in the batting order first.');
  });

  test('roster changes after saving: a renamed player shows the new name, a player added later starts on the bench, a removed player disappears from the lineup', async ({ page }) => {
    await seed(page); await pick(page);
    await toBench(page, 'Flo');
    await page.getByText('Save this lineup').click(); await tap(page, 'Save as default lineup');
    await expect(note(page).filter({ hasText: 'Saved as the default' })).toBeVisible();
    await tap(page, 'Manage teams & rosters'); await tap(page, 'Edit Sluggers');
    await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
    await tap(page, /^Edit player 1,/);
    await page.getByLabel('Player 1 name').fill('Annie');       // rename Ann
    await rowAction(page, 'Remove player 2'); // remove Bo
    await tap(page, '+ Add player');
    await page.getByLabel('Player 7 name').fill('Hal'); await page.getByLabel('Player 7 number').fill('8');
    await tap(page, 'Save team');
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await page.evaluate(() => { window.location.hash = '#/setup'; });
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await pick(page);
    expect(await lineupNames(page)).toEqual(['Annie', 'Cy', 'Di', 'Ed']);
    expect(await benchNames(page)).toEqual(['Flo', 'Hal']);
    expect((await storedTeams(page))[0].defaultLineup).toEqual({ lineup: ['a', 'c', 'd', 'e'], bench: ['f'] });
  });
});

test.describe('Games, substitutions and history', () => {
  test('the scorer sees position, name and jersey number; a bench player substitutes into the slot and keeps their saved identity', async ({ page }) => {
    await seed(page); await pick(page);
    await toBench(page, 'Ed'); await toBench(page, 'Flo');
    await toConfirm(page); await startGame(page);
    const strip = page.locator('.upcoming li').first();
    await expect(strip).toContainText('Ann'); await expect(strip).toContainText('#7'); await expect(strip).toContainText('NOW · First time up');
    await tap(page, 'Manage lineup / substitutes');
    const slot = (n: number) => dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').nth(n - 1);
    await expect(slot(1)).toContainText('1. Ann #7'); await expect(slot(4)).toContainText('4. Di #9');
    await tap(page, /^Bench \(2\)/);
    await expect(dialog(page).getByRole('list', { name: 'Bench' }).getByRole('listitem')).toHaveText([/^Ed #21/, /^Flo #5/]);
    await tap(page, 'Batting order');
    await slot(2).getByLabel(/^Actions for/).click();
    await slot(2).getByRole('button', { name: 'Substitute player' }).click();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Ed #21' });
    await tap(page, 'Confirm substitution');
    await expect(slot(2)).toContainText('2. Ed #21');
    const game = await storedGame(page);
    expect(game.config.lineup.map(l => l.slotId)).toEqual(['slot-a', 'slot-b', 'slot-c', 'slot-d']);
    expect(game.view.membership['slot-b']).toBe('e');
    expect(await page.locator('body').innerText()).not.toContain('slot-');
  });

  test('an active game keeps its own lineup when the team, its roster and its saved lineups change afterwards', async ({ page }) => {
    await seed(page); await pick(page);
    await toBench(page, 'Flo');
    await toConfirm(page); await startGame(page);
    const played = await storedGame(page);
    const snapshot = { roster: played.config.roster, lineup: played.config.lineup, events: played.events.length };
    // Edit the team heavily from the next game's setup, without starting it.
    page.once('dialog', d => void d.accept());
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game'); await pick(page);
    await up(page, 'Di'); await toBench(page, 'Ann');
    await page.getByText('Save this lineup').click(); await tap(page, 'Save as default lineup');
    await expect(note(page).filter({ hasText: 'Saved as the default' })).toBeVisible();
    await tap(page, 'Manage teams & rosters'); await tap(page, 'Edit Sluggers');
    await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
    await tap(page, /^Edit player 1,/);
    await page.getByLabel('Player 1 name').fill('Annie'); await page.getByLabel('Player 1 number').fill('77');
    await rowAction(page, 'Remove player 3');
    await tap(page, 'Save team');
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect.poll(async () => (await storedTeams(page))[0]?.players[0]).toMatchObject({ name: 'Annie', number: '77' });
    await page.locator('a.brand').click();
    await tap(page, 'Manage teams & rosters');
    await expect(page.getByRole('button', { name: 'Edit Sluggers' })).toBeVisible();
    const team = (await storedTeams(page))[0];
    expect(team.players[0]).toMatchObject({ name: 'Annie', number: '77' });
    expect(team.defaultLineup!.lineup).not.toContain('c');
    const after = await storedGame(page);
    expect({ roster: after.config.roster, lineup: after.config.lineup, events: after.events.length }).toEqual(snapshot);
    expect(after.config.roster.find(p => p.id === 'a')).toMatchObject({ name: 'Ann', number: '7' });
    expect(after.config.roster.some(p => p.id === 'c')).toBe(true);
  });
});

test.describe('Lineup setup on small phones', () => {
  for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    test(`reorder and bench controls are at least 44px and nothing overflows with coed on at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await seed(page); await pick(page);
      await coedOn(page);
      await toBench(page, 'Flo');
      const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('ol.roster-list button, ol.roster-list input, [aria-label="Saved team"], summary')]
        .filter(e => e.getClientRects().length > 0).map(e => ({ label: e.getAttribute('aria-label') ?? e.textContent?.trim(), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) }))
        .filter(c => c.h < 43 || (c.label?.startsWith('Move') && c.w < 43)));
      expect(bad).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal overflow').toBe(true);
    });
  }
});
