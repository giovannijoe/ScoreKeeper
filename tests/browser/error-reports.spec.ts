// v0.9.0 Milestone 5: basic error monitoring in the real app. Signed in to a cloud build, an uncaught error is reported once, cleaned
// (no email address), with the app version; signed out, nothing is sent.
import pkg from '../../package.json' with { type: 'json' };
import { expect, test } from '@playwright/test';
import { allow, device, email, SIM_URL, signIn } from './cloud-support.ts';

test('an uncaught error is reported once, cleaned and with the app version, only while signed in', async ({ browser }) => {
  const { context, page } = await device(browser);
  const reports: Record<string, string>[] = [];
  page.on('request', r => { if (r.url() === `${SIM_URL}/rest/v1/rpc/report_client_error` && r.method() === 'POST') reports.push(r.postDataJSON()); });
  page.on('pageerror', () => {}); // the thrown errors below are expected
  await page.goto('./');
  await page.evaluate(() => { setTimeout(() => { throw new Error('before sign-in'); }); });
  await page.waitForTimeout(300);
  expect(reports).toEqual([]);
  const who = email('errors'); await allow(page, who); await signIn(page, who);
  await expect(page.getByRole('region', { name: 'Account and sync' }).getByRole('button', { name: 'Sync now' })).toBeEnabled();
  await page.evaluate(address => { for (let i = 0; i < 2; i++) setTimeout(() => { throw new Error(`Score failed for ${address}`); }); }, who);
  await expect.poll(() => reports.length).toBe(1);
  await page.waitForTimeout(300);
  expect(reports).toHaveLength(1);
  expect(reports[0].p_kind).toBe('error');
  expect(reports[0].p_message).toBe('Error: Score failed for <email>');
  expect(reports[0].p_app_version).toBe(`v${pkg.version}`);
  await context.close();
});
