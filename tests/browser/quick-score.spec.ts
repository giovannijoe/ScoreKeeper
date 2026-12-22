// Workflow 1: Opponent Quick Score, including run caps and inning completion.
import { expect, test } from '@playwright/test';
import { finishOurHalf, fixture } from './fixtures.ts';
import { gameTab, halfStat, openGame, savedBar, score, storedEventCount, tap } from './support.ts';

const finalRuns = (page: import('@playwright/test').Page) => page.getByLabel('Final runs');
const quickMode = async (page: import('@playwright/test').Page) => { await tap(page, 'Quick Score instead'); await expect(page.getByText('QUICK SCORE')).toBeVisible(); };

test.describe('Opponent Quick Score', () => {
  test('records the half total in one entry, leaves outs untracked, and ends the half only on confirmation', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ runCap: 5, innings: 3 })));
    await quickMode(page);
    await expect(page.getByText(/Outs are UNTRACKED, never invented/)).toBeVisible();
    await finalRuns(page).fill('3');
    await expect(page.getByRole('button', { name: 'Record final half' }), 'a fence-HR count must be chosen before saving').toBeDisabled();
    await tap(page, '0 (confirmed none)');
    await tap(page, 'Record final half');
    await expect(page.getByRole('heading', { name: 'Half complete — opponent total confirmed' })).toBeVisible();
    expect(await score(page)).toEqual({ us: '0', them: '3' });
    expect(await halfStat(page, 0)).toBe('—');
    await expect(page.locator('.half-summary .label').first()).toHaveText('OUTS UNTRACKED');
    await expect(page.getByText('▼ BOTTOM 1 of 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true })).toBeVisible();
    // Not advanced until confirmed (inning is still 1, the opponent's half).
    await tap(page, /Confirm End Half/);
    await expect(page.getByText(/▲ TOP 2 of 3 · OUR HALF/)).toBeVisible();
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Opponent final half: 3 runs · fence HR 0 · outs UNTRACKED.')).toBeVisible();
    await expect(page.getByText('End of bottom 1 confirmed (opponent total confirmed, outs untracked).')).toBeVisible();
  });

  test('refuses a total above the run cap and leaves the game unchanged', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ runCap: 5, innings: 3 })));
    await quickMode(page);
    await expect(finalRuns(page)).toHaveAttribute('max', '5');
    const before = await storedEventCount(page);
    await finalRuns(page).fill('6');
    await tap(page, '0 (confirmed none)');
    await expect(page.getByRole('button', { name: 'Record final half' }), 'fence count may not exceed runs, but 0 is valid').toBeEnabled();
    await tap(page, 'Record final half');
    await expect(page.getByRole('alert')).toContainText('Quick Score cannot exceed the hard cap.');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(page.getByRole('heading', { name: /Half complete/ })).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    // The same entry at exactly the cap is accepted.
    await finalRuns(page).fill('5');
    await tap(page, 'Record final half');
    await expect(page.getByRole('heading', { name: 'Half complete — opponent total confirmed' })).toBeVisible();
    expect(await score(page)).toEqual({ us: '0', them: '5' });
    expect(await storedEventCount(page)).toBe(before + 1);
  });

  test('an open (no-cap) last inning accepts a total above the ordinary cap', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ runCap: 5, innings: 1, openLast: true })));
    await quickMode(page);
    expect(await halfStat(page, 2)).toBe('OPEN');
    await finalRuns(page).fill('9');
    await tap(page, '0 (confirmed none)');
    await tap(page, 'Record final half');
    expect(await score(page)).toEqual({ us: '0', them: '9' });
  });

  test('completing the final inning ends the game and offers Reopen', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ runCap: 5, innings: 1 })));
    await quickMode(page);
    await finalRuns(page).fill('2');
    await tap(page, '0 (confirmed none)');
    await tap(page, 'Record final half');
    await expect(page.getByRole('button', { name: /Confirm End Half · ends the game/ })).toBeVisible();
    await tap(page, /Confirm End Half/);
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Regulation completed' })).toBeVisible();
    expect(await score(page)).toEqual({ us: '0', them: '2' });
    await expect(page.getByRole('button', { name: /Reopen \/ undo latest/ })).toBeVisible();
  });

  test('fence-HR count: limit caps the choices, and "Not recorded" is kept as unknown, never zero', async ({ page }) => {
    // MLS profile: matching 2 + 1. Opponent may credit at most 2 fence HRs while we have none.
    await openGame(page, finishOurHalf(fixture({ profile: 'seed-mls', runCap: 6, innings: 3 })));
    await quickMode(page);
    await finalRuns(page).fill('4');
    await expect(page.getByText(/limit allows at most 2 more/)).toBeVisible();
    await expect(page.getByRole('button', { name: '3', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '2', exact: true })).toBeEnabled();
    await tap(page, 'Not recorded');
    await expect(page.getByText('NOT RECORDED (unknown — not zero)')).toBeVisible();
    await tap(page, 'Record final half');
    expect(await score(page)).toEqual({ us: '0', them: '4' });
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Opponent final half: 4 runs · fence HR count NOT RECORDED (unknown) · outs UNTRACKED.')).toBeVisible();
  });

  test('a fence-HR count above the runs scored is blocked', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ profile: 'seed-mls', runCap: 6, innings: 3 })));
    await quickMode(page);
    await finalRuns(page).fill('1');
    await expect(page.getByRole('button', { name: '2', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeEnabled();
  });

  test('Quick Score can be switched back to live tracking only before anything is recorded; Undo removes a recorded total', async ({ page }) => {
    await openGame(page, finishOurHalf(fixture({ runCap: 5, innings: 3 })));
    await quickMode(page);
    await tap(page, 'Track live instead');
    await expect(page.getByRole('heading', { name: 'Opponent scoring' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true })).toBeVisible();
    await tap(page, '+ Run');
    await expect(page.getByRole('button', { name: 'Quick Score instead' }), 'switching is only allowed at the start of the half').toHaveCount(0);
    await tap(page, 'Undo last');
    await expect(page.getByRole('button', { name: 'Quick Score instead' })).toBeVisible();
    await quickMode(page);
    await finalRuns(page).fill('4');
    await tap(page, '0 (confirmed none)');
    await tap(page, 'Record final half');
    await expect(savedBar(page)).toContainText('Opponent final half: 4 runs');
    await tap(page, '↶ Undo');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(page.getByText('QUICK SCORE')).toBeVisible();
  });
});

