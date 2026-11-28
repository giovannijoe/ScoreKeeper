// Workflow 2: Manage Lineup, including substitutions and unavailable batters.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exec, fixture, play } from './fixtures.ts';
import { dialog, gameTab, halfStat, openGame, statsRow, storedEventCount, tap } from './support.ts';

const slot = (page: Page, order: number) => dialog(page).locator('ol.book-list > li').nth(order - 1);
const openLineup = async (page: Page) => { await tap(page, 'Manage lineup / substitutes'); await expect(dialog(page)).toBeVisible(); };
const nowBatter = (page: Page) => page.locator('.upcoming li.now .who');
const closeDialog = async (page: Page) => { await page.getByRole('button', { name: 'Cancel and close' }).click(); await expect(dialog(page)).toHaveCount(0); };

test.describe('Manage lineup', () => {
  test('shows stable slots, the batter who is NOW, and the bench', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await expect(slot(page, 1)).toContainText('1. Mike #10 · NOW');
    await expect(slot(page, 2)).toContainText('2. Giovanni #11');
    await expect(slot(page, 10)).toContainText('10. Casey #19');
    await expect(dialog(page).locator('ol.book-list > li')).toHaveCount(10);
    await expect(dialog(page)).toContainText('Bench: Pat #20, Lee #21.');
    await expect(slot(page, 1).locator('.badge.safe')).toBeVisible();
  });

  test('a substitution takes the same batting slot for future turns and leaves earlier stats with the original player', async ({ page }) => {
    // Mike has already singled; Giovanni is now due.
    await openGame(page, play(fixture(), '1B'));
    await expect(nowBatter(page)).toContainText('Giovanni');
    await openLineup(page);
    await slot(page, 2).getByRole('button', { name: 'Replace' }).click();
    await expect(dialog(page).getByRole('button', { name: 'Confirm substitution' })).toBeDisabled();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await expect(dialog(page)).toContainText('After: slot 2 bats Pat from the next time this slot is due. Upcoming now: Pat → Chris → Alex.');
    await dialog(page).getByLabel(/Note \/ umpire check/).fill('Giovanni injured');
    const before = await storedEventCount(page);
    await tap(page, 'Confirm substitution');
    await expect(slot(page, 2)).toContainText('2. Pat #20');
    expect(await storedEventCount(page)).toBe(before + 1);
    await expect(dialog(page)).toContainText('Bench: Giovanni #11, Lee #21.');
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
    await expect(slot(page, 1)).toContainText('on base');
    await slot(page, 1).getByRole('button', { name: 'Replace' }).click();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Lee #21' });
    await tap(page, 'Confirm substitution');
    await expect(slot(page, 1)).toContainText('1. Lee #21');
    await closeDialog(page);
    await expect(page.locator('.base-1')).toContainText('Mike');
  });

  test('re-entry of a replaced player is flagged, and an unconfirmed re-entry rule requires an umpire check', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await slot(page, 2).getByRole('button', { name: 'Replace' }).click();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await tap(page, 'Confirm substitution');
    await slot(page, 3).getByRole('button', { name: 'Replace' }).click();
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
    await slot(page, 2).getByRole('button', { name: 'Replace' }).click();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Pat #20' });
    await tap(page, 'Confirm substitution');
    await slot(page, 3).getByRole('button', { name: 'Replace' }).click();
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
    await slot(page, 4).getByRole('button', { name: 'Replace' }).click();
    await dialog(page).getByLabel('Replace with').selectOption({ label: 'Lee #21' });
    await slot(page, 4).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page).getByLabel('Replace with')).toHaveCount(0);
    await expect(slot(page, 4)).toContainText('4. Alex');
    expect(await storedEventCount(page)).toBe(before);
  });
});

test.describe('Unavailable batters', () => {
  test('marking the batter who is due unavailable adds no out and asks for the umpire ruling (policy unresolved)', async ({ page }) => {
    await openGame(page, fixture());
    await openLineup(page);
    await slot(page, 1).getByRole('button', { name: 'Unavailable', exact: true }).click();
    await dialog(page).getByLabel('Reason (optional)').fill('late');
    await tap(page, 'Mark unavailable');
    await expect(slot(page, 1)).toContainText('UNAVAILABLE · late');
    await expect(slot(page, 1).getByRole('button', { name: 'Available', exact: true })).toBeVisible();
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
    await slot(page, 1).getByRole('button', { name: 'Unavailable', exact: true }).click();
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
    await slot(page, 3).getByRole('button', { name: 'Unavailable', exact: true }).click();
    await tap(page, 'Mark unavailable');
    await expect(slot(page, 3)).toContainText('UNAVAILABLE');
    await closeDialog(page);
    await expect(page.getByRole('region', { name: 'Absent batter due' })).toHaveCount(0);
    await expect(page.locator('.upcoming li.hole .marker')).toContainText('ABSENT');
    await openLineup(page);
    await slot(page, 3).getByRole('button', { name: 'Available', exact: true }).click();
    await expect(slot(page, 3).locator('.badge.safe')).toBeVisible();
    await closeDialog(page);
    await expect(page.locator('.upcoming li.hole .marker')).toHaveCount(0);
  });

  test('when every slot is unavailable the app records no synthetic outs and says so', async ({ page }) => {
    await openGame(page, fixture({ players: 2, bench: 1 }));
    await openLineup(page);
    for (const n of [1, 2]) { await slot(page, n).getByRole('button', { name: 'Unavailable', exact: true }).click(); await tap(page, 'Mark unavailable'); }
    await closeDialog(page);
    await expect(page.getByRole('alert').filter({ hasText: 'Every lineup slot is unavailable.' })).toBeVisible();
    expect(await halfStat(page, 0)).toBe('0/3');
  });

  test('Manage lineup is also reachable from the opponent half ("Lineup")', async ({ page }) => {
    await openGame(page, exec(fixture(), { type: 'endHalf', reason: 'early', note: 'agreed' }));
    await tap(page, 'Lineup');
    await expect(dialog(page)).toContainText('A substitute bats from the slot’s next turn');
    await closeDialog(page);
  });
});
