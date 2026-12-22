// Workflow 8: dialog keyboard accessibility: Escape, focus trapping and focus restoration, for every dialog in the app.
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { fixture, play } from './fixtures.ts';
import { dialog, openGame } from './support.ts';
import { withBases } from '../v05/helpers.ts';

type Opener = { name: string; locator: (page: Page) => Locator; title: string; setup?: () => ReturnType<typeof fixture> };
const OPENERS: Opener[] = [
  { name: 'Manage lineup', title: 'Manage lineup', locator: p => p.getByRole('button', { name: 'Manage lineup / substitutes' }) },
  { name: 'Game controls', title: 'Game controls', locator: p => p.getByRole('button', { name: 'Game ⋯' }) },
  { name: 'End half early', title: 'End half early', locator: p => p.getByRole('button', { name: /End half early/ }) },
  { name: 'Call last inning', title: 'Call last inning', locator: p => p.getByRole('button', { name: 'Call last inning' }) },
  { name: 'Review play', title: 'Review play', locator: p => p.getByRole('button', { name: /^1B/ }), setup: () => withBases(fixture(), 0b010) },
  // v0.9.3 (SK-11): shown only when the league rules allow courtesy runners and someone is on base.
  { name: 'Courtesy runner', title: 'Courtesy runner', locator: p => p.getByRole('button', { name: 'Courtesy runner…' }), setup: () => play(fixture({ gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) }), '1B') },
];
const focusInside = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
const activeLabel = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement | null; return e ? (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40) : ''; });

for (const o of OPENERS) {
  test.describe(`Dialog · ${o.name}`, () => {
    test.beforeEach(async ({ page }) => { await openGame(page, o.setup?.() ?? fixture()); });

    test('opens as a modal dialog with an accessible name and moves focus inside', async ({ page }) => {
      await o.locator(page).focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
      await expect(dialog(page)).toHaveAttribute('aria-label', o.title);
      expect(await focusInside(page)).toBe(true);
      expect(await page.evaluate(() => document.body.style.overflow), 'page scroll is locked behind the dialog').toBe('hidden');
    });

    test('Tab and Shift+Tab never leave the dialog (focus is trapped and wraps)', async ({ page }) => {
      await o.locator(page).click();
      await expect(dialog(page)).toBeVisible();
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); expect(await focusInside(page), `after Tab ${i + 1}`).toBe(true); seen.add(await activeLabel(page)); }
      expect(seen.size, 'Tab visits more than one control').toBeGreaterThan(1);
      for (let i = 0; i < 40; i++) { await page.keyboard.press('Shift+Tab'); expect(await focusInside(page), `after Shift+Tab ${i + 1}`).toBe(true); }
    });

    test('the page behind the dialog is inert (cannot be tabbed to or clicked)', async ({ page }) => {
      await o.locator(page).click();
      await expect(dialog(page)).toBeVisible();
      expect(await page.evaluate(() => (document.getElementById('root') as HTMLElement).inert)).toBe(true);
    });

    test('Escape closes it and focus returns to the control that opened it', async ({ page }) => {
      await o.locator(page).focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await expect(o.locator(page)).toBeFocused();
      expect(await page.evaluate(() => document.body.style.overflow), 'scroll lock is released').toBe('');
      expect(await page.evaluate(() => Array.from(document.body.children).some(e => (e as HTMLElement).inert))).toBe(false);
    });

    test('the Cancel control closes it by keyboard and restores focus the same way', async ({ page }) => {
      await o.locator(page).focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByRole('button', { name: /^(Cancel and close|Cancel)$/ }).first().focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toHaveCount(0);
      await expect(o.locator(page)).toBeFocused();
    });
  });
}

test.describe('Review play · nested detail panels', () => {
  test('Escape closes the open detail panel first, then the review; focus returns to the control that opened each', async ({ page }) => {
    await openGame(page, withBases(fixture(), 0b010));
    const single = page.getByRole('button', { name: /^1B/ });
    await single.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('heading', { name: 'Review: Single' })).toBeVisible();
    const change = dialog(page).getByRole('button', { name: 'Change' });
    await change.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('heading', { name: 'Change scorer decision' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page).getByRole('heading', { name: 'Change scorer decision' })).toHaveCount(0);
    await expect(dialog(page).getByRole('heading', { name: 'Review: Single' }), 'the review itself is still open').toBeVisible();
    await expect(change, 'focus returns to Change').toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(single).toBeFocused();
  });

  test('Details for a runner opens a panel whose Done button returns focus to that runner\'s Details button', async ({ page }) => {
    await openGame(page, withBases(fixture(), 0b010));
    await page.getByRole('button', { name: /^1B/ }).click();
    await dialog(page).getByRole('button', { name: /^Edit runners/ }).click();
    const details = dialog(page).getByRole('button', { name: /^Details and Why unavailable\? for Mike/ });
    await details.click();
    await expect(dialog(page).getByRole('button', { name: 'Done' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Done' }).focus();
    await page.keyboard.press('Enter');
    await expect(details).toBeFocused();
  });

  test('Tab stays inside the review while a detail panel is open', async ({ page }) => {
    await openGame(page, withBases(fixture(), 0b010));
    await page.getByRole('button', { name: /^1B/ }).click();
    await dialog(page).getByRole('button', { name: 'Change' }).click();
    for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); expect(await focusInside(page)).toBe(true); }
  });
});

test.describe('Dialogs close without side effects', () => {
  test('Escape in Game controls after typing changes nothing in the saved game', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await page.getByRole('button', { name: 'Game ⋯' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End game', exact: true }).click();
    await dialog(page).getByLabel(/Reason \/ umpire decision/).fill('typed, not submitted');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Game ⋯' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End game', exact: true }).click();
    await expect(dialog(page).getByLabel(/Reason \/ umpire decision/), 'unsent text is discarded with the dialog').toHaveValue('');
    await expect(page.getByText('Final', { exact: true })).toHaveCount(0);
  });

  test('a dialog opened from the opponent half restores focus to the opponent-half control', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await page.getByRole('button', { name: /End half early/ }).click();
    await dialog(page).getByLabel('Why is this half ending early?').fill('agreed');
    await dialog(page).getByRole('button', { name: 'Confirm end' }).click();
    await expect(dialog(page)).toHaveCount(0);
    const lineup = page.getByRole('button', { name: 'Lineup' });
    await lineup.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lineup).toBeFocused();
  });
});
