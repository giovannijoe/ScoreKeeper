// Visual regression, reduced in v0.9.2 ("option B") to a few stable core screens at 390x844 and 360x800 (projects visual-390x844 and
// visual-360x800) while a visual redesign is planned: pixel baselines of screens that will be restyled only slow a release down.
// What a dropped screenshot used to cover is still checked by the functional, walkthrough, accessibility and database suites (labels,
// structure, 44 px touch targets, no sideways overflow at 360 px and 200 % text). 8 screens per size here plus the 7 cloud screens in
// cloud-visual.spec.ts = 30 baselines. Baselines live in tests/browser/__screenshots__/<project>/ and are generated ONLY by the
// "Update visual baselines" workflow in the pinned Playwright container image; they are never updated automatically.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { START, freezeClock, gameTab, openGame, openGameStats, restoreDuringGame, tap } from './support.ts';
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

type Screen = { name: string; build: () => GameState | null; prepare?: (page: Page) => Promise<void>; shot: 'full' | 'viewport'; large?: boolean | 'only' };
/** v0.6 Teams screen with two saved teams, imported through the real control (fixed data and timestamp). */
async function teamsScreen(page: Page) {
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS, OWLS], '2026-11-01T10:00:00.000Z')) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
}
/** v0.8.0: three finished games in the library and an in-progress game in the active slot (the "stats" screen's game), restored in turn. */
async function statsLibrary(page: Page, view: 'Season' | 'Games') {
  for (const g of [...SEASON_GAMES.slice(1).map(seasonGame), play(play(withBases(fixture(), 0b001), 'HRI'), 'K')]) await restoreDuringGame(page, g);
  await openGameStats(page);
  await page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: view, exact: true }).click();
  // D-87 (v1.3.2): signed out there is no season, so the Season view shows its sentence instead of the season card.
  await expect(view === 'Season' ? page.getByRole('region', { name: 'Season' }).getByText('Season statistics are for cloud teams.') : page.locator('.game-list')).toBeVisible();
}
const SCREENS: Screen[] = [
  { name: 'setup', build: () => null, shot: 'full', large: true },
  { name: 'score-our-half-empty', build: () => fixture({ innings: 5 }), shot: 'full', large: 'only' },
  { name: 'score-our-half-runners', build: () => withBases(fixture({ innings: 5 }), 0b101), shot: 'full' },
  { name: 'stats-season', build: () => seasonGame(SEASON_GAMES[0]), prepare: async p => { await statsLibrary(p, 'Season'); }, shot: 'full' },
  { name: 'scorebook', build: () => play(play(withBases(fixture(), 0b001), 'HRI'), 'K'), prepare: async p => { await gameTab(p, 'Scorebook').click(); }, shot: 'full' },
  { name: 'more', build: () => play(fixture(), 'K'), prepare: async p => { await gameTab(p, 'More').click(); await expect(p.getByRole('region', { name: 'Export' })).toBeVisible(); }, shot: 'full' },
  { name: 'teams', build: () => null, prepare: async p => { await teamsScreen(p); }, shot: 'full' },
];

for (const screen of SCREENS) {
  for (const large of screen.large === 'only' ? [true] : screen.large ? [false, true] : [false]) {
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
