// Workflow 14: ReviewPlay details that were not yet covered: error details, scorer notes, and the over-limit fence ruling (More → umpire ruling) plus the opponent's over-limit HR.
// Review Play always starts from a real engine fixture; every expectation is a saved outcome (stored game, pending credit, fence count) or its on-screen equivalent.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, finishOurHalf, fixture, play } from './fixtures.ts';
import { dialog, gameTab, halfStat, openGame, score, statsRow, storedEventCount, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import type { PlayAction } from '../../src/domain/types.ts';
const ON_2B_3B = 0b110;
const footer = (page: Page) => dialog(page).locator('.review-credit');
const actor = (page: Page, name: RegExp | string) => dialog(page).getByRole('region', { name });
const base = (page: Page, n: 1 | 2 | 3) => page.locator(`.base-${n} strong`);
const lastPlay = async (page: Page) => (await storedGame(page)).events.at(-1)!.action as PlayAction;
test.describe('Review · error details', () => {
  test('choosing "On error" for a runner offers Error details; the saved play keeps the cause and the out the error saved him from', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    const mike = actor(page, /Mike #10/);
    await expect(mike.getByRole('button', { name: 'Error details' }), 'no error cause chosen yet').toHaveCount(0);
    await mike.getByRole('button', { name: 'On error' }).click();
    await expect(mike.getByRole('button', { name: 'On error' })).toHaveAttribute('aria-pressed', 'true');
    await mike.getByRole('button', { name: 'Error details' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Mike #10 · on 3B' })).toBeFocused();
    await expect(dialog(page)).toContainText('Without the error, out at');
    await expect(dialog(page)).toContainText('No fielder attribution or error statistics are collected.');
    const select = dialog(page).locator('select');
    await expect(select).toHaveValue('');
    await expect(select.locator('option')).toHaveText(['No out saved by the error', '1B', '2B', '3B', 'Home']);
    await select.selectOption({ label: 'Home' });
    await tap(page, 'Done');
    await expect(mike, 'back on the review screen').toBeVisible();
    await tap(page, /^Save single/);
    await expect(dialog(page)).toHaveCount(0);
    const play = await lastPlay(page);
    const movement = play.movements.find(m => m.advanceCause === 'error')!;
    expect(movement).toMatchObject({ to: 'home', advanceCause: 'error', wouldBeOutAt: 'home' });
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    expect((await storedGame(page)).view.score.us).toBe(1);
  });
  test('without a "saved out" choice the cause alone is saved; switching the cause away drops the saved-out choice', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    const mike = actor(page, /Mike #10/);
    await mike.getByRole('button', { name: 'On error' }).click();
    await mike.getByRole('button', { name: 'Error details' }).click();
    await dialog(page).locator('select').selectOption({ label: 'Home' });
    await tap(page, 'Done');
    await mike.getByRole('button', { name: 'On throw' }).click();
    await expect(mike.getByRole('button', { name: 'Error details' })).toHaveCount(0);
    await tap(page, /^Save single/);
    await expect(dialog(page)).toHaveCount(0);
    const movement = (await lastPlay(page)).movements.find(m => m.advanceCause === 'throw')!;
    expect(movement.wouldBeOutAt).toBeUndefined();
  });
  test('Cancel after editing error details saves nothing', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    const before = await storedEventCount(page);
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await actor(page, /Mike #10/).getByRole('button', { name: 'On error' }).click();
    await actor(page, /Mike #10/).getByRole('button', { name: 'Error details' }).click();
    await dialog(page).locator('select').selectOption({ label: '3B' });
    await tap(page, 'Done');
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    expect(await score(page)).toEqual({ us: '0', them: '0' });
  });
});
test.describe('Review · scorer note', () => {
  const openDetails = async (page: Page) => { await tap(page, /^Details · note/); await expect(dialog(page).getByRole('heading', { name: 'Play details' })).toBeFocused(); };
  test('the note is counted, saved with the play, and shown in the Scorebook', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await openDetails(page);
    const note = dialog(page).getByLabel('Optional scorer note');
    await expect(note).toHaveValue('');
    await expect(dialog(page)).toContainText('0/300');
    await note.fill('Wind-aided; runner from 2B waved home');
    await expect(dialog(page)).toContainText('37/300');
    await expect(dialog(page).getByRole('heading', { name: 'Crossings' })).toBeVisible();
    await expect(dialog(page).locator('ol').filter({ hasText: 'Mike #10 · credited' })).toBeVisible();
    await tap(page, 'Done');
    await expect(dialog(page).getByRole('heading', { name: /^Review:/ })).toBeVisible();
    await tap(page, /^Save single/);
    await expect(dialog(page)).toHaveCount(0);
    expect((await lastPlay(page)).note).toBe('Wind-aided; runner from 2B waved home');
    await gameTab(page, 'Scorebook').click();
    const entry = page.locator('.book-list li').filter({ hasText: 'Chris — single.' }).first();
    await entry.getByText('Details', { exact: true }).click();
    await expect(entry).toContainText('Wind-aided; runner from 2B waved home');
  });
  test('a note can be limited to 300 characters and is kept when the panel is closed and reopened', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await openDetails(page);
    await dialog(page).getByLabel('Optional scorer note').fill('x'.repeat(300));
    await expect(dialog(page)).toContainText('300/300');
    await expect(dialog(page).getByLabel('Optional scorer note')).toHaveAttribute('maxlength', '300');
    await tap(page, 'Done');
    await openDetails(page);
    await expect(dialog(page).getByLabel('Optional scorer note')).toHaveValue('x'.repeat(300));
  });
  test('Cancel discards a typed note: nothing is saved', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    const before = await storedEventCount(page);
    await tap(page, /^1B/);
    await openDetails(page);
    await dialog(page).getByLabel('Optional scorer note').fill('will not be kept');
    await tap(page, 'Done');
    await tap(page, 'Cancel');
    expect(await storedEventCount(page)).toBe(before);
    await tap(page, /^1B/);
    await openDetails(page);
    await expect(dialog(page).getByLabel('Optional scorer note'), 'a new review starts without the discarded note').toHaveValue('');
  });
  test('without runs the details panel has only the note (no crossings list)', async ({ page }) => {
    await openGame(page, withBases(fixture(), 0b001));
    await tap(page, /^FC/);
    await openDetails(page);
    await expect(dialog(page).getByLabel('Optional scorer note')).toBeVisible();
    await expect(dialog(page).getByRole('heading', { name: 'Crossings' })).toHaveCount(0);
  });
});
// MLS profile: two credited fence HRs close the gate (the other team must reach two). Chris then singles, so Chris is on 1B and Alex is the batter.
const overLimit = () => withBases(play(play(fixture({ profile: 'seed-mls' }), 'HR'), 'HR'), 0b001);
const openRuling = async (page: Page) => {
  await page.locator('details.more > summary').click();
  await page.getByRole('button', { name: 'Over-limit fence ball / umpire ruling' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Review: Umpire fence ruling' })).toBeVisible();
};
const decision = (page: Page) => dialog(page).getByLabel('Umpire’s decision (required)');
const fenceRow = (page: Page) => page.locator('.rule-row').first();
test.describe('Review · over-limit fence HR ruling (More → umpire ruling)', () => {
  test('cannot be saved without the umpire’s decision and a fence-count effect, and shows that the batter’s statistics stay pending', async ({ page }) => {
    await openGame(page, overLimit());
    await openRuling(page);
    await expect(dialog(page).getByRole('group', { name: 'Fence count effect' }).getByRole('button')).toHaveText(['No count change', 'Counts toward the allowance', 'Contact only (penalty ledger)', 'Unresolved — reconcile later']);
    await expect(dialog(page)).toContainText('AB / H / TB (and RBI if runs count) stay PENDING until resolved in the Scorebook.');
    await expect(footer(page)).toHaveText('Run credit: finish required facts');
    await expect(dialog(page).locator('#review-error')).toHaveText('Record the umpire’s decision for this fence ruling.');
    await expect(dialog(page).getByRole('button', { name: /^Save umpire fence ruling/ })).toBeDisabled();
    await decision(page).fill('   ');
    await expect(dialog(page).getByRole('button', { name: /^Save umpire fence ruling/ }), 'blank text is not a decision').toBeDisabled();
    await decision(page).fill('Over the limit: batter out, runner returns');
    await expect(dialog(page).locator('#review-error'), 'the decision alone is not enough').toHaveText('Choose the fence-count effect (or unresolved).');
    await expect(dialog(page).getByRole('button', { name: /^Save umpire fence ruling/ })).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'No count change' }).click();
    await expect(dialog(page).getByRole('button', { name: /^Save umpire fence ruling/ })).toBeEnabled();
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · +1 out · RBI 0');
  });
  const EFFECTS = [
    { label: 'No count change', effect: 'none', allowance: 2, contacts: 0, header: 'Fence HR · Us 2 / Northside Owls 0' },
    { label: 'Counts toward the allowance', effect: 'allowance', allowance: 3, contacts: 1, header: 'Fence HR · Us 3 / Northside Owls 0' },
    { label: 'Contact only (penalty ledger)', effect: 'contact', allowance: 2, contacts: 1, header: 'Fence HR · Us 2 / Northside Owls 0' },
    { label: 'Unresolved — reconcile later', effect: 'unresolved', allowance: null, contacts: 1, header: 'Fence HR · Us ? / Northside Owls 0 · NEEDS REVIEW' },
  ] as const;
  for (const e of EFFECTS) {
    test(`“${e.label}”: batter out, runner holds, no run, statistics pending, and the fence tally is ${e.allowance ?? 'unknown'}`, async ({ page }) => {
      await openGame(page, overLimit());
      await openRuling(page);
      await decision(page).fill('Over limit: batter out, runner returns');
      await dialog(page).getByRole('button', { name: e.label }).click();
      await expect(dialog(page).getByRole('button', { name: e.label })).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog(page)).toContainText('Statistics for this ruling stay PENDING (shown in the Scorebook).');
      const before = await storedEventCount(page);
      await tap(page, /^Save umpire fence ruling/);
      await expect(dialog(page)).toHaveCount(0);
      expect(await storedEventCount(page)).toBe(before + 1);
      expect(await halfStat(page, 0)).toBe('1/3');
      expect(await score(page)).toEqual({ us: '2', them: '0' });
      await expect(base(page, 1)).toHaveText('Chris');
      await expect(fenceRow(page)).toContainText(e.header);
      const saved = await storedGame(page);
      const action = saved.events.at(-1)!.action as PlayAction;
      expect(action).toMatchObject({ outcome: 'XFR', ruling: { note: 'Over limit: batter out, runner returns', countEffect: e.effect } });
      expect(saved.view.fence.find(f => f.side === 'us')).toMatchObject({ credited: 2, allowance: e.allowance, contacts: e.contacts });
      expect(saved.view.outs).toBe(1);
      expect(saved.view.stats.p3).toMatchObject({ HR_F: 0, H: 0 });
      expect(saved.view.pending).toHaveLength(1);
      expect(saved.view.pending[0]).toMatchObject({ playerId: 'p3', fields: ['AB', 'H', 'TB'] });
      await gameTab(page, 'Box Score').click();
      await expect(page.getByText(/1 pending credit entry: box score is INCOMPLETE/)).toBeVisible();
      await gameTab(page, 'Scorebook').click();
      const entry = page.locator('.book-list li').filter({ hasText: 'Alex — umpire fence ruling.' }).first();
      await expect(entry).toContainText('Alex out at 1B (umpire ruling). 1 out, 2 runs this half.');
      await entry.getByText('Details', { exact: true }).click();
      await expect(entry).toContainText(`Umpire: Over limit: batter out, runner returns · fence count effect: ${e.effect}.`);
    });
  }
  test('an unresolved count is then reconciled through Game controls, which reopens the count', async ({ page }) => {
    await openGame(page, overLimit());
    await openRuling(page);
    await decision(page).fill('Count disputed');
    await dialog(page).getByRole('button', { name: 'Unresolved — reconcile later' }).click();
    await tap(page, /^Save umpire fence ruling/);
    await expect(fenceRow(page)).toContainText('NEEDS REVIEW');
    await expect(page.locator('#why-HR'), 'v0.8.1: HR(F) stays tappable and says why it needs the umpire').toHaveText('NEEDS REVIEW');
    await tap(page, 'Game ⋯');
    await page.getByRole('dialog').getByRole('button', { name: /^Fence counts/, exact: true }).click();
    const card = dialog(page).locator('.pending-card');
    await expect(card).toContainText('Sunday Sluggers · top 1: count unknown');
    await card.getByLabel('Count').fill('2');
    await card.getByLabel('Source (required)').fill('league office');
    await card.getByRole('button', { name: 'Reconcile count' }).click();
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await expect(fenceRow(page)).toContainText('Fence HR · Us 2 / Northside Owls 0');
    expect((await storedGame(page)).view.fence.find(f => f.side === 'us')).toMatchObject({ allowance: 2 });
  });
  test('the runner’s actual destination is part of the ruling', async ({ page }) => {
    await openGame(page, overLimit());
    await openRuling(page);
    await decision(page).fill('Runner advanced on the play');
    await dialog(page).getByRole('button', { name: 'No count change' }).click();
    await actor(page, /Chris #12/).getByRole('button', { name: /Chris.*SAFE 2B/ }).click();
    await tap(page, /^Save umpire fence ruling/);
    await expect(base(page, 1)).toHaveText('Empty');
    await expect(base(page, 2)).toHaveText('Chris');
    const saved = await storedGame(page);
    expect(saved.view.bases[2]?.playerId).toBe('p2');
    expect(saved.view.outs).toBe(1);
  });
  test('a profile whose penalty is a dead-ball out charges the AB at once: no pending credit', async ({ page }) => {
    const penalty = fixture({ profile: 'seed-mls', gameplay: g => ({ ...g, fence: { ...g.fence, penalty: 'dead-ball-out' } }) });
    await openGame(page, withBases(play(play(penalty, 'HR'), 'HR'), 0b001));
    await openRuling(page);
    await expect(dialog(page)).toContainText('Profile penalty: dead-ball out (AB charged).');
    await decision(page).fill('Over the limit');
    await dialog(page).getByRole('button', { name: 'Contact only (penalty ledger)' }).click();
    await expect(dialog(page)).not.toContainText('stay PENDING');
    await tap(page, /^Save umpire fence ruling/);
    await expect(dialog(page)).toHaveCount(0);
    const saved = await storedGame(page);
    expect(saved.view.pending).toHaveLength(0);
    expect(saved.view.outs).toBe(1);
    const alex = await statsRow(page, 'Alex');
    expect([alex.PA, alex.AB, alex.H, alex.TB]).toEqual(['1', '1', '0', '0']);
  });
  test('Cancel saves nothing', async ({ page }) => {
    await openGame(page, overLimit());
    const before = await storedEventCount(page);
    await openRuling(page);
    await decision(page).fill('draft');
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    expect(await halfStat(page, 0)).toBe('0/3');
  });
  test('a no-fence league has no fence ruling to record', async ({ page }) => {
    await openGame(page, fixture({ profile: 'seed-snl' }));
    await page.locator('details.more > summary').click();
    await expect(page.getByRole('button', { name: 'Over-limit fence ball / umpire ruling' })).toBeDisabled();
  });
});
test.describe('Opponent over-limit fence HR', () => {
  // We bat first and leave; the opponent has already hit two credited fence HRs (live), so its next fence HR is over the MLS limit (we have none).
  const opponentAtLimit = () => {
    let s = finishOurHalf(fixture({ profile: 'seed-mls' }));
    s = exec(s, { type: 'opponentFence', runs: 1 });
    return exec(s, { type: 'opponentFence', runs: 1 });
  };
  const picker = (page: Page) => page.getByRole('region', { name: 'Opponent fence HR' });
  test('the over-limit ball is recorded as the batter out: one out, no run, the fence count stays at its limit', async ({ page }) => {
    await openGame(page, opponentAtLimit());
    expect(await score(page)).toEqual({ us: '0', them: '2' });
    await tap(page, /^Fence HR…/);
    await expect(picker(page)).toContainText('Northside Owls fence HR · runs scored on it?');
    await expect(picker(page).getByRole('button', { name: 'Solo' }), 'run options are closed while over the limit').toHaveCount(0);
    await expect(picker(page).getByRole('status')).toContainText('both teams must reach 2');
    await picker(page).getByRole('button', { name: 'Over-limit HR → batter OUT' }).click();
    await expect(picker(page)).toHaveCount(0);
    expect(await halfStat(page, 0)).toBe('1/3');
    expect(await score(page)).toEqual({ us: '0', them: '2' });
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(1);
    expect(saved.view.score.opponent).toBe(2);
    expect(saved.view.fence.find(f => f.side === 'opponent')).toMatchObject({ credited: 2 });
    expect(saved.events.at(-1)!.action).toMatchObject({ type: 'opponentOut', reason: 'over-limit-hr' });
  });
  test('"Umpire allowed it anyway" needs a written decision, then records a credited fence HR with its runs', async ({ page }) => {
    await openGame(page, opponentAtLimit());
    await tap(page, /^Fence HR…/);
    await picker(page).getByText('Umpire allowed it anyway').click();
    await expect(picker(page).getByRole('button', { name: 'Solo' })).toBeDisabled();
    await picker(page).getByLabel('Umpire’s decision (required)').fill('Umpire ruled the count was 1–2');
    await expect(picker(page).getByRole('button', { name: 'Solo' })).toBeEnabled();
    await picker(page).getByRole('button', { name: '2-run' }).click();
    await expect(picker(page)).toHaveCount(0);
    expect(await score(page)).toEqual({ us: '0', them: '4' });
    const saved = await storedGame(page);
    expect(saved.view.fence.find(f => f.side === 'opponent')).toMatchObject({ credited: 3 });
    expect(saved.view.outs).toBe(0);
    expect(saved.events.at(-1)!.action).toMatchObject({ type: 'opponentFence', runs: 2, umpireOverride: 'Umpire ruled the count was 1–2' });
  });
});
