// v0.7.1 scoring layout (UX Phase 2). Pins the two promises of the release on real screens, loaded through the real Restore control:
//  1. At 390 x 844 and 360 x 800 the 12 scoring buttons are on screen, above the bottom bar, without scrolling.
//  2. At 360 x 800 with 200 % text, no word is broken across two lines and the page never scrolls sideways, on every scoring screen
//     and the dialogs opened from it. (A word may still wrap whole to the next line; only a break INSIDE a word fails.)
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, finishOurHalf, fixture, mercyGame, play } from './fixtures.ts';
import { dialog, freezeClock, openGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import type { GameState } from '../../src/domain/types.ts';

/** Every word (split at spaces, hyphens, dashes and slashes) whose rendered boxes sit on more than one line. Hidden and aria-hidden text is skipped. */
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

type Screen = { name: string; build: () => GameState; prepare?: (page: Page) => Promise<void> };
const fenceLeague = () => fixture({ profile: 'seed-mls', innings: 5 });
const SCREENS: Screen[] = [
  { name: 'our half, runners on', build: () => withBases(fixture({ innings: 5 }), 0b101) },
  { name: 'our half, after a saved play (Undo bar)', build: () => fixture({ innings: 5 }), prepare: async p => { await tap(p, /^K/); await expect(p.locator('.saved-play-bar')).toBeVisible(); } },
  { name: 'fence league, runner on 3B, More open', build: () => withBases(fixture({ profile: 'seed-mls' }), 0b001), prepare: async p => { await p.locator('details.more > summary').click(); } },
  { name: 'caught out with a tag-up and sacrifice fly credit', build: () => play(fixture({ gameplay: g => ({ ...g, sacFly: 'outfield' }) }), '3B'), prepare: async p => {
    await tap(p, /^Caught/);
    await tap(p, /^Edit runners/);
    await tap(p, /Mike.*SAFE Home/);
    await expect(dialog(p).getByRole('button', { name: 'Outfielder' })).toBeVisible();
  } },
  { name: 'absent batter due', build: () => exec(fixture(), { type: 'availability', slotId: 's0', available: false, reason: 'late' }) },
  { name: 'half complete', build: () => play(play(play(withBases(fixture(), 0b010), 'K'), 'K'), 'K') },
  { name: 'mercy offer', build: mercyGame },
  { name: 'opponent live', build: () => finishOurHalf(fenceLeague()) },
  { name: 'opponent fence HR picker', build: () => finishOurHalf(fenceLeague()), prepare: async p => { await tap(p, /^Fence HR…/); await expect(p.getByRole('region', { name: 'Opponent fence HR' })).toBeVisible(); } },
  { name: 'opponent Quick Score', build: () => finishOurHalf(fixture({ innings: 5 })), prepare: async p => { await tap(p, 'Quick Score instead'); await expect(p.getByText('QUICK SCORE')).toBeVisible(); } },
  { name: 'game final', build: () => exec(exec(play(fixture({ innings: 1 }), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' }), { type: 'endHalf', reason: 'early', note: 'agreed' }) },
  { name: 'Call last inning dialog', build: () => fixture({ innings: 5 }), prepare: async p => { await tap(p, 'Call last inning'); await expect(dialog(p)).toBeVisible(); } },
  { name: 'End half early dialog', build: () => play(fixture(), 'K'), prepare: async p => { await tap(p, /End half early/); await expect(dialog(p)).toBeVisible(); } },
  { name: 'Game controls dialog', build: () => fixture({ profile: 'seed-mls', gameplay: g => ({ ...g, time: { minutes: 45, expiry: 'finish-inning' } }) }), prepare: async p => { await tap(p, 'Game ⋯'); await expect(dialog(p)).toBeVisible(); } },
];

test.describe('v0.7.1 scoring layout', () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) test.describe(`at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport });
    test('the 12 scoring buttons are on screen above the bottom bar, without scrolling', async ({ page }) => {
      await freezeClock(page);
      await openGame(page, withBases(fixture({ innings: 5, gameplay: g => ({ ...g, roeEnabled: true }) }), 0b101));
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      const nav = page.getByRole('navigation', { name: 'Game views' });
      const bar = (await nav.boundingBox())!;
      expect(Math.round(bar.y + bar.height), 'the bottom bar sits on the bottom edge').toBe(viewport.height);
      const plays = page.locator('button.play');
      await expect(plays).toHaveCount(12);
      for (let i = 0; i < 12; i++) {
        const box = (await plays.nth(i).boundingBox())!;
        expect(box.y, `play button ${i + 1} starts on screen`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `play button ${i + 1} ends above the bottom bar`).toBeLessThanOrEqual(bar.y);
      }
    });
    test('v0.8.1: after a saved play (Undo bar showing) all 12 play buttons are still on screen above the bottom bar', async ({ page }) => {
      await freezeClock(page);
      await openGame(page, withBases(fixture({ innings: 5, gameplay: g => ({ ...g, roeEnabled: true }) }), 0b101));
      await tap(page, /^K/);
      await expect(page.locator('.saved-play-bar')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      const bar = (await page.getByRole('navigation', { name: 'Game views' }).boundingBox())!;
      const plays = page.locator('button.play');
      await expect(plays).toHaveCount(12);
      for (let i = 0; i < 12; i++) {
        const box = (await plays.nth(i).boundingBox())!;
        expect(box.y, `play button ${i + 1} starts on screen`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `play button ${i + 1} ends above the bottom bar`).toBeLessThanOrEqual(bar.y);
        expect(box.height, `play button ${i + 1} stays a thumb-sized target`).toBeGreaterThanOrEqual(44);
      }
    });
  });

  test.describe('at 360 x 800 with 200 % text', () => {
    test.use({ viewport: { width: 360, height: 800 } });
    for (const screen of SCREENS) {
      test(`${screen.name}: no word is broken and nothing scrolls sideways`, async ({ page }) => {
        await freezeClock(page);
        await openGame(page, screen.build());
        await screen.prepare?.(page);
        await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        await page.evaluate(() => document.fonts.ready);
        expect(await brokenWords(page), 'words broken across two lines').toEqual([]);
        expect(await sideways(page), 'horizontal page overflow (px)').toBeLessThanOrEqual(1);
      });
    }
  });
});
