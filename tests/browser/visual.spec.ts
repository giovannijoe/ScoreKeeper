// Visual regression: approved screenshots of the current UI (v0.7.x design system) at 390×844 and 360×800 (projects visual-390x844 / visual-360x800),
// plus a 200 % text-size variant of the key screens. Baselines live in tests/browser/__screenshots__/<project>/ and are generated ONLY by the
// "Update visual baselines" workflow in the pinned Playwright container image; they are never updated automatically.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, finishOurHalf, fixture, mercyGame, pendingGame, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { dialog, freezeClock, gameTab, openGame, restoreDuringGame, START, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import { OWLS, returningUser, SLUGGERS } from './setup-helpers.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';
import type { GameState } from '../../src/domain/types.ts';

const FULL_PAGE_CSS = 'tests/browser/visual-fullpage.css'; // relative to the repository root, where Playwright runs
/** Frozen clock, loaded under paused time so dates, timers and "saved" strings are identical on every run. */
async function open(page: Page, state: GameState) {
  await freezeClock(page);
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await openGame(page, state);
}
const largeText = (page: Page) => page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(0, 0);
}
/** Full page. The fixed bottom navigation (v0.7.1) is captured at the end of the page, not over the middle of it (see visual-fullpage.css). */
const fullPage = (page: Page, name: string) => settle(page).then(() => expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, stylePath: FULL_PAGE_CSS }));
/** A dialog or review sheet fills the viewport: capture the viewport. */
const viewport = (page: Page, name: string) => settle(page).then(() => expect(page).toHaveScreenshot(`${name}.png`));

