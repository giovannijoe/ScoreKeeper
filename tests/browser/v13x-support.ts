// v1.3.x team and game navigation (WP-6, WP-7): helpers shared by the red-first specs v13x-game-page, v13x-team-screen and
// v13x-return-to-scoring (.kiro/specs/v1.3.x-team-game-navigation/requirements.md). The locators below name the accessible
// contracts that the requirements fix (design-system section 10); renaming one changes these helpers and the requirements together.
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { allow, cloudEvents, makeTeam, openAccount, pill, signIn } from './cloud-support.ts';
import { backupJson } from '../../src/domain/export.ts';
import { libraryExportJson } from '../../src/domain/library.ts';
import type { GameState } from '../../src/domain/types.ts';
import { toConfirm, toLineup } from './setup-helpers.ts';
import { dialog, tap } from './support.ts';

export const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
export const gameNav = (page: Page) => page.getByRole('navigation', { name: 'Game views' });
export const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') => appNav(page).getByRole('link', { name, exact: true });
export const scoreRegion = (page: Page) => page.getByRole('region', { name: 'Score', exact: true });
export const teamSections = (page: Page) => page.getByRole('group', { name: 'Team sections' });
export const teamSection = (page: Page, name: 'Overview' | 'Roster' | 'Games' | 'Access') => teamSections(page).getByRole('button', { name, exact: true });
export const teamPrimary = (page: Page) => page.locator('section[aria-labelledby="team-overview-heading"] button.primary.big.full:visible');

// Requirement 6: the Game page.
export const gamePage = (page: Page) => page.getByRole('region', { name: 'Game page' });
export const gamePageViews = (page: Page) => page.getByRole('group', { name: 'Game page views' });
export const gamePageView = (page: Page, name: 'Summary' | 'Play-by-play' | 'Game file') => gamePageViews(page).getByRole('button', { name, exact: true });
export const gamePageBack = (page: Page) => gamePage(page).getByRole('button', { name: '← Back' });
export const playByPlay = (page: Page) => page.getByRole('region', { name: 'Play-by-play' });
export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const gamePageUrl = (gameId: string, view: 'summary' | 'plays' | 'file' = 'summary') =>
  new RegExp(`#/games/${escapeRe(encodeURIComponent(gameId))}/${view}$`);
export const gamePageHref = (gameId: string, view: 'summary' | 'plays' | 'file' = 'summary') => `./#/games/${encodeURIComponent(gameId)}/${view}`;
export const statsView = (page: Page, name: 'Season' | 'Games') => page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name, exact: true });
/** Whether this device's scoring slot holds a game (the IndexedDB 'active' snapshot). */
export const hasActiveGame = (page: Page): Promise<boolean> => page.evaluate(() => new Promise<boolean>((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4'); open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains('snapshots')) { db.close(); resolve(false); return; }
    const r = db.transaction('snapshots', 'readonly').objectStore('snapshots').get('active');
    r.onsuccess = () => { db.close(); resolve(r.result !== undefined); };
  };
}));
/** The keys of every saved game copy on this device (the library), sorted. */
export const libraryKeys = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4'); open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains('snapshots')) { db.close(); resolve([]); return; }
    const r = db.transaction('snapshots', 'readonly').objectStore('snapshots').getAllKeys();
    r.onsuccess = () => { db.close(); resolve((r.result as IDBValidKey[]).map(String).filter(k => k !== 'active').sort()); };
  };
}));
/** Requirement 26: the Return to scoring bar. */
export const returnBar = (page: Page) => page.getByRole('button', { name: /^Return to scoring · / });

