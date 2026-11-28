// v0.8.1: a league is based on an association (NSA, SPN or USSSA) and inherits its coed, over-limit and sacrifice-fly rules.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { storedGame, tap } from './support.ts';
import { openRules, openSetup, toConfirm } from './setup-helpers.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';

const profileSelect = (page: Page) => page.getByLabel('League profile');
const summary = (page: Page) => page.getByRole('region', { name: 'Effective rules' });
const savedProfiles = (page: Page): Promise<LeagueProfile[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('profiles', 'readonly').objectStore('profiles').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));

test.describe('League rules based on an association', () => {
  test('each built-in league shows what it is based on and the rules it inherits', async ({ page }) => {
    await openSetup(page); await toConfirm(page);
    await profileSelect(page).selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
    await expect(summary(page)).toContainText('Based onNSA');
    await expect(summary(page)).toContainText('Outfielder’s catch only');
    await profileSelect(page).selectOption({ label: 'SNL (Sunday Night Lights) · v1 · draft' });
    await expect(summary(page)).toContainText('Based onSPN');
    await expect(summary(page)).toContainText('Any fielder’s catch');
    await expect(summary(page)).toContainText('No fence (fence HR not applicable)');
    await profileSelect(page).selectOption({ label: 'Generic baseline (no association) · v1 · draft' });
    await expect(summary(page)).toContainText('Based onNo association');
  });

  test('choosing an association applies its rules; a new league saved from it keeps “based on” and its own limits', async ({ page }) => {
    await openSetup(page);
    await page.getByRole('checkbox', { name: /Coed game/ }).check();
    for (const row of await page.locator('.mf-btn', { hasText: 'M' }).all()) await row.click();
    await toConfirm(page);
    await profileSelect(page).selectOption({ label: 'Generic baseline (no association) · v1 · draft' });
    await openRules(page);
    const association = page.getByRole('group', { name: 'Association' });
    await association.getByRole('button', { name: 'SPN' }).click();
    await expect(page.getByRole('group', { name: 'Coed walk option' }).getByRole('button', { name: /She must bat/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Sacrifice fly catch' }).getByRole('button', { name: 'Any fielder’s catch' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Excess fence penalty' }).getByLabel('Over-limit fence ball')).toHaveValue('dead-ball-out');
    await association.getByRole('button', { name: 'NSA' }).click();
    await expect(page.getByRole('group', { name: 'Coed walk option' }).getByRole('button', { name: /She chooses/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Sacrifice fly catch' }).getByRole('button', { name: 'Outfielder’s catch only' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Coed walk option' }).getByRole('button')).toHaveCount(2); // USA Softball’s option is no longer offered
    await page.getByRole('group', { name: 'Fence mode' }).getByRole('button', { name: 'Fixed total C' }).click();
    await page.getByLabel('Total C per team').fill('3');
    await page.getByText('Save these rules as a profile version').click();
    await page.getByLabel('New profile name (clone)').fill('Whitby Tuesday');
    await tap(page, 'Save as new profile');
    await expect(page.getByRole('status').filter({ hasText: 'Saved Whitby Tuesday v1.' })).toBeVisible();
    const saved = (await savedProfiles(page)).find(p => p.name === 'Whitby Tuesday')!;
    expect(saved.basedOn).toBe('NSA');
    expect([saved.gameplay.fence.mode, saved.gameplay.fence.total, saved.gameplay.fence.penalty, saved.gameplay.sacFly]).toEqual(['fixed', 3, 'dead-ball-out', 'outfield']);
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →');
    const g = await storedGame(page);
    expect(g.config.league.gameplay.sacFly).toBe('outfield');
    expect(g.config.league.gameplay.coed.femaleOptionOuts).toEqual([0, 1, 2]);
  });
});
