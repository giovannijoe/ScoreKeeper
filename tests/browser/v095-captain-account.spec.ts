// v0.9.5 (B-109): request a Captain account, App Admin approval, and revocation on the simulated cloud.
import { expect, test } from '@playwright/test';
import { allow, back, device, email, makeAppAdmin, openAccount, signIn } from './cloud-support.ts';
import { tap } from './support.ts';

test.describe('Captain-account requests', () => {
  test.describe.configure({ timeout: 180_000 });
  test('an account requests, an App Admin approves and revokes, and the capability follows', async ({ browser }) => {
    const applicantEmail = email('applicant'), adminEmail = email('admin');
    const applicant = await device(browser), admin = await device(browser);

    await allow(applicant.page, applicantEmail, false);
    await allow(admin.page, adminEmail);
    await signIn(applicant.page, applicantEmail);
    const requestSection = applicant.page.getByRole('region', { name: 'Captain account' });
    await expect(requestSection).toContainText('not a Captain account yet');
    await requestSection.getByLabel('Note for the App Admin').fill('I run the Sunday team');
    await tap(applicant.page, 'Request a Captain account');
    await expect(requestSection).toContainText('waiting for an App Admin');

    await signIn(admin.page, adminEmail);
    await makeAppAdmin(admin.page, adminEmail);
    await back(admin.page);
    await openAccount(admin.page);
    const adminSection = admin.page.getByRole('region', { name: 'Captain account' });
    await expect(adminSection).toContainText('App Admin');
    const requests = adminSection.getByRole('list', { name: 'Captain account requests' });
    await expect(requests).toContainText(applicantEmail);
    await expect(requests).toContainText('I run the Sunday team');
    await tap(admin.page, `Approve ${applicantEmail}`);
    await expect(adminSection).toContainText(`Approved ${applicantEmail}`);

    await back(applicant.page);
    await openAccount(applicant.page);
    await expect(applicant.page.getByRole('region', { name: 'Captain account' })).toContainText('is a Captain account');

    // Revoke from the admin's request list; the applicant loses the capability, not any team membership.
    await tap(admin.page, `Revoke ${applicantEmail}`);
    await expect(adminSection).toContainText(`Revoked ${applicantEmail}`);
    await back(applicant.page);
    await openAccount(applicant.page);
    await expect(applicant.page.getByRole('region', { name: 'Captain account' })).toContainText('not a Captain account yet');

    await applicant.context.close(); await admin.context.close();
  });
});