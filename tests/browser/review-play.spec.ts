// Workflow 5: Advanced ReviewPlay choices: fielder's choice, out sequencing and runner movement.
// Runner states come from the real engine (withBases); every expectation is an observable result (bases, outs, score, stats, scorebook text).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture } from './fixtures.ts';
import { dialog, halfStat, openGame, savedBar, score, statsRow, storedEventCount, storedGame, tap, gameTab } from './support.ts';
import { outs, withBases } from '../v05/helpers.ts';

const ON_1B = 0b001, ON_1B_2B = 0b011, ON_2B_3B = 0b110;
const footer = (page: Page) => dialog(page).locator('.review-credit');
const base = (page: Page, n: 1 | 2 | 3) => page.locator(`.base-${n} strong`);
const actor = (page: Page, name: RegExp | string) => dialog(page).getByRole('region', { name });
test.describe('Review · fielder’s choice', () => {
  test('defaults to the lead force out, shows the scorer decision, and saves the batter safe with the runner retired', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    await expect(base(page, 1)).toHaveText('Giovanni');
    await tap(page, /^FC/);
    await expect(dialog(page).getByRole('heading', { name: 'Review: Fielder’s choice' })).toBeVisible();
    await expect(dialog(page)).toContainText('Scorer decision: defense chose Giovanni #11 rather than the batter: out at 2B (Force).');
    await expect(actor(page, /Giovanni #11/).getByText('OUT at 2B · Force')).toBeVisible();
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · +1 out · RBI 0');
    await tap(page, /^Save fielder’s choice/);
    await expect(dialog(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Chris — fielder’s choice. Giovanni forced out at 2B. 1 out, 0 runs this half.');
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(base(page, 1)).toHaveText('Chris');
    await expect(base(page, 2)).toHaveText('Mike');
    await expect(base(page, 3)).toHaveText('Empty');
    const chris = await statsRow(page, 'Chris');
    expect([chris.PA, chris.AB, chris.H]).toEqual(['1', '1', '0']);
  });

  test('with two runners the scorer can change the defense target, and Cancel saves nothing', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    const before = await storedEventCount(page);
    await tap(page, /^FC/);
    const target = dialog(page).getByLabel('Defense target');
    await expect(target.locator('option')).toHaveText(['Mike #10 · on 2B', 'Giovanni #11 · on 1B']);
    await expect(target).toHaveValue(/.+/);
    await target.selectOption({ label: 'Mike #10 · on 2B' });
    await expect(dialog(page)).toContainText('Scorer decision: defense chose Mike #10 rather than the batter: safe at 2B; attempted retirement failed.');
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    expect(await halfStat(page, 0)).toBe('0/3');
  });

  test('with one runner the target is stated, not chosen', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B));
    await tap(page, /^FC/);
    await expect(dialog(page)).toContainText('Defense target: Mike #10');
    await expect(dialog(page).getByLabel('Defense target')).toHaveCount(0);
  });

  test('FC is unavailable with the bases empty, and says why', async ({ page }) => {
    await openGame(page, fixture());
    await expect(page.getByRole('button', { name: /^FC/ })).toBeDisabled();
    await expect(page.locator('#why-FC')).toHaveText('Needs a runner');
  });
});

