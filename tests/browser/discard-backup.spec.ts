// v0.8.1: Discard a game (in progress or finished) and back up or import every saved game as one file.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { exec, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { dialog, freezeClock, gameTab, openGame, openGameStats, openWithLibrary, tap } from './support.ts';
import { device, email, nextSeq, startFor } from './cloud-support.ts';
import { teamWithGames } from './v13x-support.ts';

const snapshotKeys = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const all = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').getAllKeys(); all.onsuccess = () => { open.result.close(); resolve((all.result as string[]).sort()); }; };
}));
const view = (page: Page, name: string) => page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name, exact: true });
const openControls = async (page: Page) => { await tap(page, 'Game ⋯'); await expect(dialog(page)).toBeVisible(); };

test.describe('Discard a game', () => {
  test('a throwaway game in progress: Game ⋯ → Discard asks first; accepting deletes it from the device and returns to setup', async ({ page }) => {
    await freezeClock(page); await openGame(page, play(fixture(), '1B'));
    await openControls(page);
    page.once('dialog', d => { expect(d.message()).toContain('Discard this game (Sunday Sluggers @ Northside Owls'); void d.dismiss(); });
    await dialog(page).getByRole('button', { name: 'Discard this game' }).click();
    expect(await snapshotKeys(page)).toEqual(['active', 'game:fixture-game']);
    page.once('dialog', d => { void d.accept(); });
    await dialog(page).getByRole('button', { name: 'Discard this game' }).click();
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toHaveCount(0);
    await expect(page.locator('form')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Discarded this game' })).toBeVisible();
    expect(await snapshotKeys(page)).toEqual(['active']); // an emptied slot (no game) keeps its revision for the stale-tab checks
    await expect(page.getByRole('button', { name: /Season stats and past games/ })).toHaveCount(0);
    await page.reload();
    await expect(page.locator('form')).toBeVisible();
  });
  test('a finished game can be discarded the same way; the other saved games stay', async ({ page }) => {
    await freezeClock(page);
    const finished = exec(exec(play(fixture({ innings: 1 }), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' }), { type: 'endHalf', reason: 'early', note: 'agreed' });
    expect(finished.view.status).toBe('complete');
    await openWithLibrary(page, [seasonGame(SEASON_GAMES[0])], finished);
    expect(await snapshotKeys(page)).toEqual(['active', 'game:fixture-game', 'game:season-1']);
    await openControls(page);
    page.once('dialog', d => { void d.accept(); });
    await dialog(page).getByRole('button', { name: 'Discard this game' }).click();
    await expect(page.locator('form')).toBeVisible();
    expect(await snapshotKeys(page)).toEqual(['active', 'game:season-1']);
  });
});

test.describe('All games in one file', () => {
  test('Back up all games writes one file with every saved game; importing it on a fresh device brings them all back', async ({ page, browser }) => {
    await freezeClock(page);
    await openWithLibrary(page, SEASON_GAMES.slice(0, 2).map(seasonGame), play(fixture(), 'K'));
    await openGameStats(page); await view(page, 'Games').click();
    const [download] = await Promise.all([page.waitForEvent('download'), tap(page, 'Back up all games')]);
    expect(download.suggestedFilename()).toMatch(/^diamond-ledger-games-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(readFileSync((await download.path())!, 'utf8'));
    expect(file.kind).toBe('diamond-ledger-games-1');
    expect(file.games.map((g: { gameId: string }) => g.gameId).sort()).toEqual(['fixture-game', 'season-1', 'season-2']);

    const fresh = await browser.newPage();
    await freezeClock(fresh); await openGame(fresh, play(fixture(), 'K')); // the same game is in progress there
    await openGameStats(fresh); await view(fresh, 'Games').click();
    await fresh.getByLabel('Import games (JSON)').setInputFiles({ name: 'games.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await expect(fresh.getByRole('status').filter({ hasText: 'Imported 2 new games' })).toContainText('The game in progress was left as it is');
    await expect(fresh.locator('.game-list .game-row')).toHaveCount(3);
    await fresh.getByLabel('Import games (JSON)').setInputFiles({ name: 'games.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await expect(fresh.getByRole('status').filter({ hasText: 'Imported 0 new games, updated 0, 2 already here.' })).toBeVisible();
    await fresh.getByLabel('Import games (JSON)').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"kind":"diamond-ledger-games-1","games":[{"json":"{}"},{"json":"{}"}]}') });
    await expect(fresh.getByRole('alert')).toContainText('Nothing was imported');
    await fresh.close();
  });
});

test.describe('v0.8.1 Export and Game menu', () => {
  test('Game ⋯ saves the game file; More → Export offers this game and every game, and signed out no season (D-87)', async ({ page }) => {
    await freezeClock(page);
    await openWithLibrary(page, SEASON_GAMES.slice(0, 2).map(seasonGame), play(fixture(), 'K'));
    await openControls(page);
    const [file] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save game file' }).click()]);
    expect(file.suggestedFilename()).toBe('diamond-ledger-2026-11-18-Northside-Owls.json');
    await dialog(page).getByRole('button', { name: 'Cancel and close' }).click();
    await gameTab(page, 'More').click();
    const exportView = page.getByRole('region', { name: 'Export' });
    // D-87: signed out there is no season, so no season file; the signed-in test below downloads one.
    await expect(exportView.getByRole('button')).toHaveText(['Batting stats CSV', 'Play-by-play CSV', 'Innings CSV', 'Back up all games']);
    await expect(page.getByText('Keep your scorebook')).toHaveCount(0);
    await expect(page.getByText(/schema 4|v0\.5 uses its own database/)).toHaveCount(0);
  });

  test('Stats: one Team and season picker for every view; choosing another team opens its games (D-87: no season signed out)', async ({ page }) => {
    await freezeClock(page);
    const base = seasonGame(SEASON_GAMES[0]), otherTeam = { ...base, config: { ...base.config, id: 'other-team', teamName: 'Thursday Owls' } };
    await openWithLibrary(page, [seasonGame(SEASON_GAMES[0]), otherTeam], play(fixture(), 'K'));
    await openGameStats(page);
    const picker = page.getByLabel('Team and season');
    await expect(picker.locator('option')).toHaveText([/^Sunday Sluggers · 2026/, /^Thursday Owls · 2026/]);
    await expect(picker.locator('option:checked')).toHaveText(/^Sunday Sluggers/, { useInnerText: true });
    await expect(view(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await picker.selectOption({ label: 'Thursday Owls · 2026 (1 game)' });
    await expect(view(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.game-list .game-row')).toHaveCount(1);
    await view(page, 'Season').click();
    await expect(page.getByRole('region', { name: 'Season' })).toContainText('Season statistics are for cloud teams.');
    await expect(page.getByRole('region', { name: 'Season summary' })).toHaveCount(0);
  });
});
test.describe('v0.8.1 Export: the season file of a cloud team (D-87)', () => {
  test('More → Export offers the season of the open game’s cloud team; the file states team, year, filter and games (#132)', async ({ browser }) => {
    test.setTimeout(150_000);
    const team = 'Sunday Sluggers', run = `${Date.now().toString(36)}-${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await teamWithGames(page, email('season-csv'), team, SEASON_GAMES.slice(0, 2).map(spec => seasonGame({ ...spec, id: `${spec.id}-csv-${run}` })));
      await startFor(page, team);
      await gameTab(page, 'More').click();
      const exportView = page.getByRole('region', { name: 'Export' });
      await expect(exportView.getByRole('button')).toHaveText(['Batting stats CSV', 'Play-by-play CSV', 'Innings CSV', 'Season stats CSV', 'Back up all games']);
      const [season] = await Promise.all([page.waitForEvent('download'), exportView.getByRole('button', { name: 'Season stats CSV' }).click()]);
      expect(season.suggestedFilename()).toBe('season-stats-Sunday-Sluggers-2026.csv');
      const csv = readFileSync((await season.path())!, 'utf8');
      expect(csv.startsWith('\uFEFF"SEASON STATISTICS","Sunday Sluggers","2026","All games","2 games"')).toBe(true); // the live game is not counted (D-79)
      expect(csv).toContain('"Player","#","G","PA","AB","H","2B","3B","HR","R","RBI","BB","SF","OBP","OPS","SLG","AVG"');
    } finally {
      await context.close();
    }
  });
});
