// Workflow 13: fence-count reconciliation through Game controls (Game ⋯ → Fence counts).
// An opponent half saved with "fence HR count NOT RECORDED" leaves an unknown count that gates HR(F) with NEEDS REVIEW until it is reconciled with a source.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { finishOurHalf, fixture, play, quick } from './fixtures.ts';
import { dialog, gameTab, openGame, storedEventCount, storedGame, tap } from './support.ts';
import type { GameState } from '../../src/domain/types.ts';
const fenceRow = (page: Page) => page.locator('.rule-row').first();
const hrF = (page: Page) => page.getByRole('button', { name: /^HR\(F\)/ });
// v0.8.1: HR(F) is never locked. A legal fence HR reads "Fence HR"; when the limit or an unknown count gates it, the button shows why and a tap asks for the umpire's ruling.
const expectLegal = async (page: Page) => { await expect(hrF(page)).toBeEnabled(); await expect(page.locator('#why-HR')).toHaveText('Fence HR'); };
const expectGated = async (page: Page, note: string | RegExp) => { await expect(hrF(page)).toBeEnabled(); await expect(page.locator('#why-HR')).toHaveText(note); };
const fenceSection = (page: Page) => dialog(page).locator('section.rule-field', { has: page.getByRole('heading', { name: 'Fence counts' }) });
async function openControls(page: Page) {
  await tap(page, 'Game ⋯');
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Rules summary' }).click();
}
const closeControls = async (page: Page) => { await page.getByRole('button', { name: 'Cancel and close' }).click(); await expect(dialog(page)).toHaveCount(0); };
/** MLS profile (2 fence HRs each, then wait, then lead by 1). Opponent scored 3 in the 1st with its fence-HR count NOT RECORDED. We are batting in the 2nd. */
const unknownOpponent = (ourFence = 0): GameState => {
  let s = fixture({ profile: 'seed-mls' });
  for (let i = 0; i < ourFence; i++) s = play(s, 'HR');
  return quick(finishOurHalf(s), 3, null);
};
const reconcile = async (page: Page, count: string, source: string) => {
  const card = fenceSection(page).locator('.pending-card');
  await card.getByLabel('Count').fill(count);
  await card.getByLabel('Source (required)').fill(source);
  await card.getByRole('button', { name: 'Reconcile count' }).click();
};
test.describe('Fence counts · reconciliation', () => {
  test('an unknown opponent count shows NEEDS REVIEW, gates HR(F) to an umpire ruling, and leaves every other play available', async ({ page }) => {
    await openGame(page, unknownOpponent());
    await expect(fenceRow(page)).toContainText('Fence HR · Us 0 / Northside Owls ? · NEEDS REVIEW');
    await expectGated(page, 'NEEDS REVIEW');
    await expect(page.getByRole('button', { name: /^HR\(I\)/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: /^1B/ })).toBeEnabled();
    await fenceRow(page).getByRole('button', { name: 'Why?' }).click();
    await expect(page.locator('.info[role=status]')).toContainText('Reconcile it in Game → Fence counts');
  });
  test('Game controls lists the unknown half; Reconcile needs both a count and a source', async ({ page }) => {
    await openGame(page, unknownOpponent());
    await openControls(page);
    await expect(fenceSection(page).locator('.badge')).toHaveText('1 unknown');
    const card = fenceSection(page).locator('.pending-card');
    await expect(card).toContainText('Northside Owls · bottom 1: count unknown');
    const button = card.getByRole('button', { name: 'Reconcile count' });
    await expect(button).toBeDisabled();
    await card.getByLabel('Count').fill('1');
    await expect(button, 'count alone is not enough').toBeDisabled();
    await card.getByLabel('Source (required)').fill('   ');
    await expect(button, 'a blank source is not a source').toBeDisabled();
    await card.getByLabel('Source (required)').fill('opponent scorer');
    await expect(button).toBeEnabled();
  });
  test('reconciling a count of 1 reopens HR(F) (initial allowance), is saved with its source, and the Scorebook records it', async ({ page }) => {
    await openGame(page, unknownOpponent());
    const before = await storedEventCount(page);
    await openControls(page);
    await reconcile(page, '1', 'opponent scorer');
    await expect(fenceSection(page).locator('.badge')).toHaveText('all known');
    await expect(fenceSection(page)).toContainText('All fence counts are known. Corrections of known counts use LIFO undo.');
    expect(await storedEventCount(page)).toBe(before + 1);
    await closeControls(page);
    await expect(fenceRow(page)).toContainText('Fence HR · Us 0 / Northside Owls 1 · INITIAL ALLOWANCE');
    await expectLegal(page);
    const saved = await storedGame(page);
    expect(saved.events.at(-1)!.action).toMatchObject({ type: 'fenceReconcile', side: 'opponent', inning: 1, half: 'bottom', count: 1, note: 'opponent scorer' });
    expect(saved.view.fence.find(f => f.side === 'opponent')).toMatchObject({ allowance: 1, credited: 1 });
    // Runs never create a count: the opponent's 3 runs stay 3 and the new count is exactly what the scorer entered.
    expect(saved.view.score.opponent).toBe(3);
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Fence count reconciled: Northside Owls bottom 1 = 1. Source: opponent scorer')).toBeVisible();
  });
  test('a count above the opponent’s runs is rejected and nothing is saved', async ({ page }) => {
    await openGame(page, unknownOpponent());
    const before = await storedEventCount(page);
    await openControls(page);
    await reconcile(page, '4', 'umpire card');
    await expect(page.getByRole('alert').filter({ hasText: /0 to 3/ })).toBeVisible();
    await expect(fenceSection(page).locator('.badge')).toHaveText('1 unknown');
    expect(await storedEventCount(page)).toBe(before);
    await closeControls(page);
    await expectGated(page, 'NEEDS REVIEW');
  });
  test('the reconciled value decides the matching rule: us 2 / them 2 allows the next HR(F); us 2 / them 1 makes us wait', async ({ page }) => {
    await openGame(page, unknownOpponent(2));
    await expect(fenceRow(page)).toContainText('Fence HR · Us 2 / Northside Owls ? · NEEDS REVIEW');
    await openControls(page);
    await reconcile(page, '2', 'both scorers agree');
    await closeControls(page);
    await expect(fenceRow(page)).toContainText('Fence HR · Us 2 / Northside Owls 2 · MATCH PHASE');
    await expectLegal(page);
  });
  test('us 2 / them 1: both teams must reach 2 first, so HR(F) is over the limit and shows the reason', async ({ page }) => {
    await openGame(page, unknownOpponent(2));
    await openControls(page);
    await reconcile(page, '1', 'opponent scorer');
    await closeControls(page);
    await expectGated(page, 'Over limit · umpire'); // this v0.8.0-era game's over-limit penalty is not confirmed
    await expect(fenceRow(page)).toContainText('Us 2 / Northside Owls 1');
    await fenceRow(page).getByRole('button', { name: 'Why?' }).click();
    await expect(page.locator('.info[role=status]')).toContainText('both teams must reach 2 before either may hit another fence HR');
  });
  test('Undo of the reconciliation (Scorebook) makes the count unknown again and re-gates HR(F)', async ({ page }) => {
    await openGame(page, unknownOpponent());
    await openControls(page);
    await reconcile(page, '1', 'opponent scorer');
    await closeControls(page);
    await expectLegal(page);
    await gameTab(page, 'Scorebook').click();
    await page.getByRole('button', { name: /^Undo: Fence count reconciled/ }).click();
    await gameTab(page, 'Score').click();
    await expect(fenceRow(page)).toContainText('NEEDS REVIEW');
    await expectGated(page, 'NEEDS REVIEW');
    expect((await storedGame(page)).view.fence.find(f => f.side === 'opponent')).toMatchObject({ allowance: null });
  });
  test('several unknown halves are listed separately and reconciled one at a time', async ({ page }) => {
    let s = unknownOpponent();
    s = quick(finishOurHalf(s), 2, null);
    await openGame(page, s);
    await openControls(page);
    await expect(fenceSection(page).locator('.badge')).toHaveText('2 unknown');
    await expect(fenceSection(page).locator('.pending-card')).toHaveCount(2);
    await fenceSection(page).locator('.pending-card').filter({ hasText: 'bottom 2' }).getByLabel('Count').fill('0');
    await fenceSection(page).locator('.pending-card').filter({ hasText: 'bottom 2' }).getByLabel('Source (required)').fill('scorebook');
    await fenceSection(page).locator('.pending-card').filter({ hasText: 'bottom 2' }).getByRole('button', { name: 'Reconcile count' }).click();
    await expect(fenceSection(page).locator('.badge')).toHaveText('1 unknown');
    await expect(fenceSection(page).locator('.pending-card')).toHaveCount(1);
    await expect(fenceSection(page).locator('.pending-card')).toContainText('bottom 1');
    const saved = await storedGame(page);
    expect(saved.view.fence.filter(f => f.side === 'opponent').map(f => [f.inning, f.allowance])).toEqual([[1, null], [2, 0]]);
  });
  test('a no-fence league has no Fence counts section', async ({ page }) => {
    await openGame(page, fixture({ profile: 'seed-snl' }));
    await openControls(page);
    await expect(dialog(page).getByRole('heading', { name: 'Fence counts' })).toHaveCount(0);
  });
});
