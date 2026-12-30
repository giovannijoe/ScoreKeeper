import { expect, type Page } from '@playwright/test';
import {
  account, button, confirm, home, schedule, signIn, signOut, snapshot, teamButton, teamSection, type Scenario, type ScenarioContext,
} from '../app.ts';
import { toPlannedLineup } from './prepared.ts';

const lineupInputs = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Batting order', exact: true }) })
    .locator('ol.roster-list > li input:not(.jersey)');
const lineupNames = (page: Page) => lineupInputs(page).evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value));

const blankSetup = async (page: Page) => {
  const opponent = page.getByLabel('Opponent', { exact: true });
  await expect(opponent).toHaveValue('');
  await expect(opponent).not.toHaveAttribute('readonly', '');
  await expect(button(page, 'Start as an unscheduled game')).toHaveCount(0);
};

// Check 9 ends with a Scorer game open. A standalone check 6 starts on
// a fresh device. Require the correct screen for the state before sign-out.
export async function switchAccountAndOpenSetup(page: Page, team: string, third: string, mailbox: ScenarioContext['mailbox']) {
  const hadGame = !!(await snapshot(page));
  await signOut(page);
  await signIn(page, third, mailbox);
  if (hadGame) {
    await page.locator('a.brand').click();
    const guard = page.getByRole('region', { name: 'Account scorebook', exact: true });
    await expect(guard.getByRole('heading', { name: 'Scorebook belongs to another account', exact: true })).toBeVisible();
    await expect(guard).not.toContainText(team);
    await expect(teamButton(page, team)).toHaveCount(0);
    await button(guard, 'Set up a new game').click();
  } else {
    await home(page);
    await expect(teamButton(page, team)).toHaveCount(0);
    await button(page, 'Start Quick Game').click();
  }
  await expect(page.getByRole('heading', { name: '1 · Game', exact: true })).toBeVisible();
}

async function restoreScorer(pilot: ScenarioContext) {
  const { a, b, scorer, mailbox, team } = pilot;
  await teamSection(a.page, team, 'Access');
  await a.page.getByLabel('Their email').fill(scorer);
  await a.page.getByLabel('Invite as').selectOption('scorer');
  await button(a.page, 'Create invitation').click();
  const invite = a.page.getByLabel('Code to send');
  await expect(invite).toBeVisible();
  await account(b.page);
  if (!(await b.page.locator('.signed-in').getByText(scorer, { exact: true }).isVisible())) {
    if (await button(b.page, 'Sign out').isVisible()) await signOut(b.page);
    await signIn(b.page, scorer, mailbox);
  }
  // #74: paste the code with a leading, an internal and a non-breaking space; the app removes them before the Server sees it.
  const code = await invite.inputValue();
  await b.page.getByLabel('Invitation code').fill(` ${code.slice(0, 4)} ${code.slice(4)}\u00a0`);
  await button(b.page, 'Join').click();
  await button(b.page, 'Join this team').click();
  // Since v1.2.6 (WP-5a, #116) a join opens the team once it is on this device, so read the membership back on Account.
  await expect(b.page.getByText(`You joined ${team} as Scorer.`, { exact: false }).first()).toBeVisible({ timeout: 35_000 });
  await account(b.page);
  const membership = b.page.getByRole('list', { name: 'Your teams', exact: true })
    .getByRole('listitem').filter({ has: b.page.getByText(team, { exact: true }) });
  await expect(membership).toHaveText(`${team} · Scorer`);
}

export const setup: Scenario[] = [
  {
    check: 5, title: 'Quick Game stays blank while a prepared lineup is retained',
    async run(pilot) {
      const { b, team } = pilot;
      const opponent = pilot.opponent();
      await schedule(pilot, opponent);
      await toPlannedLineup(pilot, opponent);
      const names = await lineupNames(b.page);
      expect(names.length).toBeGreaterThan(1);
      const last = b.page.locator('details.row-menu', { has: b.page.getByRole('button', { name: `Move ${names.at(-1)} to bench`, exact: true, includeHidden: true }) });
      await last.locator('summary').click();
      await button(last, `Move ${names.at(-1)} to bench`).click();
      await expect.poll(() => lineupNames(b.page)).toEqual(names.slice(0, -1));

      await home(b.page);
      await button(b.page, 'Start Quick Game').click();
      await blankSetup(b.page);
      await b.page.reload();
      await blankSetup(b.page);
      await teamSection(b.page, team, 'Games');
      await toPlannedLineup(pilot, opponent);
      await expect.poll(() => lineupNames(b.page)).toEqual(names.slice(0, -1));
    },
  },
  {
    check: 6, title: 'Removed membership and account switch hide the prepared setup',
    async run(pilot) {
      const { a, b, scorer, third, team, mailbox } = pilot;
      const opponent = pilot.opponent();
      const { date } = await schedule(pilot, opponent);
      await toPlannedLineup(pilot, opponent);
      await teamSection(a.page, team, 'Access');
      const member = a.page.locator('.team-access').getByRole('listitem').filter({ hasText: scorer });
      let removalConfirmed = false;
      let privacyFailed = false;
      try {
        await confirm(a.page, () => button(member, 'Remove').click(), [/remove .* from the team/iu]);
        removalConfirmed = true;
        await expect(a.page.getByText('Member removed.', { exact: true })).toBeVisible();
        await b.page.reload();
        await expect(b.page.getByText(/^The saved setup is no longer available/u)).toBeVisible({ timeout: 35_000 });
        await expect(button(b.page, 'Dismiss')).toBeVisible();
        await blankSetup(b.page);
        await expect(b.page.getByLabel('Game date')).not.toHaveValue(date);
        await expect(b.page.locator('main')).not.toContainText(opponent);

        await switchAccountAndOpenSetup(b.page, team, third, mailbox);
        await blankSetup(b.page);
        await expect(b.page.getByLabel('Game date')).not.toHaveValue(date);
        await expect(b.page.locator('main')).not.toContainText(opponent);
      } catch (error) {
        privacyFailed = true;
        throw error;
      } finally {
        if (removalConfirmed) {
          try {
            await restoreScorer(pilot);
          } catch (error) {
            if (!privacyFailed) throw error;
            // Keep the primary failure location when cleanup also fails.
            console.log('Check 6 also could not restore the Scorer to the QA team. Verify the membership before the next run.');
          }
        }
      }
    },
  },
];
