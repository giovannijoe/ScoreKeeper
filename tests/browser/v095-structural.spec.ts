// v0.9.5 (B-114): structural checks for every new or restyled screen, at phone and iPad widths and 200% text.
import { expect, test } from '@playwright/test';
import { at200Percent, atNormalText, expectStructural } from './structural.ts';
import { openSetup, importTeams, SLUGGERS } from './setup-helpers.ts';
import { openGame, openGameStats, tap } from './support.ts';
import { fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { allow, back, device, email, makeAppAdmin, nextSeq, openAccount, signIn } from './cloud-support.ts';
import { openCloudSeason, teamWithGames } from './v13x-support.ts';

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

  test('Season leads with OBP and OPS', async ({ browser }) => {
    // D-87: season statistics are a cloud team's, so the Season view is checked on a signed-in team whose record holds a Final game.
    test.setTimeout(150_000);
    const { page, context } = await device(browser);
    await teamWithGames(page, email('structural-season'), 'Sunday Sluggers', [seasonGame({ ...SEASON_GAMES[0], id: `structural-${Date.now().toString(36)}-${nextSeq()}` })]);
    await openCloudSeason(page, 'Sunday Sluggers');
    await checkWidths(page, 'season stats', async () => {
      await expect(page.getByText('Team OPS')).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'OPS', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'OBP', exact: true })).toHaveAttribute('aria-pressed', 'true');
    });
    await context.close();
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

  test('App Admin rule template editor', async ({ browser }) => {
    const address = email('template-admin');
    const d = await device(browser);
    await allow(d.page, address);
    await signIn(d.page, address);
    await makeAppAdmin(d.page, address);
    await back(d.page); await openAccount(d.page);
    await d.page.getByRole('link', { name: 'Manage rule templates' }).click();
    await tap(d.page, 'Edit Generic baseline (no association)');
    await checkWidths(d.page, 'rule template editor', async () => {
      await expect(d.page.getByLabel('Template name')).toBeVisible();
      await expect(d.page.getByRole('button', { name: 'Publish version 2' })).toBeVisible();
    });
    await d.context.close();
  });
});
