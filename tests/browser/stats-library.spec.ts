// v0.8.0 Stats and the game library (UX Phase 5 + Milestone B "game library instead of one active slot").
// Games are loaded through the real Restore control; a restored game replaces the active one, which must stay in the library.
// Expected season figures are computed here from each game's own official box score, so the test checks the app's sums, not its code path.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { backup, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { freezeClock, gameTab, openGame, openGameStats, openWithLibrary, statsRow, storedActiveId, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import { officialProjection } from '../../src/domain/export.ts';
import { currentBatter, rates } from '../../src/domain/engine.ts';
import { formatRate } from '../../src/domain/library.ts';
import type { GameState, PlayerStats } from '../../src/domain/types.ts';

const PAST = SEASON_GAMES.map(seasonGame);
const current = (): GameState => play(play(withBases(fixture(), 0b001), 'HRI'), 'K');
const ALL = (): GameState[] => [...PAST, current()];
const view = (page: Page, name: 'Season' | 'Games') => page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name, exact: true });
async function library(page: Page) { await freezeClock(page); await openWithLibrary(page, PAST, current()); await openGameStats(page); }
/** Sum of one player's official stats over the given games (by name: the fixtures keep one name per person). */
function seasonOf(games: GameState[], name: string): PlayerStats & { G: number } {
  const total = { PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, BB: 0, TB: 0, R: 0, RBI: 0, SF: 0, GIDP: 0, HR_F: 0, HR_I: 0, BB2: 0, G: 0 };
  for (const g of games) {
    const p = g.config.roster.find(x => x.name === name)!, s = officialProjection(g).stats[p.id];
    for (const k of Object.keys(s) as (keyof PlayerStats)[]) total[k] += s[k];
    if (s.PA > 0) total.G++;
  }
  return total;
}
async function seasonRow(page: Page, name: string): Promise<Record<string, string>> {
  const table = page.locator('table.season-table');
  const headers = await table.locator('thead th').allInnerTexts();
  const cells = await table.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${name}\\b`) }) }).first().locator('td').allInnerTexts();
  return Object.fromEntries(headers.slice(1).map((h, i) => [h, cells[i]]));
}
const idbLibrary = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const all = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').getAllKeys(); all.onsuccess = () => { open.result.close(); resolve((all.result as string[]).filter(k => k.startsWith('game:')).sort()); }; };
}));

test.describe('v0.8.0 Stats views', () => {
  test('Box Score follows the active game and More opens the separate Season and Games views', async ({ page }) => {
    await freezeClock(page); await openGame(page, current());
    await gameTab(page, 'Box Score').click();
    await expect(gameTab(page, 'Box Score')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Box Score' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sunday Sluggers @ Northside Owls' })).toBeVisible();
    await expect(page.locator('.game-detail-line')).toContainText('In progress');
    await expect(page.getByRole('group', { name: 'Stats views' })).toHaveCount(0);
    await expect(page.getByLabel('Team and season')).toHaveCount(0);
    expect((await statsRow(page, 'Mike')).R).toBe('1');
    await openGameStats(page);
    await expect(page.getByRole('group', { name: 'Stats views' }).getByRole('button')).toHaveText(['Season', 'Games']);
    await expect(view(page, 'Season')).toHaveAttribute('aria-pressed', 'true');
    await expect(view(page, 'Games')).toBeVisible();
  });

  test('a finished game keeps its final Box Score on the game navigation', async ({ page }) => {
    await freezeClock(page); await openGame(page, PAST[2]);
    await gameTab(page, 'Box Score').click();
    await expect(page.getByRole('heading', { name: 'Box Score' })).toBeVisible();
    await expect(page.locator('.game-detail-line')).toContainText('Nov 12, 2026');
    await expect(page.locator('.game-detail-line')).toContainText('Final · Loss 2–6');
    await expect(page.getByRole('region', { name: 'Game batting totals' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Stats views' })).toHaveCount(0);
  });

  test('Season: games, record, runs per game and team OBP from every saved game of this team and year', async ({ page }) => {
    await library(page); await view(page, 'Season').click();
    const card = page.getByRole('region', { name: 'Season summary' });
    await expect(card).toContainText('Sunday Sluggers · 2026 season');
    const all = ALL(), done = all.filter(g => g.view.status === 'complete'), runs = done.reduce((n, g) => n + (g.view.control.ended?.official.us ?? g.view.score.us), 0);
    expect(done).toHaveLength(3);
    const kpi = (label: string) => card.locator('dl > div', { has: page.locator('dt', { hasText: label }) }).locator('dd');
    await expect(kpi('Games')).toHaveText('4');
    await expect(kpi('Record')).toHaveText('2–1');
    await expect(kpi('Runs / G')).toHaveText((runs / 3).toFixed(1)); // finished games only, like the record
    const team = all.flatMap(g => Object.values(officialProjection(g).stats)).reduce((t, s) => ({ H: t.H + s.H, BB: t.BB + s.BB, AB: t.AB + s.AB, SF: t.SF + s.SF }), { H: 0, BB: 0, AB: 0, SF: 0 });
    await expect(kpi('Team OBP')).toHaveText(formatRate((team.H + team.BB) / (team.AB + team.BB + team.SF)));
    await expect(card).toContainText(`${runs} runs scored`); await expect(card).toContainText('in 3 finished games');
    await expect(card).toContainText('1 in progress (not in the record or runs)');
  });

  test('Season batting: each player’s line is the sum of their games; AVG and OBP follow from it', async ({ page }) => {
    await library(page); await view(page, 'Season').click();
    await page.getByRole('button', { name: 'More columns', exact: true }).click();
    for (const name of ['Mike', 'Giovanni', 'Chris']) {
      const want = seasonOf(ALL(), name), r = rates(want), row = await seasonRow(page, name);
      expect(row, name).toMatchObject({ GP: String(want.G), PA: String(want.PA), AB: String(want.AB), R: String(want.R), H: String(want.H), '2B': String(want['2B']), '3B': String(want['3B']), HR: String(want.HR_F + want.HR_I), RBI: String(want.RBI), BB: String(want.BB), AVG: formatRate(r.AVG), OBP: formatRate(r.OBP) });
    }
  });

  test('Leaders: the measure chips re-rank the top five; the bar is decoration only', async ({ page }) => {
    await library(page); await view(page, 'Season').click();
    const rows = page.locator('.leader-list > li');
    await expect(rows).toHaveCount(5);
    const hits = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey'].map(n => ({ n, h: seasonOf(ALL(), n).H })).filter(x => x.h > 0).sort((a, b) => b.h - a.h || a.n.localeCompare(b.n));
    await page.getByRole('group', { name: 'Leader measure' }).getByRole('button', { name: 'H', exact: true }).click();
    await expect(rows.first().locator('.leader-name')).toContainText(hits[0].n);
    await expect(rows.first().locator('.leader-value')).toHaveText(String(hits[0].h));
    await expect(page.locator('.leader-bar').first()).toHaveAttribute('aria-hidden', 'true');
  });

  test('Season batting sorts numerically and both player controls open the opponent breakdown', async ({ page }) => {
    await library(page);
    const table = page.getByRole('region', { name: 'Season batting totals' });
    const ops = table.getByRole('columnheader', { name: 'OPS' });
    await expect(page.getByRole('combobox', { name: 'Sort by', exact: true })).toHaveValue('OPS');
    await expect(ops).toHaveAttribute('aria-sort', 'descending');
    const firstOps = async () => Number(await table.getByRole('row').nth(1).getByRole('cell').last().innerText());
    const descending = await firstOps();
    await page.getByRole('button', { name: 'High to low' }).click();
    await expect(ops).toHaveAttribute('aria-sort', 'ascending');
    expect(await firstOps()).toBeLessThan(descending);
    await page.getByRole('combobox', { name: 'Sort by', exact: true }).selectOption('H');
    await expect(table.getByRole('columnheader', { name: 'H', exact: true })).toHaveAttribute('aria-sort', 'descending');

    const mike = table.getByRole('button', { name: /^Mike\b/ });
    await mike.click();
    const detail = page.getByRole('dialog', { name: /^Mike\b/ });
    const owls = detail.getByRole('row', { name: /^Northside Owls\b/ });
    await expect(owls.getByRole('cell').first()).toHaveText(formatRate(rates(seasonOf([current()], 'Mike')).OPS));
    await expect(detail.getByRole('rowheader', { name: 'Total' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mike).toBeFocused();
    const leader = page.getByRole('region', { name: 'Season leaders' }).getByRole('list').getByRole('button').first();
    await leader.click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Batting splits by opponent' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await expect(leader).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Recent games' })).toHaveCount(0);
  });

  test('Filters: search, Min 10 PA and Last 5 games narrow the list; All players resets; Women (F) only for coed seasons', async ({ page }) => {
    await library(page); await view(page, 'Season').click();
    const filters = page.getByRole('group', { name: 'Player filters' });
    await expect(filters.getByRole('button', { name: 'Women (F)' })).toHaveCount(0);
    const rows = page.locator('table.season-table tbody tr');
    const total = await rows.count();
    await page.getByLabel('Search players').fill('gio');
    await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Giovanni');
    await filters.getByRole('button', { name: 'All players' }).click();
    await expect(page.getByLabel('Search players')).toHaveValue(''); await expect(rows).toHaveCount(total);
    await filters.getByRole('button', { name: 'Min 10 PA' }).click();
    await expect(filters.getByRole('button', { name: 'Min 10 PA' })).toHaveAttribute('aria-pressed', 'true');
    const qualified = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey'].filter(n => seasonOf(ALL(), n).PA >= 10);
    await expect(rows).toHaveCount(qualified.length);
    await filters.getByRole('button', { name: 'Min 10 PA' }).click();
    await filters.getByRole('button', { name: 'Last 5 games' }).click();
    await expect(page.getByRole('region', { name: 'Season summary' })).toContainText('last 4'); // only four games exist
  });

  test('Games: newest first with results; filter chips and search; the current game is marked', async ({ page }) => {
    await library(page); await view(page, 'Games').click();
    const rows = page.locator('.game-list .game-row');
    await expect(rows).toHaveCount(4);
    expect(await rows.evaluateAll(b => b.map(x => x.getAttribute('aria-label')))).toEqual([
      '@ Northside Owls, Nov 18, 2026, In progress 2–0, current game',
      'vs Harbour Hawks, Nov 12, 2026, Loss 2–6',
      '@ Lakeview Lumber, Nov 8, 2026, Win 4–3',
      'vs Riverside Rally, Nov 4, 2026, Win 4–2',
    ]);
    const chips = page.getByRole('group', { name: 'Game filters' });
    await chips.getByRole('button', { name: 'Wins 2' }).click(); await expect(rows).toHaveCount(2);
    await chips.getByRole('button', { name: 'Losses 1' }).click(); await expect(rows).toHaveCount(1);
    await chips.getByRole('button', { name: 'All 4' }).click();
    await page.getByLabel('Search games').fill('lumber'); await expect(rows).toHaveCount(1);
  });

  test('a past game opens read-only with its line score and box score; its JSON backup restores the same game', async ({ page }) => {
    await library(page); await view(page, 'Games').click();
    const before = await storedGame(page);
    await tap(page, /^vs Harbour Hawks/);
    const gamePage = page.getByRole('region', { name: 'Game page' });
    await expect(page).toHaveURL(/#\/games\/season-3\/summary$/);
    await expect(gamePage.getByRole('heading', { name: 'vs Harbour Hawks', exact: true })).toBeVisible();
    await expect(gamePage.locator('table.line-score tbody tr').nth(0)).toContainText('Harbour Hawks');
    await expect(gamePage.getByRole('heading', { name: 'Box Score' })).toBeVisible();
    await gamePage.getByRole('button', { name: 'Game file', exact: true }).click();
    const [d] = await Promise.all([page.waitForEvent('download'), gamePage.getByRole('button', { name: 'Save game file' }).click()]);
    expect(d.suggestedFilename()).toBe('diamond-ledger-2026-11-12-Harbour-Hawks.json');
    expect(readFileSync(await d.path(), 'utf8')).toBe(backup(PAST[2]));
    await expect(gamePage.getByRole('button', { name: 'Record' })).toHaveCount(0); // nothing to score here
    await expect(page.getByRole('button', { name: 'Game ⋯' })).toHaveCount(0);
    await gamePage.getByRole('button', { name: '← Back', exact: true }).click();
    await expect(view(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await gameTab(page, 'Box Score').click();
    await expect(page.getByRole('heading', { name: /Northside Owls/ })).toBeVisible();
    expect(await storedActiveId(page)).toBe(current().config.id);
    expect(await storedGame(page)).toEqual(before);
  });

  test('Discard game asks first; declining keeps it, accepting removes it for good (v0.8.1: renamed from Remove from library)', async ({ page }) => {
    await library(page); await view(page, 'Games').click();
    await tap(page, /^vs Riverside Rally/);
    await expect(page).toHaveURL(/#\/games\/season-1\/summary$/);
    page.once('dialog', d => { expect(d.message()).toContain('Discard vs Riverside Rally'); void d.dismiss(); });
    await tap(page, 'Discard from this device');
    await expect(page.getByRole('heading', { name: 'vs Riverside Rally', exact: true })).toBeVisible();
    expect(await idbLibrary(page)).toContain('game:season-1');
    page.once('dialog', d => { void d.accept(); });
    await tap(page, 'Discard from this device');
    await expect(page.locator('.game-list .game-row')).toHaveCount(3);
    expect(await idbLibrary(page)).not.toContain('game:season-1');
    await page.reload(); await openGameStats(page); await view(page, 'Games').click();
    await expect(page.locator('.game-list .game-row')).toHaveCount(3);
    await tap(page, /^@ Northside Owls/);
    page.once('dialog', d => { expect(d.message()).toContain('not counted in your stats'); void d.dismiss(); }); // v0.8.1: the current game can be discarded too
    await tap(page, 'Discard from this device');
    expect(await idbLibrary(page)).toContain(`game:${current().config.id}`);
    await gameTab(page, 'Box Score').click();
    await expect(gameTab(page, 'Box Score')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the game being scored stays current: a new play shows in Season at once', async ({ page }) => {
    await library(page);
    await gameTab(page, 'Score').click(); await tap(page, /^1B/); await expect(page.getByText('● Saved on this device')).toBeVisible();
    await openGameStats(page); await view(page, 'Season').click();
    const now = current(), batter = now.config.roster.find(p => p.id === currentBatter(now))!.name;
    const other = now.config.roster.find(p => p.name !== batter && seasonOf(ALL(), p.name).PA > 0)!.name;
    expect((await seasonRow(page, batter)).H, `${batter} hit the single`).toBe(String(seasonOf(ALL(), batter).H + 1));
    expect((await seasonRow(page, other)).H).toBe(String(seasonOf(ALL(), other).H));
  });
});

test.describe('v0.8.0 library from Setup', () => {
  test('after "Set up a new game" the previous game is kept and browser Back returns from Stats to Setup', async ({ page }) => {
    await freezeClock(page); await openGame(page, current());
    page.once('dialog', d => { expect(d.message()).toContain('stays in Stats → Games'); void d.accept(); });
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await tap(page, 'Season stats and past games (1)');
    await expect(page.getByRole('group', { name: 'Stats views' }).getByRole('button')).toHaveText(['Season', 'Games']);
    await expect(page.getByRole('region', { name: 'Season summary' })).toContainText('Sunday Sluggers · 2026 season');
    await view(page, 'Games').click(); await tap(page, /^@ Northside Owls/);
    const gamePage = page.getByRole('region', { name: 'Game page' });
    await expect(gamePage.getByRole('button', { name: 'Discard from this device' })).toBeVisible(); // v0.8.1: the game left in the slot can be discarded too
    await expect(page.getByRole('button', { name: '← Back to setup' })).toHaveCount(0);
    await gamePage.getByRole('button', { name: '← Back', exact: true }).click();
    await expect(view(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  });

  test('a fresh device shows no library button on Setup', async ({ page }) => {
    await freezeClock(page); await page.goto('./');
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Season stats and past games/ })).toHaveCount(0);
  });

  test('restoring the same game twice updates its library copy instead of adding a second one', async ({ page }) => {
    await freezeClock(page); await openWithLibrary(page, [PAST[0]], PAST[1]);
    page.once('dialog', d => { void d.accept(); });
    await gameTab(page, 'More').click();
    await page.locator('input[type=file]').setInputFiles({ name: 'again.json', mimeType: 'application/json', buffer: Buffer.from(backup(PAST[0])) });
    await expect.poll(() => storedActiveId(page)).toBe('season-1');
    expect(await idbLibrary(page)).toEqual(['game:season-1', 'game:season-2']);
  });
});

/** Same probe as tests/browser/scoring-layout.spec.ts: every word whose rendered boxes sit on more than one line (tables scroll on their own, so they are skipped). */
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

test.describe('v0.8.0 Stats at 360 x 800 with 200 % text', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  const big = (page: Page) => page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const steps: [string, (page: Page) => Promise<void>][] = [
    ['Season', async p => { await view(p, 'Season').click(); }],
    ['Season, Women filter off, measure HR', async p => { await view(p, 'Season').click(); await p.getByRole('group', { name: 'Leader measure' }).getByRole('button', { name: 'HR', exact: true }).click(); }],
    ['Games', async p => { await view(p, 'Games').click(); }],
    ['a past game', async p => { await view(p, 'Games').click(); await tap(p, /^vs Riverside Rally/); }],
  ];
  for (const [name, step] of steps) {
    test(`${name}: no word breaks and no sideways scrolling`, async ({ page }) => {
      await library(page); await big(page); await step(page);
      await page.evaluate(() => document.fonts.ready);
      expect(await brokenWords(page)).toEqual([]);
      expect(await sideways(page)).toBe(0);
    });
  }
});

test.describe('v0.8.0 restoring an older copy of a saved game', () => {
  test('asks before an older backup replaces a newer library copy; Cancel keeps the newer one, OK replaces it', async ({ page }) => {
    const finished = PAST[0], older = seasonGame({ ...SEASON_GAMES[0], ours: SEASON_GAMES[0].ours.slice(0, 1), theirs: SEASON_GAMES[0].theirs.slice(0, 1) });
    expect(older.config.id).toBe(finished.config.id); expect(older.events.length).toBeLessThan(finished.events.length);
    await freezeClock(page); await openWithLibrary(page, [finished], current()); // the finished game is in the library, another game is active
    const restoreOlder = async (answer: 'accept' | 'dismiss') => {
      const messages: string[] = [];
      page.on('dialog', d => { messages.push(d.message()); void (messages.length === 1 ? d.accept() : d[answer]()); });
      await gameTab(page, 'More').click();
      await page.locator('input[type=file]').setInputFiles({ name: 'older.json', mimeType: 'application/json', buffer: Buffer.from(backup(older)) });
      await expect.poll(() => messages.length).toBe(2);
      page.removeAllListeners('dialog');
      return messages;
    };
    const first = await restoreOlder('dismiss');
    expect(first[0]).toContain('Replace the game in progress?');
    expect(first[1]).toContain('This file is not the latest copy of vs Riverside Rally (2026-11-04)');
    expect(first[1]).toContain(`has ${finished.events.length} recorded events and is final; the file has ${older.events.length}`);
    await expect.poll(() => storedActiveId(page)).toBe('fixture-game'); // cancelled: nothing changed
    await restoreOlder('accept');
    await expect.poll(() => storedActiveId(page)).toBe('season-1');
    expect(await idbLibrary(page)).toEqual(['game:fixture-game', 'game:season-1']);
  });

  test('restoring the same game that is in progress names it as the same game in the prompt', async ({ page }) => {
    await freezeClock(page); await openGame(page, current());
    let message = '';
    page.once('dialog', d => { message = d.message(); void d.dismiss(); });
    await gameTab(page, 'More').click();
    await page.locator('input[type=file]').setInputFiles({ name: 'same.json', mimeType: 'application/json', buffer: Buffer.from(backup(fixture())) });
    await expect.poll(() => message).toContain('Replace the game in progress? This file is a copy of the same game');
  });
});


for (const width of [360, 390]) {
  test(`Compact batting at ${width}px keeps game counts and season rates visible and contains extra columns`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
    await freezeClock(page); await openWithLibrary(page, PAST, current());
    await gameTab(page, 'Box Score').click();
    await tap(page, 'About batting statistics');
    const help = page.getByRole('dialog', { name: 'About batting statistics' });
    await expect(help).toContainText('BB2');
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    for (const scope of ['Game', 'Season']) {
      if (scope === 'Season') {
        await openGameStats(page); await view(page, 'Games').click();
        await view(page, 'Season').press('Enter');
        await expect(view(page, 'Season')).toBeFocused();
      }
      const region = page.getByRole('region', { name: `${scope} batting totals` });
      const headers = region.getByRole('columnheader');
      const compact = scope === 'Game'
        ? ['Player', 'AB', 'R', 'H', 'RBI', 'BB', 'SO']
        : ['Player', 'GP', 'H', 'R', 'RBI', 'OBP', 'OPS'];
      await expect(headers).toHaveText(compact);
      expect(await region.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
      await tap(page, 'More columns');
      if (scope === 'Game') {
        await expect(headers).toHaveText([...compact, 'PA', 'BB2', '2B', '3B', 'HR', 'HR(F)', 'HR(I)', 'SF', 'GIDP', 'TB']);
        await expect(region.getByRole('row', { name: /^TEAM/ }).getByRole('cell')).toHaveText(
          ['3', '2', '2', '2', '0', '1', '3', '0', '0', '0', '1', '0', '1', '0', '0', '5']);
        const summary = page.getByLabel('Batting summary');
        await expect(summary).toContainText('Giovanni 1');
        await expect(summary).toContainText('Giovanni 4, Mike 1');
      } else {
        await expect(region.getByRole('columnheader', { name: 'AVG', exact: true })).toBeVisible();
        await expect(headers).toHaveText(['Player', 'GP', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO',
          'SF', 'GIDP', 'TB', 'BB2', 'HR(F)', 'HR(I)', 'AVG', 'OBP', 'SLG', 'OPS']);
      }
      expect(await region.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await tap(page, 'Fewer columns');
      await expect(headers).toHaveText(compact);
    }
  });
}
