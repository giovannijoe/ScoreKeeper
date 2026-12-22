import { expect, test } from '@playwright/test';
import { allow, appLink, back, device, email, makeAppAdmin, makeTeam, openAccount, signIn } from './cloud-support.ts';
import { storedGame, tap } from './support.ts';
import { toConfirm } from './setup-helpers.ts';

test('published rule versions are available to guests and an existing schedule keeps its original rules', async ({ browser }) => {
  const emailAddress = email('publisher');
  const { context, page } = await device(browser);
  const guest = await device(browser);
  const name = `Pilot Rules ${emailAddress.split('@')[0]}`;
  await allow(page, emailAddress);
  await signIn(page, emailAddress);
  await makeAppAdmin(page, emailAddress);
  await back(page); await openAccount(page);
  await page.getByRole('link', { name: 'Manage rule templates' }).click();
  await page.getByLabel('Template ID', { exact: true }).fill(`template-${emailAddress.split('@')[0]}`);
  await tap(page, 'Create template');
  await page.getByLabel('Template name').fill(name);
  await page.getByLabel('Run cap / half (blank = chosen per game)').fill('6');
  await tap(page, 'Publish version 1');
  await expect(page.getByRole('status').filter({ hasText: `Published ${name} v1.` })).toBeVisible();

  await makeTeam(page, 'Template team');
  await page.locator('a.brand').click();
  await tap(page, 'Open Template team');
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill('Pinned Owls');
  await editor.getByLabel('League rules').selectOption({ label: `${name} · v1` });
  await tap(page, 'Save scheduled game');

  await openAccount(page);
  await page.getByRole('link', { name: 'Manage rule templates' }).click();
  await tap(page, `Edit ${name}`);
  await page.getByLabel('Run cap / half (blank = chosen per game)').fill('9');
  await tap(page, 'Publish version 2');
  await expect(page.getByRole('status').filter({ hasText: `Published ${name} v2.` })).toBeVisible();

  await guest.page.goto('./#/setup');
  const choices = guest.page.getByLabel('League rules').locator('option').filter({ hasText: name });
  await expect(choices).toHaveCount(1);
  await expect(choices).toContainText(' · v2 ·');

  await appLink(page, 'HOME').click(); await tap(page, 'Open Template team');
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await tap(page, 'Start scoring', { exact: true });
  await toConfirm(page);
  await expect(page.getByRole('paragraph').filter({ hasText: `Scheduled rules: ${name} · v1` })).toBeVisible();
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  expect((await storedGame(page)).config.league).toMatchObject({ profileVersion: 1, gameplay: { runCap: 6 } });
  await guest.context.close(); await context.close();
});
