// v0.9.5 (B-110): a built-in template becomes an all-proposed team copy; the Captain confirms a new version.
import { expect, test } from '@playwright/test';
import { allow, device, email, makeTeam, signIn } from './cloud-support.ts';
import { tap } from './support.ts';

test.describe('Captain rule confirmation', () => {
  test.describe.configure({ timeout: 180_000 });
  test('a team copy starts proposed and Confirm all creates the next version', async ({ browser }) => {
    const owner = email('owner'), team = 'Rule Team';
    const d = await device(browser);
    await allow(d.page, owner);
    await signIn(d.page, owner);
    await makeTeam(d.page, team);
    await tap(d.page, 'Rule profiles');
    await tap(d.page, 'Create team copy');
    await expect(d.page.getByText(/Created a proposed team copy for/)).toBeVisible();

    // The shared copy is a team profile; only the Captain sees its confirmation controls.
    await tap(d.page, '← Back');
    await tap(d.page, 'Rule profiles');
    const review = d.page.getByRole('list', { name: 'Team rule confirmation' });
    await expect(review).toBeVisible({ timeout: 20_000 });
    await expect(review).toContainText('proposed');
    await review.getByRole('button', { name: 'Review rules' }).click();
    await expect(review.getByRole('checkbox')).toHaveCount(15);
    const first = review.getByRole('checkbox').first();
    const selected = review.getByRole('button', { name: 'Confirm selected' });
    await expect(selected).toBeDisabled();
    await first.press('Space');
    await expect(first).toBeChecked();
    await expect(selected).toBeEnabled();
    await first.click();
    await expect(first).not.toBeChecked();
    await expect(selected).toBeDisabled();
    await review.getByRole('button', { name: 'Confirm all' }).click();
    await expect(d.page.getByText(/Confirmed .* v2/)).toBeVisible({ timeout: 20_000 });
    await expect(review).toContainText('confirmed');

    await d.context.close();
  });
});