type Screen = { name: string; build: () => GameState | null; prepare?: (page: Page) => Promise<void>; shot: 'full' | 'viewport'; large?: boolean };
const unavailableFirstBatter = (): GameState => exec(fixture(), { type: 'availability', slotId: 's0', available: false, reason: 'late' });
const lastTwoOut = (): GameState => play(play(withBases(fixture(), 0b010), 'K'), 'K');
/** v0.6 Teams screen with two saved teams, imported through the real control (fixed data and timestamp). */
async function teamsScreen(page: Page) {
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS, OWLS], '2026-11-01T10:00:00.000Z')) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
}
/** v0.8.0: three finished games in the library and an in-progress game in the active slot (the "stats" screen's game), restored in turn. */
async function statsLibrary(page: Page, view: 'Season' | 'Games') {
  for (const g of [...SEASON_GAMES.slice(1).map(seasonGame), play(play(withBases(fixture(), 0b001), 'HRI'), 'K')]) await restoreDuringGame(page, g);
  await gameTab(page, 'Stats').click();
  await page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: view, exact: true }).click();
  await expect(page.locator(view === 'Season' ? '.season-card' : '.game-list')).toBeVisible();
}
const SCREENS: Screen[] = [
  { name: 'setup', build: () => null, shot: 'full', large: true },
  { name: 'confirm-game', build: () => null, prepare: async p => { await p.getByLabel('Opponent').fill('Northside Owls'); await tap(p, 'Next · lineup →'); await tap(p, 'Next · confirm league rules →'); await expect(p.getByText('3 · League rules')).toBeVisible(); }, shot: 'full' },
  // v0.6: New Game for a returning user (saved team, saved profile with ROE). Built through the real screens, then captured from the top.
  { name: 'quick-setup', build: () => null, prepare: async p => { await returningUser(p); }, shot: 'full', large: true },
  { name: 'score-our-half-empty', build: () => fixture({ innings: 5 }), shot: 'full', large: true },
  { name: 'score-our-half-runners', build: () => withBases(fixture({ innings: 5 }), 0b101), shot: 'full' },
  { name: 'score-fence-league', build: () => withBases(fixture({ profile: 'seed-mls' }), 0b001), shot: 'full' },
  { name: 'score-absent-batter-due', build: unavailableFirstBatter, shot: 'full' },
  { name: 'review-single-runners', build: () => withBases(fixture(), 0b110), prepare: async p => { await tap(p, /^1B/); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport', large: true },
  { name: 'review-fielders-choice', build: () => withBases(fixture(), 0b011), prepare: async p => { await tap(p, /^FC/); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport' },
  { name: 'review-double-play-choices', build: () => withBases(fixture(), 0b011), prepare: async p => { await tap(p, /^GIDP/); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport' },
  { name: 'completion-three-outs', build: () => play(lastTwoOut(), 'K'), shot: 'full' },
  { name: 'opponent-live', build: () => finishOurHalf(fixture({ profile: 'seed-mls', innings: 5 })), shot: 'full', large: true },
  { name: 'opponent-quick-score', build: () => finishOurHalf(fixture({ innings: 5 })), prepare: async p => { await tap(p, 'Quick Score instead'); await expect(p.getByText('QUICK SCORE')).toBeVisible(); }, shot: 'full', large: true },
  { name: 'opponent-fence-limit', build: () => finishOurHalf(fixture({ profile: 'seed-mls', innings: 5 })), prepare: async p => { await tap(p, /^Fence HR…/); await expect(p.getByRole('region', { name: 'Opponent fence HR' })).toBeVisible(); }, shot: 'full' },
  { name: 'mercy-offer', build: mercyGame, shot: 'full' },
  { name: 'dialog-manage-lineup', build: () => fixture(), prepare: async p => { await tap(p, 'Manage lineup / substitutes'); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport', large: true },
  { name: 'dialog-game-controls', build: () => fixture({ profile: 'seed-mls', gameplay: g => ({ ...g, time: { minutes: 45, expiry: 'finish-inning' } }) }), prepare: async p => { await tap(p, 'Game ⋯'); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport', large: true },
  { name: 'dialog-end-half-early', build: () => play(fixture(), 'K'), prepare: async p => { await tap(p, /End half early/); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport' },
  { name: 'dialog-last-inning', build: () => fixture({ innings: 5 }), prepare: async p => { await tap(p, 'Call last inning'); await expect(dialog(p)).toBeVisible(); }, shot: 'viewport' },
  { name: 'stats', build: () => play(play(withBases(fixture(), 0b001), 'HRI'), 'K'), prepare: async p => { await gameTab(p, 'Stats').click(); }, shot: 'full' },
  // v0.8.0: Season (summary, filters, leaders, season batting, recent games) and Games (the game library).
  { name: 'stats-season', build: () => seasonGame(SEASON_GAMES[0]), prepare: async p => { await statsLibrary(p, 'Season'); }, shot: 'full', large: true },
  { name: 'stats-games', build: () => seasonGame(SEASON_GAMES[0]), prepare: async p => { await statsLibrary(p, 'Games'); }, shot: 'full' },
  { name: 'scorebook', build: () => play(play(withBases(fixture(), 0b001), 'HRI'), 'K'), prepare: async p => { await gameTab(p, 'Scorebook').click(); }, shot: 'full', large: true },
  { name: 'scorebook-pending-credit', build: pendingGame, prepare: async p => { await gameTab(p, 'Scorebook').click(); }, shot: 'full' },
  // v0.7.2: the More view (exports, new game, backup file), reached from the bottom bar.
  { name: 'more', build: () => play(fixture(), 'K'), prepare: async p => { await gameTab(p, 'More').click(); await expect(p.getByRole('region', { name: 'Export' })).toBeVisible(); }, shot: 'full', large: true },
  { name: 'game-final', build: () => exec(exec(play(fixture({ innings: 1 }), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' }), { type: 'endHalf', reason: 'early', note: 'agreed' }), shot: 'full' },
  // v0.7.2: a roster row's ⋮ menu, open (Move up / down, bench, Remove).
  // v0.8.1: the Lineup page (rosters with drag grips), and HR(F) over the fence limit in a league where that is an out.
  { name: 'setup-lineup', build: () => null, prepare: async p => { await tap(p, 'Next · lineup →'); await expect(p.getByRole('heading', { name: '2 · Lineup' })).toBeVisible(); }, shot: 'full', large: true },
  { name: 'score-over-limit', build: () => play(fixture({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'fixed', total: 1, penalty: 'dead-ball-out' } }) }), 'HR'), shot: 'full' },
  { name: 'setup-row-menu', build: () => null, prepare: async p => { await tap(p, 'Next · lineup →'); await p.locator('details.row-menu', { has: p.getByRole('button', { name: 'Remove Giovanni', includeHidden: true }) }).locator('summary').click(); await expect(p.getByRole('button', { name: 'Remove Giovanni' })).toBeVisible(); }, shot: 'full' },
  { name: 'teams', build: () => null, prepare: async p => { await teamsScreen(p); }, shot: 'full' },
  { name: 'team-edit', build: () => null, prepare: async p => { await teamsScreen(p); await tap(p, 'Edit Sluggers'); await expect(p.getByRole('region', { name: 'Edit team' })).toBeVisible(); }, shot: 'full', large: true },
];

for (const screen of SCREENS) {
  for (const large of screen.large ? [false, true] : [false]) {
    const name = `${screen.name}${large ? '-text200' : ''}`;
    test(name, async ({ page }) => {
      const state = screen.build();
      if (state) await open(page, state);
      else { await freezeClock(page); await page.clock.pauseAt(new Date(START.getTime() + 1000)); await page.goto('./'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible(); }
      await screen.prepare?.(page);
      if (large) await largeText(page);
      await (screen.shot === 'full' ? fullPage : viewport)(page, name);
    });
  }
}
