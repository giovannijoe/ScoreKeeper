// Workflow 4: End Half Early.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, finishOurHalf, fixture, play } from './fixtures.ts';
import { dialog, gameTab, halfStat, openGame, score, storedEventCount, tap } from './support.ts';

const openEarly = async (page: Page) => { await tap(page, /End half early/); await expect(dialog(page)).toBeVisible(); };
const confirm = (page: Page) => dialog(page).getByRole('button', { name: 'Confirm end' });

test.describe('End half early', () => {
  test('summarises the half, requires a reason, then moves to the opponent half and records the reason', async ({ page }) => {
    await openGame(page, play(play(fixture({ innings: 3 }), 'K'), 'HRI'));
    expect(await halfStat(page, 0)).toBe('1/3');
    await openEarly(page);
    await expect(dialog(page)).toContainText('Top 1 · 1 run · 1 out. Ending before three outs or the cap needs a reason.');
    await expect(confirm(page), 'no reason, no confirmation').toBeDisabled();
    await dialog(page).getByLabel('Why is this half ending early?').fill('   ');
    await expect(confirm(page), 'whitespace is not a reason').toBeDisabled();
    await dialog(page).getByLabel('Why is this half ending early?').fill('Umpire called time; agreed half ended');
    const before = await storedEventCount(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before + 1);
    await expect(page.getByText('▼ BOTTOM 1 of 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true })).toBeVisible();
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('End of top 1 confirmed (early: Umpire called time; agreed half ended).')).toBeVisible();
  });

  test('"Keep half open" and Escape leave the half untouched', async ({ page }) => {
    await openGame(page, fixture());
    const before = await storedEventCount(page);
    await openEarly(page);
    await dialog(page).getByLabel('Why is this half ending early?').fill('typed but not confirmed');
    await tap(page, 'Keep half open');
    await expect(dialog(page)).toHaveCount(0);
    await openEarly(page);
    await expect(dialog(page).getByLabel('Why is this half ending early?'), 'the reason box starts empty each time').toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('▲ TOP 1 of 7 · OUR HALF')).toBeVisible();
    expect(await storedEventCount(page)).toBe(before);
  });

  test('works for a live opponent half, keeps runs already scored, and ends the game when it is the last half', async ({ page }) => {
    let s = play(fixture({ innings: 1 }), 'HRI'); // we lead 1–0
    s = exec(s, { type: 'endHalf', reason: 'early', note: 'agreed' });
    s = exec(s, { type: 'opponentRun', amount: 1 }); // tied 1–1, no walk-off
    await openGame(page, s);
    await expect(page.getByRole('heading', { name: 'Opponent scoring' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true })).toBeVisible();
    await openEarly(page);
    await expect(dialog(page)).toContainText('Bottom 1 · 1 run · 0 outs.');
    await dialog(page).getByLabel('Why is this half ending early?').fill('Darkness');
    await confirm(page).click();
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Regulation tie — ties allowed (no extras engine)' })).toBeVisible();
    expect(await score(page)).toEqual({ us: '1', them: '1' });
  });

  test('is not offered while an opponent Quick Score entry is pending, nor once a half is complete', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ innings: 3 })));
    await tap(page, 'Quick Score instead');
    await expect(page.getByRole('button', { name: /End half early/ })).toHaveCount(0);
    await tap(page, 'Track live instead');
    await expect(page.getByRole('button', { name: /End half early/ })).toBeVisible();
    await tap(page, '+ OUT'); await tap(page, '+ OUT'); await tap(page, '+ OUT');
    await expect(page.getByRole('heading', { name: 'Half complete — 3 outs' })).toBeVisible();
    await expect(page.getByRole('button', { name: /End half early/ })).toHaveCount(0);
  });

  test('can be undone from the Scorebook, restoring the half with its outs', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await openEarly(page);
    await dialog(page).getByLabel('Why is this half ending early?').fill('Rain delay');
    await confirm(page).click();
    await gameTab(page, 'Scorebook').click();
    await page.getByRole('button', { name: /^Undo: End of top 1 confirmed/ }).click();
    await gameTab(page, 'Score').click();
    await expect(page.getByText('▲ TOP 1 of 7 · OUR HALF')).toBeVisible();
    expect(await halfStat(page, 0)).toBe('1/3');
  });
});

test('a stopped half previews the next side, and the final shortcuts leave the saved game intact', async ({ page }) => {
  await openGame(page, play(play(play(fixture({ innings: 1 }), 'K'), 'K'), 'K'));
  const before = await storedEventCount(page);
  await expect(page.getByText('Next: Bottom 1 · Northside Owls')).toBeVisible();
  await tap(page, 'End game…');
  await expect(dialog(page).getByRole('button', { name: 'End Game', exact: true })).toBeDisabled();
  await tap(page, 'Cancel and close');
  await expect(dialog(page)).toHaveCount(0);
  await tap(page, 'Review scorebook');
  await expect(gameTab(page, 'Scorebook')).toHaveAttribute('aria-pressed', 'true');
  await gameTab(page, 'Score').click();
  expect(await storedEventCount(page)).toBe(before);
  await tap(page, /Confirm End Half/);
  await expect(page.getByRole('heading', { name: 'Opponent scoring' })).toBeVisible();
  expect(await storedEventCount(page)).toBe(before + 1);
  await tap(page, '+ Run');
  await tap(page, /Confirm End Half · ends the game/);
  await expect(page.getByText('Final', { exact: true })).toBeVisible();
  expect(await score(page)).toEqual({ us: '0', them: '1' });
  await expect(page.getByRole('region', { name: 'Scoring', exact: true })).toHaveCount(0);
  await tap(page, 'View box score');
  await expect(gameTab(page, 'Box Score')).toHaveAttribute('aria-pressed', 'true');
  await gameTab(page, 'Score').click();
  await tap(page, 'Review scorebook');
  await expect(gameTab(page, 'Scorebook')).toHaveAttribute('aria-pressed', 'true');
  await gameTab(page, 'Score').click();
  await tap(page, 'Return to games');
  await expect(page.getByRole('button', { name: 'Games', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await storedEventCount(page)).toBe(before + 3);
});
