import { expect, test } from '@playwright/test';
import { fixture, play } from './fixtures.ts';
import { dialog, openGame, savedBar, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';

for (const width of [360, 390]) {
  test(`D-62: all league combinations keep the same scoring positions at ${width}px`, async ({ browser, baseURL }) => {
    const positions = new Map<string, number[]>();
    for (const mode of ['unlimited', 'none'] as const) for (const roeEnabled of [true, false]) {
      const page = await browser.newPage({ baseURL, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
      const game = fixture({ gameplay: g => ({ ...g, roeEnabled, fence: { ...g.fence, mode } }) });
      await openGame(page, withBases(game, 0b101));
      await page.evaluate(() => document.fonts.ready);
      const buttons = await page.locator('button.play').evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { label: node.querySelector('strong')!.textContent!, x, y, width, height };
      }));
      expect(buttons).toHaveLength(10 + Number(roeEnabled) + Number(mode !== 'none'));
      expect(buttons.some(b => b.label === 'ROE')).toBe(roeEnabled);
      expect(buttons.some(b => b.label === 'HR(F)')).toBe(mode !== 'none');
      expect(new Set(buttons.map(b => b.y)).size).toBe(4);
      expect(new Set(buttons.map(b => b.x)).size).toBe(3);
      for (const button of buttons) {
        expect(Math.abs(button.width - buttons[0].width)).toBeLessThan(1);
        expect(button.height).toBe(48);
        const xy = [button.x, button.y];
        if (!positions.has(button.label)) positions.set(button.label, xy);
        expect(xy, button.label).toEqual(positions.get(button.label));
      }
      await page.close();
    }
  });
}

test('with two outs and a runner, Caught waits for the type before saving the third out', async ({ page }) => {
  const game = play(play(play(fixture(), '1B'), 'K'), 'K');
  await openGame(page, game);
  await tap(page, /^Caught/);
  await expect(dialog(page)).toHaveAccessibleName('Caught out');
  expect((await storedGame(page)).events).toHaveLength(game.events.length);
  await tap(page, 'Line out');
  await expect(savedBar(page)).toBeVisible();
  const saved = await storedGame(page);
  expect(saved.view.outs).toBe(3);
  expect(saved.events.at(-1)!.action).toMatchObject({ outcome: 'airout', caughtKind: 'line' });
});
