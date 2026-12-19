// v0.8.1 field feedback on the Score view: HR(F) is never locked, FC sits with the outs, the scoreboard belongs to the Score view only,
// and an opponent fence HR reads as a scoring entry in the Scorebook.
import { expect, test } from '@playwright/test';
import { exec, fixture, play } from './fixtures.ts';
import { dialog, gameTab, openGame, savedBar, statsRow, storedGame, tap } from './support.ts';
import type { GameplayRules } from '../../src/domain/types.ts';

/** We are at our fence limit (fixed 1, one hit) under the given over-limit penalty. */
const atLimit = (penalty: GameplayRules['fence']['penalty']) => play(fixture({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'fixed', total: 1, penalty } }) }), 'HR');
const hrF = (page: import('@playwright/test').Page) => page.getByRole('button', { name: /^HR\(F\)/ });

test.describe('HR(F) is never locked', () => {
  test('over the limit when the league says it is an out: one tap records the batter out, no dialog; Undo takes it back', async ({ page }) => {
    await openGame(page, atLimit('dead-ball-out'));
    await expect(hrF(page)).toBeEnabled();
    await expect(page.locator('#why-HR')).toHaveText('Over limit · out');
    await hrF(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(savedBar(page)).toBeVisible();
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(1);
    expect(saved.events.at(-1)!.action).toMatchObject({ type: 'play', outcome: 'XFR', ruling: { note: 'Over the fence home-run limit: batter out (league rule).', countEffect: 'contact' } });
    const giovanni = await statsRow(page, 'Giovanni');
    expect([giovanni.PA, giovanni.AB, giovanni.H]).toEqual(['1', '1', '0']);
    await savedBar(page).getByRole('button', { name: /Undo/ }).click();
    await expect.poll(async () => (await storedGame(page)).view.outs).toBe(0);
  });
  test('over the limit when the over-limit penalty is not confirmed: a tap opens the umpire ruling and nothing is saved until it is filled in', async ({ page }) => {
    await openGame(page, atLimit('unconfirmed'));
    await expect(page.locator('#why-HR')).toHaveText('Over limit · umpire');
    const before = (await storedGame(page)).events.length;
    await hrF(page).click();
    await expect(dialog(page).getByRole('heading', { name: 'Review: Umpire fence ruling' })).toBeVisible();
    await tap(page, 'Cancel');
    expect((await storedGame(page)).events.length).toBe(before);
  });
  test('with no fence there is still nothing to tap: HR(F) is locked and says why', async ({ page }) => {
    await openGame(page, fixture({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'none' } }) }));
    await expect(hrF(page)).toBeDisabled();
    await expect(page.locator('#why-HR')).toHaveText('No fence');
  });
});

test('the play buttons: hits, walks and ROE in one group; every out, FC included, in the other', async ({ page }) => {
  await openGame(page, fixture());
  const group = (name: string) => page.getByRole('group', { name });
  await expect(group('Hits, walks & errors').getByRole('button')).toHaveText([/^1B/, /^2B/, /^3B/, /^HR\(F\)/, /^HR\(I\)/, /^BB/, /^ROE/]);
  await expect(group('Outs').getByRole('button')).toHaveText([/^K/, /^Fly out/, /^Line out/, /^Pop out/, /^Ground out/, /^GIDP/, /^FC/]);
  await expect(page.getByRole('group', { name: 'Other plays' })).toHaveCount(0);
});

test('the scoreboard shows on the Score view only', async ({ page }) => {
  await openGame(page, play(fixture(), 'K'));
  const board = page.getByRole('region', { name: 'Score', exact: true });
  await expect(board).toBeVisible();
  for (const view of ['Box Score', 'Scorebook', 'Teams', 'More'] as const) {
    await gameTab(page, view).click();
    await expect(board, view).toHaveCount(0);
  }
  await gameTab(page, 'Score').click();
  await expect(board).toBeVisible();
});

test('Scorebook: an opponent fence HR is a scoring entry, not a grey control entry', async ({ page }) => {
  let s = fixture({ side: 'home', profile: 'seed-mls' });
  s = exec(s, { type: 'opponentFence', runs: 2 });
  await openGame(page, s);
  await gameTab(page, 'Scorebook').click();
  const entry = page.locator('.book-list li', { hasText: /Opponent 2-run fence HR/ });
  await expect(entry).toBeVisible();
  await expect(entry).not.toHaveClass(/control/);
});
