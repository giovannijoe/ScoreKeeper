// v0.7.2 setup and lineup layout (UX Phases 3 and 4). Pins the release's promises on real screens:
//  1. Setup: the progress bar, the Away / Home pill, the -/+ steppers (clamped), the switches and the sticky Next set up a real game.
//  2. Roster rows: one ⋮ menu per row holds Move up / down, bench and Remove; one menu open at a time; Escape or a tap outside closes it.
//  3. The bottom bar has five views. More holds the exports, Set up a new game and Restore. Teams during a game never changes the game.
//  4. At 360 x 800 with 200 % text: no word is broken across two lines and nothing scrolls sideways on Setup, quick setup, Confirm Game,
//     Teams, Edit team, the More view and an open row menu.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, fixture, play } from './fixtures.ts';
import { freezeClock, gameTab, openGame, storedEventCount, storedGame, tap } from './support.ts';
import { openSetup, OWLS, returningUser, sideButton, SLUGGERS, startGame, toConfirm, coedOn, toLineup } from './setup-helpers.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';

const steps = (page: Page) => page.getByRole('list', { name: 'Setup steps' }).getByRole('listitem');
const nextButton = (page: Page) => page.getByRole('button', { name: 'Next · confirm league rules →' });
const openMenus = (page: Page) => page.locator('details.row-menu[open]');
const menuOf = (page: Page, player: string) => page.locator('details.row-menu', { has: page.getByRole('button', { name: `Remove ${player}`, includeHidden: true }) });
const importTwoTeams = (page: Page) => page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS, OWLS], '2026-11-01T10:00:00.000Z')) });

/** Every word (split at spaces, hyphens, dashes and slashes) whose rendered boxes sit on more than one line. Same probe as scoring-layout.spec.ts. */
const brokenWords = (page: Page): Promise<string[]> => page.evaluate(() => {
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement, text = n.textContent ?? '';
    if (!el || el.closest('[aria-hidden="true"], .sr-only, .table-scroll')) continue;
    for (const m of text.matchAll(/[^\s\-–—/]+/g)) {
      if (m[0].length < 2) continue;
      const range = document.createRange(); range.setStart(n, m.index!); range.setEnd(n, m.index! + m[0].length);
      const tops = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0).map(r => Math.round(r.top));
      if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 2) out.push(`"${m[0]}" in <${el.tagName.toLowerCase()} class="${el.className}">`);
    }
  }
  return [...new Set(out)];
});
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('v0.7.2 setup', () => {
  test('the progress bar marks Game and Lineup on Setup and League rules on Confirm Game', async ({ page }) => {
    await openSetup(page);
    await expect(steps(page)).toHaveText(['Game', 'Lineup', 'League rules']);
    await expect(steps(page).nth(0)).toHaveAttribute('aria-current', 'step');
    await toConfirm(page);
    await expect(steps(page).nth(2)).toHaveAttribute('aria-current', 'step');
    await expect(steps(page).nth(0)).not.toHaveAttribute('aria-current', 'step');
  });

  test('Away / Home, the innings and run-cap steppers (clamped) and the coed switch set the game that starts', async ({ page }) => {
    await openSetup(page);
    await expect(sideButton(page, 'away')).toHaveAttribute('aria-pressed', 'true');
    await sideButton(page, 'home').click();
    await expect(sideButton(page, 'home')).toHaveAttribute('aria-pressed', 'true');
    await expect(sideButton(page, 'away')).toHaveAttribute('aria-pressed', 'false');
    const innings = page.getByLabel('Scheduled innings'), cap = page.getByLabel('Run cap / half');
    await expect(innings).toHaveValue('7');
    for (let i = 0; i < 6; i++) await tap(page, 'Fewer innings');
    await expect(innings).toHaveValue('1');
    await expect(page.getByRole('button', { name: 'Fewer innings' }), 'cannot go below 1').toBeDisabled();
    for (let i = 0; i < 5; i++) await tap(page, 'More innings');
    await expect(innings).toHaveValue('6');
    await innings.fill('12');
    await expect(page.getByRole('button', { name: 'More innings' }), 'cannot go above 12').toBeDisabled();
    await innings.fill('6');
    await tap(page, 'Higher run cap');
    await expect(cap).toHaveValue('6');
    await expect(page.locator('.mf-toggle')).toHaveCount(0);
    await coedOn(page);
    await expect(page.locator('.mf-toggle'), 'coed shows M / F on every lineup and bench row').toHaveCount(11);
    await page.getByRole('checkbox', { name: /Coed game/ }).uncheck();
    await toConfirm(page);
    await startGame(page);
    const game = await storedGame(page);
    expect(game.config.side).toBe('home');
    expect([game.config.league.gameplay.innings, game.config.league.gameplay.runCap]).toEqual([6, 6]);
  });

  test('Next stays on screen while scrolling the setup form at 390 x 844', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    const height = page.viewportSize()!.height;
    for (const y of [0, 900, 1800]) {
      await page.evaluate(top => window.scrollTo(0, top), y);
      const box = (await nextButton(page).boundingBox())!;
      expect(box.y, `Next visible at scroll ${y}`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `Next above the bottom edge at scroll ${y}`).toBeLessThanOrEqual(height);
    }
  });
});

