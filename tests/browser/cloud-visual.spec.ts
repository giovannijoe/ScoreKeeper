// v0.9.0 Milestone 4 visual baselines: the NEW cloud screens only (Account & sync signed out and signed in, unsynced changes, a
// conflict, and the scoring-authority notice), at both phone sizes, plus the sign-in screen at 200% text. The existing 88 baselines
// use the build without cloud settings and must not change. Values that differ on every run (emails, times) are masked; the email is one fixed address per screen size (v0.9.2), so the masked text and the header line are identical every run.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, back, device, makeTeam, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { visualEmail } from './fixed-email.ts';
import { gameTab } from './support.ts';

const FULL_PAGE_CSS = 'tests/browser/visual-fullpage.css';
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready); await page.evaluate(() => window.scrollTo(0, 0)); await page.mouse.move(0, 0);
  // Emails, sync times and "Signed in as" differ on every run: masked, so only the layout and fixed text are compared.
  const mask = [page.getByText(/@example\.com/), page.getByRole('region', { name: 'Account and sync' }).locator('p.muted[role="status"]')];
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { fullPage: true, stylePath: FULL_PAGE_CSS, mask });
}

test('cloud screens: sign in, account and team access, unsynced changes, a conflict, and scoring on another device', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const viewport = info.project.use.viewport ?? { width: 390, height: 844 };
  const owner = visualEmail(viewport), team = 'Riverside Mavericks';
  const a = await device(browser, viewport), a2 = await device(browser, viewport);
  await allow(a.page, owner);
  await a.page.clock.install();
  // Signed out (also at 200% text).
  await a.page.goto('./'); await openAccount(a.page);
  await shot(a.page, 'cloud-sign-in');
  await a.page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await shot(a.page, 'cloud-sign-in-text200');
  await a.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  // Signed in: a team in the cloud with Team access open, and a game with plays waiting to upload (offline).
  await signIn(a.page, owner); await makeTeam(a.page, team);
  await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
  await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('✓ Cloud Saved');
  await a.context.setOffline(true); await strikeout(a.page); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
  await openAccount(a.page); await a.page.getByRole('button', { name: 'Team access' }).click();
  const offlineStatus = a.page.getByRole('region', { name: 'Account and sync' }).getByText(/^The cloud cannot be reached\./);
  await expect(offlineStatus).toBeVisible({ timeout: 15_000 });
  await expect(a.page.getByRole('region', { name: 'Teams in the cloud' }).getByText(/^Members could not be loaded\./)).toBeVisible();
  // Capture the settled offline view, not a background retry. A retry already in progress may still finish.
  await a.page.clock.pauseAt(await a.page.evaluate(() => new Date(Date.now() + 1_000).toISOString()));
  try {
    await expect(offlineStatus).toBeVisible({ timeout: 15_000 });
    await expect(a.page.getByRole('region', { name: 'Games and sync' })).toContainText('2 plays waiting to upload');
    await shot(a.page, 'cloud-account-unsynced');
  } finally { await a.page.clock.resume(); }
  await back(a.page); await gameTab(a.page, 'Score').click();
  // The same owner takes over on a second device; the first device then shows the Conflict and the scoring notice.
  await signIn(a2.page, owner);
  a2.page.once('dialog', d => void d.accept()); await a2.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
  await expect(a2.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await a.context.setOffline(false);
  await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 20_000 });
  await shot(a.page, 'cloud-scoring-elsewhere');
  await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Conflicts' })).toBeVisible();
  await expect(a.page.getByText(/^Last synced/)).toBeVisible();
  await shot(a.page, 'cloud-conflict');
  await a.context.close(); await a2.context.close();
});
