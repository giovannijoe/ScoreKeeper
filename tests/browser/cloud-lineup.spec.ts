import { expect, test } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { dialog, storedEventCount, tap } from './support.ts';

test('an offline lineup change syncs once and the previous scoring device becomes read-only after takeover', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = email('lineup'), team = `Lineup ${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  try {
    await allow(a.page, owner);
    await signIn(a.page, owner);
    await makeTeam(a.page, team);
    await startFor(a.page, team);
    const id = await activeId(a.page);
    await strikeout(a.page);
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    await a.context.setOffline(true);
    await tap(a.page, 'Manage lineup / substitutes');
    await dialog(a.page).getByLabel('Actions for Cy, slot 3').click();
    await tap(a.page, 'Mark unavailable', { exact: true });
    await tap(a.page, 'Mark unavailable');
    await expect(dialog(a.page)).toContainText('Local Saved');
    expect(await storedEventCount(a.page)).toBe(2);
    await a.context.setOffline(false);
    await expect(dialog(a.page)).toContainText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(a.page, id)).toBe(2);
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await tap(b.page, 'Manage lineup / substitutes');
    const third = dialog(b.page).getByRole('listitem').nth(2);
    await expect(third.getByText('Unavailable', { exact: true })).toBeVisible();
    await a.page.reload();
    await expect(a.page.getByRole('status', { name: 'Scoring authority' })).toBeVisible({ timeout: 20_000 });
    await tap(a.page, 'Manage lineup / substitutes');
    await expect(dialog(a.page)).toContainText('Read-only');
    await dialog(a.page).getByLabel('Actions for Cy, slot 3').click();
    await expect(dialog(a.page).getByRole('button', { name: 'Mark available', exact: true })).toBeDisabled();
    expect(await cloudEvents(a.page, id)).toBe(2);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
