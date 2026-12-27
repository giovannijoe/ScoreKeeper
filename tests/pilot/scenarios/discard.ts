import { expect, type Page } from '@playwright/test';
import {
  CLOUD, button, confirm, gameId, planCard, play, playing, readGames, saved, schedule, snapshot,
  startPlan, startScoring, sync, teamSection, type Scenario,
} from '../app.ts';

async function discard(page: Page, opponent: string, teamWide: boolean) {
  await button(page, 'Game ⋯').click();
  const action = () => button(page, 'Discard this game').click();
  const teamPrompt = /^Discard .* for the whole team\?/iu;
  await confirm(page, action, teamWide ? [teamPrompt] : [
    { text: teamPrompt, accept: false },
    /^Remove .* from this device only\?/iu,
  ]);
  const notice = page.getByRole('status').filter({ hasText: /^Discarded this game \(/u }).filter({ hasText: opponent });
  await expect(notice).toBeVisible();
  if (teamWide) await expect(notice).toContainText('for the team.');
  else await expect(notice).not.toContainText('for the team.');
}

export async function localCopy(page: Page, id: string): Promise<string | null> {
  return page.evaluate(gameId => new Promise<string | null>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('snapshots').objectStore('snapshots').get(`game:${gameId}`);
      request.onerror = () => { db.close(); reject(request.error); };
      request.onsuccess = () => { db.close(); resolve(request.result === undefined ? null : JSON.stringify(request.result)); };
    };
  }), id);
}

export const discardCases: Scenario[] = [
  {
    check: 8, title: 'An already displayed Started card cannot open a team-discarded game',
    async run(pilot) {
      const { a, b, team } = pilot;
      const opponent = pilot.opponent();
      await schedule(pilot, opponent);
      await teamSection(a.page, team, 'Games');
      await startPlan(a.page, opponent);
      await startScoring(a.page);
      await play(a.page);
      await saved(a.page);
      const id = (await snapshot(a.page))!.config.id;
      pilot.track(id);
      await sync(b.page);
      await teamSection(b.page, team, 'Games');
      const open = button(planCard(b.page, opponent, true), 'Open game');
      await expect(open).toBeVisible();

      // Block only background list refreshes. The single-game disposition read
      // must still reach the live server after the Captain's discard.
      const isList = (url: URL) => url.origin === CLOUD && url.pathname === '/rest/v1/games' && url.searchParams.has('order');
      const abort = (route: import('@playwright/test').Route) => route.abort();
      // The sync that populated Started also imports teammates' games.
      // Compare the whole record, including its save time, across the open.
      const before = await localCopy(b.page, id);
      const activeBefore = (await snapshot(b.page))?.config.id;
      expect(activeBefore).not.toBe(id);
      let downloads = 0;
      let gamePayloads = 0;
      const onDownload = () => { downloads++; };
      const onRequest = (request: import('@playwright/test').Request) => {
        const url = new URL(request.url());
        const params = url.searchParams;
        if (url.origin === CLOUD && (
          (url.pathname === '/rest/v1/games' && params.get('select') === 'config' && params.get('id') === `eq.${id}`) ||
          (url.pathname === '/rest/v1/game_events' && params.get('game_id') === `eq.${id}`)
        )) gamePayloads++;
      };
      await b.context.route(isList, abort);
      b.page.on('download', onDownload);
      b.page.on('request', onRequest);
      try {
        await discard(a.page, opponent, true);
        await expect.poll(async () => (await readGames(pilot, opponent))[0]?.discarded_at).toBeTruthy();
        const [disposition] = await Promise.all([
          b.page.waitForResponse(response => {
            const url = new URL(response.url());
            return response.request().method() === 'GET' && url.origin === CLOUD && url.pathname === '/rest/v1/games'
              && url.searchParams.get('id') === `eq.${id}` && !!url.searchParams.get('select')?.split(',').includes('discarded_at');
          }),
          open.click(),
        ]);
        expect(disposition.ok()).toBe(true);
        await expect(b.page.getByRole('alert')).toContainText('This game was discarded for the team, so it was not opened.');
        expect(downloads).toBe(0);
        expect(gamePayloads).toBe(0);
        expect(await localCopy(b.page, id)).toBe(before);
        expect((await snapshot(b.page))?.config.id).toBe(activeBefore);
      } finally {
        b.page.off('download', onDownload);
        b.page.off('request', onRequest);
        await b.context.unroute(isList, abort);
      }
    },
  },
  {
    check: 9, title: 'Device-only removal survives sync and reload until explicit re-download',
    async run(pilot) {
      const { b, team } = pilot;
      const opponent = pilot.opponent();
      await schedule(pilot, opponent);
      await startPlan(b.page, opponent);
      await startScoring(b.page);
      const id = await gameId(pilot);
      await play(b.page);
      await saved(b.page);
      expect(await localCopy(b.page, id)).not.toBeNull();
      await discard(b.page, opponent, false);
      await sync(b.page);
      await b.page.reload();
      await sync(b.page);
      expect(await localCopy(b.page, id)).toBeNull();
      expect((await snapshot(b.page))?.config.id).not.toBe(id);
      expect(await readGames(pilot, opponent)).toEqual([{ id, discarded_at: null }]);

      await teamSection(b.page, team, 'Games');
      await confirm(b.page, () => button(planCard(b.page, opponent, true), 'Open game').click(), [
        /you removed this game from this device\. Download it again and open it\?/iu,
      ]);
      await expect(playing(b.page)).toBeVisible();
      await expect.poll(async () => (await snapshot(b.page))?.config.id).toBe(id);
      expect(await localCopy(b.page, id)).not.toBeNull();
    },
  },
];
