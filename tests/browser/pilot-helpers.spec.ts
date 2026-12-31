import { expect, test } from '@playwright/test';
import { account, claim, countAppends, endGame, handOff, libraryPlayIds, play, saved, snapshot, sync } from '../pilot/app.ts';
import { localCopy } from '../pilot/scenarios/discard.ts';
import { lastTypes, moveSecondBatterDown } from '../pilot/scenarios/lineup.ts';
import { expectDeviceOnly, keepOnThisDevice, sameNameGame, seasonTotals } from '../pilot/scenarios/season.ts';
import { SEASON_GAMES, seasonGame } from './fixtures.ts';
import { backupJson } from '../../src/domain/export.ts';
import { libraryExportJson } from '../../src/domain/library.ts';
import { switchAccountAndOpenSetup } from '../pilot/scenarios/setup.ts';
import { SIM_URL, activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, signIn, startFor, strikeout } from './cloud-support.ts';

test('pilot navigation waits for an account screen that is still loading without a header button', async ({ page }) => {
  await page.setContent('<main>Opening your scorebook…</main>');
  const opening = account(page);
  await page.locator('main').evaluate(main => { main.innerHTML = '<h2>Account &amp; sync</h2>'; });
  await opening;
});

test('pilot sync can cache a game before Open game and return through Account on reload', async ({ browser }) => {
  test.setTimeout(90_000);
  const owner = email('pilot'), team = `QA-Pilot-${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  try {
    await allow(a.page, owner);
    await signIn(a.page, owner);
    await makeTeam(a.page, team);
    await sync(a.page);
    await saved(a.page);
    await startFor(a.page, team);
    await strikeout(a.page);
    await saved(a.page);
    const id = await activeId(a.page);

    await signIn(b.page, owner);
    await sync(b.page);
    await expect.poll(() => localCopy(b.page, id)).not.toBeNull();
    const before = await localCopy(b.page, id);
    expect(await localCopy(b.page, 'missing')).toBeNull();
    await b.page.reload();
    await sync(b.page);
    expect(await localCopy(b.page, id)).toBe(before);
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

for (const active of [false, true]) {
  test(`pilot check 6 opens Setup after an account switch ${active ? 'with' : 'without'} a previous cloud game open`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await device(browser);
    const owner = email('initial'), other = email('other'), team = `QA-Switch-${nextSeq()}`;
    try {
      await allow(page, owner);
      await allow(page, other);
      await signIn(page, owner);
      await makeTeam(page, team);
      await sync(page);
      await saved(page);
      if (active) {
        await startFor(page, team);
        await strikeout(page);
        await saved(page);
      }
      const id = active ? await activeId(page) : null;
      await switchAccountAndOpenSetup(page, team, other, {
        before: async () => new Set<string>(),
        async code(address) {
          const response = await page.request.get(`${SIM_URL}/__sim/otp?email=${encodeURIComponent(address)}`);
          expect(response.ok()).toBe(true);
          return (await response.json()).code as string;
        },
      });
      await expect(page.getByLabel('Opponent', { exact: true })).toBeVisible();
      if (id) expect(await activeId(page)).toBe(id);
    } finally {
      await context.close();
    }
  });
}
test('pilot check 10 helpers hand off, claim, end the game and count appends for one game only', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = email('handoff'), team = `QA-Handoff-${nextSeq()}`, opponent = `Handoff Owls ${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  try {
    await allow(a.page, owner);
    await signIn(a.page, owner);
    await makeTeam(a.page, team);
    await sync(a.page);
    await saved(a.page);
    await startFor(a.page, team, { opponent });
    await strikeout(a.page);
    await saved(a.page);
    const id = await activeId(a.page);
    const played = (await snapshot(a.page))!.events.map(e => e.id);
    await handOff(a.page, opponent);
    await signIn(b.page, owner);
    await sync(b.page);
    await expect.poll(() => libraryPlayIds(b.page, id)).toEqual(played);
    expect(await libraryPlayIds(b.page, 'missing')).toBeNull();
    const appends = countAppends(b.page, id), others = countAppends(b.page, 'another-game');
    try {
      await claim(b.page, opponent, id);
      await play(b.page, 'BB');
      await expect.poll(() => appends.count()).toBeGreaterThan(0);
      expect(others.count()).toBe(0);
    } finally {
      appends.stop(); others.stop();
    }
    await endGame(b.page);
    await saved(b.page);
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});
test('pilot check 11 moves the due batter down and the cloud accepts the same plays (WP-8a, #45)', async ({ browser }) => {
  test.setTimeout(90_000);
  const owner = email('pilot-lineup'), team = `QA-Lineup-${nextSeq()}`;
  const { page, context } = await device(browser);
  try {
    await allow(page, owner);
    await signIn(page, owner);
    await makeTeam(page, team);
    await sync(page);
    await saved(page);
    await startFor(page, team);
    await play(page);
    const { second, third } = await moveSecondBatterDown(page);
    expect(second).not.toBe(third);
    await play(page);
    await saved(page);
    const local = (await snapshot(page))!.events;
    expect(lastTypes(local)).toEqual(['play', 'lineupMove', 'play']);
    const id = await activeId(page);
    await expect.poll(() => cloudEvents(page, id)).toBe(local.length);
  } finally {
    await context.close();
  }
});
test('pilot check 12: both devices show the team season from its cloud record; a same-name device game never counts (WP-4, #123)', async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = email('pilot-season'), team = `QA-Season-${nextSeq()}`, run = `${Date.now().toString(36)}-${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  try {
    await allow(a.page, owner);
    await signIn(a.page, owner);
    await makeTeam(a.page, team);
    await sync(a.page);
    await saved(a.page);
    // Two Final games join the team's cloud record (D-67 import from the team's Games).
    const finals = SEASON_GAMES.slice(0, 2).map((spec, i) => seasonGame({ ...spec, id: `pilot-season-${i}-${run}` }));
    await a.page.getByRole('navigation', { name: 'App views' }).getByRole('link', { name: 'HOME', exact: true }).click();
    await a.page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('button', { name: `Open ${team}` }).click();
    await a.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
    await a.page.getByLabel('Import games (JSON)').setInputFiles({ name: 'games.json', mimeType: 'application/json',
      buffer: Buffer.from(libraryExportJson(finals.map(g => ({ gameId: g.config.id, savedAt: '2026-11-20T12:00:00.000Z', json: backupJson(g) })), '2026-11-20T12:00:00.000Z')) });
    await expect(a.page.getByRole('status').filter({ hasText: /^Imported / })).toContainText(`2 added to ${team}`);
    for (const g of finals) await expect.poll(() => cloudEvents(a.page, g.config.id), { timeout: 30_000 }).toBe(g.events.length);
    await sync(a.page);
    await signIn(b.page, owner);
    await sync(b.page);
    await saved(b.page);
    const year = '2026';
    const first = await seasonTotals(a.page, team, year);
    expect(first.games).toBe(2);
    await expect.poll(async () => (await seasonTotals(b.page, team, year)).games, { timeout: 30_000 }).toBe(2);
    expect(await seasonTotals(b.page, team, year)).toEqual(first);
    // A finished game named like the team, kept on this device only: a season grouped by team name would count it.
    const dummy = sameNameGame(team, year, run);
    await keepOnThisDevice(b.page, dummy);
    await sync(b.page); await sync(a.page);
    expect(await seasonTotals(b.page, team, year)).toEqual(first);
    expect(await seasonTotals(a.page, team, year)).toEqual(first);
    await expectDeviceOnly(b.page, team, year, dummy);
    expect(await cloudEvents(b.page, dummy.config.id)).toBe(0);
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});
