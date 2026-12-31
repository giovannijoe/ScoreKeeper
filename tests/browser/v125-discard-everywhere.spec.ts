// v1.2.5 (WP-3b): copy states and discard everywhere. A downloaded copy says it is the team's (#46); the same role sees the same
// Discard on Stats → Games, the post-game box score and Game ⋯ (#84); a team discard reaches the scorer's device (#47, D-77).
// Before the change the follower's pill read "Saved on this device", Game ⋯ disabled Discard for a Captain who follows, the
// post-game box score had no Discard, the prompt offered only "this device", and the scorer's device kept its copy.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, back, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { dialog, gameTab, openGameStats, tap } from './support.ts';

const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
async function goHome(page: Page) {
  if (await appNav(page).isVisible()) await appNav(page).getByRole('link', { name: 'HOME', exact: true }).click();
  else await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
}
async function syncNow(page: Page) {
  await openAccount(page);
  await tap(page, 'Sync now');
}
test.describe('v1.2.5 copy states and discard everywhere', () => {
  test.describe.configure({ timeout: 300_000 });
  test('a Captain who follows a Final gets the team copy state and one team-wide Discard on every path; the scorer\'s copy closes', async ({ browser }) => {
    const ownerEmail = email('discard-owner'), team = `Discard ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await allow(a.page, ownerEmail);
      await signIn(a.page, ownerEmail);
      await makeTeam(a.page, team);
      await openAccount(a.page); await tap(a.page, 'Sync now');
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await startFor(a.page, team, { opponent: 'Discard Owls', date: '2026-12-29' });
      await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // The same account follows on a second browser with the game open (the Captain's second device in the pilot).
      await signIn(a2.page, ownerEmail);
      await tap(a2.page, 'Sync now');
      await goHome(a2.page);
      const live = a2.page.getByRole('list', { name: 'Live in my teams' }).getByRole('listitem').filter({ hasText: 'Discard Owls' });
      await expect(live).toBeVisible({ timeout: 30_000 });
      await live.getByRole('button', { name: 'Follow' }).click();
      await expect(a2.page.getByRole('region', { name: 'Game page' })).toBeVisible();
      // #46: a live followed copy says it holds the team's plays (the scorer's phone keeps "Cloud Saved").
      await expect(pill(a2.page)).toHaveText('Synced', { timeout: 30_000 });
      // The scorer ends the game; one sync brings the Final to the follower (WP-3a).
      await tap(a.page, 'Game ⋯');
      const ending = dialog(a.page);
      await ending.getByRole('button', { name: 'End game', exact: true }).click();
      await ending.getByRole('button', { name: /^Keep actual score/ }).click(); await ending.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
      await ending.getByRole('button', { name: 'End Game', exact: true }).click();
      await expect(a.page.getByText('Final', { exact: true })).toBeVisible();
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await syncNow(a2.page); await back(a2.page);
      await expect(a2.page.getByText('Final', { exact: true })).toBeVisible({ timeout: 30_000 });
      // #46: the downloaded copy says it is the team's.
      await expect(pill(a2.page)).toHaveText('Synced', { timeout: 30_000 });
      // #84: Game ⋯, the post-game box score and the Game page offer the same enabled Discard to the Captain who follows.
      await tap(a.page, 'Game ⋯');
      await expect(dialog(a.page).getByRole('button', { name: 'Discard this game', exact: true })).toBeEnabled();
      await dialog(a.page).getByRole('button', { name: 'Cancel and close' }).click();
      await gameTab(a.page, 'Box Score').click();
      await expect(a.page.getByRole('button', { name: 'Discard game', exact: true })).toBeEnabled();
      await appNav(a2.page).getByRole('link', { name: 'STATS', exact: true }).click();
      await a2.page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true }).click();
      await a2.page.getByRole('button', { name: /Discard Owls/ }).first().click();
      const discard = a2.page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: 'Discard for the team', exact: true });
      await expect(discard).toBeEnabled();
      // #46: the prompt offers the team-wide discard, not only this device.
      const prompts: string[] = [];
      a2.page.once('dialog', d => { prompts.push(d.message()); void d.accept(); });
      await discard.click();
      await expect(a2.page.getByRole('status').filter({ hasText: 'for the team.' })).toBeVisible({ timeout: 30_000 });
      expect(prompts[0]).toContain('for the whole team');
      // #47 (D-77): the scorer's device closes its clean copy at its next sync and says why.
      await syncNow(a.page);
      await expect(a.page.getByRole('status').filter({ hasText: 'discarded for the team, so it was closed and removed from this device' })).toBeVisible({ timeout: 30_000 });
      await goHome(a.page);
      await expect(a.page.getByText('No Final games yet.')).toBeVisible();
    } finally {
      await a.context.close(); await a2.context.close();
    }
  });
});
