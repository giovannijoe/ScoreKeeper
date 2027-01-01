// v1.3.2 WP-4 red-first tests (#68, #69, #121, #122; D-79, D-87, D-100): a cloud team's season comes from its cloud record by team ID.
// Requirements 1 to 4 in .kiro/specs/v1.3.x-team-game-navigation/requirements.md. Each test names the criteria it covers.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, appLink, CLOUD_URL, cloudEvents, device, email, nextSeq, openAccount, phone, signIn } from './cloud-support.ts';
import { SEASON_GAMES, seasonGame } from './fixtures.ts';
import { openWithLibrary, freezeClock, offlineReady, openGameStats } from './support.ts';
import { openTeamFromHome, statsView, syncNow, teamWithGames } from './v13x-support.ts';
import { keepOnThisDevice, openDeviceGames, sameNameGame, seasonTotals } from '../pilot/scenarios/season.ts';
import { saved } from '../pilot/app.ts';
import type { GameState } from '../../src/domain/types.ts';

const SENTENCE = 'Season statistics are for cloud teams. Sign in and add this team to the cloud to see them.';
const DEVICE_SENTENCE = 'Season statistics are for cloud teams. This team is saved on this device only.';
const YEAR = '2026';
/** Finished games with IDs unique to this run (the cloud simulator is shared by every spec). */
const finals = (run: string, n = 2): GameState[] => SEASON_GAMES.slice(0, n).map((spec, i) => seasonGame({ ...spec, id: `wp4-${i}-${run}` }));
const dashboardKpi = (page: Page, label: string) => page.locator('.info-list > div', { has: page.locator('dt', { hasText: label }) }).locator('dd');
const run = () => `${Date.now().toString(36)}-${nextSeq()}`;

