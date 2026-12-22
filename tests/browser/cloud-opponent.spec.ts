import { expect, test } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { halfStat, score, storedEventCount, tap } from './support.ts';

test('offline opponent scoring, undo and Quick Score sync once and a takeover locks the original device', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = email('visitors'), team = `Sluggers ${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  const { page } = a;
  try {
    await allow(page, owner);
    await signIn(page, owner);
    await makeTeam(page, team);
    await startFor(page, team);
    const id = await activeId(page);
    for (let i = 0; i < 3; i++) await strikeout(page);
    await tap(page, /Confirm End Half/);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    await a.context.setOffline(true);
    await tap(page, '+ Run');
    await tap(page, '+ Out');
    await tap(page, 'Undo last');
    expect(await halfStat(page, 0)).toBe('0/3');
    await tap(page, 'Undo last');
    await tap(page, 'Quick Score instead');
    await page.getByLabel('Final runs').fill('2');
    await tap(page, '0 (confirmed none)');
    await tap(page, 'Record final half');
    await expect(pill(page)).toHaveText('● Local Saved');
    expect(await score(page)).toEqual({ us: '0', them: '2' });
    expect(await storedEventCount(page)).toBe(10);
    await a.context.setOffline(false);
    await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(page, id)).toBe(10);
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('heading', { name: /Half complete/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('status', { name: 'Scoring authority' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /Confirm End Half/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: '↶ Undo latest action unit' })).toBeDisabled();
    expect(await cloudEvents(page, id)).toBe(10);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
