// v1.2.6 (WP-5a, Wave 1): joining with pasted whitespace opens the team, Account's Open team reaches the team dashboard,
// and Account's Back returns to the game screen it was opened from. Before the change the code was sent as typed, Open team
// opened the older editor, and Back from game/stats or game/box-score landed on More.
import { expect, test } from '@playwright/test';
import { allow, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor } from './cloud-support.ts';
import { gameTab, tap } from './support.ts';

test.describe('WP-5a join and open the right team', () => {
  test.describe.configure({ timeout: 180_000 });
  test('a pasted code with an internal space and a non-breaking space joins, then opens the team (#74, NEW-9)', async ({ browser }) => {
    const ownerEmail = email('join-owner'), scorerEmail = email('join-scorer'), team = `Join ${nextSeq()}`;
    const owner = await device(browser), scorer = await device(browser);
    try {
      await allow(owner.page, ownerEmail); await signIn(owner.page, ownerEmail);
      await makeTeam(owner.page, team);
      await openAccount(owner.page); await tap(owner.page, 'Sync now');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await tap(owner.page, 'Team access');
      await owner.page.getByLabel('Their email').fill(scorerEmail);
      await tap(owner.page, 'Create invitation');
      const code = await owner.page.getByLabel('Code to send').inputValue();
      await allow(scorer.page, scorerEmail, false);
      await signIn(scorer.page, scorerEmail);
      // A phone can paste an internal space and a non-breaking space with a copied code.
      await scorer.page.getByLabel('Invitation code').fill(` ${code.slice(0, 4)} ${code.slice(4)}`);
      await tap(scorer.page, 'Join', { exact: true });
      await expect(scorer.page.getByRole('group', { name: 'Confirm joining' })).toContainText(`You are joining ${team} as Scorer.`);
      await tap(scorer.page, 'Join this team');
      await expect(scorer.page.getByText(`You joined ${team} as Scorer. Its roster and games are on this device now.`)).toBeVisible({ timeout: 30_000 });
      await expect(scorer.page).toHaveURL(new RegExp(`#/teams/[^/]+/overview$`));
      await expect(scorer.page.getByRole('heading', { name: team, exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(scorer.page.getByRole('group', { name: 'Team sections' })).toBeVisible();
    } finally { await owner.context.close(); await scorer.context.close(); }
  });
  test('Account → Open team opens the team dashboard, not the older editor (#70 route)', async ({ browser }) => {
    const ownerEmail = email('open-team'), team = `Open ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await allow(owner.page, ownerEmail); await signIn(owner.page, ownerEmail);
      await makeTeam(owner.page, team);
      await openAccount(owner.page);
      const panel = owner.page.getByRole('region', { name: 'League Admin' });
      await panel.getByRole('button', { name: 'Open team' }).click();
      await expect(owner.page).toHaveURL(new RegExp(`#/teams/[^/]+/overview$`));
      await expect(owner.page.getByRole('group', { name: 'Team sections' })).toBeVisible();
      await expect(owner.page.getByRole('button', { name: 'Save team' })).toHaveCount(0);
    } finally { await owner.context.close(); }
  });
  test('Account Back returns to the game screen it was opened from (#72 Account Back only)', async ({ browser }) => {
    const ownerEmail = email('account-back'), team = `Back ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await allow(owner.page, ownerEmail); await signIn(owner.page, ownerEmail);
      await makeTeam(owner.page, team);
      await openAccount(owner.page); await tap(owner.page, 'Sync now');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await startFor(owner.page, team);
      await gameTab(owner.page, 'Box Score').click();
      await owner.page.getByRole('button', { name: /Open Account & sync/ }).click();
      await expect(owner.page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
      await owner.page.getByRole('region', { name: 'Account and sync' }).getByRole('button', { name: '← Back' }).click();
      await expect(owner.page).toHaveURL(/#\/game\/box-score$/);
      await expect(gameTab(owner.page, 'Box Score')).toHaveAttribute('aria-pressed', 'true');
    } finally { await owner.context.close(); }
  });
});