test.describe('v0.7.2 roster rows', () => {
  test('the ⋮ menu holds Move up / down, bench and Remove; one menu is open at a time; Escape and a tap outside close it', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    const giovanni = menuOf(page, 'Giovanni');
    await giovanni.locator('summary').click();
    for (const name of ['Move Giovanni up', 'Move Giovanni down', 'Move Giovanni to bench', 'Remove Giovanni']) {
      const box = (await giovanni.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.height, `${name} is at least 44px tall`).toBeGreaterThanOrEqual(43);
    }
    await menuOf(page, 'Casey').locator('summary').click(); // a row the open menu does not cover
    await expect(openMenus(page)).toHaveCount(1);
    await expect(menuOf(page, 'Casey')).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(openMenus(page)).toHaveCount(0);
    await expect(menuOf(page, 'Casey').locator('summary')).toBeFocused();
    await menuOf(page, 'Alex').locator('summary').click();
    await page.getByRole('heading', { name: 'Batting order', exact: true }).click();
    await expect(openMenus(page)).toHaveCount(0);
  });

  test('a menu action applies and closes the menu; focus returns to that row\'s ⋮; the row keeps its own number', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    await menuOf(page, 'Giovanni').locator('summary').click();
    await page.getByRole('button', { name: 'Move Giovanni up', exact: true }).click();
    await expect(openMenus(page)).toHaveCount(0);
    await expect(menuOf(page, 'Giovanni').locator('summary')).toBeFocused();
    await expect(page.getByLabel('Batting order 1 name')).toHaveValue('Giovanni');
    await expect(page.getByLabel('Batting order 1 number')).toHaveValue('24');
  });

  test('the team monogram follows the team name', async ({ page }) => {
    await openSetup(page);
    await expect(page.locator('.team-identity .monogram')).toHaveText('SS');
    await page.getByLabel('Our team').fill('Owls');
    await expect(page.locator('.team-identity .monogram')).toHaveText('OW');
  });
});

test.describe('v0.7.2 bottom bar', () => {
  test('five views; the exports, Set up a new game and Restore are in More, not on the Score view', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await expect(page.getByRole('navigation', { name: 'Game views' }).getByRole('button')).toHaveText(['Score', 'Box Score', 'Scorebook', 'Teams', 'More']);
    await expect(page.getByRole('region', { name: 'Export' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Set up a new game' })).toHaveCount(0);
    await gameTab(page, 'More').click();
    await expect(gameTab(page, 'More')).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Batting stats CSV', 'Play-by-play CSV', 'Innings CSV', 'Back up all games', 'Set up a new game']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    // D-87: a guest has no season, so no season file (a cloud team's game offers it: discard-backup.spec.ts).
    await expect(page.getByRole('button', { name: 'Season stats CSV', exact: true })).toHaveCount(0);
    await expect(page.locator('input[type=file]')).toHaveCount(1);
  });

  test('a finished game links to More (backups, exports, new game)', async ({ page }) => {
    await openGame(page, exec(exec(play(fixture({ innings: 1 }), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' }), { type: 'endHalf', reason: 'early', note: 'agreed' }));
    await tap(page, 'Export or start a new game →');
    await expect(gameTab(page, 'More')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Export' })).toBeVisible();
  });

  test('Teams during a game: importing teams never changes the game in progress', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    const before = await storedGame(page), events = await storedEventCount(page);
    await gameTab(page, 'Teams').click();
    await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
    await importTwoTeams(page);
    await expect(page.getByRole('status').filter({ hasText: /Imported 2 new/ })).toBeVisible();
    await tap(page, '← Back to score');
    await expect(page.getByRole('region', { name: 'Scoring' })).toBeVisible();
    expect(await storedEventCount(page)).toBe(events);
    expect((await storedGame(page)).config).toEqual(before.config);
  });
});

type Screen = { name: string; open: (page: Page) => Promise<void> };
const SCREENS: Screen[] = [
  { name: 'Setup (new user)', open: openSetup },
  { name: 'Setup, coed, row menu open', open: async p => { await openSetup(p); await coedOn(p); await tap(p, 'Next · lineup →'); await menuOf(p, 'Giovanni').locator('summary').click(); } },
  { name: 'Quick setup', open: async p => { await returningUser(p); } },
  { name: 'Confirm Game', open: async p => { await openSetup(p); await toConfirm(p); } },
  { name: 'Teams', open: async p => { await openSetup(p); await tap(p, 'Manage teams & rosters'); await importTwoTeams(p); await expect(p.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible(); } },
  { name: 'Edit team', open: async p => { await openSetup(p); await tap(p, 'Manage teams & rosters'); await importTwoTeams(p); await tap(p, 'Edit Sluggers'); await p.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click(); await expect(p.getByRole('heading', { name: 'Roster', exact: true })).toBeVisible(); } },
  { name: 'More', open: async p => { await openGame(p, play(fixture(), 'K')); await gameTab(p, 'More').click(); } },
];
test.describe('v0.7.2 large text at 360 x 800', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  for (const screen of SCREENS) {
    test(`${screen.name}: no word is broken and nothing scrolls sideways at 200 % text`, async ({ page }) => {
      await freezeClock(page);
      await screen.open(page);
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await page.evaluate(() => document.fonts.ready);
      expect(await brokenWords(page), 'words broken across two lines').toEqual([]);
      expect(await sideways(page), 'horizontal page overflow (px)').toBeLessThanOrEqual(1);
    });
  }
});
