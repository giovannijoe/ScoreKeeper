// v0.9.6 (B-205): League Admin account status, requests, quotas, ownership transfer and App Admin oversight on the simulated cloud.
import { expect, test } from '@playwright/test';
import { allow, back, device, email, makeAppAdmin, makeTeam, openAccount, openTeams, signIn } from './cloud-support.ts';
import { tap } from './support.ts';

test.describe('League Admin account and ownership', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a Standard User who is a team Captain sees the roles separately, no Captain account wording, and a pending request', async ({ browser }) => {
    const ownerEmail = email('owner'), applicantEmail = email('captain');
    const owner = await device(browser), applicant = await device(browser);
    await allow(owner.page, ownerEmail);
    await allow(applicant.page, applicantEmail, false);
    await signIn(owner.page, ownerEmail);
    await signIn(applicant.page, applicantEmail);

    const team = 'Captain Only Team';
    await makeTeam(owner.page, team);
    await openAccount(owner.page);
    await owner.page.getByRole('button', { name: 'Team access' }).click();
    await owner.page.getByLabel('Their email').fill(applicantEmail);
    await owner.page.getByLabel('Invite as').selectOption('owner');
    await tap(owner.page, 'Create invitation');
    const code = await owner.page.getByLabel('Code to send').inputValue();

    await applicant.page.getByLabel('Invitation code').fill(code);
    await tap(applicant.page, 'Join', { exact: true });
    await tap(applicant.page, 'Join this team');
    await expect(applicant.page.getByText(`You joined ${team} as Captain.`)).toBeVisible();
    await openAccount(applicant.page); // WP-5a (NEW-9): joining opens the team screen

    const account = applicant.page.getByRole('region', { name: 'League Admin' });
    await expect(account).toContainText('This account does not create its own cloud teams.');
    await expect(account.getByRole('list', { name: 'Teams you are Captain of' })).toContainText(team);
    await expect(applicant.page.locator('body')).not.toContainText(/Captain account/i);
    await expect(applicant.page.getByRole('region', { name: 'App Admin' })).toHaveCount(0);

    await account.getByLabel('Note for the App Admin').fill('I keep score for the Sunday team');
    await tap(applicant.page, 'Request League Admin access');
    await expect(account).toContainText('waiting for an App Admin');
    await expect(applicant.page.getByRole('button', { name: 'Request League Admin access' })).toHaveCount(0);

    // The same Standard User keeps device teams; the Teams screen explains League Admin creation without the old term.
    await openTeams(applicant.page);
    await expect(applicant.page.getByText('Teams you create here are saved on this device only. League Admins create cloud teams.')).toBeVisible(); // #131
    await expect(applicant.page.locator('body')).not.toContainText(/Captain account/i);

    await owner.context.close(); await applicant.context.close();
  });

  test('an App Admin approves, sets a non-default quota and revokes; only App Admins see the admin screens', async ({ browser }) => {
    const applicantEmail = email('applicant'), adminEmail = email('admin');
    const applicant = await device(browser), admin = await device(browser);
    await allow(applicant.page, applicantEmail, false);
    await allow(admin.page, adminEmail);
    await signIn(applicant.page, applicantEmail);
    await signIn(admin.page, adminEmail);
    await makeAppAdmin(admin.page, adminEmail);

    await applicant.page.getByLabel('Note for the App Admin').fill('I run the Sunday team');
    await tap(applicant.page, 'Request League Admin access');
    await expect(applicant.page.getByRole('region', { name: 'League Admin' })).toContainText('waiting for an App Admin');

    await back(admin.page); await openAccount(admin.page);
    const adminSection = admin.page.getByRole('region', { name: 'App Admin' });
    await expect(adminSection).toBeVisible();
    const requests = adminSection.getByRole('list', { name: 'League Admin requests' });
    await expect(requests).toContainText(applicantEmail);
    await expect(requests).toContainText('I run the Sunday team');
    await tap(admin.page, `Approve ${applicantEmail}`);
    await expect(adminSection).toContainText(`Approved ${applicantEmail}`);

    const admins = adminSection.getByRole('list', { name: 'League Admins' });
    const row = admins.getByRole('listitem').filter({ hasText: applicantEmail });
    await row.getByLabel(`Team quota for ${applicantEmail}`).fill('7');
    await row.getByRole('button', { name: 'Save quota' }).click();
    await expect(adminSection).toContainText(`Quota for ${applicantEmail} is 7.`);

    await back(applicant.page); await openAccount(applicant.page);
    const applicantAccount = applicant.page.getByRole('region', { name: 'League Admin' });
    await expect(applicantAccount).toContainText('is a League Admin');
    const allocation = applicantAccount.getByRole('list', { name: 'Team allocation' });
    await expect(allocation).toContainText('Owned teams: 0');
    await expect(allocation).toContainText('Team quota: 7');
    await expect(allocation).toContainText('Remaining: 7');

    await tap(admin.page, `Revoke ${applicantEmail}`);
    await expect(adminSection).toContainText(`Revoked ${applicantEmail}. Their teams stay with them.`);
    await back(applicant.page); await openAccount(applicant.page);
    await expect(applicant.page.getByRole('region', { name: 'League Admin' })).toContainText('League Admin access is revoked');
    await expect(applicant.page.getByRole('button', { name: 'Request League Admin access' })).toBeVisible();
    await expect(applicant.page.getByRole('region', { name: 'App Admin' })).toHaveCount(0);

    await applicant.context.close(); await admin.context.close();
  });

  test('an Owner transfers a team; the App Admin sees ownership, needs-review flags and reassigns', async ({ browser }) => {
    const ownerEmail = email('owner'), recipientEmail = email('recipient'), adminEmail = email('admin');
    const owner = await device(browser), recipient = await device(browser), admin = await device(browser);
    await allow(owner.page, ownerEmail);
    await allow(recipient.page, recipientEmail);
    await allow(admin.page, adminEmail);
    await signIn(owner.page, ownerEmail);
    await signIn(recipient.page, recipientEmail);
    await signIn(admin.page, adminEmail);
    await makeAppAdmin(admin.page, adminEmail);

    const team = 'Transferable Team';
    await makeTeam(owner.page, team);
    await openAccount(owner.page);
    const ownerAccount = owner.page.getByRole('region', { name: 'League Admin' });
    await expect(ownerAccount.getByRole('list', { name: 'Teams you own' })).toContainText(team);
    await ownerAccount.getByRole('button', { name: 'Transfer ownership' }).click();

    const dialog = owner.page.getByRole('dialog');
    await dialog.getByLabel('New owner’s email').fill(recipientEmail);
    await tap(owner.page, 'Continue');
    await expect(dialog).toContainText(`Transfer ${team} to ${recipientEmail}?`);
    await tap(owner.page, 'Confirm transfer');
    await expect(dialog).toContainText(`Ownership of ${team} transferred to ${recipientEmail}.`);
    await tap(owner.page, 'Cancel and close');

    await back(recipient.page); await openAccount(recipient.page);
    await expect(recipient.page.getByRole('region', { name: 'League Admin' }).getByRole('list', { name: 'Teams you own' })).toContainText(team);

    await back(admin.page); await openAccount(admin.page);
    const adminSection = admin.page.getByRole('region', { name: 'App Admin' });
    const ownership = adminSection.getByRole('list', { name: 'Team ownership' });
    await expect(ownership).toContainText(team);
    await expect(ownership).toContainText(recipientEmail);

    // Revoking a League Admin keeps the team and flags its ownership for App Admin review (Q-24).
    await tap(admin.page, `Revoke ${recipientEmail}`);
    await expect(adminSection).toContainText(`Revoked ${recipientEmail}. Their teams stay with them.`);
    const flagged = ownership.getByRole('listitem').filter({ hasText: team });
    await expect(flagged).toContainText('Needs review');
    await expect(flagged).toContainText('Owner is not a League Admin');

    await flagged.getByLabel(`New owner email for ${team}`).fill(ownerEmail);
    await flagged.getByRole('button', { name: `Reassign ${team}` }).click();
    await expect(adminSection).toContainText(`Ownership of ${team} moved to ${ownerEmail}.`);
    await expect(ownership.getByRole('listitem').filter({ hasText: team })).not.toContainText('Needs review');

    await owner.context.close(); await recipient.context.close(); await admin.context.close();
  });
});