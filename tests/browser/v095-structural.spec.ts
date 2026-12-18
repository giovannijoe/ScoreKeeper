// v0.9.5 (B-114): structural checks for every new or restyled screen, at phone and iPad widths and 200% text.
import { expect, test } from '@playwright/test';
import { at200Percent, atNormalText, expectStructural } from './structural.ts';
import { openSetup, importTeams, SLUGGERS } from './setup-helpers.ts';
import { gameTab, openGame, tap } from './support.ts';
import { fixture, play } from './fixtures.ts';
import { allow, back, device, email, makeAppAdmin, makeTeam, openAccount, signIn } from './cloud-support.ts';

const widths = [360, 390, 820] as const;
async function checkWidths(page: import('@playwright/test').Page, label: string, ready: () => Promise<void>) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 820 ? 1180 : 844 });
    await atNormalText(page);
    await ready();
    await expectStructural(page, `${label} ${width}px`);
    if (width !== 820) {
      await at200Percent(page);
      await expectStructural(page, `${label} ${width}px 200%`);
    }
  }
  await atNormalText(page);
}

test.describe('v0.9.5 structural checks', () => {
  test('scheduled game and its three-list lineup', async ({ page }) => {
    await openSetup(page);
    await importTeams(page, [SLUGGERS]);
    await tap(page, 'Manage teams & rosters');
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    await tap(page, '+ Schedule a game');
    await checkWidths(page, 'scheduled game', async () => {
      await expect(page.getByRole('region', { name: 'Scheduled game' })).toBeVisible();
      await expect(page.getByRole('button', { name: /Edit lineup/ })).toBeVisible();
    });
    await page.getByRole('button', { name: /Edit lineup/ }).click();
    await checkWidths(page, 'scheduled lineup', async () => {
      await expect(page.getByRole('region', { name: 'Scheduled game lineup' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Batting order' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Bench' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Not attending' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Not attending' })).toHaveCount(1);
    });
    // The row menu stays inside the viewport at iPad width.
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.locator('summary[aria-label="Ann: move"]').click();
    const menu = await page.locator('details.row-menu[open]').boundingBox();
    expect(menu).not.toBeNull();
    expect(menu!.x).toBeGreaterThanOrEqual(0);
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(821);
  });

  test('Season leads with OBP and OPS', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await gameTab(page, 'Stats').click();
    await page.getByRole('button', { name: 'Season', exact: true }).click();
    await checkWidths(page, 'season stats', async () => {
      await expect(page.getByText('Team OPS')).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'OPS', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'OBP', exact: true })).toHaveAttribute('aria-pressed', 'true');
    });
  });

  test('League Admin request and App Admin screens', async ({ browser }) => {
    const applicant = await device(browser), admin = await device(browser);
    // The final segment and domain together exceed the list width at 200% text.
    const applicantEmail = email('applicant'), adminEmail = `admin-${Date.now()}@example.com`;
    await allow(applicant.page, applicantEmail, false);
    await signIn(applicant.page, applicantEmail);
    await checkWidths(applicant.page, 'League Admin request', async () => {
      await expect(applicant.page.getByRole('region', { name: 'League Admin' })).toBeVisible();
      await expect(applicant.page.getByRole('button', { name: 'Request League Admin access' })).toBeVisible();
    });
    await allow(admin.page, adminEmail);
    await signIn(admin.page, adminEmail);
    await makeAppAdmin(admin.page, adminEmail);
    await back(admin.page);
    await openAccount(admin.page);
    await checkWidths(admin.page, 'App Admin', async () => {
      await expect(admin.page.getByRole('region', { name: 'App Admin' })).toBeVisible();
      await expect(admin.page.getByRole('button', { name: 'Grant League Admin' })).toBeVisible();
      // The App Admin lists load asynchronously; check the 200 % layout with the request rows present,
      // otherwise this test passes or fails on a race with the network.
      await expect(admin.page.getByRole('list', { name: 'League Admins' }).getByText(adminEmail)).toBeVisible();
    });
    await applicant.context.close(); await admin.context.close();
  });

  test('Captain rule review', async ({ browser }) => {
    const owner = email('owner');
    const d = await device(browser);
    await allow(d.page, owner);
    await signIn(d.page, owner);
    await makeTeam(d.page, 'Structural Rules');
    await tap(d.page, 'Rule profiles');
    await tap(d.page, 'Create team copy');
    await expect(d.page.getByText(/Created a proposed team copy/)).toBeVisible();
    await tap(d.page, '← Back');
    await tap(d.page, 'Rule profiles');
    const review = d.page.getByRole('list', { name: 'Team rule confirmation' });
    await expect(review).toBeVisible({ timeout: 20_000 });
    await review.getByRole('button', { name: 'Review rules' }).click();
    await checkWidths(d.page, 'rule confirmation', async () => {
      await expect(review.getByRole('checkbox')).toHaveCount(15);
      await expect(review.getByRole('button', { name: 'Confirm all' })).toBeVisible();
      await expect(review.getByRole('button', { name: 'Confirm selected' })).toBeVisible();
    });
    await d.context.close();
  });
});