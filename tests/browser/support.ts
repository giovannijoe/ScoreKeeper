import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { backup } from './fixtures.ts';
import { importBackup } from '../../src/domain/export.ts';
import type { GameplayRules, GameState } from '../../src/domain/types.ts';

/** Fixed wall-clock start for every test, so timers and "saved at" values are repeatable. Matches the engine fixtures' event timestamp. */
export const START = new Date('2026-11-18T23:00:00.000Z');

/** Install a controllable clock BEFORE the page loads (timers only move when the test advances them). */
export async function freezeClock(page: Page, time: Date = START): Promise<void> { await page.clock.install({ time }); }

/** Load a prepared game through the real Restore control, exactly as a scorekeeper would from a backup file. */
export async function openGame(page: Page, state: GameState): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(backup(state)) });
  await expect(page.getByText('● Saved on this device')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
}
export const readFixture = (path: string): string => readFileSync(path, 'utf8');

export const dialog = (page: Page): Locator => page.getByRole('dialog');
/** v0.9.2: offline readiness left the status strip (observation 6: it was noise during scoring) and is stated in About. Opens About, waits for "ready". */
export async function offlineReady(page: Page, timeout = 20_000): Promise<void> {
  const about = page.locator('details.about');
  if (!(await about.evaluate(d => (d as HTMLDetailsElement).open))) await about.locator('summary').click();
  await expect(page.getByText(/^Works offline: ready/)).toBeVisible({ timeout });
}
/** Tap a button by accessible name (regex or string). */
export const tap = (page: Page, name: string | RegExp, options: { exact?: boolean } = {}): Promise<void> => page.getByRole('button', { name, ...options }).first().click();
/** Wait for the device save to settle, without requiring success or waiting for cloud sync. */
async function waitForLocalSaveToSettle(page: Page): Promise<void> {
  await expect(page.locator('.status-strip .status-pill').first()).not.toHaveText('◌ Saving locally…');
}
/** Scoreboard numbers from the header (home team order is always Us then Them). */
export async function score(page: Page): Promise<{ us: string; them: string }> {
  // v0.8.1: the scoreboard is on the Score view only; read it there.
  if (await page.locator('.scoreline').count() === 0 && await page.getByRole('navigation', { name: 'Game views' }).count()) await gameTab(page, 'Score').click();
  await waitForLocalSaveToSettle(page);
  const values = await page.locator('.scoreline strong').allInnerTexts();
  return { us: values[0], them: values[1] };
}
export async function halfStat(page: Page, index: 0 | 1 | 2): Promise<string> {
  await waitForLocalSaveToSettle(page);
  return page.locator('.half-summary .value, .opponent-cap b').nth(index).innerText();
}
export const savedBar = (page: Page): Locator => page.locator('.saved-play-bar');
/** v0.7.2: roster row actions (move up / down, bench, remove) live in each row's ⋮ menu. Opens the menu holding the button, then taps it. */
export async function rowAction(page: Page, name: string): Promise<void> {
  // v0.8.1: Setup rosters are on the Lineup page; move there first when the Game page is showing.
  const toLineup = page.getByRole('button', { name: 'Next · lineup →' });
  if (await toLineup.isVisible()) { await toLineup.click(); await expect(page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible(); }
  const menu = page.locator('details.row-menu', { has: page.getByRole('button', { name, exact: true, includeHidden: true }) }); // closed menus hide their buttons
  if (!(await menu.evaluate(d => (d as HTMLDetailsElement).open))) await menu.locator('summary').click();
  await page.getByRole('button', { name, exact: true }).click();
}
export const gameTab = (page: Page, name: 'Score' | 'Box Score' | 'Scorebook' | 'Teams' | 'More') => page.getByRole('navigation', { name: 'Game views' }).getByRole('button', { name, exact: true });
export async function openGameStats(page: Page) {
  await gameTab(page, 'More').click();
  await page.getByRole('button', { name: 'Season stats & past games', exact: true }).click();
}

/** Read the persisted active game straight from IndexedDB (proves a change was saved, not only displayed). */
export async function storedEventCount(page: Page): Promise<number> {
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const get = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').get('active'); get.onsuccess = () => { open.result.close(); resolve(JSON.parse(get.result.json).events.length); }; };
  }));
}

/** One player's row from Box Score, keyed by column header (PA, AB, H, 2B, RBI, ...). Returns to the Score tab afterwards. */
export async function statsRow(page: Page, name: string): Promise<Record<string, string>> {
  await gameTab(page, 'Box Score').click();
  await page.getByRole('button', { name: 'More columns', exact: true }).click();
  await page.getByText('Plate appearances, BB2 and HR breakdown', { exact: true }).click();
  const result: Record<string, string> = {};
  for (const label of ['Game batting totals', 'Game batting breakdown']) {
    const table = page.getByRole('region', { name: label });
    const headers = await table.getByRole('columnheader').allInnerTexts();
    const cells = await table.getByRole('row', { name: new RegExp(`^${name}\\b`) }).getByRole('cell').allInnerTexts();
    headers.slice(1).forEach((field, i) => { result[field] = cells[i]; });
  }
  await gameTab(page, 'Score').click();
  return result;
}
/** Read the persisted active game from IndexedDB and replay it with the real engine (import), so tests assert saved outcomes, not only the screen. */
export async function storedGame(page: Page): Promise<GameState> {
  const json = await page.evaluate(() => new Promise<string>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const get = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').get('active'); get.onsuccess = () => { open.result.close(); resolve(get.result.json); }; };
  }));
  const restored = importBackup(json);
  if (!restored.ok) throw new Error(`Stored game failed replay: ${restored.error.message}`);
  return restored.state;
}
/** Profile versions saved on this device (the 'profiles' store), keyed as the app keys them. */
export async function storedProfiles(page: Page): Promise<{ profileId: string; version: number; name: string; gameplay: GameplayRules }[]> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const get = open.result.transaction('profiles', 'readonly').objectStore('profiles').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
  }));
}
/** The game id in the active slot, read from IndexedDB. */
export async function storedActiveId(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const get = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').get('active'); get.onsuccess = () => { open.result.close(); resolve(JSON.parse(get.result.json).config.id); }; };
  }));
}
/** v0.8.0: restore another backup during a game (More → Restore, accepting the replace prompt). The replaced game stays in the library. */
export async function restoreDuringGame(page: Page, state: GameState): Promise<void> {
  await gameTab(page, 'More').click();
  page.once('dialog', d => { void d.accept(); });
  await page.locator('input[type=file]').setInputFiles({ name: `${state.config.id}.json`, mimeType: 'application/json', buffer: Buffer.from(backup(state)) });
  await expect.poll(() => storedActiveId(page)).toBe(state.config.id);
  await expect(page.getByText('● Saved on this device')).toBeVisible();
}
/** v0.8.0: a library of the given finished games plus `active` in the active slot (each restored in turn, oldest first). */
export async function openWithLibrary(page: Page, games: readonly GameState[], active: GameState): Promise<void> {
  await openGame(page, games[0] ?? active);
  for (const g of [...games.slice(1), ...(games.length ? [active] : [])]) await restoreDuringGame(page, g);
}
