// Shared Setup / Confirm Game screen helpers for the setup and confirm-game specs.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { tap } from './support.ts';
export const batters = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Batting order', exact: true }) }).locator('ol.roster-list > li');
export const bench = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'Bench', exact: true }) }).locator('ol.roster-list > li');
/** Names currently typed into a roster list, in on-screen order. */
export const names = (rows: ReturnType<typeof batters>) => rows.locator('input:not(.jersey)').evaluateAll(inputs => inputs.map(i => (i as HTMLInputElement).value));
export async function openSetup(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: '1 · Set up your game' })).toBeVisible();
  await page.getByLabel('Opponent').fill('Northside Owls');
  await page.getByLabel('Game date').fill('2026-11-18');
}
export async function toConfirm(page: Page): Promise<void> {
  await tap(page, 'Next · confirm league rules →');
  await expect(page.getByRole('heading', { name: '2 · Confirm game rules' })).toBeVisible();
}
/** Confirm screen → Start, with the one required per-game choice (ROE) made. */
export async function startGame(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await expect(page.getByText('● Saved on this device')).toBeVisible();
}
/** v0.6: Confirm Game opens on a compact summary; the detailed rule editor is behind Edit rules. */
export async function openRules(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit rules' }).click();
  await expect(page.getByRole('button', { name: 'Done editing rules' })).toBeVisible();
}