test.describe('WP-4 team season from the cloud record', () => {
  test('two devices show equal totals while one holds a same-name device game (Requirements 1.1 to 1.3, 4.2)', async ({ browser }) => {
    test.setTimeout(180_000);
    const owner = email('wp4-two'), team = `WP4 Two ${nextSeq()}`, id = run();
    const a = await device(browser), b = await device(browser);
    try {
      await teamWithGames(a.page, owner, team, finals(id));
      await signIn(b.page, owner);
      await syncNow(b.page);
      await saved(b.page);
      const first = await seasonTotals(a.page, team, YEAR);
      expect([first.games, first.record]).toEqual([2, '2–0']);
      await expect.poll(async () => (await seasonTotals(b.page, team, YEAR)).games, { timeout: 30_000 }).toBe(2);
      await keepOnThisDevice(b.page, sameNameGame(team, YEAR, id));
      await syncNow(b.page); await syncNow(a.page);
      expect(await seasonTotals(b.page, team, YEAR)).toEqual(first);
      expect(await seasonTotals(a.page, team, YEAR)).toEqual(first);
      // The team dashboard's record is the same season on both devices.
      for (const p of [a.page, b.page]) {
        await openTeamFromHome(p, team);
        await expect(dashboardKpi(p, 'Record (W–L–T)')).toHaveText('2–0–0');
      }
      // A downloaded copy of a teammate's game keeps its team copy state: it never reads "On this device only" (#46).
      await openTeamSeason(b.page, team);
      await statsView(b.page, 'Games').click();
      await expect(b.page.locator('.game-list .game-row')).toHaveCount(2);
      for (const row of await b.page.locator('.game-list .game-row').all()) await expect(row).not.toContainText('On this device only');
    } finally {
      await Promise.all([a.context.close(), b.context.close()]);
    }
  });
});
async function openTeamSeason(page: Page, team: string) {
  await appLink(page, 'STATS').click();
  const picker = page.getByLabel('Team and season');
  if (await picker.isVisible()) {
    const option = picker.locator('option').filter({ hasText: new RegExp(`^${team} · ${YEAR} \\(\\d+ games?\\)$`, 'u') });
    await picker.selectOption((await option.getAttribute('value'))!);
  }
}
test.describe('WP-4 no season signed out or for a device-only team', () => {
  test('a guest keeps every game and its Box Score, with no season statistics and the sentence (Requirement 2.1, #121)', async ({ page }) => {
    const games = SEASON_GAMES.map(seasonGame);
    await freezeClock(page); await openWithLibrary(page, games.slice(1), games[0]);
    await openGameStats(page);
    await expect(statsView(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.game-list .game-row')).toHaveCount(3);
    await expect(page.getByText(SENTENCE)).toBeVisible();
    await statsView(page, 'Season').click();
    await expect(page.getByRole('region', { name: 'Season' })).toContainText(SENTENCE);
    for (const name of ['Season summary', 'Season leaders', 'Season batting totals']) await expect(page.getByRole('region', { name })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Season stats CSV' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Statistics category' })).toHaveCount(0);
    // Each game keeps its own Box Score (Requirement 2.3).
    await statsView(page, 'Games').click();
    await page.locator('.game-list .game-row').filter({ hasText: 'Harbour Hawks' }).click();
    await expect(page.getByRole('region', { name: 'Game page' }).getByRole('heading', { name: 'Box Score' })).toBeVisible();
    // More → Export offers no season file signed out.
    await page.goto('./#/game/more');
    await expect(page.getByRole('region', { name: 'Export' }).getByRole('button', { name: 'Season stats CSV' })).toHaveCount(0);
  });
  test('a Device_Team shows no season totals on its dashboard or in Stats, with the sentence (Requirement 2.2)', async ({ browser }) => {
    test.setTimeout(120_000);
    const owner = email('wp4-device'), team = `WP4 Device ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await allow(page, owner);
      await signIn(page, owner);
      // Teams imported signed in are device-only (Teams: "Import adds device-only teams").
      // D-94 (5): signed in, the team files are on Account; the imported team is then listed in TEAMS.
      await openAccount(page);
      const now = '2026-11-20T12:00:00.000Z';
      await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        format: 'diamond-ledger-teams', schema: 1, exportedAt: now,
        teams: [{ teamId: `device-${nextSeq()}-${Date.now().toString(36)}`, name: team, players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], createdAt: now, updatedAt: now }],
      })) });
      await appLink(page, 'TEAMS').click();
      await expect(page.getByRole('list', { name: 'On this device only' }).getByRole('listitem').filter({ hasText: team })).toBeVisible();
      // D-94 (1): signed in, the row opens the team screen by name.
      await page.getByRole('list', { name: 'On this device only' }).getByRole('listitem').filter({ hasText: team }).getByRole('button', { name: `Open ${team}` }).click();
      await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await expect(page.getByText(DEVICE_SENTENCE)).toBeVisible();
      await expect(dashboardKpi(page, 'Record (W–L–T)')).toHaveCount(0);
      await expect(page.locator('.section-heading .badge').first()).toHaveText('On this device only');
      // Its game in Stats: listed under the team's name, labelled, with the sentence instead of a season.
      await keepOnThisDevice(page, sameNameGame(team, YEAR, run()));
      await statsView(page, 'Season').click();
      await expect(page.getByRole('region', { name: 'Season' })).toContainText(DEVICE_SENTENCE);
      await expect(page.getByRole('region', { name: 'Season summary' })).toHaveCount(0);
      await statsView(page, 'Games').click();
      await expect(page.locator('.game-list .game-row')).toContainText(['On this device only']);
    } finally {
      await context.close();
    }
  });
});
test.describe('WP-4 offline season, labels and Add to team', () => {
  test('offline, the season is the last sync’s, labelled "As of <time>, last sync"; back online the label clears (Requirement 3, #122)', async ({ browser }) => {
    test.setTimeout(150_000);
    const owner = email('wp4-offline'), team = `WP4 Offline ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await teamWithGames(page, owner, team, finals(run()));
      const online = await seasonTotals(page, team, YEAR);
      await expect(page.getByText(/last sync$/u)).toHaveCount(0);
      await context.setOffline(true);
      await syncNow(page);
      await expect(page.locator('.status-strip .status-pill').first()).not.toHaveText('Cloud Saved', { timeout: 30_000 });
      expect(await seasonTotals(page, team, YEAR)).toEqual(online);
      await expect(page.locator('.season-coverage')).toHaveText(/^As of (\d{1,2}:\d{2} [AP]M|[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M), last sync$/u);
      await openTeamFromHome(page, team);
      await expect(page.locator('.season-coverage')).toHaveText(/^As of .+, last sync$/u);
      await context.setOffline(false);
      await syncNow(page);
      await saved(page);
      expect(await seasonTotals(page, team, YEAR)).toEqual(online);
      await expect(page.locator('.season-coverage')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
  test('device-only teams and games read "On this device only" in TEAMS, Playing for, Home and Stats (Requirement 4.1, D-100)', async ({ browser }) => {
    test.setTimeout(150_000);
    const owner = email('wp4-labels'), team = `WP4 Labels ${nextSeq()}`, deviceTeam = `WP4 Garage ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await teamWithGames(page, owner, team, finals(run(), 1));
      // D-94 (5): signed in, the team files are on Account; the imported team is then listed in TEAMS.
      await openAccount(page);
      const now = '2026-11-20T12:00:00.000Z';
      await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        format: 'diamond-ledger-teams', schema: 1, exportedAt: now,
        teams: [{ teamId: `device-${nextSeq()}-${Date.now().toString(36)}`, name: deviceTeam, players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], createdAt: now, updatedAt: now }],
      })) });
      await appLink(page, 'TEAMS').click();
      await expect(page.getByRole('list', { name: 'On this device only' }).getByRole('listitem').filter({ hasText: deviceTeam })).toBeVisible();
      await expect(page.getByRole('list', { name: 'On this device only' }).getByRole('listitem').filter({ hasText: team })).toHaveCount(0);
      await page.goto('./#/home');
      const myTeams = page.getByRole('list', { name: 'My Teams', exact: true });
      await expect(myTeams.getByRole('listitem').filter({ hasText: deviceTeam })).toContainText('On this device only');
      await expect(myTeams.getByRole('listitem').filter({ hasText: team })).not.toContainText('On this device only');
      await page.getByRole('button', { name: 'Start Quick Game' }).click();
      const playingFor = page.getByLabel('Playing for');
      await expect(playingFor.locator('option').filter({ hasText: deviceTeam })).toHaveText(/ · On this device only$/u);
      await expect(playingFor.locator('option').filter({ hasText: team })).not.toHaveText(/On this device only/u);
      // A same-name device game in Stats.
      const dummy = sameNameGame(team, YEAR, run());
      await keepOnThisDevice(page, dummy);
      await openDeviceGames(page, team, YEAR);
      await expect(page.locator('.game-list .game-row').filter({ hasText: dummy.config.opponent })).toContainText('On this device only');
      await expect(page.getByLabel('Team and season').locator('option')).toContainText([`${team} · ${YEAR} (1 game)`, `${team} · ${YEAR} (1 game) · On this device only`]);
    } finally {
      await context.close();
    }
  });
  test('"Add this game to <team>" asks first, names who will see it, and the game counts once Final and accepted (Requirements 4.3, 4.4)', async ({ browser }) => {
    test.setTimeout(150_000);
    const owner = email('wp4-add'), team = `WP4 Add ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await teamWithGames(page, owner, team, finals(run(), 1));
      expect((await seasonTotals(page, team, YEAR)).games).toBe(1);
      const dummy = sameNameGame(team, YEAR, run());
      await keepOnThisDevice(page, dummy);
      await openDeviceGames(page, team, YEAR);
      await page.locator('.game-list .game-row').filter({ hasText: dummy.config.opponent }).click();
      const add = page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: `Add this game to ${team}` });
      let message = '';
      page.once('dialog', d => { message = d.message(); void d.dismiss(); });
      await add.click();
      await expect.poll(() => message).toContain(`Every member of ${team} will see it`);
      expect(message).toMatch(new RegExp(`^Add this game to ${team}\\?`, 'u'));
      await syncNow(page); await saved(page);
      expect(await cloudEvents(page, dummy.config.id)).toBe(0);
      expect((await seasonTotals(page, team, YEAR)).games).toBe(1);
      await page.goto(`./#/games/${encodeURIComponent(dummy.config.id)}/summary`);
      page.once('dialog', d => { void d.accept(); });
      await page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: `Add this game to ${team}` }).click();
      await expect(page.getByRole('status').filter({ hasText: `Added to ${team}.` })).toBeVisible();
      await expect.poll(() => cloudEvents(page, dummy.config.id), { timeout: 30_000 }).toBe(dummy.events.length);
      await syncNow(page); await saved(page);
      await expect.poll(async () => (await seasonTotals(page, team, YEAR)).games, { timeout: 30_000 }).toBe(2);
      await statsView(page, 'Games').click();
      // Added to the team: it is listed in the team's season, not as a device game.
      await expect(page.getByLabel('Team and season').locator('option').filter({ hasText: 'On this device only' })).toHaveCount(0);
      await expect(page.locator('.game-list .game-row').filter({ hasText: dummy.config.opponent })).toHaveCount(1);
      await expect(page.locator('.game-list .game-row').filter({ hasText: dummy.config.opponent })).not.toContainText('On this device only');
    } finally {
      await context.close();
    }
  });
});
test.describe('D-105 the season and lists follow the team record on every device', () => {
  test('a Final removed from this device still counts and lists, with no "N of M" line; a Captain discards it for the team from Stats', async ({ browser }) => {
    test.setTimeout(180_000);
    const owner = email('d105'), team = `D105 ${nextSeq()}`, games = finals(run());
    const a = await device(browser), b = await device(browser);
    try {
      await teamWithGames(a.page, owner, team, games);
      await signIn(b.page, owner);
      await syncNow(b.page); await saved(b.page);
      await expect.poll(async () => (await seasonTotals(b.page, team, YEAR)).games, { timeout: 30_000 }).toBe(2);
      // Remove the first game from this device only.
      // Cancel the whole-team discard; then confirm the removal from this device only.
      b.page.on('dialog', d => void (/for the whole team\?/u.test(d.message()) && !teamWide ? d.dismiss() : d.accept()));
      let teamWide = false;
      await b.page.goto(`./#/games/${encodeURIComponent(games[0].config.id)}/summary`);
      await b.page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: 'Remove from this device' }).click();
      await syncNow(b.page); await saved(b.page);
      // The accepted copy is read from the sync cache in the background (D-105), so the season settles back to the team record.
      await expect.poll(async () => (await seasonTotals(b.page, team, YEAR)).games, { message: 'removing a copy never changes the team season', timeout: 30_000 }).toBe(2);
      await expect(b.page.getByText(/games? (is|are) on this device/u)).toHaveCount(0);
      await statsView(b.page, 'Games').click();
      const row = b.page.locator('.game-list .game-row').filter({ hasText: games[0].config.opponent });
      await expect(row).toHaveCount(1);
      // The Captain opens it from Stats and discards it for the team: every device's season drops it.
      await row.click();
      teamWide = true;
      await b.page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: 'Discard for the team' }).click();
      // Wait for the discard and the Game page's Back before syncing, so the sync's navigation never races it.
      await expect(b.page.getByRole('status').filter({ hasText: 'for the team.' })).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => { await syncNow(b.page); return (await seasonTotals(b.page, team, YEAR)).games; }, { timeout: 30_000 }).toBe(1);
      await expect.poll(async () => { await syncNow(a.page); return (await seasonTotals(a.page, team, YEAR)).games; }, { timeout: 30_000 }).toBe(1);
    } finally {
      await Promise.all([a.context.close(), b.context.close()]);
    }
  });
  test('#68 review: offline after a restart, the team dashboard and Stats count the same season, with a Final removed from this device', async ({ browser }) => {
    test.setTimeout(180_000);
    const owner = email('d105-restart'), team = `D105 Restart ${nextSeq()}`, games = finals(run());
    // This device allows the production service worker, so the app restarts offline (as in v096-navigation.spec.ts).
    const a = await device(browser), bContext = await browser.newContext({ ...phone, serviceWorkers: 'allow', baseURL: CLOUD_URL });
    const b = { context: bContext, page: await bContext.newPage() };
    try {
      await teamWithGames(a.page, owner, team, games);
      await signIn(b.page, owner);
      await syncNow(b.page); await saved(b.page);
      // Remove the copy from this device only (an older build asked about the whole team first).
      b.page.on('dialog', d => void (/for the whole team\?/u.test(d.message()) ? d.dismiss() : d.accept()));
      await b.page.goto(`./#/games/${encodeURIComponent(games[0].config.id)}/summary`);
      await b.page.getByRole('region', { name: 'Game page' }).getByRole('button', { name: 'Remove from this device' }).click();
      await syncNow(b.page); await saved(b.page);
      await expect.poll(async () => (await seasonTotals(b.page, team, YEAR)).games, { timeout: 30_000 }).toBe(2);
      // Restart offline: the engine has not pulled the team record, so dates come from this device's cached copies.
      await offlineReady(b.page);
      await b.page.reload();
      await b.page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await b.context.setOffline(true);
      await b.page.reload();
      await expect.poll(async () => (await seasonTotals(b.page, team, YEAR)).games, { timeout: 30_000 }).toBe(2);
      // Red before: the dashboard's date lookup missed the cached copy, so its record left the removed game out.
      await openTeamFromHome(b.page, team);
      await expect(dashboardKpi(b.page, 'Record (W–L–T)')).toHaveText('2–0–0');
      await b.context.setOffline(false);
    } finally {
      await Promise.all([a.context.close(), b.context.close()]);
    }
  });
});
