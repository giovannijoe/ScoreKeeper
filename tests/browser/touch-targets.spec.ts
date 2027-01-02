// v0.5.1 mobile touch targets. Measures what a finger can actually hit, not just CSS sizes: for every control the test probes
// document.elementFromPoint along the horizontal and vertical lines through its centre, so invisible hit-area extensions (::after)
// count and any neighbouring element that steals taps shows up. Runs at three phone sizes. Target: about 44 x 44 CSS px.
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { finishOurHalf, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { dialog, freezeClock, gameTab, openGame, openGameStats, openWithLibrary, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import type { GameState } from '../../src/domain/types.ts';
import { allow, device, email, nextSeq, signIn } from './cloud-support.ts';
import { openCloudSeason, teamWithGames } from './v13x-support.ts';
import { expectContrast, expectStructural, expectWithinFirstScreen } from './structural.ts';

const VIEWPORTS = [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 412, height: 915 }];
const MIN = 44;
const TOLERANCE = 1; // the probe samples whole pixels, so a real 44px target can read 43
type Hit = { label: string; selector: string; w: number; h: number; selfHit: boolean; rect: { x: number; y: number; w: number; h: number } };

/** Measure the tappable size of every visible control inside `root` (a CSS selector; the document when omitted). */
async function measure(page: Page, root = 'body'): Promise<Hit[]> {
  return page.evaluate(({ root }) => {
    const rootEl = document.querySelector(root)!;
    const sel = 'button, summary, a[href], select, textarea, input:not([type=hidden]):not([type=file])';
    // Content of a closed <details> cannot be tapped (v0.7.2 row menus position it absolutely, so it can still report a tiny box).
    const controls = [...rootEl.querySelectorAll<HTMLElement>(sel)].filter(e => !e.closest('[inert]') && !e.closest('[aria-hidden=true]') && !e.closest('details:not([open]) > :not(summary)'));
    const belongs = (el: HTMLElement, hit: Element | null) => !!hit && (el.contains(hit) || [...((el as HTMLInputElement).labels ?? [])].some(l => l.contains(hit)));
    const at = (x: number, y: number) => document.elementFromPoint(x, y);
    const out: Hit[] = [];
    for (const el of controls) {
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
      const span = (horizontal: boolean) => {
        let a = 0, b = 0;
        const probe = (d: number) => belongs(el, horizontal ? at(cx + d, cy) : at(cx, cy + d));
        while (a < 400 && probe(-a - 1)) a++;
        while (b < 400 && probe(b + 1)) b++;
        return a + b + 1;
      };
      const pts: [number, number][] = [[cx, cy], [r.left + r.width * .2, r.top + r.height * .2], [r.left + r.width * .8, r.top + r.height * .2], [r.left + r.width * .2, r.top + r.height * .8], [r.left + r.width * .8, r.top + r.height * .8]]; // inside the rounded corners
      const label = (el.getAttribute('aria-label') || el.textContent || (el as HTMLInputElement).placeholder || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
      out.push({ label: `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''} "${label}"`, selector: el.tagName, w: span(true), h: span(false), selfHit: pts.every(([x, y]) => belongs(el, at(x, y))), rect: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } }); // document coordinates (the page scrolls between controls)
    }
    return out;
  }, { root });
}

async function expectTouchable(page: Page, root?: string) {
  const hits = await measure(page, root);
  expect(hits.length).toBeGreaterThan(0);
  const small = hits.filter(h => h.w < MIN - TOLERANCE || h.h < MIN - TOLERANCE).map(h => `${h.label}: ${Math.round(h.w)}x${Math.round(h.h)}`);
  expect.soft(small, 'controls with a tappable area under 44 x 44 CSS px').toEqual([]);
  const covered = hits.filter(h => !h.selfHit).map(h => h.label);
  expect.soft(covered, 'controls whose own corners or centre resolve to a different element (overlapped or clipped)').toEqual([]);
  return hits;
}

const reach = async (page: Page, state: GameState | null) => {
  await freezeClock(page);
  if (state) await openGame(page, state);
  else { await page.goto('./'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible(); }
};

for (const viewport of VIEWPORTS) {
  test.describe(`touch targets ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('Score screen: scoring buttons, tabs, Game, More, Call last inning, brand link', async ({ page }) => {
      await reach(page, withBases(fixture({ profile: 'seed-mls', innings: 5, gameplay: g => ({ ...g, roeEnabled: true }) }), 0b101));
      await page.locator('details.more > summary').click();
      const hits = await expectTouchable(page);
      const inning = hits.find(h => h.label.includes('Call last inning'))!;
      expect(inning.h).toBeGreaterThanOrEqual(MIN - TOLERANCE);
      expect(inning.rect.h, 'Call last inning keeps its compact 40px look').toBeLessThanOrEqual(40.5);
      expect(inning.h, 'and its hit area is clearly above the minimum').toBeGreaterThanOrEqual(45);
      const brand = hits.find(h => h.label.includes('DIAMOND'))!;
      expect(brand.h).toBeGreaterThanOrEqual(MIN - TOLERANCE);
      expect(brand.rect.h, 'brand link keeps its look').toBeLessThanOrEqual(34);
      const plays = hits.filter(h => h.label.startsWith('button.play'));
      expect(plays.length).toBeGreaterThanOrEqual(12);
      // neighbouring scoring buttons stay at least 8px apart (no accidental double target)
      const rects = plays.map(p => p.rect);
      for (const a of rects) for (const b of rects) {
        if (a === b) continue;
        const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0), dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(7.5);
      }
    });

    test('Opponent Live Score and Fence HR limits', async ({ page }) => {
      await reach(page, finishOurHalf(fixture({ profile: 'seed-mls', innings: 5 })));
      await expectTouchable(page);
      await tap(page, /^Fence HR…/);
      await expect(page.getByRole('region', { name: 'Opponent fence HR' })).toBeVisible();
      await expectTouchable(page);
    });

    test('Opponent Quick Score', async ({ page }) => {
      await reach(page, finishOurHalf(fixture({ innings: 5 })));
      await tap(page, 'Quick Score instead');
      await expect(page.getByText('QUICK SCORE')).toBeVisible();
      await expectTouchable(page);
    });

    test('Play Confirmation: runner destinations, chips, Save, Cancel', async ({ page }) => {
      await reach(page, withBases(fixture(), 0b110));
      await tap(page, /^1B/);
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
      const hits = await expectTouchable(page, '.review-sheet');
      expect(hits.filter(h => h.label.includes('SAFE')).length).toBeGreaterThanOrEqual(12);
      const save = hits.find(h => h.label.includes('Save single'))!;
      expect(save.h).toBeGreaterThanOrEqual(MIN);
    });

    test('Play Confirmation: the Edit button is clear of the OUT destination above it', async ({ page }) => {
      await reach(page, withBases(fixture(), 0b011));
      await tap(page, /^GIDP/);
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
      await expectTouchable(page, '.review-sheet');
      const out = page.locator('.review-destinations button.dest-out[aria-pressed="true"]').first();
      const edit = page.getByRole('button', { name: /^Edit out for/ }).first();
      await edit.scrollIntoViewIfNeeded();
      const [o, e] = await Promise.all([out.boundingBox(), edit.boundingBox()]);
      expect(e!.y - (o!.y + o!.height), 'gap between the OUT destination and Edit').toBeGreaterThanOrEqual(5.5);
    });

    test('Play Confirmation fits its contents at the bottom with Cancel and Save on screen', async ({ page }) => {
      await reach(page, withBases(fixture(), 0b110));
      await tap(page, /^1B/);
      const sheet = page.locator('.review-sheet');
      const box = (await sheet.boundingBox())!;
      expect(Math.round(box.y + box.height)).toBe(viewport.height);
      expect(box.height).toBeLessThan(viewport.height * 0.9);
      await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
      await expect(sheet.getByRole('button', { name: /^Save single/ })).toBeInViewport({ ratio: 1 });
      await expectTouchable(page, '.review-sheet');
      await expect(page.getByRole('button', { name: /^Save single/ })).toBeInViewport();
    });

    test('Dialogs: Call last inning, Game controls, End half early, Manage lineup', async ({ page }) => {
      await reach(page, fixture({ profile: 'seed-mls', innings: 5, gameplay: g => ({ ...g, time: { minutes: 45, expiry: 'finish-inning' } }) }));
      for (const [open, close] of [['Call last inning', null], ['Game ⋯', null], [/End half early/, null], ['Manage lineup / substitutes', null]] as const) {
        await tap(page, open);
        await expect(dialog(page)).toBeVisible();
        await expectTouchable(page, '[role=dialog]');
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toHaveCount(0);
        void close;
      }
    });

    test('Dialog close control is at least 44 x 44 and checkboxes in dialogs are tappable by their label', async ({ page }) => {
      await reach(page, fixture({ innings: 5 }));
      await tap(page, 'Call last inning');
      const hits = await expectTouchable(page, '[role=dialog]');
      expect(hits.find(h => h.label.includes('Cancel and close'))!.w).toBeGreaterThanOrEqual(MIN);
      const box = hits.find(h => h.label.startsWith('input'))!;
      expect(box.rect.w, 'the switch track is 44px wide').toBeCloseTo(44, 0);
      expect(box.h, 'the entire label row is tappable at 44px or more').toBeGreaterThanOrEqual(MIN - TOLERANCE);
      const toggle = dialog(page).getByRole('checkbox', { name: /Open inning/ });
      await dialog(page).getByText(/Open inning — no run cap/).click();
      await expect(toggle).toBeChecked();
      await toggle.press('Space');
      await expect(toggle).not.toBeChecked();
    });

    // v0.7.2: the controls that moved to the More view keep the 44 px check they had on the Score screen; the new Setup controls get one.
    test('More view: exports, Set up a new game, Restore', async ({ page }) => {
      await reach(page, play(fixture(), 'K'));
      await page.getByRole('navigation', { name: 'Game views' }).getByRole('button', { name: 'More', exact: true }).click();
      const hits = await expectTouchable(page, 'main');
      // v0.8.1: Export view. D-87: signed out there is no Season stats CSV, so three CSVs, Back up all games and Set up a new game.
      expect(hits.filter(h => /CSV|Back up all games|Set up a new game/.test(h.label)).length).toBeGreaterThanOrEqual(5);
    });

    test('Setup: steppers, Away / Home, switches, ⋮ menus and the sticky Next', async ({ page }) => {
      await reach(page, null);
      const hits = await expectTouchable(page, 'main');
      for (const name of ['Fewer innings', 'More innings', 'Lower run cap', 'Higher run cap', 'Away · bat top', 'Home · bat bottom', 'Next · lineup →']) expect(hits.some(h => h.label.includes(name)), name).toBe(true);
      // v0.8.1: the rosters, their ⋮ menus and drag grips, and Next to League rules are on the Lineup page.
      await page.getByRole('button', { name: 'Next · lineup →' }).click();
      const lineup = await expectTouchable(page, 'main');
      expect(lineup.some(h => h.label.includes('Next · confirm league rules →')), 'Next · confirm league rules →').toBe(true);
      expect(lineup.filter(h => h.label.startsWith('summary')).length, 'one ⋮ per lineup and bench row').toBe(11);
      expect(lineup.filter(h => h.label.includes('to reorder')).length, 'one drag grip per lineup and bench row').toBe(11);
    });

    test('Setup: roster move up/down buttons', async ({ page }) => {
      await reach(page, null);
      // v0.7.2: each roster row has a ⋮ menu (a summary) holding Move up / down, bench and Remove. The menus are measured closed,
      // then every row's menu is opened in turn and its Move buttons are measured exactly as before.
      await page.getByRole('button', { name: 'Next · lineup →' }).click(); // v0.8.1: the rosters are on the Lineup page
      const menus = (await measure(page, '.roster-list')).filter(h => h.label.startsWith('summary'));
      expect(menus.length, "one ⋮ menu per batting-order row").toBeGreaterThanOrEqual(10);
      for (const m of menus) { expect.soft(m.w, m.label).toBeGreaterThanOrEqual(MIN - TOLERANCE); expect.soft(m.h, m.label).toBeGreaterThanOrEqual(MIN - TOLERANCE); }
      expect(menus.every(m => m.selfHit)).toBe(true);
      const moves: Hit[] = [];
      const summaries = page.locator('.roster-list details.row-menu > summary');
      for (let i = 0; i < await summaries.count(); i++) {
        await summaries.nth(i).click();
        moves.push(...(await measure(page, '.roster-list details.row-menu[open]')).filter(h => /Move .* (up|down)/.test(h.label)));
        await page.keyboard.press('Escape'); // an open menu covers the rows below it, as a real popup does
      }
      expect(moves.length).toBeGreaterThan(10);
      for (const m of moves) expect.soft(m.w, m.label).toBeGreaterThanOrEqual(MIN - TOLERANCE);
      expect(moves.every(m => m.selfHit)).toBe(true);
      void play;
    });

    // Season controls and leaderboard, Games controls and rows, and a past game's actions.
    test('Stats: Season and Games views, and a past game', async ({ page }) => {
      await freezeClock(page);
      await openWithLibrary(page, SEASON_GAMES.map(seasonGame), play(fixture(), 'K'));
      await gameTab(page, 'Box Score').click();
      const box = await expectTouchable(page, 'main');
      expect(box.some(h => h.label.includes('More columns'))).toBe(true);
      // D-87: signed out there is no season; the Season controls are probed on a cloud team's season in the next test.
      await openGameStats(page);
      await tap(page, 'Games', { exact: true });
      const games = await expectTouchable(page, 'main');
      expect(games.filter(h => h.label.startsWith('button.game-row')).length).toBe(4);
      await tap(page, /^vs Harbour Hawks/);
      await expect(page.getByRole('heading', { name: 'vs Harbour Hawks', exact: true })).toBeVisible();
      const detail = await expectTouchable(page, 'main');
      for (const name of ['← Back', 'Discard from this device']) expect(detail.some(h => h.label.includes(name)), name).toBe(true);
      await tap(page, 'Game file', { exact: true });
      const file = await expectTouchable(page, 'main');
      expect(file.some(h => h.label.includes('Save game file')), 'Save game file').toBe(true);
    });
    test('Stats: the Season controls and leaderboard of a cloud team’s season (D-87)', async ({ browser }) => {
      test.setTimeout(150_000);
      const run = `${Date.now().toString(36)}-${nextSeq()}`;
      const { page, context } = await device(browser, viewport);
      try {
        await teamWithGames(page, email('touch-season'), 'Sunday Sluggers', SEASON_GAMES.map(spec => seasonGame({ ...spec, id: `${spec.id}-touch-${run}` })));
        await openCloudSeason(page, 'Sunday Sluggers');
        const season = await expectTouchable(page, 'main');
        for (const name of ['Season', 'Games', 'Name or number', 'All players', 'Min 10 PA', 'Exclude Call-ups', 'Last 5 games', 'AVG', 'RBI', 'High to low']) expect(season.some(h => h.label.includes(name)), name).toBe(true);
        expect(season.filter(h => h.label.startsWith('button.leader-row'))).toHaveLength(5);
        expect(season.filter(h => h.label.startsWith('button.game-row'))).toHaveLength(0);
      } finally {
        await context.close();
      }
    });
  });
}
// v0.9.6 (B-206): the new signed-in Home, Team Overview and App_Nav get the same structural, contrast and real-hit-area checks at both required phone sizes.
const NEW_SCREEN_VIEWPORTS = [{ width: 360, height: 800 }, { width: 390, height: 844 }];
const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') => appNav(page).getByRole('link', { name, exact: true });

/** Sign in on the cloud build and create one cloud team through the new TEAMS destination. */
async function signedInWithTeam(browser: Browser, viewport: { width: number; height: number }, team: string) {
  const d = await device(browser, viewport);
  const address = email(`layout-${viewport.width}`);
  await allow(d.page, address);
  await signIn(d.page, address);
  await appLink(d.page, 'TEAMS').click();
  await expect(d.page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
  await d.page.getByLabel('New team name').fill(team);
  await tap(d.page, 'Create team');
  for (const [i, [name, number]] of [['Ann', '7'], ['Bo', '12'], ['Cy', '3']].entries()) {
    await tap(d.page, '+ Add player');
    await d.page.getByLabel(`Player ${i + 1} name`).fill(name);
    await d.page.getByLabel(`Player ${i + 1} number`).fill(number);
  }
  await tap(d.page, 'Save team');
  // D-94 (1): signed in, Create team opens the team screen; the saved roster is then listed in TEAMS.
  await expect(d.page.getByText('3 active of 3')).toBeVisible();
  await appLink(d.page, 'TEAMS').click();
  await expect(d.page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
  await expect(d.page.getByRole('listitem').filter({ hasText: team }).first()).toContainText('Cloud Saved', { timeout: 30_000 });
  return d;
}

async function expectAppNavTouchable(page: Page) {
  const hits = await expectTouchable(page, '.app-nav');
  expect(hits).toHaveLength(4);
  for (const name of ['HOME', 'TEAMS', 'STATS', 'ACCOUNT']) {
    const hit = hits.find(h => h.label.includes(name));
    expect(hit, `${name} App_Nav item`).toBeDefined();
    expect(hit!.w, `${name} App_Nav width`).toBeGreaterThanOrEqual(MIN - TOLERANCE);
    expect(hit!.h, `${name} App_Nav height`).toBeGreaterThanOrEqual(MIN - TOLERANCE);
    expect(hit!.selfHit, `${name} App_Nav is not covered`).toBe(true);
  }
}

for (const viewport of NEW_SCREEN_VIEWPORTS) {
  test.describe(`v0.9.6 Home, Team Overview and App_Nav ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('structure, AA text contrast, touch targets and the first-screen Primary_Action', async ({ browser }) => {
      test.setTimeout(180_000);
      const team = `Layout ${viewport.width}`;
      const d = await signedInWithTeam(browser, viewport, team);
      try {
        const page = d.page;
        await appLink(page, 'HOME').click();
        await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
        await expect(page.getByRole('list', { name: 'My Teams', exact: true })).toContainText(team);
        await expect(appLink(page, 'HOME')).toHaveAttribute('aria-current', 'page');
        await page.evaluate(() => window.scrollTo(0, 0));
        await expectStructural(page, `Home ${viewport.width}x${viewport.height}`);
        await expectContrast(page, `Home ${viewport.width}x${viewport.height}`, 'main, .app-nav, .app-header, .status-strip');
        const homeHits = await expectTouchable(page, 'main');
        for (const name of ['Start Quick Game', `Open ${team}`]) {
          expect(homeHits.some(h => h.label.includes(name)), `Home action ${name}`).toBe(true);
        }
        await expectAppNavTouchable(page);

        await tap(page, `Open ${team}`);
        await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
        await expect(appLink(page, 'TEAMS')).toHaveAttribute('aria-current', 'page');
        const primary = page.getByRole('button', { name: 'Schedule Game', exact: true });
        await expect(primary).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
        // Requirement 20.4: a new team's Primary_Action is fully inside the first screen.
        await expectWithinFirstScreen(page, primary, `Team Overview ${viewport.width}x${viewport.height}`);
        await expectStructural(page, `Team Overview ${viewport.width}x${viewport.height}`);
        await expectContrast(page, `Team Overview ${viewport.width}x${viewport.height}`, 'main, .app-nav, .app-header, .status-strip');
        const teamHits = await expectTouchable(page, 'main');
        // #71: the Quick links panel and its "Schedule a game" are gone; Roster is the Team sections button, and Back is new (D-94).
        for (const name of ['Schedule Game', 'All games', 'Roster', '← Back']) {
          expect(teamHits.some(h => h.label.includes(name)), `Team Overview action ${name}`).toBe(true);
        }
        await expectAppNavTouchable(page);
      } finally {
        await d.context.close();
      }
    });
  });
}