test.describe('Review · double plays and out sequencing', () => {
  test('GIDP with one runner on 1B saves without a confirm screen: two outs, runner forced at 2B', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B));
    await tap(page, /^GIDP/);
    await expect(dialog(page)).toHaveCount(0);
    await expect(savedBar(page)).toContainText('Giovanni — ground force DP. Mike forced out at 2B. 2 outs, 0 runs this half.');
    expect(await halfStat(page, 0)).toBe('2/3');
    const giovanni = await statsRow(page, 'Giovanni');
    expect(giovanni.GIDP).toBe('1');
  });

  test('with two runners the scorer picks the complete double-play sequence; the order decides force versus tag', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B_2B));
    await tap(page, /^GIDP/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    const forceFirst = dialog(page).getByRole('button', { name: /^Giovanni #11 · on 1B: force at 2B → batter before first/ });
    const batterFirst = dialog(page).getByRole('button', { name: /^Batter before first → Giovanni #11 · on 1B: tag at 2B \(force removed\)/ });
    await expect(forceFirst).toHaveAttribute('aria-pressed', 'true');
    await expect(batterFirst).toHaveAttribute('aria-pressed', 'false');
    await expect(actor(page, /Giovanni #11/).getByText('OUT at 2B · Force')).toBeVisible();
    await batterFirst.click();
    await expect(batterFirst).toHaveAttribute('aria-pressed', 'true');
    await expect(actor(page, /Giovanni #11/).getByText('OUT at 2B · Tag')).toBeVisible();
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · No RBI · force DP · +2 outs · RBI 0');
    await tap(page, /^Save ground force dp/);
    await expect(savedBar(page)).toContainText('Chris — ground force DP. Giovanni out at 2B (tag). 2 outs, 0 runs this half.');
    expect(await halfStat(page, 0)).toBe('2/3');
    await expect(base(page, 2)).toHaveText('Mike');
  });

  for (const startingOuts of [0, 1]) {
    test(`SK-05: third to first with ${startingOuts} out(s) keeps the preset across outcome changes`, async ({ page }) => {
      const before = outs(withBases(fixture(), ON_1B_2B), startingOuts);
      await openGame(page, before);
      await tap(page, startingOuts ? /^Ground out/ : /^GIDP/);
      await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
      const review = dialog(page);
      const preset = review.getByRole('button', { name: /^Third to first/ });
      await preset.click();
      await expect(actor(page, /Mike #10/)).toContainText('OUT at 3B · Force');
      await expect(actor(page, /Giovanni #11/).getByRole('button', { name: /SAFE 2B/ })).toHaveAttribute('aria-pressed', 'true');
      await tap(page, 'Hide edits');
      await expect(review.getByText('2 outs after play', { exact: true })).toHaveCount(startingOuts ? 0 : 1);
      await expect(review.getByText(`${startingOuts + 2} outs after play`)).toBeVisible();
      await expect(actor(page, /Giovanni #11/)).toContainText('To 2B');
      await expect(actor(page, /Giovanni #11/)).toContainText('SAFE');
      await expect(actor(page, /Mike #10/)).toContainText('OUT at 3B · Force');
      await tap(page, 'Edit runners');
      for (const outcome of ['Ground out', 'Ground force DP']) {
        await tap(page, 'Change');
        await review.getByRole('button', { name: outcome, exact: true }).click();
        await expect(review.getByRole('heading', { name: `Review: ${outcome}` })).toBeVisible();
        await expect(preset).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(footer(page)).toContainText('+2 outs · RBI 0');
      await tap(page, 'Save ground force dp');
      await expect(review).toHaveCount(0);
      const saved = await storedGame(page), action = saved.events.at(-1)!.action;
      expect(action.type).toBe('play');
      if (action.type !== 'play') throw new Error('Expected a saved play');
      const first = before.view.bases[1]!, second = before.view.bases[2]!;
      const batterOut = action.movements.find(m => m.outKind === 'batter-before-first')!;
      expect(action).toMatchObject({ outcome: 'groundout', outOrder: [second.id, batterOut.runnerId] });
      expect(action.movements).toEqual(expect.arrayContaining([
        { runnerId: second.id, to: 'out', outAt: 3, outKind: 'force', rbi: false },
        { runnerId: first.id, to: 2, rbi: false },
      ]));
      expect(batterOut.outAt).toBe(1);
      expect(saved.view.outs).toBe(startingOuts + 2);
      expect(saved.view.bases).toEqual({ 2: first });
      expect(saved.view.stats[action.batterId]).toMatchObject({ PA: 1, AB: 1, GIDP: 1, H: 0, RBI: 0 });
      await gameTab(page, 'Scorebook').click();
      await expect(page.locator('.book-list li').filter({ hasText: 'Mike forced out at 3B' }))
        .toContainText(/Mike forced out at 3B; Giovanni to 2B.*Batter out before 1B/);
    });
  }

  test('a ground out where the scorer also retires the runner becomes a two-out sequence that can be re-ordered', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_1B));
    await tap(page, /^Ground out/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · +1 out · RBI 0');
    await dialog(page).getByRole('button', { name: /Mike #10.*: OUT/ }).click();
    await expect(dialog(page)).toContainText('1. Giovanni #11 · Batter before first → 2. Mike #10 · Tag');
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · No RBI · force DP · +2 outs · RBI 0');
    await tap(page, 'Edit sequence');
    await expect(dialog(page).getByRole('heading', { name: 'Edit out sequence' })).toBeFocused();
    await expect(dialog(page).getByRole('button', { name: 'Move Giovanni #11 earlier' }), 'already first').toBeDisabled();
    await expect(dialog(page).getByRole('button', { name: 'Move Mike #10 later' }), 'already last').toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Move Mike #10 earlier' }).click();
    await expect(dialog(page).getByRole('status').filter({ hasText: 'Sequence changed.' })).toHaveText('Sequence changed. Confirm the resulting classifications.');
    await expect(dialog(page).locator('ol.book-list li').first()).toContainText('1. Mike');
    await tap(page, 'Done');
    await expect(dialog(page).getByRole('button', { name: 'Edit sequence' }), 'focus returns to the control that opened the panel').toBeFocused();
    await expect(dialog(page)).toContainText('1. Mike #10');
  });

  test('a single-out ground out with a runner holding on 3B saves the out and no run', async ({ page }) => {
    await openGame(page, withBases(fixture(), 0b100));
    await tap(page, /^Ground out/);
    await expect(footer(page)).toHaveText('Crossed 0 · Credited 0 · +1 out · RBI 0');
    await tap(page, /^Save ground out/);
    expect(await halfStat(page, 0)).toBe('1/3');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(base(page, 3)).toHaveText('Mike');
  });
});

test.describe('Review · runner movement and credit', () => {
  test('a single with runners on 2B and 3B: defaults, then the scorer sends the second runner home; RBI and run credit follow', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await expect(actor(page, /Mike #10/).getByRole('button', { name: /Mike.*SAFE Home/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(actor(page, /Giovanni #11/).getByRole('button', { name: /Giovanni.*SAFE 3B/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(footer(page)).toHaveText('Crossed 1 · Credited 1 · +0 outs · RBI 1');
    await actor(page, /Giovanni #11/).getByRole('button', { name: /Giovanni.*SAFE Home/ }).click();
    await expect(footer(page)).toHaveText('Crossed 2 · Credited 2 · +0 outs · RBI 2');
    // RBI is an editable judgment: turn it off for the lead runner.
    await actor(page, /Mike #10/).getByRole('button', { name: /^RBI/ }).click();
    await expect(footer(page)).toHaveText('Crossed 2 · Credited 2 · +0 outs · RBI 1');
    await tap(page, /^Save single/);
    expect(await score(page)).toEqual({ us: '2', them: '0' });
    await expect(base(page, 1)).toHaveText('Chris');
    await expect(base(page, 2)).toHaveText('Empty');
    await expect(base(page, 3)).toHaveText('Empty');
    const chris = await statsRow(page, 'Chris');
    expect([chris.PA, chris.AB, chris.H, chris.RBI]).toEqual(['1', '1', '1', '1']);
    const mike = await statsRow(page, 'Mike');
    expect(mike.R).toBe('1');
    expect((await statsRow(page, 'Giovanni')).R).toBe('1');
  });

  test('a runner can be held back or put out on the play; an out ends the crossing', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await actor(page, /Mike #10/).getByRole('button', { name: /Mike.*: OUT/ }).click();
    await expect(footer(page)).toHaveText(/\+1 out/);
    await expect(footer(page)).toHaveText(/Crossed 0 · Credited 0/);
    await expect(actor(page, /Mike #10/).getByRole('button', { name: /Mike.*: OUT/ })).toHaveAttribute('aria-pressed', 'true');
    await tap(page, /^Save single/);
    expect(await halfStat(page, 0)).toBe('1/3');
    expect(await score(page)).toEqual({ us: '0', them: '0' });
  });

  test('throw / error causes change the RBI rule text: custom policy versus strict policy', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await actor(page, /Mike #10/).getByRole('button', { name: 'On throw' }).click();
    await expect(actor(page, /Mike #10/)).toContainText('Custom policy: extra throw/error run RBI-eligible.');
    await tap(page, 'Cancel');
  });

  test('strict extra-error policy: an RBI after a throw is only for a run that would have scored anyway', async ({ page }) => {
    await openGame(page, withBases(fixture({ extra: 'off' }), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await actor(page, /Mike #10/).getByRole('button', { name: 'On throw' }).click();
    await expect(actor(page, /Mike #10/)).toContainText('Strict: RBI only if Mike #10 would have scored without the throw.');
  });

  test('Change → hit credit follows the batter\'s final base: unavailable while he holds 1B, selectable once he is sent to 2B', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    await tap(page, /^1B/);
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    await tap(page, 'Change');
    await expect(dialog(page).getByRole('heading', { name: 'Change scorer decision' })).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: '1B', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog(page).getByRole('button', { name: '2B', exact: true }), 'batter ends on 1B, so a double is not possible').toBeDisabled();
    await tap(page, 'Done');
    await actor(page, /Chris #12/).getByRole('button', { name: /Chris.*SAFE 2B/ }).click();
    await tap(page, 'Change');
    await dialog(page).getByRole('button', { name: '2B', exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Review: Double' })).toBeVisible();
    await tap(page, /^Save double/);
    const chris = await statsRow(page, 'Chris');
    expect([chris.H, chris['2B'], chris.TB]).toEqual(['1', '1', '2']);
  });

  test('Cancel (and Escape) from Review save nothing and leave the batter due', async ({ page }) => {
    await openGame(page, withBases(fixture(), ON_2B_3B));
    const before = await storedEventCount(page);
    await tap(page, /^1B/);
    await tap(page, 'Cancel');
    await expect(dialog(page)).toHaveCount(0);
    await tap(page, /^1B/);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedEventCount(page)).toBe(before);
    await expect(page.locator('.upcoming li.now .who')).toContainText('Chris');
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText(/Chris .*single/)).toHaveCount(0);
  });
});
