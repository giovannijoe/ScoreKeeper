// v1.3.x #133 (D-97): screen text says "scheduled game", never "plan". Committed directly to feature/v1.3.x with its fix.
// Red-first: fails on feature/v1.3.x at 36e238e at "Edit the scheduled game".
import { expect, test } from '@playwright/test';
import { device, email, nextSeq } from './cloud-support.ts';
import { tap } from './support.ts';
import { openTeamFromHome, schedulePlan, syncedCloudTeam } from './v13x-support.ts';

test.describe('v1.3.x wording', () => {
  test.describe.configure({ timeout: 300_000 });

  test('W1: the Setup of a scheduled game never says "plan" (Requirement 33, D-97)', async ({ browser }) => {
    const ownerEmail = email('w1-owner'), team = `W1 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await schedulePlan(a.page, team, 'Wording Owls', '2099-05-01');
      await openTeamFromHome(a.page, team);
      await tap(a.page, 'Start Scoring');
      await expect(a.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      // Red today: Setup offers "Edit the plan".
      await expect(a.page.getByRole('button', { name: 'Edit the scheduled game', exact: true })).toBeVisible();
      await expect(a.page.getByText(/\bplans?\b/i)).toHaveCount(0);
      await expect(a.page.getByRole('button', { name: /\bplans?\b/i })).toHaveCount(0);
    } finally { await a.context.close(); }
  });
});
