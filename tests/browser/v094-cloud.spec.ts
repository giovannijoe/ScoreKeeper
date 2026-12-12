// v0.9.4 on the cloud build (simulated cloud): the duplicate-game warning (B-101, D-26) and the Captain role names (B-102).
import { expect, test } from '@playwright/test';
import { activeId, allow, device, email, makeTeam, nextSeq, signIn, startFor, strikeout, pill } from './cloud-support.ts';
import { tap } from './support.ts';

test.describe('Cloud v0.9.4: duplicate games', () => {
  test.describe.configure({ timeout: 180_000 });

  test('starting a second game against the same opponent on the same day warns; Cancel twice starts nothing, OK opens the game in progress', async ({ browser }) => {
    const owner = email('owner'), team = `Twins ${nextSeq()}`;
    const a = await device(browser);
    await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page);
    await expect(pill(a.page)).toHaveText('✓ Cloud Saved', { timeout: 20_000 });
    const first = await activeId(a.page);
    const toConfirm = async () => {
      await a.page.goto('./#/setup'); await expect(a.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      const value = await a.page.getByLabel('Playing for').locator('option', { hasText: team }).getAttribute('value');
      await a.page.getByLabel('Playing for').selectOption(value!);
      await a.page.getByLabel('Opponent').fill('northside owls'); await a.page.getByLabel('Game date').fill('2026-11-29');
      await tap(a.page, 'Next · lineup →'); await tap(a.page, 'Next · confirm league rules →');
      await a.page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    };
    await toConfirm();
    const seen: string[] = [];
    const dismiss = (d: { message(): string; dismiss(): Promise<void> }) => { seen.push(d.message()); void d.dismiss(); };
    a.page.on('dialog', dismiss);
    await tap(a.page, 'Start game →');
    await expect.poll(() => seen.length).toBe(2);
    a.page.off('dialog', dismiss);
    expect(seen[0]).toContain(`${team} already has a game in progress against Northside Owls on 2026-11-29`);
    expect(seen[1]).toContain('Start a second game against the same opponent on the same day?');
    await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toHaveCount(0);
    expect(await activeId(a.page)).toBe(first);
    a.page.once('dialog', d => void d.accept());
    await tap(a.page, 'Start game →');
    await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect(await activeId(a.page), 'OK opens the game already in progress; no second game').toBe(first);
    await a.context.close();
  });
});
