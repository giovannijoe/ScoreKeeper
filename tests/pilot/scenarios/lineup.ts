import { expect, type Page } from '@playwright/test';
import { button, gameId, play, readPlays, saved, schedule, snapshot, startPlan, startScoring, type Scenario } from '../app.ts';
// Check 11 (WP-8a, #45, D-86): a late-arrival lineup move is a new play type that the deployed append_game_events accepts only with
// migration 20261230000100. The Scorer moves an unplayed batter down one place mid-game. The team record must then hold exactly the
// Scorer's plays, including the move, and the next batter must follow the new order.
const dialog = (page: Page) => page.getByRole('dialog');
const order = (page: Page) => dialog(page).getByRole('list', { name: 'Batting order', exact: true }).getByRole('listitem');
/** The player in batting slot `n` (1-based), from the row menu's accessible name "Actions for <name>, slot <n>". */
async function batter(page: Page, n: number) {
  const label = await order(page).nth(n - 1).getByLabel(/^Actions for .+, slot \d+$/u).getAttribute('aria-label');
  const name = label?.match(/^Actions for (.+), slot \d+$/u)?.[1];
  if (!name) throw new Error(`Batting slot ${n} has no player name.`);
  return name;
}
/** Move the batter in slot 2 (due after one out) down one place; returns the two names, which swap. Shared with the CI helper test. */
export async function moveSecondBatterDown(page: Page) {
  await button(page, 'Manage lineup / substitutes').click();
  await expect(dialog(page)).toBeVisible();
  const second = await batter(page, 2), third = await batter(page, 3);
  const before = (await snapshot(page))?.events.length ?? 0;
  await order(page).nth(1).getByLabel(/^Actions for /u).click();
  await button(order(page).nth(1), 'Move down one').click();
  await expect.poll(async () => (await snapshot(page))?.events.length).toBe(before + 1);
  expect(await batter(page, 2)).toBe(third);
  expect(await batter(page, 3)).toBe(second);
  await button(page, 'Cancel and close').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.upcoming li.now .who')).toContainText(third);
  return { second, third };
}
export const lastTypes = (plays: { action: unknown }[]) => plays.map(e => (e.action as { type?: string }).type).slice(-3);
export const lineupCases: Scenario[] = [
  {
    check: 11, title: 'A late-arrival lineup move uploads and the team record holds the same plays',
    async run(pilot) {
      const { b } = pilot;
      const opponent = pilot.opponent();
      await schedule(pilot, opponent);
      await startPlan(b.page, opponent);
      await startScoring(b.page);
      const id = await gameId(pilot);
      // The first batter is out, so slots 2 and 3 have not batted (the QA lineup has at least three players).
      await play(b.page);
      await moveSecondBatterDown(b.page);
      await play(b.page);
      await saved(b.page);
      const local = (await snapshot(b.page))!.events;
      expect(lastTypes(local)).toEqual(['play', 'lineupMove', 'play']);
      // The team record (read under the Captain's normal access) holds exactly these plays, in order.
      await expect.poll(async () => (await readPlays(pilot, id)).map(p => p.id), { timeout: 35_000 }).toEqual(local.map(e => e.id));
      const cloud = await readPlays(pilot, id);
      expect(lastTypes(cloud)).toEqual(['play', 'lineupMove', 'play']);
    },
  },
];
