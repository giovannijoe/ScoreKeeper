import { expect, test } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, pill, signIn, startFor } from './cloud-support.ts';
import { dialog, storedGame, tap } from './support.ts';

test('offline courtesy assignment syncs once, survives takeover and locks the previous device', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = email('relay'), team = `Sluggers ${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  const { page } = a;
  try {
    await allow(page, owner);
    await signIn(page, owner);
    await makeTeam(page, team);
    await startFor(page, team, { courtesy: true });
    const id = await activeId(page);
    await tap(page, /^1B/);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    const before = await storedGame(page);
    await a.context.setOffline(true);
    await tap(page, 'Courtesy runner…');
    await dialog(page).getByRole('button', { name: /^Cy #3/ }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(pill(page)).toHaveText('● Local Saved');
    const saved = await storedGame(page);
    expect(saved.view.membership).toEqual(before.view.membership);
    expect(saved.view.bases[1]?.runBy).toBe(saved.config.roster.find(p => p.name === 'Cy')!.id);
    await a.context.setOffline(false);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(page, id)).toBe(2);
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.locator('.base-1')).toContainText('courtesy runner Cy');
    await page.reload();
    await expect(page.getByRole('status', { name: 'Scoring authority' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Courtesy runner…' })).toHaveCount(0);
    expect(await cloudEvents(page, id)).toBe(2);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