/** The current hash's team ID on a team screen (`#/teams/<id>/<section>`). */
export function teamIdFrom(page: Page): string {
  const match = /#\/teams\/([^/]+)\//.exec(page.url());
  if (!match) throw new Error(`not on a team screen: ${page.url()}`);
  return decodeURIComponent(match[1]);
}
export async function goHome(page: Page) {
  if (await appNav(page).isVisible()) await appLink(page, 'HOME').click();
  else await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
}
export async function syncNow(page: Page) {
  await openAccount(page);
  await tap(page, 'Sync now');
}
export async function syncedCloudTeam(page: Page, address: string, team: string) {
  await allow(page, address);
  await signIn(page, address);
  await makeTeam(page, team);
  await syncNow(page);
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
/** Opens the team from Home → My Teams (an entry path that exists today) and returns its team ID. */
export async function openTeamFromHome(page: Page, team: string): Promise<string> {
  await goHome(page);
  const item = page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('listitem').filter({ hasText: team });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await item.getByRole('button', { name: `Open ${team}` }).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await expect(teamSections(page)).toBeVisible();
  return teamIdFrom(page);
}
/** Ends the open game with its actual score, as the scorer (Game ⋯ → End game). */
export async function endGame(page: Page) {
  await tap(page, 'Game ⋯');
  const ending = dialog(page);
  await ending.getByRole('button', { name: 'End game', exact: true }).click();
  await ending.getByRole('button', { name: /^Keep actual score/ }).click();
  await ending.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
  await ending.getByRole('button', { name: 'End Game', exact: true }).click();
  await expect(page.getByText('Final', { exact: true })).toBeVisible();
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
/** The Captain (role `owner`) invites `address` from Account → Team access and returns the code. */
export async function invite(page: Page, address: string, role: 'owner' | 'co_captain' | 'scorer' | 'viewer'): Promise<string> {
  await openAccount(page);
  await tap(page, 'Team access');
  const access = page.locator('.team-access');
  await expect(access).toBeVisible();
  await access.getByLabel('Their email').fill(address);
  await access.getByLabel('Invite as').selectOption(role);
  await tap(page, 'Create invitation');
  const code = access.getByLabel('Code to send');
  await expect(code).toBeVisible();
  return code.inputValue();
}
/** A Standard User (no League Admin) signs in and joins with `code`. */
export async function join(page: Page, address: string, code: string, team: string, role: 'Captain' | 'Co-Captain' | 'Scorer' | 'Viewer') {
  await allow(page, address, false);
  await signIn(page, address);
  await page.getByLabel('Invitation code').fill(code);
  await tap(page, 'Join', { exact: true });
  await tap(page, 'Join this team');
  await expect(page.getByText(`You joined ${team} as ${role}.`)).toBeVisible({ timeout: 30_000 });
}
/** Discards the named Final for the whole team from Stats → Games, whose row opens the Game page (D-91), accepting the team prompt. */
export async function discardForTeam(page: Page, opponent: string) {
  await page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(opponent) }).first().click();
  const discard = gamePage(page).getByRole('button', { name: 'Discard for the team', exact: true });
  await expect(discard).toBeEnabled();
  page.once('dialog', d => { void d.accept(); });
  await discard.click();
  await expect(page.getByRole('status').filter({ hasText: 'for the team.' })).toBeVisible({ timeout: 30_000 });
}
/** Schedules a plan from the team's Games section and syncs it (as `schedulePlan` in v096-team-dashboard.spec.ts). */
export async function schedulePlan(page: Page, team: string, opponent: string, date: string) {
  await openTeamFromHome(page, team);
  await teamSection(page, 'Games').click();
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill(opponent);
  await editor.getByLabel('Game date').fill(date);
  await tap(page, 'Save scheduled game');
  await expect(page.getByRole('list', { name: 'Upcoming games' })).toContainText(opponent);
  await syncNow(page);
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
/** Starts the team's next plan from its Overview main action through Setup (as `startPreparedGame` in v096-team-dashboard.spec.ts). */
export async function startPreparedGame(page: Page, team: string, opponent: string) {
  await openTeamFromHome(page, team);
  await tap(page, 'Start Scoring');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await expect(page.getByLabel('Opponent')).toHaveValue(opponent);
  await toLineup(page);
  await toConfirm(page);
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(scoreRegion(page)).toBeVisible();
}
/** The text of the Score view, which names the batter, runners, outs, inning and score; equal text means the same game state. */
export const scoreText = async (page: Page): Promise<string> => scoreRegion(page).innerText();
export async function expectNoDialog(page: Page, during: () => Promise<void>) {
  let opened = false;
  const seen = () => { opened = true; };
  page.on('dialog', seen);
  try { await during(); } finally { page.off('dialog', seen); }
  expect(opened, 'no prompt is shown').toBe(false);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
export const listItem = (list: Locator, text: string | RegExp) => list.getByRole('listitem').filter({ hasText: text });
/** v1.3.2 (D-87): a games file for "Import games (JSON)". */
export const gamesFile = (games: readonly GameState[]) => ({ name: 'games.json', mimeType: 'application/json',
  buffer: Buffer.from(libraryExportJson(games.map(g => ({ gameId: g.config.id, savedAt: '2026-11-20T12:00:00.000Z', json: backupJson(g) })), '2026-11-20T12:00:00.000Z')) });
/** v1.3.2 (D-87): a signed-in League Admin with a cloud team whose record holds `games` (imported from the team's Games, D-67), synced,
 *  so the team's season counts them. Game IDs must be unique to the run: the cloud simulator is shared by every spec. */
export async function teamWithGames(page: Page, address: string, team: string, games: readonly GameState[]) {
  await allow(page, address);
  await signIn(page, address);
  await makeTeam(page, team);
  await syncNow(page);
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
  await openTeamFromHome(page, team);
  await teamSection(page, 'Games').click();
  await page.getByLabel('Import games (JSON)').setInputFiles(gamesFile(games));
  await expect(page.getByRole('status').filter({ hasText: /^Imported / })).toContainText(`${games.length} added to ${team}`);
  for (const g of games) await expect.poll(() => cloudEvents(page, g.config.id), { timeout: 30_000 }).toBe(g.events.length);
  await syncNow(page);
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
/** v1.3.2 (D-87): Stats on the cloud team's season for `year`, by the picker entry "<team> · <year> (N games)" when there is a picker. */
export async function openCloudSeason(page: Page, team: string, year = '2026') {
  // Through Home, so Stats opens fresh (filters, sort and category reset) even when it is already showing.
  await page.evaluate(() => { window.location.hash = '#/home'; });
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.evaluate(() => { window.location.hash = '#/stats'; });
  const picker = page.getByLabel('Team and season');
  await expect(picker.or(page.locator('.season-name'))).toBeVisible();
  if (await picker.isVisible()) {
    const option = picker.locator('option').filter({ hasText: new RegExp(`^${escapeRe(team)} · ${year} \\(\\d+ games?\\)$`, 'u') });
    await picker.selectOption((await option.getAttribute('value'))!);
  }
  await statsView(page, 'Season').click();
  await expect(page.getByRole('region', { name: 'Season summary' })).toBeVisible({ timeout: 30_000 });
}
