import { expect, test } from '@playwright/test';
import { activeId, allow, back, cloudEvents, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { dialog, storedEventCount, tap } from './support.ts';

test('Game controls syncs offline undo once, links to hand-off and blocks scoring until claim', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = email('controls'), team = `Sluggers ${nextSeq()}`;
  const { context, page } = await device(browser);
  const menu = dialog(page);
  const games = page.getByRole('region', { name: 'Games and sync' });
  try {
    await allow(page, owner);
    await signIn(page, owner);
    await makeTeam(page, team);
    await startFor(page, team);
    const id = await activeId(page);
    await strikeout(page);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    await context.setOffline(true);
    await tap(page, 'Game ⋯');
    await menu.getByRole('button', { name: 'Undo last action' }).click();
    await expect(menu).toHaveCount(0);
    await expect(pill(page)).toHaveText('● Local Saved');
    expect(await storedEventCount(page)).toBe(2);
    await context.setOffline(false);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(page, id)).toBe(2);
    await tap(page, 'Game ⋯');
    await menu.getByRole('button', { name: 'Switch scorer' }).click();
    const release = games.getByRole('button', { name: 'Hand off scoring' });
    await expect(release).toBeInViewport();
    await release.click();
    const claim = games.getByRole('button', { name: 'Score this game here' });
    await expect(claim).toBeVisible();
    await back(page);
    await expect(page.getByRole('status', { name: 'Scoring authority' })).toBeVisible();
    await tap(page, 'Game ⋯');
    await expect(menu).toContainText('Read-only');
    for (const name of ['Call last inning', 'End half early', 'Undo last action', 'End game']) {
      await expect(menu.getByRole('button', { name, exact: true })).toBeDisabled();
    }
    // #84 (WP-3b): Discard follows the discard capability, not scoring authority. The Captain may still discard this game,
    // as Stats → Games already offered; before v1.2.5 Game ⋯ greyed it out here.
    await expect(menu.getByRole('button', { name: 'Discard this game', exact: true })).toBeEnabled();
    await menu.getByRole('button', { name: 'Switch scorer' }).click();
    await expect(claim).toBeInViewport();
    await claim.click();
    await expect(page.getByRole('region', { name: 'Scoring' })).toBeVisible();
    await tap(page, 'Game ⋯');
    await expect(menu.getByRole('button', { name: 'End game', exact: true })).toBeEnabled();
    expect(await cloudEvents(page, id)).toBe(2);
    await menu.getByRole('button', { name: 'End game', exact: true }).click();
    await menu.getByRole('button', { name: /^Keep actual score/ }).click();
    await menu.getByLabel(/Reason \/ umpire decision/).fill('Rain');
    await menu.getByRole('button', { name: 'End Game', exact: true }).click();
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    await expect.poll(() => cloudEvents(page, id), { timeout: 20_000 }).toBe(3);
    await expect(pill(page)).toHaveText('Cloud Saved');
    await page.reload();
    await expect(page.getByText('Final', { exact: true })).toBeVisible();
    // A Final game cannot be handed off (domain-rules "Finished games"): the cloud row is still there, but the action is not.
    await openAccount(page);
    const finished = games.getByRole('listitem').filter({ hasText: team });
    await expect(finished).toBeVisible();
    await expect(finished.getByRole('button', { name: 'Hand off scoring' })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
