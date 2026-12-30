import { expect } from '@playwright/test';
import {
  account, claim, countAppends, endGame, gameId, handOff, libraryPlayIds, play, readGames, readPlays, row, saved, schedule,
  snapshot, startPlan, startScoring, sync, type Scenario,
} from '../app.ts';
// #110: a Scorer who hands off scoring and closes the game must take the new scorer's accepted plays into its closed copy
// without uploading them again and without a false Conflict. Mirrors the `closed library` engine regression in
// tests/v09/sync-engine.test.ts. The explicit-download variant (Started → Open game) is #112.
export const handoff: Scenario = {
  check: 10, title: 'A handed-off scorer’s closed copy takes the new scorer’s plays without a Conflict',
  async run(pilot) {
    const { a, b } = pilot;
    const opponent = pilot.opponent('handoff');
    await schedule(pilot, opponent);
    await startPlan(b.page, opponent);
    await startScoring(b.page);
    const id = await gameId(pilot);
    // One out only: three strikeouts would end the half, and the claimed copy then waits on Confirm End Half.
    for (const outcome of ['K', 'BB', 'BB'] as const) await play(b.page, outcome);
    await saved(b.page);
    await handOff(b.page, opponent);
    // Close the copy: another game takes the active slot, so the handed-off game is only in the library.
    const other = pilot.opponent('handoff other');
    await schedule(pilot, other);
    await startPlan(b.page, other);
    await startScoring(b.page);
    await expect.poll(async () => (await snapshot(b.page))?.config.id).not.toBe(id);
    expect(await libraryPlayIds(b.page, id)).toHaveLength(3);
    // The Captain claims, adds plays and ends the game.
    await claim(a.page, opponent, id);
    await play(a.page, 'BB');
    await play(a.page, 'BB');
    await endGame(a.page);
    await saved(a.page);
    const accepted = (await readPlays(pilot, id)).map(p => p.id);
    expect(accepted.length).toBeGreaterThan(3);
    // The former scorer syncs twice, restarts and syncs again. None of it may send this game's plays.
    const appends = countAppends(b.page, id);
    try {
      await sync(b.page);
      await sync(b.page);
      await b.page.reload();
      await sync(b.page);
      await expect.poll(() => libraryPlayIds(b.page, id)).toEqual(accepted);
      expect(appends.count(), 'the former scorer re-sent plays the cloud already accepted').toBe(0);
    } finally {
      appends.stop();
    }
    await account(b.page);
    await expect(row(b.page.getByRole('region', { name: 'Conflicts', exact: true }), opponent)).toHaveCount(0);
    expect((await readPlays(pilot, id)).map(p => p.id)).toEqual(accepted);
    expect(await readGames(pilot, opponent)).toEqual([{ id, discarded_at: null }]);
  },
};
