// Workflow 6: Scorebook correction and undo (last-in-first-out), including resolving pending statistical credit.
import { expect, test } from '@playwright/test';
import { exec, fixture, pendingGame, play } from './fixtures.ts';
import { gameTab, halfStat, openGame, score, statsRow, storedEventCount, tap } from './support.ts';

const entries = (page: import('@playwright/test').Page) => page.locator('.book-half li');

test.describe('Scorebook undo', () => {
  test('only the latest unit can be undone; older units say "Undo later events first"', async ({ page }) => {
    await openGame(page, play(play(fixture(), 'K'), '1B'));
    await gameTab(page, 'Scorebook').click();
    await expect(entries(page)).toHaveCount(2);
    await expect(entries(page).first()).toContainText('single');
    await expect(entries(page).first().getByRole('button')).toBeEnabled();
    await expect(entries(page).first().getByRole('button')).toHaveText('Undo');
    await expect(entries(page).nth(1).getByRole('button')).toBeDisabled();
    await expect(entries(page).nth(1).getByRole('button')).toHaveAccessibleName('Undo later events first');
  });

  test('undoing in reverse order restores outs, bases and batter each time; entries stay in the book marked UNDONE; there is no redo', async ({ page }) => {
    await openGame(page, play(play(fixture(), 'K'), '1B')); // Mike K (1 out), Giovanni singles
    await expect(page.locator('.base-1 strong')).toHaveText('Giovanni');
    const start = await storedEventCount(page);
    await gameTab(page, 'Scorebook').click();
    await entries(page).first().getByRole('button', { name: /^Undo:/ }).click();
    await expect(entries(page).first()).toContainText('UNDONE');
    await expect(entries(page).first().getByRole('button')).toHaveCount(0);
    expect(await storedEventCount(page), 'an undo is a recorded event, not a deletion').toBe(start + 1);
    await gameTab(page, 'Score').click();
    await expect(page.locator('.base-1 strong')).toHaveText('Empty');
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Giovanni');
    await gameTab(page, 'Scorebook').click();
    // The strikeout is now the latest active unit.
    const strikeout = entries(page).filter({ hasText: 'strikeout' });
    await expect(strikeout.getByRole('button')).toBeEnabled();
    await strikeout.getByRole('button').click();
    await expect(entries(page).filter({ hasText: 'UNDONE' })).toHaveCount(2);
    await expect(page.getByRole('button', { name: /Redo/i })).toHaveCount(0);
    await gameTab(page, 'Score').click();
    expect(await halfStat(page, 0)).toBe('0/3');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Mike');
    expect((await statsRow(page, 'Mike')).PA).toBe('0');
  });

  test('undo survives a reload (it is saved, not only displayed)', async ({ page }) => {
    await openGame(page, play(fixture(), 'HRI'));
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    await gameTab(page, 'Scorebook').click();
    await entries(page).first().getByRole('button', { name: /^Undo:/ }).click();
    await expect.poll(() => storedEventCount(page), { message: 'wait for the undo to be written before reloading' }).toBe(2);
    await page.reload();
    await expect(entries(page).first()).toContainText('UNDONE');
    await gameTab(page, 'Score').click();
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await gameTab(page, 'Scorebook').click();
    await expect(entries(page).first()).toContainText('UNDONE');
  });

  test('the scorebook groups units by half, newest half first, with the half total', async ({ page }) => {
    let s = play(fixture({ innings: 3 }), 'HRI');
    s = exec(exec(s, { type: 'endHalf', reason: 'early', note: 'agreed' }), { type: 'opponentRun', amount: 2 });
    await openGame(page, s);
    await gameTab(page, 'Scorebook').click();
    const halves = page.locator('.book-half h3');
    await expect(halves).toHaveCount(2);
    await expect(halves.nth(0)).toContainText('Bottom 1 · Northside Owls');
    await expect(halves.nth(0)).toContainText('2 R');
    await expect(halves.nth(1)).toContainText('Top 1 · Sunday Sluggers');
    await expect(halves.nth(1)).toContainText('1 R');
  });
});

test.describe('Scorebook correction of pending statistical credit', () => {
  test('a pending credit is listed, blocks strict stats, and is resolved with a recorded basis; Undo reverses it', async ({ page }) => {
    await openGame(page, pendingGame());
    await gameTab(page, 'Box Score').click();
    await expect(page.getByText(/1 pending credit entry: box score is INCOMPLETE/)).toBeVisible();
    await gameTab(page, 'Scorebook').click();
    const section = page.getByRole('region', { name: 'Pending statistical credit' });
    await expect(section.getByRole('heading', { name: 'Pending statistical credit · 1' })).toBeVisible();
    const resolve = section.getByRole('button', { name: 'Resolve credit' });
    await expect(resolve).toBeDisabled();
    // Invalid combination is rejected by the engine and nothing changes.
    await section.getByLabel('AB', { exact: true }).fill('1');
    await section.getByLabel('H', { exact: true }).fill('0');
    await section.getByLabel('TB', { exact: true }).fill('2');
    await section.getByLabel('Decision basis (required)').fill('league office');
    const before = await storedEventCount(page);
    await resolve.click();
    await expect(page.getByRole('alert')).toContainText('TB must be 0 without a hit');
    expect(await storedEventCount(page)).toBe(before);
    await section.getByLabel('TB', { exact: true }).fill('0');
    await resolve.click();
    await expect(section).toHaveCount(0);
    await expect(page.getByText(/Statistical credit resolved for .*AB 1, H 0, TB 0\. Basis: league office\./)).toBeVisible();
    await gameTab(page, 'Box Score').click();
    await expect(page.getByText(/pending credit entr/)).toHaveCount(0);
    // The resolution is the latest unit, so it can be undone: the credit becomes pending again.
    await gameTab(page, 'Scorebook').click();
    await page.getByRole('button', { name: /^Undo: Statistical credit resolved/ }).click();
    await expect(page.getByRole('heading', { name: 'Pending statistical credit · 1' })).toBeVisible();
  });

  test('resolving credit changes statistics only: bases, outs and score stay as scored', async ({ page }) => {
    await openGame(page, pendingGame());
    const outs = await halfStat(page, 0);
    const us = (await score(page)).us;
    await gameTab(page, 'Scorebook').click();
    const section = page.getByRole('region', { name: 'Pending statistical credit' });
    await section.getByLabel('AB', { exact: true }).fill('1');
    await section.getByLabel('H', { exact: true }).fill('0');
    await section.getByLabel('TB', { exact: true }).fill('0');
    await section.getByLabel('Decision basis (required)').fill('counts as an out');
    await tap(page, 'Resolve credit');
    await gameTab(page, 'Score').click();
    expect(await halfStat(page, 0)).toBe(outs);
    expect((await score(page)).us).toBe(us);
  });
});
