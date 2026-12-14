// v0.9.5 (B-113): the status pill keeps its footprint while the words change, including at 200% text.
import { expect, test } from '@playwright/test';
import { openGame } from './support.ts';
import { openSetup } from './setup-helpers.ts';
import { fixture } from './fixtures.ts';
import { play } from '../v05/helpers.ts';

test.describe('calm sync status', () => {
  test('the pill keeps its size across local states and fits at 200% text', async ({ page }) => {
    await openSetup(page);
    const pill = page.locator('.status-pill.calm-status').first();
    await expect(pill).toHaveText('● Local-only scorebook');
    const before = await pill.boundingBox();
    expect(before).not.toBeNull();
    await openGame(page, play(fixture(), 'K'));
    await expect(pill).toHaveText('● Saved on this device');
    const after = await pill.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.round(after!.width)).toBe(Math.round(before!.width));
    expect(Math.round(after!.height)).toBe(Math.round(before!.height));

    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.evaluate(() => document.fonts.ready);
    const large = await pill.boundingBox();
    expect(large).not.toBeNull();
    expect(large!.x).toBeGreaterThanOrEqual(0);
    expect(large!.x + large!.width).toBeLessThanOrEqual(361);
    await expect(pill).toHaveText('● Saved on this device');
  });
});