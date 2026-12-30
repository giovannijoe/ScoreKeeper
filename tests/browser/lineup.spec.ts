// Workflow 2: Manage Lineup, including substitutions and unavailable batters.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createGame } from '../../src/domain/engine.ts';
import { GLOBAL_DEFAULTS, SEED_PROFILES, profileGameplayDefaults, resolveSnapshots } from '../../src/domain/profiles.ts';
import { exec, fixture, play } from './fixtures.ts';
import { dialog, gameTab, halfStat, openGame, statsRow, storedEventCount, storedGame, tap } from './support.ts';

const slot = (page: Page, order: number) => dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').nth(order - 1);
const chooseAction = async (page: Page, order: number, name: 'Substitute player' | 'Mark unavailable' | 'Mark available' | 'Move down one' | 'Move to bottom') => {
  const row = slot(page, order);
  await row.getByLabel(/^Actions for/).click();
  await row.getByRole('button', { name, exact: true }).click();
};
const openLineup = async (page: Page) => { await tap(page, 'Manage lineup / substitutes'); await expect(dialog(page)).toBeVisible(); };
const nowBatter = (page: Page) => page.locator('.upcoming li.now .who');
const closeDialog = async (page: Page) => { await page.getByRole('button', { name: 'Cancel and close' }).click(); await expect(dialog(page)).toHaveCount(0); };

test.describe('Manage lineup', () => {
  test('shows stable slots, the batter who is NOW, and the bench', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await expect(slot(page, 1)).toContainText('1. Mike #10');
    await expect(slot(page, 2)).toContainText('2. Giovanni #11');
    await expect(slot(page, 10)).toContainText('10. Casey #19');
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem')).toHaveCount(10);
    await tap(page, /^Bench \(2\)/);
    await expect(dialog(page).getByRole('list', { name: 'Bench' }).getByRole('listitem')).toHaveText([/^Pat #20/, /^Lee #21/]);
    await tap(page, 'Batting order');
    await expect(slot(page, 1).locator('.at-bat')).toHaveText('At bat');
    await expect(slot(page, 2).locator('.badge.safe')).toHaveText('Active');
  });

  test('a substitution takes the same batting slot for future turns and leaves earlier stats with the original player', async ({ page }) => {
    // Mike has already singled; Giovanni is now due.
    await openGame(page, play(fixture(), '1B'));
    await expect(nowBatter(page)).toContainText('Giovanni');
    await openLineup(page);
    await chooseAction(page, 2, 'Substitute player');
    await expect(dialog(page).getByRole('button', { name: 'Confirm substitution' })).toBeDisabled();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await expect(dialog(page)).toContainText('After: slot 2 bats Pat from the next time this slot is due. Upcoming now: Pat → Chris → Alex.');
    await dialog(page).getByLabel(/Note \/ umpire check/).fill('Giovanni injured');
    const before = await storedEventCount(page);
    await tap(page, 'Confirm substitution');
    await expect(slot(page, 2)).toContainText('2. Pat #20');
    expect(await storedEventCount(page)).toBe(before + 1);
    await tap(page, /^Bench \(2\)/);
    await expect(dialog(page).getByRole('list', { name: 'Bench' }).getByRole('listitem')).toHaveText([/^Giovanni #11/, /^Lee #21/]);
    await tap(page, 'Batting order');
    await closeDialog(page);
    await expect(nowBatter(page)).toContainText('Pat');
    await expect(page.locator('.upcoming li')).toHaveCount(3);
    // Earlier statistics never move: Mike keeps his single; Pat starts at zero.
    expect((await statsRow(page, 'Mike')).H).toBe('1');
    expect((await statsRow(page, 'Pat')).PA).toBe('0');
    await gameTab(page, 'Scorebook').click();
    await expect(page.getByText('Lineup: Pat replaces Giovanni in slot 2 (future turns). Runners and earlier statistics unchanged. Note: Giovanni injured')).toBeVisible();
  });

  test('a runner on base keeps his identity when his slot is replaced', async ({ page }) => {
    await openGame(page, play(fixture(), '1B'));
    await expect(page.locator('.base-1')).toContainText('Mike');
    await openLineup(page);
    await expect(slot(page, 1)).toContainText('On base');
    await chooseAction(page, 1, 'Substitute player');
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Lee #21' });
    await tap(page, 'Confirm substitution');
    await expect(slot(page, 1)).toContainText('1. Lee #21');
    await closeDialog(page);
    await expect(page.locator('.base-1')).toContainText('Mike');
  });

  test('re-entry of a replaced player is flagged, and an unconfirmed re-entry rule requires an umpire check', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await chooseAction(page, 2, 'Substitute player');
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await tap(page, 'Confirm substitution');
    await chooseAction(page, 3, 'Substitute player');
    const options = dialog(page).getByLabel('Replace with').locator('option');
    await expect(options.filter({ hasText: 'Giovanni #11 (re-entry)' })).toHaveCount(1);
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Giovanni #11 (re-entry)' });
    await expect(dialog(page)).toContainText('Re-entry legality is unconfirmed: record the umpire check below.');
    await expect(dialog(page).getByLabel(/Note \/ umpire check \(required\)/)).toBeVisible();
    const before = await storedEventCount(page);
    await tap(page, 'Confirm substitution');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await storedEventCount(page), 'a rejected substitution must not be saved').toBe(before);
    await expect(slot(page, 3)).toContainText('3. Chris');
  });

  test('re-entry is blocked outright when the game rules forbid it', async ({ page }) => {
    await openGame(page, fixture({ gameplay: g => ({ ...g, reentry: 'not-allowed' }) }));
    await openLineup(page);
    await chooseAction(page, 2, 'Substitute player');
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await tap(page, 'Confirm substitution');
    await chooseAction(page, 3, 'Substitute player');
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Giovanni #11 (re-entry)' });
    await expect(dialog(page)).toContainText('Re-entry is not allowed by this game’s rules.');
    await tap(page, 'Confirm substitution');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(slot(page, 3)).toContainText('3. Chris');
  });

  test('cancelling a replacement changes nothing', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    const before = await storedEventCount(page);
    await chooseAction(page, 4, 'Substitute player');
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Lee #21' });
    await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog(page).getByLabel('Replace with')).toHaveCount(0);
    await expect(slot(page, 4)).toContainText('4. Alex');
    expect(await storedEventCount(page)).toBe(before);
  });
});

