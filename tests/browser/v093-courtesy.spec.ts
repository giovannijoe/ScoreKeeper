// v0.9.3 (SK-11): courtesy runners on the Score screen. The base keeps the player who reached, with a CR tag; the courtesy runner is
// tracked as CR; the run is credited to the player who reached. "Allowed, no limit" has no friction; a limited rule is tracked and explained, never enforced.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture, play } from './fixtures.ts';
import { dialog, gameTab, openGame, storedGame, tap } from './support.ts';
import { openRules, openSetup, toConfirm } from './setup-helpers.ts';
import type { CourtesyPolicy } from '../../src/domain/types.ts';

const allow = (policy: CourtesyPolicy, sameBatterOnce = false) => fixture({ gameplay: g => ({ ...g, courtesy: { policy, sameBatterOnce } }) });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('Courtesy runners (v0.9.3)', () => {
  test('allowed, no limit: one tap records it; the base keeps Mike with a CR tag; the run is Mike’s, not Pat’s', async ({ page }) => {
    await openGame(page, play(allow('unlimited'), '1B')); // Mike on first
    await tap(page, 'Courtesy runner…');
    await expect(dialog(page)).toContainText('Running for Mike #10 on 1B');
    await expect(dialog(page)).not.toContainText('league limit');
    await dialog(page).getByRole('button', { name: /^Pat #20/ }).click();
    await expect(dialog(page)).toHaveCount(0);
    const first = page.locator('.base-1');
    await expect(first.locator('strong')).toContainText('Mike'); await expect(first.locator('.cr-tag')).toHaveText('CR');
    await expect(first).toContainText('courtesy runner Pat');
    expect((await storedGame(page)).view.bases[1]).toMatchObject({ playerId: 'p0', runBy: 'p10' });
    await page.getByRole('button', { name: /^HR\(F\)/ }).click();
    await expect(page.locator('.base-1')).toContainText('Empty');
    const game = await storedGame(page);
    expect(game.view.stats.p0.R).toBe(1); expect(game.view.stats.p10.R).toBe(0); expect(game.view.stats.p1.RBI).toBe(2);
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText(/Courtesy runner: Pat runs for Mike at 1B/).first()).toBeVisible();
    await expect(page.getByText(/Pat \(CR for Mike\) scores/).first()).toBeVisible();
  });

  test('a limit is tracked, not enforced: the list says who is within it; a choice outside it is explained and needs Record anyway', async ({ page }) => {
    await openGame(page, play(play(allow('last-out'), '1B'), 'K')); // Mike on first; Giovanni made the last out
    await tap(page, 'Courtesy runner…');
    await expect(dialog(page).getByRole('button', { name: /^Giovanni #11/ })).toContainText('Within the league limit');
    const pat = dialog(page).getByRole('button', { name: /^Pat #20/ });
    await expect(pat).toContainText('Outside the league limit');
    await pat.click();
    await expect(dialog(page).getByRole('alert')).toContainText('The last out was made by Giovanni, not Pat (last-out rule).');
    await tap(page, 'Pick someone else'); await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await expect(pat).toBeFocused();
    await pat.click(); await tap(page, 'Record anyway');
    await expect(dialog(page)).toHaveCount(0);
    expect((await storedGame(page)).view.courtesy?.[0]).toMatchObject({ byPlayerId: 'p10', checks: ['The last out was made by Giovanni, not Pat (last-out rule).'] });
  });

  test('not offered when the league rules do not allow it', async ({ page }) => {
    await openGame(page, play(fixture(), '1B'));
    await expect(page.getByRole('button', { name: 'Courtesy runner…' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Manage lineup / substitutes' })).toBeVisible();
  });

  test('the league rule is chosen on League rules and frozen into the new game', async ({ page }) => {
    await openSetup(page); await toConfirm(page); await openRules(page);
    const rule = page.getByRole('region', { name: 'Courtesy runners' });
    await rule.getByLabel('Courtesy runners').selectOption({ label: 'Once per player per game' });
    await rule.getByRole('checkbox', { name: /same courtesy runner may not run for the same player twice/ }).check();
    await page.getByRole('button', { name: 'Done editing rules' }).click();
    await expect(page.getByRole('region', { name: 'Effective rules' })).toContainText('Once per player per game; never twice for the same player');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →');
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect((await storedGame(page)).config.league.gameplay.courtesy).toEqual({ policy: 'once', sameBatterOnce: true });
  });

  for (const size of [{ width: 360, height: 800, text: '200%' }, { width: 390, height: 844, text: '100%' }, { width: 820, height: 1180, text: '100%' }]) {
    test(`the courtesy-runner sheet fits ${size.width} px at ${size.text} text without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize(size);
      await openGame(page, play(play(allow('once', true), '1B'), '1B'));
      await page.evaluate(t => { document.documentElement.style.fontSize = t; }, size.text);
      await tap(page, 'Courtesy runner…');
      await dialog(page).getByRole('button', { name: /^2B · Mike/ }).click();
      await expect(dialog(page)).toContainText('Running for Mike #10 on 2B');
      expect(await sideways(page)).toBe(0);
      const box = (await dialog(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
    });
  }
});

test('on-base players and the batter are excluded, and Cancel leaves the lineup and score intact', async ({ page }) => {
  await openGame(page, play(allow('unlimited'), '1B'));
  const before = await storedGame(page);
  const trigger = page.getByRole('button', { name: 'Courtesy runner…' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const list = dialog(page).getByRole('list', { name: 'Who runs' });
  await expect(list.getByRole('button', { name: /^(Mike|Giovanni) / })).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Chris #12 · Active' })).toBeEnabled();
  await expect(list.getByRole('button', { name: 'Pat #20 · Bench' })).toBeEnabled();
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(trigger).toBeFocused();
  expect(await storedGame(page)).toEqual(before);
});

test('a warning is tied to its base and changing bases clears the override before a one-tap save', async ({ page }) => {
  await openGame(page, play(play(play(allow('last-out'), '1B'), '1B'), 'K'));
  const before = await storedGame(page);
  await tap(page, 'Courtesy runner…');
  await expect(dialog(page).getByRole('list', { name: 'Who runs' })).toHaveCount(0);
  await tap(page, /^2B · Mike/);
  await tap(page, /^Pat #20/);
  await expect(dialog(page).getByRole('alert')).toContainText('Chris');
  await tap(page, /^1B · Giovanni/);
  await expect(dialog(page).getByRole('button', { name: 'Record anyway' })).toHaveCount(0);
  await tap(page, /^Chris #12/);
  await expect(dialog(page)).toHaveCount(0);
  const saved = await storedGame(page);
  expect(saved.view.membership).toEqual(before.view.membership);
  expect(saved.view.bases[2]).toEqual(before.view.bases[2]);
  expect(saved.view.bases[1]).toMatchObject({ playerId: 'p1', runBy: 'p2' });
  expect(saved.events).toHaveLength(before.events.length + 1);
});

test('no free player explains the physical restriction and offers no runner action', async ({ page }) => {
  await openGame(page, play(fixture({ players: 2, bench: 0, gameplay: g => ({
    ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false },
  }) }), '1B'));
  await tap(page, 'Courtesy runner…');
  await expect(dialog(page)).toContainText('Nobody else in today’s game is free to run');
  await expect(dialog(page).getByRole('list', { name: 'Who runs' })).toHaveCount(0);
  await tap(page, 'Cancel and close');
  await expect(dialog(page)).toHaveCount(0);
});
