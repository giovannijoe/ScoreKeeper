// v0.9.2 on the cloud build (simulated cloud): who is signed in is visible without opening Account & sync (SK-06); only a team admin creates
// teams and the app says so (team-creation policy); an invited person sees the team and role before accepting (finding 5).
import { expect, test } from '@playwright/test';
import { allow, device, email, makeTeam, nextSeq, openAccount, openTeams, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { tap } from './support.ts';

test.describe('Cloud: identity, team admins and invitations', () => {
  test.describe.configure({ timeout: 180_000 });

  test('the header says who is signed in, and a team and role appear only while a cloud game is open', async ({ browser }) => {
    const owner = email('owner'), team = `Heads ${nextSeq()}`;
    const a = await device(browser);
    await a.page.goto('./');
    await expect(a.page.locator('.status-strip')).toContainText('Not signed in · this device only');
    await expect(a.page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
    await a.page.goto('./');
    await expect(a.page.locator('.identity-text')).toHaveText(`Signed in: ${owner}`);
    await expect(a.page.getByRole('button', { name: new RegExp(`^Signed in: ${owner.replace(/[.+*?^${}()|[\]\\]/g, '\\$&')}\\. Open Account & sync$`) })).toBeVisible();
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 20_000 }); // no game open: the status of the account's teams
    await startFor(a.page, team); await strikeout(a.page);
    await expect(pill(a.page)).toHaveText('Cloud Saved');
    await expect(a.page.locator('.identity-text')).toHaveText(`Signed in: ${owner} · ${team} · Captain`);
    await expect(a.page.getByText('Offline shell cached')).toHaveCount(0);
    await a.context.close();
  });

  test('only a team admin creates teams; an invited person sees the team and role before joining, and can decline', async ({ browser }) => {
    const owner = email('owner'), invitee = email('invitee'), team = `Admins ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page); await a.page.getByRole('button', { name: 'Team access' }).click();
    await a.page.getByLabel('Their email').fill(invitee); await a.page.getByLabel('Invite as').selectOption('scorer');
    await tap(a.page, 'Create invitation');
    const code = await a.page.getByLabel('Code to send').inputValue();
    // The invited person is not a team admin: #131, they create teams on this device only, and the app says so, instead of letting a
    // cloud team be made and refused later.
    await signIn(b.page, invitee);
    await openTeams(b.page);
    await expect(b.page.getByText('Teams you create here are saved on this device only. League Admins create cloud teams.')).toBeVisible({ timeout: 20_000 });
    await expect(b.page.getByLabel('New team name')).toBeVisible();
    await expect(b.page.getByRole('button', { name: 'Create team' })).toBeVisible();
    await expect(b.page.getByRole('button', { name: '← Back to setup' })).toHaveCount(0); // D-94 (5)
    await openAccount(b.page);
    // Look first: the team and role are shown, nothing is joined, and declining leaves it that way.
    await b.page.getByLabel('Invitation code').fill(code); await tap(b.page, 'Join', { exact: true });
    const confirm = b.page.getByRole('group', { name: 'Confirm joining' });
    await expect(confirm).toContainText(`You are joining ${team} as Scorer.`);
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' }).locator('ul.summary-list')).not.toContainText(team);
    await tap(b.page, 'Cancel'); await expect(confirm).toHaveCount(0);
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' }).locator('ul.summary-list')).not.toContainText(team);
    await tap(b.page, 'Join', { exact: true }); await tap(b.page, 'Join this team');
    await expect(b.page.getByText(`You joined ${team} as Scorer.`)).toBeVisible();
    await openAccount(b.page); // WP-5a (NEW-9): joining opens the team screen
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Scorer`);
    // Joining a team does not make anyone a team admin.
    await openTeams(b.page);
    await expect(b.page.getByText('Teams you create here are saved on this device only. League Admins create cloud teams.')).toBeVisible();
    await a.context.close(); await b.context.close();
  });
});