test.describe('Late players (B-221)', () => {
  test('a batter who has not batted moves down, a late arrival joins at the bottom, and batted slots cannot move', async ({ page }) => {
    await openGame(page, play(play(fixture(), 'K'), 'K'));
    await expect(nowBatter(page)).toContainText('Chris');
    await openLineup(page);
    const before = await storedEventCount(page);
    await chooseAction(page, 3, 'Move to bottom');
    await expect(slot(page, 3)).toContainText('3. Alex #13');
    await expect(slot(page, 10)).toContainText('10. Chris #12');
    await chooseAction(page, 3, 'Move down one');
    await expect(slot(page, 3)).toContainText('3. Taylor #14');
    await expect(slot(page, 4)).toContainText('4. Alex #13');
    expect(await storedEventCount(page)).toBe(before + 2);
    await slot(page, 1).getByLabel(/^Actions for/).click();
    await expect(slot(page, 1).getByRole('button', { name: 'Move down one', exact: true })).toHaveCount(0);
    await expect(slot(page, 1).getByRole('button', { name: 'Move to bottom', exact: true })).toHaveCount(0);
    await slot(page, 1).getByLabel(/^Actions for/).click();
    await tap(page, /^Bench \(2\)/);
    await dialog(page).getByLabel('Actions for Pat').click();
    await dialog(page).getByRole('list', { name: 'Bench' }).getByRole('button', { name: 'Add to bottom of order', exact: true }).click();
    await tap(page, 'Add to lineup');
    await expect.poll(() => storedEventCount(page)).toBe(before + 3);
    await tap(page, 'Batting order');
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem')).toHaveCount(11);
    await expect(slot(page, 11)).toContainText('11. Pat #20');
    await closeDialog(page);
    await expect(nowBatter(page)).toContainText('Taylor');
  });
});
test.describe('Unavailable batters', () => {
  for (const returns of [true, false]) {
    test(`SNL explains both rulings and records a ${returns ? 'missed turn' : 'departure'} only when confirmed`, async ({ page }) => {
      // fixture() normally uses frozen profiles that predate the SNL SPN profile.
      const profile = SEED_PROFILES.find(p => p.profileId === 'seed-snl-spn')!;
      const gameplay = profileGameplayDefaults(profile, { innings: 6, runCap: 7, openLastInning: false });
      const { league, stat } = resolveSnapshots({ profile, gameplay, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS });
      const game = createGame({ ...fixture({ innings: 6, runCap: 7, bench: 0 }).config, league, stat });
      if (!game.ok) throw Error(game.error.message);
      await openGame(page, game.state);
      await openLineup(page);
      await chooseAction(page, 1, 'Mark unavailable');
      await expect(dialog(page)).toContainText('an auto-out for that turn');
      await expect(dialog(page)).toContainText('skip their remaining turns');
      await tap(page, 'Mark unavailable');
      await closeDialog(page);
      expect(await halfStat(page, 0)).toBe('0/3');
      await page.getByLabel('Umpire’s ruling (required)').fill(returns ? 'Missed turn' : 'Left the game');
      await tap(page, returns ? /Confirm absent-slot auto-out/ : /^Record skip/);
      await expect(nowBatter(page)).toContainText('Giovanni');
      expect(await halfStat(page, 0)).toBe(returns ? '1/3' : '0/3');
      if (returns) {
        await openLineup(page);
        await chooseAction(page, 1, 'Mark available');
        await expect(slot(page, 1).getByText('Active', { exact: true })).toBeVisible();
      }
    });
  }

  test("#49: He's here · bat now marks the due slot available with no out", async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await chooseAction(page, 1, 'Mark unavailable');
    await dialog(page).getByLabel('Reason (optional)').fill('late');
    await tap(page, 'Mark unavailable');
    await closeDialog(page);
    const due = page.getByRole('region', { name: 'Absent batter due' });
    await expect(due).toContainText('Mike (slot 1) is due but unavailable');
    await tap(page, "He's here · bat now");
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toHaveCount(0);
    await expect(nowBatter(page)).toContainText('Mike');
    expect(await halfStat(page, 0)).toBe('0/3');
    expect((await statsRow(page, 'Mike')).PA).toBe('0');
    await openLineup(page);
    await expect(slot(page, 1).getByText('At bat', { exact: true })).toBeVisible();
  });
  test('marking the batter who is due unavailable adds no out and asks for the umpire ruling (policy unresolved)', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await chooseAction(page, 1, 'Mark unavailable');
    await expect(dialog(page).getByRole('heading', { name: 'Mark Mike unavailable?' })).toBeVisible();
    await expect(dialog(page)).toContainText('record the umpire’s ruling and choose a skip or an auto-out');
    await dialog(page).getByLabel('Reason (optional)').fill('late');
    await tap(page, 'Mark unavailable');
    await expect(slot(page, 1)).toContainText('Unavailable');
    await expect(slot(page, 1).locator('.live-detail')).toHaveText('late');
    await slot(page, 1).getByLabel(/^Actions for/).click();
    await expect(slot(page, 1).getByRole('button', { name: 'Mark available', exact: true })).toBeVisible();
    await closeDialog(page);
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toContainText('Mike (slot 1) is due but unavailable');
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toContainText('Reason: late.');
    expect(await halfStat(page, 0)).toBe('0/3');
    const skip = page.getByRole('button', { name: /^Record skip/ });
    await expect(skip, 'unresolved policy needs the umpire ruling first').toBeDisabled();
    await page.getByLabel('Umpire’s ruling (required)').fill('Skip this turn');
    await skip.click();
    await expect(page.getByText('Slot 1 Mike skipped (absent) — no PA, no AB, no out. Umpire: Skip this turn')).toBeVisible();
    expect(await halfStat(page, 0)).toBe('0/3');
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toHaveCount(0);
    await expect(nowBatter(page)).toContainText('Giovanni');
    expect((await statsRow(page, 'Mike')).PA).toBe('0');
  });

  test('an absent-slot auto-out policy adds exactly one out when confirmed, and Undo removes it', async ({ page }) => {
    await openGame(page, fixture({ gameplay: g => ({ ...g, absence: { policy: 'auto-out', repeat: 'each-turn', stat: 'team-only' } }) }));
    await openLineup(page);
    await chooseAction(page, 1, 'Mark unavailable');
    await expect(dialog(page)).toContainText('Confirm an auto-out each time this slot comes up');
    await tap(page, 'Mark unavailable');
    await closeDialog(page);
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toContainText('Profile: auto-out (each due turn); team-only, player PA 0 / AB 0.');
    await expect(page.getByRole('button', { name: /^Record skip/ })).toHaveCount(0);
    await tap(page, /Confirm absent-slot auto-out/);
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(nowBatter(page)).toContainText('Giovanni');
    await expect(page.getByText(/Slot 1 Mike absent — auto-out/)).toBeVisible();
    await tap(page, '↶ Undo');
    expect(await halfStat(page, 0)).toBe('0/3');
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toBeVisible();
  });

  test('marking a batter available again restores normal scoring; an unavailable slot that is not due does not interrupt play', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await chooseAction(page, 3, 'Mark unavailable');
    await tap(page, 'Mark unavailable');
    await expect(slot(page, 3).getByText('Unavailable', { exact: true }).filter({ visible: true })).toBeVisible();
    await closeDialog(page);
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toHaveCount(0);
    await expect(page.locator('.upcoming li.hole .marker')).toContainText('ABSENT');
    await openLineup(page);
    await chooseAction(page, 3, 'Mark available');
    await expect(slot(page, 3).locator('.badge.safe')).toBeVisible();
    await closeDialog(page);
    await expect(page.locator('.upcoming li.hole .marker')).toHaveCount(0);
  });

  test('when every slot is unavailable the app records no synthetic outs and says so', async ({ page }) => {
    await openGame(page, fixture({ players: 2, bench: 1 }));
    await openLineup(page);
    for (const n of [1, 2]) { await chooseAction(page, n, 'Mark unavailable'); await tap(page, 'Mark unavailable'); }
    await closeDialog(page);
    await expect(page.getByRole('alert').filter({ hasText: 'Every lineup slot is unavailable.' })).toBeVisible();
    expect(await halfStat(page, 0)).toBe('0/3');
  });

  test('Manage lineup is also reachable from the opponent half ("Lineup")', async ({ page }) => {
    await openGame(page, exec(fixture(), { type: 'endHalf', reason: 'early', note: 'agreed' }));
    await tap(page, 'Lineup');
    await expect(dialog(page).locator('.at-bat')).toHaveCount(0);
    await tap(page, 'Substitute', { exact: true });
    await expect(dialog(page)).toContainText('A substitute bats from the slot’s next turn');
    await closeDialog(page);
  });
});