test('live opponent actions keep the actual top half, outs, fence allowance and run cap through undo', async ({ page }) => {
  await openGame(page, fixture({ side: 'home', profile: 'seed-mls', innings: 6, runCap: 3 }));
  await expect(page.getByText('▲ TOP 1 of 6', { exact: true })).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo last', exact: true });
  await expect(undo).toBeDisabled();
  await tap(page, '+ Run');
  await tap(page, '+ Out');
  expect(await halfStat(page, 0)).toBe('1/3');
  await undo.click();
  expect(await halfStat(page, 0)).toBe('0/3');
  expect(await halfStat(page, 1)).toBe('1');
  await tap(page, /^Fence HR…/);
  await tap(page, 'Solo');
  await expect(page.getByText('1 of 2 used')).toBeVisible();
  expect(await score(page)).toEqual({ us: '0', them: '2' });
  await undo.click();
  await expect(page.getByText('0 of 2 used')).toBeVisible();
  await tap(page, '+ Run');
  await tap(page, '+ Run');
  await expect(page.getByRole('heading', { name: 'Half complete — run cap reached' })).toBeVisible();
  expect(await score(page)).toEqual({ us: '0', them: '3' });
  await tap(page, /Confirm End Half/);
  await expect(page.getByText('▼ BOTTOM 1 of 6 · OUR HALF')).toBeVisible();
});

test('cancelling a Quick Score draft records no runs or fence credits and no-fence games omit fence actions', async ({ page }) => {
  await openGame(page, fixture({ side: 'home', runCap: 6, gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'none' } }) }));
  await expect(page.getByRole('button', { name: /^Fence HR/ })).toHaveCount(0);
  await quickMode(page);
  await expect(page.getByRole('region', { name: 'Opponent fence HR count' })).toHaveCount(0);
  await finalRuns(page).fill('4');
  await tap(page, 'Track live instead');
  expect(await score(page)).toEqual({ us: '0', them: '0' });
  expect(await halfStat(page, 0)).toBe('0/3');
  expect(await storedEventCount(page)).toBe(2); // only the two mode changes
});
