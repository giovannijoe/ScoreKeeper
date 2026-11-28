// Workflow 12: the Score screen's "More" drawer: declared infield fly, umpire-confirmed legal fence HR, and a runner tagged out between plays.
// Each test starts from a deterministic engine fixture and checks the screen and the saved game.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture, play } from './fixtures.ts';
import { dialog, gameTab, halfStat, openGame, savedBar, score, statsRow, storedEventCount, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import type { PlayAction } from '../../src/domain/types.ts';
const base = (page: Page, n: 1 | 2 | 3) => page.locator(`.base-${n} strong`);
const openMore = async (page: Page) => { if (await page.locator('details.more').getAttribute('open') === null) await page.locator('details.more > summary').click(); await expect(page.locator('details.more')).toHaveAttribute('open', ''); };
const more = (page: Page) => page.locator('details.more');
const ON_1B = 0b001, ON_1B_2B = 0b011, LOADED = 0b111;
test.describe('More · declared infield fly', () => {
  test('with runners on 1B and 2B it records the batter out, holds every runner, and charges an at-bat without a hit', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    await openMore(page);
    const button = more(page).getByRole('button', { name: 'Declared infield fly' });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(dialog(page).getByRole('heading', { name: 'Review: Declared infield fly' })).toBeVisible();
    await expect(dialog(page).locator('.review-credit')).toHaveText('Crossed 0 · Credited 0 · +1 out · RBI 0');
    await tap(page, /^Save declared infield fly/);
    await expect(dialog(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Chris — infield fly.');
    expect(await halfStat(page, 0)).toBe('1/3');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(base(page, 1)).toHaveText('Giovanni');
    await expect(base(page, 2)).toHaveText('Mike');
    await expect(base(page, 3)).toHaveText('Empty');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Alex');
    const chris = await statsRow(page, 'Chris');
    expect([chris.PA, chris.AB, chris.H, chris.TB, chris.SF]).toEqual(['1', '1', '0', '0', '0']);
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(1);
    expect(saved.view.bases[1]?.playerId).toBe('p1');
    expect(saved.view.bases[2]?.playerId).toBe('p0');
    const action = saved.events.at(-1)!.action as PlayAction;
    expect(action).toMatchObject({ type: 'play', outcome: 'IFF' });
    expect(action.movements.find(m => m.outKind === 'infield-fly')).toBeTruthy();
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText(/Chris — infield fly\./)).toBeVisible();
  });
  test('with the bases loaded it is also available, and the runners hold (no run scores)', async ({ page }) => {
    await openGame(page, withBases(fixture(), LOADED));
    await openMore(page);
    await more(page).getByRole('button', { name: 'Declared infield fly' }).click();
    await tap(page, /^Save declared infield fly/);
    expect(await halfStat(page, 0)).toBe('1/3');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(base(page, 1)).toHaveText('Chris');
    await expect(base(page, 2)).toHaveText('Giovanni');
    await expect(base(page, 3)).toHaveText('Mike');
  });
  for (const [label, bases] of [['empty bases', 0], ['a runner on 1B only', ON_1B], ['runners on 2B and 3B only', 0b110]] as const) {
    test(`it is unavailable, with a reason, with ${label}`, async ({ page }) => {
      await openGame(page, withBases(fixture(), bases));
      await openMore(page);
      const button = more(page).getByRole('button', { name: 'Declared infield fly' });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute('title', /.+/);
    });
  }
  test('Cancel from the infield-fly review saves nothing', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    const before = await storedEventCount(page);
    await openMore(page);
    await more(page).getByRole('button', { name: 'Declared infield fly' }).click();
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    expect(await halfStat(page, 0)).toBe('0/3');
  });
});
test.describe('More · umpire-confirmed legal fence HR', () => {
  // MLS profile (2 fence HRs each, then wait for the other team): after two credited fence HRs the third is gated.
  const gated = () => play(play(fixture({ profile: 'seed-mls' }), 'HR'), 'HR');
  test('is offered only while the automatic fence limit blocks HR(F)', async ({ page }) => {
    await openGame(page, gated());
    await expect(page.locator('#why-HR'), 'v0.8.1: HR(F) stays tappable and says it is over the limit').toHaveText('Over limit · umpire');
    await openMore(page);
    await expect(more(page).getByRole('button', { name: 'Umpire-confirmed legal fence HR' })).toBeEnabled();
    await expect(more(page)).toContainText('HR(F):');
  });
  test('is not offered while HR(F) is available', async ({ page }) => {
    await openGame(page, fixture({ profile: 'seed-mls' }));
    await expect(page.getByRole('button', { name: /^HR\(F\)/ })).toBeEnabled();
    await openMore(page);
    await expect(more(page).getByRole('button', { name: 'Umpire-confirmed legal fence HR' })).toHaveCount(0);
  });
  test('needs the umpire’s confirmation text; once saved it is a credited fence HR with its run, counted in the fence tally', async ({ page }) => {
    await openGame(page, gated());
    await expect(page.locator('.rule-row').first()).toContainText('Fence HR · Us 2 / Northside Owls 0');
    await openMore(page);
    await more(page).getByRole('button', { name: 'Umpire-confirmed legal fence HR' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Review: Fence HR · HR(F)' })).toBeVisible();
    const confirm = dialog(page).getByLabel(/Umpire’s confirmation that this fence HR is legal \(required\)/);
    const save = dialog(page).getByRole('button', { name: /^Save fence hr/i });
    await expect(save, 'no umpire note yet').toBeDisabled();
    await expect(dialog(page).locator('#review-error')).toBeVisible();
    const before = await storedEventCount(page);
    await confirm.fill('Plate umpire ruled it within the limit after conference');
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before + 1);
    expect(await score(page)).toEqual({ us: '3', them: '0' });
    await expect(page.locator('.rule-row').first()).toContainText('Fence HR · Us 3 / Northside Owls 0');
    const chris = await statsRow(page, 'Chris');
    expect([chris.PA, chris.AB, chris.H, chris.TB, chris.RBI, chris.R]).toEqual(['1', '1', '1', '4', '1', '1']);
    const saved = await storedGame(page);
    const action = saved.events.at(-1)!.action as PlayAction;
    expect(action).toMatchObject({ outcome: 'HR', umpireOverride: 'Plate umpire ruled it within the limit after conference' });
    expect(saved.view.stats.p2.HR_F).toBe(1);
    expect(saved.view.fence.find(f => f.side === 'us')).toMatchObject({ credited: 3, allowance: 3 });
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText(/Chris — fence HR/)).toBeVisible();
  });
  test('Cancel saves nothing and leaves HR(F) over the limit', async ({ page }) => {
    await openGame(page, gated());
    const before = await storedEventCount(page);
    await openMore(page);
    await more(page).getByRole('button', { name: 'Umpire-confirmed legal fence HR' }).click();
    await dialog(page).getByLabel(/Umpire’s confirmation/).fill('draft text');
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    expect(await score(page)).toEqual({ us: '2', them: '0' });
    await expect(page.locator('#why-HR')).toHaveText('Over limit · umpire');
  });
});
test.describe('More · tagged out between plays', () => {
  test('lists one button per runner; the tagged runner leaves the base, one out is added, and no batter statistic changes', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    await openMore(page);
    const tagged = more(page).getByRole('button', { name: /tagged OUT between plays/ });
    await expect(tagged).toHaveText(['Giovanni · tagged OUT between plays', 'Mike · tagged OUT between plays']);
    await more(page).getByRole('button', { name: 'Mike · tagged OUT between plays' }).click();
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(base(page, 2)).toHaveText('Empty');
    await expect(base(page, 1)).toHaveText('Giovanni');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Chris');
    const mike = await statsRow(page, 'Mike');
    expect([mike.PA, mike.AB, mike.H]).toEqual(['1', '1', '1']);
    expect((await statsRow(page, 'Chris')).PA).toBe('0');
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(1);
    expect(saved.view.bases[2]).toBeUndefined();
    expect(saved.view.bases[1]?.playerId).toBe('p1');
    expect(saved.view.cursor).toBe(2);
    expect(saved.events.at(-1)!.action).toMatchObject({ type: 'runnerOut' });
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Mike tagged out between plays at 2B. 1 out, 0 runs this half.')).toBeVisible();
  });
  test('Undo puts the runner back on base and removes the out', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    await openMore(page);
    await more(page).getByRole('button', { name: 'Giovanni · tagged OUT between plays' }).click();
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(base(page, 1)).toHaveText('Empty');
    await gameTab(page, 'Scorebook').click();
    await page.getByRole('button', { name: /^Undo: Giovanni tagged out between plays/ }).click();
    await gameTab(page, 'Score').click();
    expect(await halfStat(page, 0)).toBe('0/3');
    await expect(base(page, 1)).toHaveText('Giovanni');
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(0);
    expect(saved.view.bases[1]?.playerId).toBe('p1');
  });
  test('the third tagged-out ends the half and waits for confirmation (no automatic advance)', async ({ page }) => {
    await openGame(page, withBases(fixture(), LOADED));
    for (const name of ['Mike', 'Giovanni', 'Chris']) {
      await openMore(page);
      await more(page).getByRole('button', { name: `${name} · tagged OUT between plays` }).click();
    }
    await expect(page.getByRole('region', { name: /Half complete/ }).or(page.locator('.completion'))).toContainText('Half complete — 3 outs');
    const saved = await storedGame(page);
    expect(saved.view.outs).toBe(3);
    expect(saved.view.stopReason).toBe('three-outs');
    expect(saved.view.half).toBe('top');
  });
  test('no tagged-out buttons appear when the bases are empty', async ({ page }) => {
    await openGame(page, fixture());
    await openMore(page);
    await expect(more(page).getByRole('button', { name: /tagged OUT between plays/ })).toHaveCount(0);
  });
});
