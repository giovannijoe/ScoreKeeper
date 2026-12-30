// v1.2.6 (WP-5a, Wave 1): joining with pasted whitespace opens the team, Account's Open team reaches the team dashboard,
// and Account's Back returns to the game screen it was opened from. Before the change the code was sent as typed, Open team
// opened the older editor, and Back from game/stats or game/box-score landed on More.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor } from './cloud-support.ts';
import { gameTab, tap } from './support.ts';

/** The owner makes a team in the cloud and invites `scorerEmail` as Scorer; the scorer signs in and sees the confirmation. */
async function inviteAndPreview(owner: Page, scorer: Page, ownerEmail: string, scorerEmail: string, team: string) {
  await allow(owner, ownerEmail); await signIn(owner, ownerEmail);
  await makeTeam(owner, team);
  await openAccount(owner); await tap(owner, 'Sync now');
  await expect(pill(owner)).toHaveText('Cloud Saved', { timeout: 30_000 });
  await tap(owner, 'Team access');
  await owner.getByLabel('Their email').fill(scorerEmail);
  await tap(owner, 'Create invitation');
  const code = await owner.getByLabel('Code to send').inputValue();
  await allow(scorer, scorerEmail, false); await signIn(scorer, scorerEmail);
  await scorer.getByLabel('Invitation code').fill(code);
  await tap(scorer, 'Join', { exact: true });
  await expect(scorer.getByRole('group', { name: 'Confirm joining' })).toContainText(`You are joining ${team} as Scorer.`);
}
const TEAM_RECORDS = /\/rest\/v1\/team_players\b/, MEMBERS = /\/rest\/v1\/rpc\/list_team_members\b/;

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

  test('signing out while the joined team downloads shows nothing of that team and opens nothing (#116, WP-5a review Blocking)', async ({ browser }) => {
    const ownerEmail = email('join-out-owner'), scorerEmail = email('join-out-scorer'), team = `Join out ${nextSeq()}`;
    const owner = await device(browser), scorer = await device(browser);
    try {
      await inviteAndPreview(owner.page, scorer.page, ownerEmail, scorerEmail, team);
      // Hold the team's roster read after the Server accepts the invitation, sign out, then let it finish.
      let release!: () => void, arrived!: () => void;
      const held = new Promise<void>(r => { release = r; }), reached = new Promise<void>(r => { arrived = r; });
      await scorer.page.route(TEAM_RECORDS, async route => { arrived(); await held; await route.continue().catch(() => {}); }, { times: 1 });
      await tap(scorer.page, 'Join this team');
      await reached;
      scorer.page.once('dialog', d => void d.accept());
      await tap(scorer.page, 'Sign out');
      await expect(scorer.page.getByRole('region', { name: 'Sign in' })).toBeVisible();
      const before = scorer.page.url();
      release();
      // The held round ends (signed out); give the join handler time to finish before checking that it showed and opened nothing.
      await scorer.page.waitForTimeout(2_000);
      await expect(scorer.page.getByText(/You joined/)).toHaveCount(0);
      await expect(scorer.page.getByText(team)).toHaveCount(0);
      expect(scorer.page.url()).toBe(before);
      await expect(scorer.page).not.toHaveURL(/#\/teams\//);
    } finally { await owner.context.close(); await scorer.context.close(); }
  });
  test('a roster outage after joining keeps the confirmation on Account with Try again, then opens the team (#116, WP-5a review Major 2)', async ({ browser }) => {
    const ownerEmail = email('join-down-owner'), scorerEmail = email('join-down-scorer'), team = `Join down ${nextSeq()}`;
    const owner = await device(browser), scorer = await device(browser);
    try {
      await inviteAndPreview(owner.page, scorer.page, ownerEmail, scorerEmail, team);
      await scorer.page.route(TEAM_RECORDS, route => route.fulfill({ status: 503, body: '' }));
      await tap(scorer.page, 'Join this team');
      await expect(scorer.page.getByText(`You joined ${team} as Scorer. Its roster and games have not downloaded yet. Try again when the connection is back.`)).toBeVisible({ timeout: 30_000 });
      await expect(scorer.page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
      await expect(scorer.page.getByRole('heading', { name: 'Team not available' })).toHaveCount(0);
      await expect(scorer.page).not.toHaveURL(/#\/teams\//);
      await scorer.page.unroute(TEAM_RECORDS);
      await tap(scorer.page, 'Try again');
      await expect(scorer.page).toHaveURL(new RegExp(`#/teams/[^/]+/overview$`), { timeout: 30_000 });
      await expect(scorer.page.getByRole('heading', { name: team, exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(scorer.page.getByText(`You joined ${team} as Scorer. Its roster and games are on this device now.`)).toBeVisible();
    } finally { await owner.context.close(); await scorer.context.close(); }
  });
  test('Access reads members again after a failed load: Try again, and after creating an invitation (#118, WP-5a review Major 3)', async ({ browser }) => {
    const ownerEmail = email('access-retry'), invitee = email('access-invitee'), team = `Access ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await allow(owner.page, ownerEmail); await signIn(owner.page, ownerEmail);
      await makeTeam(owner.page, team);
      await openAccount(owner.page); await tap(owner.page, 'Sync now');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await owner.page.route(MEMBERS, route => route.fulfill({ status: 503, body: '' }));
      await tap(owner.page, 'Team access');
      const access = owner.page.getByRole('region', { name: 'Access' });
      const problem = access.getByText(/^Members and invitations could not be loaded\./);
      const me = access.getByText(`${ownerEmail} (you)`);
      await expect(problem).toBeVisible({ timeout: 15_000 });
      await expect(me).toHaveCount(0);
      // Try again, once the cloud answers.
      await owner.page.unroute(MEMBERS);
      await access.getByRole('button', { name: 'Try again' }).click();
      await expect(problem).toHaveCount(0);
      await expect(me).toBeVisible();
      // Reconnecting reads the list again (here the read fails, so the warning returns) and clears the offline notice.
      const offline = access.getByText("You're offline. Invitations and member changes need a connection.");
      await owner.page.route(MEMBERS, route => route.fulfill({ status: 503, body: '' }));
      await owner.context.setOffline(true);
      await expect(offline).toBeVisible();
      await owner.context.setOffline(false);
      await expect(offline).toHaveCount(0);
      await expect(problem).toBeVisible({ timeout: 15_000 });
      // Creating an invitation also reads the list again.
      await owner.page.unroute(MEMBERS);
      await owner.page.getByLabel('Their email').fill(invitee);
      await tap(owner.page, 'Create invitation');
      await expect(owner.page.getByLabel('Code to send')).toBeVisible();
      await expect(problem).toHaveCount(0);
      await expect(me).toBeVisible();
    } finally { await owner.context.close(); }
  });
});
