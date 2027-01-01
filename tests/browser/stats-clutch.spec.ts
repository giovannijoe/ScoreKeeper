// B-212 (v1.0.0 clutch hitting analytics): the Season players panel's Clutch category (src/components/ClutchTable.tsx,
// src/components/StatsViews.tsx Season). Requirements 9.1-9.3, 9.7, 9.8, 10.1-10.3, 10.6, 11.2, 11.7, 12.1, 13.1-13.3, 13.5.
// D-87 (WP-4): season statistics are a cloud team's, so the games are imported to a signed-in team's cloud record (D-67) and the
// Season view counts its Final games (D-79). The game with pending RISP credit is therefore finished (ended by the umpire) before it is
// imported, so its pending line still reaches the season. Expected rows come from src/domain/clutch.ts applied to the same games, so
// the test checks what the screen shows against the domain, not the component's own code path.
import { expect, test } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { exec, pendingRispGame, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { device, email, nextSeq } from './cloud-support.ts';
import { openCloudSeason, teamWithGames } from './v13x-support.ts';
import { clutchView, DEFAULT_CLUTCH_SORT, formatPercent } from '../../src/domain/clutch.ts';
import type { ClutchCell, ClutchSort, ClutchThresholds } from '../../src/domain/clutch.ts';
import { formatRate, seasonView, summarize } from '../../src/domain/library.ts';
import type { GameState } from '../../src/domain/types.ts';

const PAST = SEASON_GAMES.map(seasonGame);
// Taylor's RISP plate appearance has credit pending; the game is Final so a cloud team's season counts it (D-79).
const PENDING = exec(pendingRispGame(), { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
const TEAM = 'Sunday Sluggers', RUN = `${Date.now().toString(36)}-${nextSeq()}`;
const GAMES: GameState[] = [...PAST, PENDING].map(g => ({ ...g, config: { ...g.config, id: `clutch-${g.config.id}-${RUN}` } }));
const HEADERS = ['Player', 'RISP AB', 'AVG/RISP', 'OPS/RISP', '3B OPP', 'SR3B', 'SR3B%'];

/** The domain's rows for the season these games form, as the table's text content (header cell first, then the six data cells). */
function expected(thresholds: ClutchThresholds, sort: ClutchSort = DEFAULT_CLUTCH_SORT): string[][] {
  const lib = GAMES.map(state => ({ summary: summarize(state), state, current: false, savedAt: '2026-11-18T23:00:00.000Z' }));
  const view = seasonView(lib, { teamId: 'team', teamName: TEAM, year: '2026', gameIds: GAMES.map(g => g.config.id) })!;
  const show = (c: ClutchCell, f: (v: number) => string) => 'value' in c ? f(c.value) : `–${c.missing === 'below-minimum' ? 'below minimum' : 'not available'}`;
  return clutchView(view, thresholds, sort).rows.map(r => [`${r.name} #${r.number}${r.pending ? ' …' : ''}`,
    String(r.rispAB), show(r.avg, formatRate), show(r.ops, formatRate), String(r.opp3B), String(r.sr3b), show(r.sr3bPct, formatPercent)]);
}
const ANY: ClutchThresholds = { minRispAB: 0, min3BOpp: 0 };

const category = (page: Page, name: 'Batting' | 'Clutch') => page.getByRole('group', { name: 'Statistics category' }).getByRole('button', { name, exact: true });
const clutchTable = (page: Page): Locator => page.getByRole('table', { name: /^Clutch hitting/ });
const battingTable = (page: Page): Locator => page.locator('table.season-table:not(.clutch-table)');
const sortButton = (page: Page, name: string) => clutchTable(page).getByRole('button', { name, exact: true });
const header = (page: Page, name: string) => clutchTable(page).getByRole('columnheader', { name, exact: true });
const minRisp = (page: Page) => page.getByRole('combobox', { name: /^Min RISP AB/ });
const min3B = (page: Page) => page.getByRole('combobox', { name: /^Min 3B OPP/ });
const summary = (page: Page) => page.locator('summary', { hasText: 'About clutch stats' });
const help = (page: Page) => page.locator('details.clutch-help');
const shownRows = (page: Page): Promise<string[][]> => clutchTable(page).locator('tbody tr').evaluateAll(trs => trs.map(tr => [...tr.children].map(c => c.textContent ?? '')));
const sortStates = (page: Page): Promise<Record<string, string | null>> => clutchTable(page).locator('thead th').evaluateAll(ths => Object.fromEntries(ths.map(th => [th.textContent ?? '', th.getAttribute('aria-sort')])));
const rowOf = (page: Page, name: string) => clutchTable(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${name}\\b`) }) });

async function season(page: Page) {
  await openCloudSeason(page, TEAM);
  await expect(page.getByRole('heading', { name: 'Season batting' })).toBeVisible();
}
async function clutch(page: Page) { await season(page); await category(page, 'Clutch').click(); await expect(clutchTable(page)).toBeVisible(); }

let shared: { context: BrowserContext; page: Page } | null = null;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(150_000);
  shared = await device(browser);
  await teamWithGames(shared.page, email('stats-clutch'), TEAM, GAMES);
});
test.afterAll(async () => { await shared?.context.close(); });
test.describe('v1.0.0 Season clutch category', () => {
  test('Batting is pressed by default; Clutch shows the clutch table; switching back shows the same Batting table', async () => {
    const page = shared!.page;
    await season(page);
    await expect(category(page, 'Batting')).toHaveAttribute('aria-pressed', 'true');
    await expect(category(page, 'Clutch')).toHaveAttribute('aria-pressed', 'false');
    await expect(clutchTable(page)).toHaveCount(0);
    const before = await battingTable(page).innerText();
    await category(page, 'Clutch').click();
    await expect(category(page, 'Clutch')).toHaveAttribute('aria-pressed', 'true');
    await expect(category(page, 'Batting')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('heading', { name: 'Clutch hitting' })).toBeVisible();
    await expect(battingTable(page)).toHaveCount(0);
    await category(page, 'Batting').click();
    await expect(category(page, 'Batting')).toHaveAttribute('aria-pressed', 'true');
    await expect(clutchTable(page)).toHaveCount(0);
    expect(await battingTable(page).innerText()).toBe(before);
  });

  test('seven column headers; rows match the domain, sorted by OPS/RISP descending; dashes carry screen-reader text; pending is marked', async () => {
    const page = shared!.page;
    await clutch(page);
    await expect(clutchTable(page).getByRole('columnheader')).toHaveText(HEADERS);
    const want = expected(ANY);
    expect(want.length).toBeGreaterThan(1);
    await expect.poll(() => shownRows(page)).toEqual(want);
    await expect(page.getByText(new RegExp(`^${want.length} of \\d+ players? · `))).toBeVisible();
    // Jordan has RISP at-bats but no runner-on-third opportunity: SR3B% is undefined.
    const sr3bPct = rowOf(page, 'Jordan').getByRole('cell').nth(5);
    await expect(sr3bPct.locator('[aria-hidden="true"]')).toHaveText('–');
    await expect(sr3bPct.locator('.sr-only')).toHaveText('not available');
    // Taylor's over-limit ruling with a runner on second is unresolved: the row header carries the pending marker.
    expect(want.find(r => r[0].startsWith('Taylor'))?.[0]).toMatch(/ …$/);
    await expect(rowOf(page, 'Taylor').getByRole('rowheader')).toHaveText(/…$/);
  });

  test('header sorting: first activation uses the column default, a second reverses it; aria-sort follows', async () => {
    const page = shared!.page;
    await clutch(page);
    const states = (active: string, dir: 'ascending' | 'descending') => Object.fromEntries(HEADERS.map(h => [h, h === active ? dir : 'none']));
    await expect.poll(() => sortStates(page)).toEqual(states('OPS/RISP', 'descending'));
    await sortButton(page, 'SR3B').click();
    await expect(header(page, 'SR3B')).toHaveAttribute('aria-sort', 'ascending');
    await expect.poll(() => shownRows(page)).toEqual(expected(ANY, { column: 'sr3b', direction: 'asc' }));
    await expect.poll(() => sortStates(page)).toEqual(states('SR3B', 'ascending'));
    await sortButton(page, 'SR3B').click();
    await expect(header(page, 'SR3B')).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => shownRows(page)).toEqual(expected(ANY, { column: 'sr3b', direction: 'desc' }));
    await sortButton(page, 'Player').click();
    await expect.poll(() => sortStates(page)).toEqual(states('Player', 'ascending'));
    await expect.poll(() => shownRows(page)).toEqual(expected(ANY, { column: 'player', direction: 'asc' }));
    await sortButton(page, 'Player').click();
    await expect.poll(() => shownRows(page)).toEqual(expected(ANY, { column: 'player', direction: 'desc' }));
  });

  test('Min RISP AB and Min 3B OPP change the rows and mask rates below the minimum', async () => {
    const page = shared!.page;
    await clutch(page);
    await expect(minRisp(page)).toHaveValue('0');
    await expect(min3B(page)).toHaveValue('0');
    const any = expected(ANY), risp5 = expected({ minRispAB: 5, min3BOpp: 0 }), both = expected({ minRispAB: 5, min3BOpp: 3 }), opp3 = expected({ minRispAB: 0, min3BOpp: 3 });
    expect(risp5.length).toBeLessThan(any.length); expect(both.length).toBeLessThan(risp5.length); // the fixtures make each step visible
    await minRisp(page).selectOption('5');
    await expect.poll(() => shownRows(page)).toEqual(risp5);
    await expect(rowOf(page, 'Alex').getByRole('cell').nth(1).locator('.sr-only')).toHaveText('below minimum');
    await min3B(page).selectOption('3');
    await expect.poll(() => shownRows(page)).toEqual(both);
    await minRisp(page).selectOption('0');
    await expect.poll(() => shownRows(page)).toEqual(opp3);
    await expect(rowOf(page, 'Alex').getByRole('cell').nth(5).locator('.sr-only')).toHaveText('below minimum');
  });

  test('R11.8 (review M-1): switching to Batting and back keeps the minimums, sort column and direction', async () => {
    const page = shared!.page;
    await clutch(page);
    await minRisp(page).selectOption('5');
    await sortButton(page, 'SR3B').click();
    await sortButton(page, 'SR3B').click();
    await expect(header(page, 'SR3B')).toHaveAttribute('aria-sort', 'descending');
    await category(page, 'Batting').click();
    await expect(clutchTable(page)).toHaveCount(0);
    await category(page, 'Clutch').click();
    await expect(minRisp(page)).toHaveValue('5');
    await expect(min3B(page)).toHaveValue('0');
    await expect(header(page, 'SR3B')).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => shownRows(page)).toEqual(expected({ minRispAB: 5, min3BOpp: 0 }, { column: 'sr3b', direction: 'desc' }));
  });

  test('About clutch stats starts collapsed and expands', async () => {
    const page = shared!.page;
    await clutch(page);
    const risp = page.getByText(/^Runners in scoring position:/);
    await expect(help(page)).not.toHaveAttribute('open', '');
    await expect(risp).toBeHidden();
    await summary(page).click();
    await expect(help(page)).toHaveAttribute('open', '');
    await expect(risp).toBeVisible();
  });

  test('keyboard: Tab, Enter and Space operate the category, a sort header, a select and the summary', async () => {
    const page = shared!.page;
    await season(page);
    await category(page, 'Batting').focus();
    await page.keyboard.press('Tab');
    await expect(category(page, 'Clutch')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(category(page, 'Clutch')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Shift+Tab');
    await expect(category(page, 'Batting')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(category(page, 'Batting')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab'); await page.keyboard.press('Space');
    await expect(category(page, 'Clutch')).toHaveAttribute('aria-pressed', 'true');

    await sortButton(page, 'AVG/RISP').focus();
    await page.keyboard.press('Enter');
    await expect(header(page, 'AVG/RISP')).toHaveAttribute('aria-sort', 'descending');
    await page.keyboard.press('Space');
    await expect(header(page, 'AVG/RISP')).toHaveAttribute('aria-sort', 'ascending');

    await minRisp(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(minRisp(page)).toHaveValue('5');
    await page.keyboard.press('Tab');
    await expect(min3B(page)).toBeFocused();

    await summary(page).focus();
    await page.keyboard.press('Enter');
    await expect(help(page)).toHaveAttribute('open', '');
    await page.keyboard.press('Space');
    await expect(help(page)).not.toHaveAttribute('open', '');
  });
});

const sideways = (page: Page): Promise<{ scroll: number; client: number }> => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
for (const [width, height] of [[360, 800], [390, 844]] as const) {
  test.describe(`v1.0.0 Season clutch at ${width} x ${height}, normal text`, () => {
    test('no page-level sideways scrolling; every new control is at least 44 x 44 px', async () => {
      const page = shared!.page;
      await page.setViewportSize({ width, height });
      await clutch(page);
      await summary(page).click(); await expect(help(page)).toHaveAttribute('open', '');
      await page.evaluate(() => document.fonts.ready);
      const { scroll, client } = await sideways(page);
      expect(scroll).toBeLessThanOrEqual(client);
      const controls: [string, Locator][] = [
        ['Batting', category(page, 'Batting')], ['Clutch', category(page, 'Clutch')],
        ...HEADERS.map(h => [`sort ${h}`, sortButton(page, h)] as [string, Locator]),
        ['Min RISP AB', minRisp(page)], ['Min 3B OPP', min3B(page)], ['About clutch stats', summary(page)],
      ];
      for (const [name, control] of controls) {
        const box = await control.boundingBox();
        expect(box, name).not.toBeNull();
        expect(box!.width, `${name} width`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `${name} height`).toBeGreaterThanOrEqual(44);
      }
    });
  });
}
