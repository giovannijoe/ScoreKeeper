// Workflow 3: Game Controls (Game ⋯): last inning, timer and End Game.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, finishOurHalf, fixture, mercyGame, play } from './fixtures.ts';
import { dialog, freezeClock, gameTab, halfStat, openGame, score, START, storedGame, tap } from './support.ts';

async function openControls(page: Page, panel?: string | RegExp) {
  await tap(page, 'Game ⋯');
  await expect(dialog(page)).toBeVisible();
  if (panel) await dialog(page).getByRole('button', { name: panel, exact: true }).click();
}
const closeControls = async (page: Page) => { await page.getByRole('button', { name: 'Cancel and close' }).click(); await expect(dialog(page)).toHaveCount(0); };
const timerRow = (page: Page) => page.getByRole('timer');
const timed = (minutes: number | null, expiry: 'finish-inning' | 'finish-pa' | 'hard-stop' = 'hard-stop') => ({ gameplay: (g: import('../../src/domain/types.ts').GameplayRules) => ({ ...g, time: { minutes, expiry } }) });
/** Time only moves when a test advances it, so every timer reading below is exact. */
async function openTimed(page: Page, state: Parameters<typeof openGame>[1]) {
  await freezeClock(page);
  await page.clock.pauseAt(new Date(START.getTime() + 1000)); // paused before the app loads: every tick below is exact
  await openGame(page, state);
}

