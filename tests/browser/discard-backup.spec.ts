// v0.8.1: Discard a game (in progress or finished) and back up or import every saved game as one file.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { exec, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { dialog, freezeClock, gameTab, openGame, openWithLibrary, tap } from './support.ts';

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
    await gameTab(page, 'Stats').click(); await view(page, 'Games').click();
    const [download] = await Promise.all([page.waitForEvent('download'), tap(page, 'Back up all games')]);
    expect(download.suggestedFilename()).toMatch(/^diamond-ledger-games-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(readFileSync((await download.path())!, 'utf8'));
    expect(file.kind).toBe('diamond-ledger-games-1');
    expect(file.games.map((g: { gameId: string }) => g.gameId).sort()).toEqual(['fixture-game', 'season-1', 'season-2']);

    const fresh = await browser.newPage();
    await freezeClock(fresh); await openGame(fresh, play(fixture(), 'K')); // the same game is in progress there
    await gameTab(fresh, 'Stats').click(); await view(fresh, 'Games').click();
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
