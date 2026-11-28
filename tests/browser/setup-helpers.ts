// Shared Setup / Confirm Game screen helpers for the setup and confirm-game specs.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { tap, gameTab } from './support.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';
// v0.8.1: the rosters are on the Lineup page; these find them on either page (reading works while the page is hidden; tapping needs toLineup).
export const batters = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Batting order', exact: true, includeHidden: true }) }).locator('ol.roster-list > li');
export const bench = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Bench', exact: true, includeHidden: true }) }).locator('ol.roster-list > li');
/** Names currently typed into a roster list, in on-screen order. */
export const names = (rows: ReturnType<typeof batters>) => rows.locator('input:not(.jersey)').evaluateAll(inputs => inputs.map(i => (i as HTMLInputElement).value));
/** v0.7.2: "We are" is an Away / Home pill (two buttons in a group) instead of a select. */
export const sideButton = (page: Page, side: 'home' | 'away') => page.getByRole('group', { name: 'We are' }).getByRole('button', { name: side === 'home' ? 'Home · bat bottom' : 'Away · bat top' });
export async function openSetup(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.getByLabel('Opponent').fill('Northside Owls');
  await page.getByLabel('Game date').fill('2026-11-18');
}
/** v0.8.1: Setup has two pages, Game then Lineup. Moves from the Game page to the Lineup page (a no-op when already there). */
export async function toLineup(page: Page): Promise<void> {
  if (await page.getByRole('heading', { name: '2 · Lineup' }).isVisible()) return;
  await tap(page, 'Next · lineup →');
  await expect(page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible();
}
/** v0.8.1: the coed switch is on the Game page. Turns it on from either page and comes back to the Lineup page if that is where it started. */
export async function coedOn(page: Page): Promise<void> {
  const box = page.getByRole('checkbox', { name: /Coed game/ });
  if (await box.isVisible()) { await box.check(); return; }
  await tap(page, '← Game'); await box.check(); await toLineup(page);
}
export async function toConfirm(page: Page): Promise<void> {
  await toLineup(page);
  await tap(page, 'Next · confirm league rules →');
  await expect(page.getByRole('heading', { name: '3 · League rules' })).toBeVisible();
}
/** Confirm screen → Start, with the one required per-game choice (ROE) made. */
export async function startGame(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await expect(page.getByText('● Saved on this device')).toBeVisible();
}
/** v0.6: Confirm Game opens on a compact summary; the detailed rule editor is behind Edit rules. */
export async function openRules(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit rules' }).click();
  await expect(page.getByRole('button', { name: 'Done editing rules' })).toBeVisible();
}

// ---- v0.6 Task 4: a returning user, built through the real screens (import a team, start one game from it with a saved profile). ----
const AT = '2026-11-01T10:00:00.000Z';
const pl = (id: string, name: string, number: string, category: 'M' | 'F', active = true) => ({ id, name, number, category, active });
/** Sluggers: default lineup Bo, Ann, Cy, Di (Ed and Flo on the bench); preset "Night": Di, Flo, Ed, Ann (Bo, Cy on the bench). Gus inactive. */
export const SLUGGERS: Team = { teamId: 'team-sluggers', name: 'Sluggers', createdAt: AT, updatedAt: AT,
  players: [pl('a', 'Ann', '7', 'F'), pl('b', 'Bo', '12', 'M'), pl('c', 'Cy', '3', 'M'), pl('d', 'Di', '9', 'F'), pl('e', 'Ed', '21', 'M'), pl('f', 'Flo', '5', 'F'), pl('g', 'Gus', '44', 'M', false)],
  defaultLineup: { lineup: ['b', 'a', 'c', 'd'], bench: ['e', 'f'] }, presets: [{ id: 'preset-night', name: 'Night', lineup: ['d', 'f', 'e', 'a'], bench: ['b', 'c'] }] };
export const OWLS: Team = { teamId: 'team-owls', name: 'Owls B', createdAt: AT, updatedAt: AT, players: [pl('o1', 'Oli', '1', 'M'), pl('o2', 'Ora', '2', 'F')] };
export async function importTeams(page: Page, teams: Team[] = [SLUGGERS, OWLS]): Promise<void> {
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson(teams, AT)) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
  await tap(page, '← Back to setup');
}
/** First game: Sluggers (default lineup unless `preset`), coed, home, MLS rules saved as "Friday Rec" with ROE ON. Leaves the page on the NEW game's setup. */
export async function returningUser(page: Page, opts: { preset?: string; side?: 'home' | 'away' } = {}): Promise<void> {
  await openSetup(page);
  await importTeams(page);
  await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 6 active' });
  if (opts.preset) { await toLineup(page); await page.getByRole('combobox', { name: /^Lineup/ }).selectOption({ label: opts.preset }); await tap(page, '← Game'); }
  await sideButton(page, opts.side ?? 'home').click();
  await page.getByRole('checkbox', { name: /Coed game/ }).check();
  await toConfirm(page);
  await page.getByLabel('League profile').selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE ON' }).click();
  await page.getByText('Save these rules as a profile version').click();
  await page.getByLabel('New profile name (clone)').fill('Friday Rec');
  await tap(page, 'Save as new profile');
  await expect(page.getByRole('status').filter({ hasText: 'Saved Friday Rec v1.' })).toBeVisible();
  await tap(page, 'Start game →');
  await expect(page.getByText('● Saved on this device')).toBeVisible();
  page.once('dialog', d => void d.accept());
  await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
  await expect(page.getByText('Quick setup', { exact: true })).toBeVisible();
}