for (const [width, height] of [[360, 800], [390, 844]]) {
  test(`Lineup at ${width}: substitute from the bench, then return to the same half with the runner intact`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const state = play(fixture({ players: 5, bench: 3, innings: 6, runCap: 7,
      gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) }), '1B');
    await openGame(page, state);
    await openLineup(page);
    const back = dialog(page).getByRole('button', { name: 'Return to scoring' });
    await page.evaluate(() => document.fonts.ready);
    await expect(back).toBeInViewport({ ratio: 1 });
    const before = await storedEventCount(page);
    await dialog(page).getByRole('button', { name: 'Courtesy runner', exact: true }).click();
    await expect(dialog(page)).toContainText('Running for Mike #10 on 1B');
    await page.keyboard.press('Escape');
    expect(await storedEventCount(page)).toBe(before);
    await openLineup(page);
    await tap(page, 'Bench (3)');
    await dialog(page).getByLabel('Actions for Jordan').click();
    await dialog(page).getByRole('list', { name: 'Bench' }).getByRole('button', { name: 'Substitute player' }).click();
    await expect(dialog(page).getByLabel('Replace with')).toHaveValue('p5');
    await expect(dialog(page).getByLabel('Batting slot')).toHaveValue(state.config.lineup[1].slotId);
    await tap(page, 'Confirm substitution');
    await expect(slot(page, 2)).toContainText('2. Jordan #15');
    await back.click();
    await expect(nowBatter(page)).toContainText('Jordan');
    const saved = await storedGame(page);
    expect(saved.config.id).toBe(state.config.id);
    expect(saved.config.lineup).toEqual(state.config.lineup);
    expect(saved.view).toMatchObject({ inning: state.view.inning, half: state.view.half, bases: state.view.bases, score: state.view.score });
    expect(saved.events).toHaveLength(before + 1);
  });
}
