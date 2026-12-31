import { expect, type Page } from '@playwright/test';
import { button, sync, type Scenario } from '../app.ts';
import { backupJson } from '../../../src/domain/export.ts';
import { libraryExportJson } from '../../../src/domain/library.ts';
import type { GameState } from '../../../src/domain/types.ts';
import { seasonGame, SEASON_GAMES } from '../../browser/fixtures.ts';
// Check 12 (WP-4, #123, D-87): every device signed in to the team shows the team's season from its cloud record, and a game that
// only carries the team's name never counts. The Captain and the Scorer read the QA team's season; the Scorer adds a finished game
// named like the QA team that stays on this device only; after a sync both phones show the same totals as before, equal to the
// team's Final cloud games. On a build that still groups seasons by team name, the Scorer's games played grows by one and it fails.
export interface SeasonTotals { games: number; record: string; line: string }
/** Open Stats from any screen (Setup and the game screens have no App_Nav). */
async function openStats(page: Page) {
  // Through Home, so Stats opens fresh even when it is already showing.
  await page.evaluate(() => { window.location.hash = '#/home'; });
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.evaluate(() => { window.location.hash = '#/stats'; });
  await expect(page.getByRole('group', { name: 'Stats views' })).toBeVisible();
}
const statsView = (page: Page, name: 'Season' | 'Games') => button(page.getByRole('group', { name: 'Stats views' }), name);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** Open Stats on the team's cloud season for `year` (the picker entry "<team> · <year> (N games)"; never the device-only entry). */
export async function openTeamSeason(page: Page, team: string, year: string) {
  await openStats(page);
  const picker = page.getByLabel('Team and season');
  await expect(picker.or(page.locator('.season-name'))).toBeVisible();
  if (await picker.isVisible()) {
    const option = picker.locator('option').filter({ hasText: new RegExp(`^${escape(team)} · ${year} \\(\\d+ games?\\)$`, 'u') });
    await expect(option).toHaveCount(1);
    await picker.selectOption((await option.getAttribute('value'))!);
  } else await expect(page.locator('.season-name')).toHaveText(`${team} · ${year}`);
  await statsView(page, 'Season').click();
}
/** The season's games played, record and the first batting line, as the Season view shows them (0 games: no Final game here). */
export async function seasonTotals(page: Page, team: string, year: string): Promise<SeasonTotals> {
  await openTeamSeason(page, team, year);
  const card = page.getByRole('region', { name: 'Season summary' });
  const empty = page.getByText('No Final games of this team are on this device yet.');
  await expect(card.or(empty)).toBeVisible();
  if (await empty.isVisible()) return { games: 0, record: '', line: '' };
  const kpi = (label: string) => card.locator('dl > div', { has: page.locator('dt', { hasText: label }) }).locator('dd');
  const table = page.getByRole('region', { name: 'Season batting totals' });
  return { games: Number(await kpi('Games').innerText()), record: await kpi('Record').innerText(), line: (await table.getByRole('row').nth(1).innerText()).replace(/\s+/gu, ' ') };
}
/** A finished game named like the team, in `year`, with an ID unique to the run. It is never uploaded. */
export function sameNameGame(team: string, year: string, label: string): GameState {
  const g = seasonGame({ ...SEASON_GAMES[0], id: `qa-season-dummy-${label}`, opponent: `QA dummy ${label}`, date: `${year}-01-02` });
  return { ...g, config: { ...g.config, teamName: team } };
}
/** Stats → Games → Import games (JSON), then "Keep on this device only": the game stays here and nothing is sent (D-67). */
export async function keepOnThisDevice(page: Page, game: GameState) {
  await openStats(page);
  await statsView(page, 'Games').click();
  const at = '2026-01-02T12:00:00.000Z';
  await page.getByLabel('Import games (JSON)').setInputFiles({ name: 'qa-dummy.json', mimeType: 'application/json',
    buffer: Buffer.from(libraryExportJson([{ gameId: game.config.id, savedAt: at, json: backupJson(game) }], at)) });
  const choose = page.getByRole('dialog', { name: 'Add imported games to a team' });
  // A Scorer or above is asked which team; "Keep on this device only" sends nothing.
  if (await choose.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await button(choose, 'Keep on this device only').click();
  await expect(page.getByRole('status').filter({ hasText: /^Imported 1 new game/u })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Imported / })).not.toContainText('added to');
}
/** Stats → Games for the device-only games named like the team (the picker entry "<team> · <year> (1 game) · On this device only"). */
export async function openDeviceGames(page: Page, team: string, year: string) {
  await openStats(page);
  const picker = page.getByLabel('Team and season');
  const device = picker.locator('option').filter({ hasText: new RegExp(`^${escape(team)} · ${year} \\(1 game\\) · On this device only$`, 'u') });
  await expect(device).toHaveCount(1);
  await picker.selectOption((await device.getAttribute('value'))!);
  await statsView(page, 'Games').click();
}
/** The dummy game is listed on its own, labelled "On this device only", outside the team's season. */
export async function expectDeviceOnly(page: Page, team: string, year: string, game: GameState) {
  await openDeviceGames(page, team, year);
  await expect(page.locator('.game-list .game-row')).toHaveCount(1);
  await expect(page.locator('.game-list .game-row')).toContainText(game.config.opponent);
  await expect(page.locator('.game-list .game-row')).toContainText('On this device only');
}
export const seasonCases: Scenario[] = [
  {
    check: 12, title: 'Both phones show the team’s season from its cloud record; a same-name device game never counts',
    async run(pilot) {
      const { a, b, team, teamId } = pilot;
      // The team's Final cloud games, read under the Captain's normal access: the newest season year and its count.
      const finals = await a.read<{ id: string; game_date: string | null }>('games', {
        select: 'id,game_date', team_id: `eq.${teamId}`, status: 'eq.complete', discarded_at: 'is.null', version: 'gt.0', order: 'game_date.desc',
      });
      const year = finals.find(g => g.game_date)?.game_date?.slice(0, 4) ?? String(new Date().getUTCFullYear());
      const expected = finals.filter(g => g.game_date?.startsWith(year)).length;
      await sync(a.page); await sync(b.page);
      const captain = await seasonTotals(a.page, team, year), scorer = await seasonTotals(b.page, team, year);
      expect(captain.games).toBe(expected);
      expect(scorer).toEqual(captain);
      // The Scorer keeps a finished game named like the QA team on this device only.
      const dummy = sameNameGame(team, year, pilot.opponent('season').replace(/[^A-Za-z0-9-]+/gu, '-'));
      await keepOnThisDevice(b.page, dummy);
      await sync(b.page); await sync(a.page);
      expect(await seasonTotals(b.page, team, year)).toEqual(captain);
      expect(await seasonTotals(a.page, team, year)).toEqual(captain);
      await expectDeviceOnly(b.page, team, year, dummy);
      expect(await a.read('games', { select: 'id', id: `eq.${dummy.config.id}` })).toEqual([]);
    },
  },
];
