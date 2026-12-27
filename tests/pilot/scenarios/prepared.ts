import { expect } from '@playwright/test';
import {
  CLOUD, account, button, confirm, gameId, gameRow, lineup, pill, planCard, play, readGames, readPlays, saved,
  schedule, setRole, signIn, signOut, snapshot, startPlan, startScoring, sync, teamSection, type Scenario,
} from '../app.ts';

export const prepared: Scenario[] = [
  {
    check: 1, title: 'Prepared start online',
    async run(pilot) {
      const { a, b, team } = pilot;
      const opponent = pilot.opponent();
      const { date, lookup } = await schedule(pilot, opponent);
      await startPlan(b.page, opponent);
      await expect(b.page.getByLabel('Opponent', { exact: true })).toHaveAttribute('readonly', '');
      await expect(b.page.getByLabel('Game date')).toHaveValue(date);
      await expect(b.page.getByLabel('Game date')).toHaveAttribute('readonly', '');
      const side = b.page.getByRole('group', { name: 'We are' }).getByRole('button');
      await expect(side).toHaveCount(2);
      for (const control of await side.all()) await expect(control).toBeDisabled();
      await startScoring(b.page);
      const id = await gameId(pilot);
      await play(b.page);
      await saved(b.page);
      await sync(a.page);
      await teamSection(a.page, team, 'Games');
      await expect(planCard(a.page, opponent, true)).toContainText('Started');
      await account(b.page);
      await expect(gameRow(b.page, opponent)).toHaveCount(1);
      expect(await readGames(pilot, opponent)).toEqual([{ id, discarded_at: null }]);
      expect((await lookup())[0].started_game_id).toBe(id);
    },
  },
  {
    check: 2, title: 'Captain cancels while Scorer is offline',
    async run(pilot) {
      const { a, b } = pilot;
      const opponent = pilot.opponent();
      const { lookup } = await schedule(pilot, opponent);
      await b.context.setOffline(true);
      await startPlan(b.page, opponent);
      await startScoring(b.page);
      const id = await gameId(pilot);
      await play(b.page);
      await play(b.page);
      const local = (await snapshot(b.page))!.events;
      const upcoming = planCard(a.page, opponent);
      await upcoming.locator('summary[aria-label^="Manage game against"]').click();
      await button(upcoming, 'Cancel game').click();
      await expect.poll(async () => (await lookup())[0]?.deleted_at).toBeTruthy();

      await b.context.setOffline(false);
      await account(b.page);
      const entry = gameRow(b.page, opponent);
      await expect(entry).toContainText('The scheduled game was cancelled');
      await expect(button(entry, 'Try the link again')).toBeVisible();
      // A cancelled plan drops out of Upcoming. The refused game is exposed
      // in Account & sync with its reason and retry action.
      await expect(pill(b.page)).not.toHaveText('Cloud Saved');
      expect((await snapshot(b.page))?.events).toEqual(local);
      expect(await readGames(pilot, opponent)).toEqual([]);
      await confirm(b.page, () => button(entry, 'Share as an unscheduled game').click(), [/share this as an unscheduled team game/iu]);
      await saved(b.page);
      expect(await readGames(pilot, opponent)).toEqual([{ id, discarded_at: null }]);
      expect((await lookup())[0].started_game_id).toBeNull();
      expect(await readPlays(pilot, id)).toEqual(local);
    },
  },
  {
    check: 3, title: 'A fresh sign-in must confirm scoring access',
    async run(pilot) {
      const { b, team, scorer, mailbox } = pilot;
      const opponent = pilot.opponent();
      await schedule(pilot, opponent);
      await signOut(b.page);
      // The Auth endpoints remain online. Pause data reads until the fresh sign-in
      // is offline so a fast CI network cannot verify the new session first.
      const rest = `${CLOUD}/rest/v1/**`;
      await b.context.route(rest, route => route.abort());
      try {
        await signIn(b.page, scorer, mailbox, async () => {
          await expect(b.page.locator('.signed-in')).toBeVisible();
          await b.context.setOffline(true);
        });
        await teamSection(b.page, team, 'Games');
        await expect(b.page.getByText('Connect to confirm scoring access for this team before starting a game.', { exact: true })).toBeVisible();
        await expect(button(planCard(b.page, opponent), 'Start scoring')).toHaveCount(0);
      } finally {
        await b.context.unroute(rest);
        await b.context.setOffline(false);
      }
      await sync(b.page);
      await teamSection(b.page, team, 'Games');
      await startPlan(b.page, opponent);
    },
  },
  {
    check: 4, title: 'Viewer downgrade retains plays and restoring Scorer links the same plan',
    async run(pilot) {
      const { b } = pilot;
      const opponent = pilot.opponent();
      const { lookup } = await schedule(pilot, opponent);
      await b.context.setOffline(true);
      await startPlan(b.page, opponent);
      await startScoring(b.page);
      const id = await gameId(pilot);
      await play(b.page);
      const local = (await snapshot(b.page))!.events;
      try {
        await setRole(pilot, 'viewer');
        await b.context.setOffline(false);
        await sync(b.page);
        const entry = gameRow(b.page, opponent);
        await expect(entry).toContainText('Your Viewer role can read and download this game');
        await expect(entry.getByRole('button', { name: /upload|share|try the link/iu })).toHaveCount(0);
        expect((await snapshot(b.page))?.events).toEqual(local);
        expect(await readGames(pilot, opponent)).toEqual([]);
      } finally {
        await setRole(pilot, 'scorer');
      }
      await sync(b.page);
      await saved(b.page);
      expect((await lookup())[0].started_game_id).toBe(id);
      expect(await readPlays(pilot, id)).toEqual(local);
    },
  },
];

export const toPlannedLineup = async (pilot: Parameters<Scenario['run']>[0], opponent: string) => {
  await startPlan(pilot.b.page, opponent);
  await lineup(pilot.b.page);
};
