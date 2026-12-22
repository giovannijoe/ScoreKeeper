// B-227 (D-72): Game controls → Correct opponent runs sets the right total for a finished opponent half, in an active or a Final game.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { endHalf, exec, finishOurHalf, fixture, play } from './fixtures.ts';
import type { GameState } from '../../src/domain/types.ts';
import { dialog, gameTab, openGame, storedEventCount, storedGame, tap } from './support.ts';
const runs = (s: GameState, n: number) => { for (let i = 0; i < n; i++) s = exec(s, { type: 'opponentRun', amount: 1 }); return s; };
const card = (page: Page) => dialog(page).locator('.pending-card').first();
async function openCorrection(page: Page) {
  await tap(page, 'Game ⋯');
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Correct opponent runs' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Correct opponent runs' })).toBeVisible();
}
test.describe('Correct opponent runs', () => {
  test('an over-counted finished half is set to the right total with a reason; the entries stay and the Scorebook records it', async ({ page }) => {
    let s = runs(finishOurHalf(fixture()), 3);
    for (let i = 0; i < 3; i++) s = exec(s, { type: 'opponentOut' });
    await openGame(page, endHalf(s));
    const before = await storedEventCount(page);
    await openCorrection(page);
    await expect(card(page)).toContainText('Bottom 1 · Northside Owls · recorded 3');
    const save = card(page).getByRole('button', { name: 'Save correction' });
    await expect(save, 'nothing changed yet').toBeDisabled();
    await card(page).getByRole('button', { name: 'One run fewer' }).click();
    await card(page).getByRole('button', { name: 'One run fewer' }).click();
    await expect(card(page).getByRole('status')).toHaveText('Score Sunday Sluggers 0–3 Northside Owls → 0–1');
    await expect(save, 'a reason is required').toBeDisabled();
    await card(page).getByLabel('Reason (required)').fill('Checked with the umpire');
    await save.click();
    await expect(card(page)).toContainText('recorded 1');
    expect(await storedEventCount(page)).toBe(before + 1);
    const saved = await storedGame(page);
    expect(saved.events.at(-1)!.action).toEqual({ type: 'opponentRunsCorrection', inning: 1, runs: 1, note: 'Checked with the umpire' });
    expect(saved.view.innings[0].opponent).toBe(1); expect(saved.view.score.opponent).toBe(1);
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText(/Northside Owls runs corrected: bottom 1 3 → 1\. Score 0–3 → 0–1\. Reason: Checked with the umpire/)).toBeVisible();
  });
  test('a Final game stays Final; the winning-run rule caps the total and the result change is shown before saving', async ({ page }) => {
    // One inning: we score 1 in the top; they walk off with 2 in the bottom.
    await openGame(page, runs(finishOurHalf(play(fixture({ innings: 1 }), 'HR')), 2));
    await tap(page, /Confirm End Half · ends the game/);
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    await openCorrection(page);
    await expect(card(page)).toContainText('Bottom 1 · Northside Owls · recorded 2');
    await expect(card(page).getByRole('button', { name: 'One run more' }), 'only the runs needed to win count').toBeDisabled();
    await card(page).getByRole('button', { name: 'One run fewer' }).click();
    await expect(card(page).getByRole('status')).toHaveText('Score Sunday Sluggers 1–2 Northside Owls → 1–1 · result changes L → T');
    await card(page).getByLabel('Reason (required)').fill('Second run was not scored');
    await card(page).getByRole('button', { name: 'Save correction' }).click();
    await expect(card(page)).toContainText('recorded 1');
    const saved = await storedGame(page);
    expect(saved.view.status).toBe('complete');
    expect(saved.view.control.ended?.official).toEqual({ us: 1, opponent: 1 });
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await expect(page.getByRole('heading', { name: 'Regulation · opponent runs corrected' })).toBeVisible();
  });
});
