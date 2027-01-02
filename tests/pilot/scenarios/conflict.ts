import { expect, type Download } from '@playwright/test';
import {
  account, button, confirm, gameId, gameRow, pill, play, playing, readGames, readPlays, row, saved, schedule,
  snapshot, setRole, startPlan, startScoring, sync, type Play, type Scenario, type ScenarioContext,
} from '../app.ts';

async function downloadedPlays(download: Download): Promise<Play[]> {
  const stream = await download.createReadStream();
  const body = JSON.parse(Buffer.concat(await stream.toArray()).toString('utf8'));
  expect(Array.isArray(body.events)).toBe(true);
  return body.events;
}

// The app asks again before replacing a different game in the active slot.
const openGamePrompt = /^Open .+ on this device\? The game open now stays in Stats → Games\.$/iu;

async function createConflict(pilot: ScenarioContext, opponent: string) {
  const { a, b } = pilot;
  await schedule(pilot, opponent);
  await startPlan(b.page, opponent);
  await startScoring(b.page);
  const id = await gameId(pilot);
  await play(b.page);
  await saved(b.page);
  await b.context.setOffline(true);
  await play(b.page);
  await play(b.page);
  const local = (await snapshot(b.page))!.events;
  await sync(a.page);
  const takeoverPrompts = [/^The scoring device's last play reached the team at .+\. Plays it recorded after that will not be added\. They stay on that device, where they can be downloaded\. Take over scoring on this device\?$/iu];
  const captainGame = await snapshot(a.page);
  if (captainGame && captainGame.config.id !== id) takeoverPrompts.push(openGamePrompt);
  await confirm(a.page, () => button(gameRow(a.page, opponent), 'Take over scoring').click(), takeoverPrompts);
  await expect(playing(a.page)).toBeVisible();
  await play(a.page, 'BB');
  await play(a.page, 'BB');
  await saved(a.page);
  await b.context.setOffline(false);
  await expect(pill(b.page)).toHaveText('▲ Conflict', { timeout: 35_000 });
  await account(b.page);
  const entry = row(b.page.getByRole('region', { name: 'Conflicts', exact: true }), opponent);
  await expect(entry).toBeVisible();
  return { id, local, entry };
}

export const conflict: Scenario = {
  check: 7, title: 'Keep my game and Download my version preserve the offline plays',
  async run(pilot) {
    const { a, b } = pilot;
    const opponent = pilot.opponent('keep');
    const { id, local, entry } = await createConflict(pilot, opponent);

    // Advance the Captain's cloud head after the Scorer has already seen the conflict.
    await play(a.page, 'BB');
    await saved(a.page);
    const original = await readPlays(pilot, id);
    const downloads: Download[] = [];
    const collect = (file: Download) => downloads.push(file);
    b.page.on('download', collect);
    try {
      // D-111: Keep my game is a Captain/Co-Captain action. Make b a Co-Captain only for this step.
      await setRole(pilot, 'co_captain');
      try {
        await sync(b.page);
        await confirm(b.page, () => button(entry, 'Keep my game').click(), [
          /^Keep this device’s game as a new cloud game\?/iu,
          openGamePrompt,
        ]);
        await expect.poll(() => downloads.length).toBe(2);
        await expect.poll(async () => (await snapshot(b.page))?.config.id).not.toBe(id);
        const replacement = await gameId(pilot);
        expect(replacement).not.toBe(id);
        await saved(b.page);
        expect(await readPlays(pilot, replacement)).toEqual(local);
        const mine = downloads.find(file => file.suggestedFilename().endsWith('-my-version.json'));
        if (!mine) throw new Error('Keep my game did not download the Scorer’s version.');
        expect(await downloadedPlays(mine)).toEqual(local);
        const afterKeep = await readGames(pilot, opponent);
        expect(afterKeep).toEqual(expect.arrayContaining([{ id: replacement, discarded_at: null }]));
        const originalAfter = afterKeep.find(game => game.id === id);
        expect(originalAfter).toBeDefined();
        expect(originalAfter!.discarded_at).not.toBeNull();
        expect(await readPlays(pilot, id)).toEqual(original);
      } finally {
        // Later checks expect b to be the Scorer again.
        await setRole(pilot, 'scorer');
      }
    } finally {
      b.page.off('download', collect);
    }

    const again = await createConflict(pilot, pilot.opponent('download'));
    const [file] = await Promise.all([
      b.page.waitForEvent('download', { timeout: 25_000 }),
      button(again.entry, 'Download my version').click(),
    ]);
    expect(await downloadedPlays(file)).toEqual(again.local);
    await expect(again.entry).toBeVisible();
  },
};