test.describe('Game controls · last inning', () => {
  test('records "next inning is the last" and shows it in the header', async ({ page }) => {
    await openGame(page, fixture({ innings: 5 }));
    await openControls(page, 'Call last inning');
    await expect(dialog(page).getByRole('button', { name: /Next whole inning \(2\)/ })).toHaveAttribute('aria-pressed', 'true');
    await tap(page, 'Record: inning 2 is the last');
    await closeControls(page);
    await expect(page.getByText(/▲ TOP 1 of 2 · OUR HALF · CALLED/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Last: inning 2 · change' })).toBeVisible();
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Last inning called: inning 2 is the last.')).toBeVisible();
  });

  test('"current inning" + open removes the run cap; the reason is kept in the scorebook; Undo restores the cap', async ({ page }) => {
    await openGame(page, fixture({ innings: 5, runCap: 5 }));
    expect(await halfStat(page, 2)).toBe('5');
    await openControls(page, 'Call last inning');
    await dialog(page).getByRole('button', { name: /Current whole inning \(1\)/ }).click();
    await dialog(page).getByLabel(/Open \(no run cap/).check();
    await dialog(page).getByLabel('Reason (optional)').fill('light');
    await expect(page.getByRole('button', { name: 'Record: inning 1 is the last (open)' })).toBeVisible();
    await tap(page, 'Record: inning 1 is the last (open)');
    await closeControls(page);
    await expect(page.getByText(/▲ TOP 1 · LAST INNING · OUR HALF · CALLED/)).toBeVisible();
    expect(await halfStat(page, 2)).toBe('OPEN');
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Last inning called: inning 1 is the last — open (no run cap; outs still apply). Reason: light.')).toBeVisible();
    await page.getByRole('button', { name: /^Undo: Last inning called/ }).click();
    await gameTab(page, 'Score').click();
    expect(await halfStat(page, 2)).toBe('5');
    await expect(page.getByText(/▲ TOP 1 of 5 · OUR HALF/)).toBeVisible();
  });
});

test.describe('Game controls · timer', () => {
  test('without a configured time limit the timer is never guessed', async ({ page }) => {
    await openGame(page, fixture());
    await openControls(page, /^Timer/);
    await expect(dialog(page)).toContainText('Time limit unconfigured for this game; no period is guessed.');
    await expect(dialog(page).getByRole('button', { name: 'Start timer' })).toHaveCount(0);
    await expect(timerRow(page)).toHaveCount(0);
  });

  test('start, run, pause, resume and adjust give exact remaining times', async ({ page }) => {
    await openTimed(page, fixture(timed(30)));
    await openControls(page, /^Timer/);
    await expect(dialog(page)).toContainText('30 min · when reached: umpire hard stop.');
    await tap(page, 'Start timer');
    await expect(dialog(page).locator('.badge').filter({ hasText: 'left' })).toHaveText('30:00 left');
    await closeControls(page);
    await expect(timerRow(page)).toContainText('30:00 remaining');
    await page.clock.runFor(10 * 60_000);
    await expect(timerRow(page)).toContainText('20:00 remaining');
    await openControls(page, /^Timer/);
    await tap(page, 'Pause');
    await closeControls(page);
    await expect(timerRow(page)).toContainText('20:00 remaining · PAUSED');
    await page.clock.runFor(5 * 60_000);
    await expect(timerRow(page), 'a paused timer does not run').toContainText('20:00 remaining · PAUSED');
    await openControls(page, /^Timer/);
    await tap(page, 'Resume');
    await dialog(page).getByLabel('Adjust minutes').fill('5');
    await expect(dialog(page).getByRole('button', { name: 'Record adjustment' }), 'an adjustment needs a reason').toBeDisabled();
    await dialog(page).getByLabel('Reason', { exact: true }).fill('umpire stopped the clock');
    await tap(page, 'Record adjustment');
    await closeControls(page);
    await expect(timerRow(page)).toContainText('25:00 remaining');
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Timer adjusted +5 min — umpire stopped the clock.')).toBeVisible();
    await expect(page.getByText('Timer started (30 min).')).toBeVisible();
  });

  test('time expiring asks for the umpire decision and never ends the game by itself', async ({ page }) => {
    await openTimed(page, fixture(timed(10)));
    await openControls(page, /^Timer/);
    await tap(page, 'Start timer');
    await closeControls(page);
    await page.clock.runFor(10 * 60_000 + 2000);
    await expect(timerRow(page)).toContainText('Time reached — umpire decision required');
    const offer = page.locator('.offer-card');
    await expect(offer).toContainText('Time reached — umpire hard stop.');
    await expect(page.getByRole('region', { name: 'Scoring' })).toBeVisible();
    // The offer opens End Game with the time ruling preselected.
    await offer.getByRole('button', { name: 'End Game — time' }).click();
    await expect(dialog(page).getByRole('button', { name: 'Time ruling' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('with "finish the inning" the offer waits until the inning is complete', async ({ page }) => {
    await openTimed(page, fixture(timed(10, 'finish-inning')));
    await openControls(page, /^Timer/);
    await tap(page, 'Start timer');
    await closeControls(page);
    await page.clock.runFor(10 * 60_000 + 2000);
    await expect(page.locator('.offer-card')).toContainText('Time reached — finish the current inning (no new inning).');
    await expect(page.getByRole('button', { name: 'End Game — time' })).toHaveCount(0);
  });
});

test.describe('Game controls · End Game', () => {
  test('End Game needs an official-score choice and a reason, then closes the game; Reopen restores it', async ({ page }) => {
    await openGame(page, play(fixture({ innings: 3 }), 'HRI'));
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    await openControls(page, 'End game');
    const end = dialog(page).getByRole('button', { name: 'End Game', exact: true });
    await expect(dialog(page).getByRole('button', { name: 'Mercy' }), 'mercy is only selectable when offered').toBeDisabled();
    await expect(end, 'league score rule is unconfirmed: the scorer must choose').toBeDisabled();
    await expect(dialog(page)).toContainText('Official score (league rule unconfirmed — choose explicitly)');
    await dialog(page).getByRole('button', { name: 'Keep actual score 1–0' }).click();
    await expect(end, 'a reason is required').toBeDisabled();
    await dialog(page).getByLabel(/Reason \/ umpire decision \(required\)/).fill('Storm');
    await end.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Umpire decision' })).toBeVisible();
    await expect(page.getByText('Official score 1–0.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Scoring' })).toHaveCount(0);
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Game ended — Umpire decision. Official score 1–0. Storm')).toBeVisible();
    await gameTab(page, 'Score').click(); // v0.8.1: the Final panel (with Reopen) is on the Score view only
    await page.getByRole('button', { name: 'Reopen' }).click();
    await expect(page.getByRole('region', { name: 'Scoring' })).toBeVisible();
    await expect(page.getByText('Final', { exact: true })).toHaveCount(0);
  });

  test('"revert" uses the last completed inning for the official score and keeps the observed score visible', async ({ page }) => {
    let s = play(fixture({ innings: 3 }), 'HRI'); // top 1: us 1
    s = exec(s, { type: 'endHalf', reason: 'early', note: 'agreed' });
    s = exec(s, { type: 'opponentRun', amount: 1 });
    s = exec(s, { type: 'endHalf', reason: 'early', note: 'agreed' });
    s = play(s, 'HRI'); // top 2: us 2 (in progress)
    await openGame(page, s);
    expect(await score(page)).toEqual({ us: '2', them: '1' });
    await openControls(page, 'End game');
    await dialog(page).getByRole('button', { name: /^Revert to last completed inning/ }).click();
    await expect(dialog(page)).toContainText('Official statistics then exclude the reverted partial-inning credits');
    await dialog(page).getByRole('button', { name: 'Time ruling' }).click();
    await dialog(page).getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time expired');
    await tap(page, 'End Game');
    await expect(page.getByText('Official score 1–1 (reverted to inning 1; observed 2–1).')).toBeVisible();
    expect(await score(page)).toEqual({ us: '1', them: '1' });
    await expect(page.getByRole('heading', { name: 'Time ruling' })).toBeVisible();
    // Official statistics exclude the reverted inning: the inning-2 homer is not in the official stats.
    await gameTab(page, 'Box Score').click();
    await expect(page.getByText('Final · Tie 1–1')).toBeVisible();
    await expect(page.getByText('Observed runs before reversion to inning 1.')).toBeVisible();
    const innings = page.getByRole('region', { name: 'Score by inning' });
    await expect(innings.getByRole('row', { name: /Sunday Sluggers/ }).getByRole('cell')).toHaveText(['1', '1', '', '2']);
    await expect(page.getByText('Official projection: reverted to completed inning 1.')).toBeVisible();
  });

  test('a mercy End Game is offered at the run-ahead margin and ends the game without a typed reason', async ({ page }) => {
    await openGame(page, mercyGame());
    expect(await score(page)).toEqual({ us: '13', them: '1' });
    await expect(page.locator('.completion .offer-card')).toContainText('Mercy: 12-run lead with the bottom of 5 complete.');
    await page.locator('.completion').getByRole('button', { name: 'End Game — mercy' }).click();
    await expect(dialog(page).getByRole('button', { name: 'Mercy' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog(page).getByRole('button', { name: 'End Game', exact: true })).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Keep actual score 13–1' }).click();
    await dialog(page).getByRole('button', { name: 'End Game', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mercy / run-ahead' })).toBeVisible();
    await expect(page.getByText('Official score 13–1.')).toBeVisible();
  });
});

test.describe('Game controls · rules summary', () => {
  test('shows the rules in force and the field status for this game', async ({ page }) => {
    await openGame(page, fixture({ profile: 'seed-mls' }));
    await openControls(page, 'Rules summary');
    await expect(dialog(page).getByRole('heading', { name: 'Rules for this game' })).toBeVisible();
    await expect(dialog(page)).toContainText('MLS Scarb Sat v1'); // a stored v0.8.0-era game keeps the profile it started with
    await dialog(page).getByText('Field status').click();
    await expect(dialog(page).locator('.summary-list li').filter({ hasText: 'Mercy / run-ahead' })).toContainText('confirmed');
    await expect(dialog(page).getByRole('heading', { name: 'Fence counts' })).toBeVisible();
  });
});

test.describe('Game controls · menu', () => {
  test('cancelling an early end leaves the half untouched and a new game has nothing to undo', async ({ page }) => {
    await openGame(page, fixture());
    const before = await storedGame(page);
    await openControls(page);
    await expect(dialog(page).getByRole('button', { name: 'Undo last action' })).toBeDisabled();
    await expect(dialog(page).getByRole('button', { name: 'Switch scorer' })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'End half early' }).click();
    await dialog(page).getByRole('textbox').fill('Umpire called time');
    await tap(page, 'Keep half open');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedGame(page)).toEqual(before);
  });

  test('undo reverses the latest lineup change and leaves the preceding hit intact', async ({ page }) => {
    const hit = play(fixture(), '1B');
    await openGame(page, exec(hit, { type: 'availability', slotId: 's2', available: false }));
    await openControls(page, 'Rules summary');
    await tap(page, 'Back to game controls');
    await dialog(page).getByRole('button', { name: 'Undo last action' }).click();
    await expect(dialog(page)).toHaveCount(0);
    const saved = await storedGame(page);
    expect(saved.view.availability).toEqual(hit.view.availability);
    expect(saved.view.bases).toEqual(hit.view.bases);
  });

  test('quick scoring does not offer an early half end', async ({ page }) => {
    await openGame(page, exec(finishOurHalf(fixture()), { type: 'opponentMode', mode: 'quick' }));
    await openControls(page);
    await expect(dialog(page).getByRole('button', { name: 'End half early' })).toHaveCount(0);
  });
});
