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
  test('with no fence HR(F) is hidden and HR(I) remains available', async ({ page }) => {
    await openGame(page, fixture({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'none' } }) }));
    await expect(hrF(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^HR\(I\)/ })).toBeEnabled();
    await page.locator('details.more > summary').click();
    await expect(page.locator('details.more')).toContainText('HR(F):');
  });
});

test('D-62: four fixed rows with optional league actions last in each group', async ({ page }) => {
  await openGame(page, fixture({ gameplay: g => ({ ...g, roeEnabled: true }) }));
  const group = (name: string) => page.getByRole('group', { name, exact: true });
  await expect(group('Hits / Walks').getByRole('button')).toHaveText([/^1B/, /^2B/, /^3B/, /^HR\(I\)/, /^BB/, /^HR\(F\)/]);
  await expect(group('Outs / Other plays').getByRole('button')).toHaveText([/^K/, /^Caught/, /^Ground out/, /^GIDP/, /^FC/, /^ROE/]);
  await expect(page.getByRole('group', { name: 'Other plays', exact: true })).toHaveCount(0);
});

test('Caught with empty bases saves one out immediately and Undo restores the batter', async ({ page }) => {
  await openGame(page, fixture());
  await tap(page, /^Caught/);
  await expect(dialog(page)).toHaveCount(0);
  await expect(savedBar(page)).toContainText('Mike — caught out');
  const saved = await storedGame(page);
  expect(saved.events).toHaveLength(1);
  expect(saved.view.outs).toBe(1);
  expect(saved.events[0].action).toMatchObject({ outcome: 'airout' });
  await savedBar(page).getByRole('button', { name: /Undo/ }).click();
  await expect.poll(async () => (await storedGame(page)).view.outs).toBe(0);
  await expect(page.locator('.upcoming .now')).toContainText('Mike');
});

test('Caught with a runner goes directly to review, allows Cancel and records a double-up', async ({ page }) => {
  const game = play(fixture(), '1B');
  await openGame(page, game);
  await tap(page, /^Caught/);
  await expect(dialog(page).getByRole('heading', { name: 'Review: Caught out' })).toBeVisible();
  await expect(dialog(page).getByRole('group', { name: /Kind of catch|Caught by/ })).toHaveCount(0);
  await tap(page, 'Cancel');
  expect((await storedGame(page)).events).toHaveLength(game.events.length);
  await tap(page, /^Caught/);
  await tap(page, /^Edit runners/);
  await tap(page, 'Doubled off');
  await tap(page, /^Save caught out/);
  await expect(savedBar(page)).toBeVisible();
  const saved = await storedGame(page);
  expect(saved.events).toHaveLength(game.events.length + 1);
  expect(saved.view.outs).toBe(2);
  expect(saved.events.at(-1)!.action).toMatchObject({ outcome: 'airout', movements: expect.arrayContaining([
    expect.objectContaining({ outKind: 'appeal', appealKind: 'doubled-off' }),
  ]) });
});

for (const sacFly of ['outfield', 'any-fielder'] as const) {
  test(`Caught tag-up: only show the fielder if it affects credit (${sacFly})`, async ({ page }) => {
    await openGame(page, play(fixture({ gameplay: g => ({ ...g, sacFly }) }), '3B'));
    await tap(page, /^Caught/);
    await tap(page, /^Edit runners/);
    const fielder = dialog(page).getByRole('group', { name: 'Caught by' });
    await expect(fielder).toHaveCount(0);
    await tap(page, /Mike.*SAFE Home/);
    await expect(dialog(page).getByRole('button', { name: 'Save sacrifice fly' })).toBeEnabled();
    if (sacFly === 'outfield') await fielder.getByRole('button', { name: 'Infielder' }).click();
    else await expect(fielder).toHaveCount(0);
    await tap(page, sacFly === 'outfield' ? 'Save caught out' : 'Save sacrifice fly');
    await expect(savedBar(page)).toBeVisible();
    const saved = await storedGame(page);
    expect(saved.view.stats.p1).toMatchObject({ SF: sacFly === 'outfield' ? 0 : 1, AB: sacFly === 'outfield' ? 1 : 0, RBI: 1 });
  });
}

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
