// Bug condition: non-secure context (plain HTTP on a LAN address) where crypto.randomUUID is undefined.
// Save as new profile, Start game and recording a play must still work and must not throw.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture } from './fixtures.ts';
import { dialog, openGame, savedBar, storedGame, storedProfiles, tap } from './support.ts';
import { openSetup, startGame, toConfirm } from './setup-helpers.ts';
import { withBases } from '../v05/helpers.ts';

/** Removes crypto.randomUUID before any app code runs, as browsers do outside secure contexts. */
async function withoutRandomUUID(page: Page): Promise<string[]> {
  await page.addInitScript(() => { Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }); });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  return errors;
}

test.describe('No secure context · crypto.randomUUID unavailable', () => {
  test('A: Save as new profile shows the saved message and stores a local- profile', async ({ page }) => {
    const errors = await withoutRandomUUID(page);
    await openSetup(page);
    expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined');
    await toConfirm(page);
    await page.getByText('Save these rules as a profile version').click();
    await page.getByLabel('New profile name (clone)').fill('Friday Rec');
    await tap(page, 'Save as new profile');
    await expect(page.getByRole('status').filter({ hasText: 'Saved Friday Rec v1.' })).toBeVisible({ timeout: 5000 });
    const stored = await storedProfiles(page);
    expect(stored).toHaveLength(1);
    expect(stored[0].profileId).toMatch(/^local-/);
    expect(errors).toEqual([]);
  });

  test('B: Start game reaches the scoring screen', async ({ page }) => {
    const errors = await withoutRandomUUID(page);
    await openSetup(page);
    await toConfirm(page);
    await startGame(page);
    expect((await storedGame(page)).events).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  test('C: a recorded play appears in the log', async ({ page }) => {
    const errors = await withoutRandomUUID(page);
    // Runners on 2B and 3B make the single open the Review Play dialog, which also generates ids.
    await openGame(page, withBases(fixture(), 0b110));
    await tap(page, /^1B/);
    await expect(dialog(page)).toBeVisible();
    await tap(page, /^Save single/);
    await expect(dialog(page)).toHaveCount(0, { timeout: 5000 });
    await expect(savedBar(page)).toContainText('Chris — single.');
    expect((await storedGame(page)).events).toHaveLength(3); // two seeded plays that load the bases, plus the recorded single
    expect(errors).toEqual([]);
  });
});
