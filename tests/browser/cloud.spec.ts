// v0.9.0 Milestone 4: offline-first cloud sync in the real app, with two (or three) browser contexts as separate devices.
// The app build here is configured for the simulated cloud (tests/cloud-sim/server.ts: the in-memory server with the database's
// rules behind Supabase's HTTP endpoints; see playwright.config.ts). Sign-in codes are read from the simulator instead of an inbox.
// Covers definition-of-done items 1-8; item 9 (v0.8.1 unchanged) is every other spec, which runs the build without cloud settings.
import { expect, test } from '@playwright/test';
import { gameTab, openGameStats, tap } from './support.ts';

import { activeId, allow, appLink, back, cloudEvents, CLOUD_URL, device, email, LOCAL_URL, makeTeam, nextSeq, openAccount, openSetupFromHome, openTeams, pill, signIn, SIM_URL, startFor, strikeout } from './cloud-support.ts';

test.describe('Cloud off and signed out', () => {
  test('the default build (no cloud settings) is v0.8.1: no Account & sync, and no request leaves the app\'s own address', async ({ page }) => {
    const outside: string[] = []; page.on('request', r => { if (!r.url().startsWith(LOCAL_URL) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
    await page.goto(LOCAL_URL + '/'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Account & sync/ })).toHaveCount(0);
    await page.getByLabel('Opponent').fill('Owls'); await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click(); await tap(page, 'Start game →');
    await strikeout(page); await expect(pill(page)).toHaveText('● Saved on this device');
    await gameTab(page, 'More').click(); await expect(page.getByRole('button', { name: /Account & sync/ })).toHaveCount(0);
    expect(outside).toEqual([]);
  });
  test('a signed-out cloud build reads only the public catalog and scores locally', async ({ browser }) => {
    const { context, page } = await device(browser);
    const cloudCalls: { method: string; path: string }[] = [];
    page.on('request', r => { if (r.url().startsWith(SIM_URL)) cloudCalls.push({ method: r.method(), path: new URL(r.url()).pathname }); });
    await page.goto('./'); await expect(page.getByRole('button', { name: 'Account & sync · sign in' })).toBeVisible();
    await page.getByLabel('Opponent').fill('Owls'); await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click(); await tap(page, 'Start game →');
    await strikeout(page); await expect(pill(page)).toHaveText('● Saved on this device');
    await page.reload(); await expect(pill(page)).toHaveText('● Saved on this device');
    expect(cloudCalls.length).toBeGreaterThan(0);
    expect(new Set(cloudCalls.map(r => r.method + ' ' + r.path))).toEqual(new Set(['GET /rest/v1/rule_templates']));
    await context.close();
  });
  test('sign-in is invitation-only: an email that was not invited gets a clear refusal and no account', async ({ browser }) => {
    const { context, page } = await device(browser);
    await page.goto('./'); await openAccount(page);
    await page.getByLabel('Email').fill(email('stranger')); await tap(page, 'Email me a code');
    await expect(page.getByRole('alert')).toHaveText('This email cannot sign in. Ask your team’s Captain for an invitation.');
    await context.close();
  });
});

test.describe('Two devices', () => {
  test.describe.configure({ timeout: 180_000 });

  test('definition of done 1-7: team and roster on another device, a game scored through an outage, closed, signed out and reopened, seen by a teammate with its statistics', async ({ browser }) => {
    const owner = email('owner'), mate = email('mate'), team = `Mavs ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    // 1. An authorized user creates a team and roster; upload needs no action in Account & sync.
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page);
    await expect(a.page.getByRole('button', { name: 'Put this team in the cloud' })).toHaveCount(0);
    await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    await a.page.getByRole('button', { name: 'Team access' }).click();
    await a.page.getByLabel('Their email').fill(mate); await a.page.getByLabel('Invite as').selectOption('viewer');
    await tap(a.page, 'Create invitation');
    const code = await a.page.getByLabel('Code to send').inputValue(); expect(code.length).toBeGreaterThan(10);
    // 2. The roster is visible after signing in on another authorized device.
    await signIn(b.page, mate);
    await b.page.getByLabel('Invitation code').fill(code); await tap(b.page, 'Join');
    await expect(b.page.getByRole('group', { name: 'Confirm joining' })).toContainText('You are joining'); await tap(b.page, 'Join this team');
    await expect(b.page.getByText(/^You joined /)).toBeVisible();
    await openAccount(b.page); // WP-5a (NEW-9): joining opens the team screen
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Viewer`);
    await openSetupFromHome(b.page);
    await expect(b.page.getByLabel('Playing for').locator('option', { hasText: team })).toHaveCount(1);
    await tap(b.page, 'Manage teams & rosters');
    await expect(b.page.getByRole('button', { name: `Edit ${team}` })).toHaveCount(0);
    await expect(b.page.getByRole('button', { name: `Delete ${team}` })).toHaveCount(0);
    // D-94 (1): signed in, the row opens the one team screen by name; a Viewer's roster there is read-only.
    await tap(b.page, `Open ${team}`);
    await b.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
    await expect(b.page.getByRole('list', { name: `${team} roster` })).toContainText('Ann');
    await expect(b.page.getByRole('button', { name: '+ Add player' })).toHaveCount(0);
    // 3. A scorer creates a game; every play is saved on the device first, then in the cloud.
    await startFor(a.page, team);
    const gameId = await activeId(a.page);
    await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    // 7. A temporary network outage: plays stay Local Saved, then upload by themselves when the network is back.
    await a.context.setOffline(true);
    await strikeout(a.page); await strikeout(a.page);
    await expect(pill(a.page)).toHaveText('● Local Saved');
    await openAccount(a.page);
    await expect(a.page.getByRole('region', { name: 'Games and sync' })).toContainText('2 plays waiting to upload');
    await back(a.page); await gameTab(a.page, 'Score').click();
    await a.context.setOffline(false);
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(a.page, gameId)).toBe(3);
    // 3 (cont.). The scorer completes the game.
    await tap(a.page, 'Game ⋯');
    const dlg = a.page.getByRole('dialog');
    await dlg.getByRole('button', { name: 'End game', exact: true }).click();
    await dlg.getByRole('button', { name: /^Keep actual score/ }).click(); await dlg.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Rain');
    await dlg.getByRole('button', { name: 'End Game', exact: true }).click();
    await expect(a.page.getByText('Final', { exact: true })).toBeVisible();
    await expect(pill(a.page)).toHaveText('Cloud Saved');
    // 4. The game survives closing the browser, signing out and reopening.
    await a.page.close(); a.page = await a.context.newPage(); await a.page.goto('./');
    // D-93: a Final in the slot no longer takes the launch; Home lists the game under Recent scores.
    await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    const recent = a.page.getByRole('list', { name: 'Recent scores' }).getByRole('listitem').filter({ hasText: 'Northside Owls' });
    await recent.getByRole('button', { name: 'View game' }).click();
    await expect(a.page.getByText('Final', { exact: true })).toBeVisible(); await expect(pill(a.page)).toHaveText('Cloud Saved');
    a.page.once('dialog', d => void d.accept());
    await openAccount(a.page); await tap(a.page, 'Sign out');
    await expect(a.page.getByRole('region', { name: 'Sign in' })).toBeVisible();
    await back(a.page);
    await expect(a.page.getByRole('heading', { name: 'Game not available' })).toBeVisible();
    await expect(a.page.getByText("This game isn't available to this account.")).toBeVisible();
    await a.page.reload();
    await expect(a.page.getByRole('heading', { name: 'Game not available' })).toBeVisible();
    await a.page.goto('./#/account');
    await a.page.getByLabel('Email').fill(owner); await tap(a.page, 'Email me a code');
    const returnedCode = (await (await a.page.request.get(`${SIM_URL}/__sim/otp?email=${encodeURIComponent(owner)}`)).json()).code as string;
    await a.page.getByLabel('6-digit code').fill(returnedCode); await tap(a.page, 'Sign in', { exact: true });
    await expect(a.page.getByText(`Signed in as ${owner}`)).toBeVisible();
    await a.page.goto('./');
    await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    await a.page.getByRole('list', { name: 'Recent scores' }).getByRole('listitem').filter({ hasText: 'Northside Owls' }).getByRole('button', { name: 'View game' }).click();
    await expect(a.page.getByText('Final', { exact: true })).toBeVisible();
    // 5. An authorized teammate sees the game and its statistics.
    await openAccount(b.page); await tap(b.page, 'Sync now');
    await appLink(b.page, 'STATS').click();
    await expect(b.page.getByRole('heading', { name: 'Season stats and past games' })).toBeVisible();
    await b.page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games' }).click();
    await expect(b.page.getByRole('button', { name: /Northside Owls/ }).first()).toBeVisible();
    await b.page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Season' }).click();
    await expect(b.page.getByText('Ann').first()).toBeVisible();
    await a.context.close(); await b.context.close();
  });

  test('definition of done 6: a signed-in user of another team cannot read or change the team\'s private data', async ({ browser }) => {
    const owner = email('owner'), outsider = email('outsider'), team = `Sharks ${nextSeq()}`;
    const a = await device(browser), c = await device(browser);
    await allow(a.page, owner); await allow(c.page, outsider);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    const teamId = await a.page.evaluate(() => new Promise<string>(resolve => { const o = indexedDB.open('diamond-ledger-v4'); o.onsuccess = () => { const r = o.result.transaction('teams', 'readonly').objectStore('teams').getAll(); r.onsuccess = () => resolve((r.result as { team: { teamId: string } }[])[0].team.teamId); }; }));
    const gameId = await activeId(a.page);
    await signIn(c.page, outsider);
    await expect(c.page.getByRole('region', { name: 'Teams in the cloud' })).not.toContainText(team);
    const probe = await c.page.evaluate(async ([sim, t, g]) => {
      const s = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null'), h = { apikey: 'x', Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json' };
      const get = async (path: string) => (await fetch(`${sim}/rest/v1/${path}`, { headers: h })).json();
      const post = async (fn: string, body: unknown) => (await fetch(`${sim}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(body) })).status;
      return {
        teams: await get('teams?select=id'), players: await get(`team_players?select=name&team_id=eq.${t}`), games: await get(`games?select=id&team_id=eq.${t}`),
        events: await get(`game_events?select=seq&game_id=eq.${g}&seq=gt.0&order=seq.asc&limit=1000`), config: await get(`games?select=config&id=eq.${g}`),
        rename: await post('update_team', { p_team_id: t, p_expected_row_version: 1, p_name: 'Hacked', p_player_order: [], p_default_lineup: null, p_mutation_id: null }),
        join: await post('take_over_scoring', { p_game_id: g, p_device_id: 'evil', p_expected_epoch: 1 }),
      };
    }, [SIM_URL, teamId, gameId] as const);
    expect(probe).toEqual({ teams: [], players: [], games: [], events: [], config: [], rename: 403, join: 403 });
    await a.context.close(); await c.context.close();
  });

  test('definition of done 8 and one scorer per game: a take-over while the first device was offline becomes a Conflict with a downloadable copy, never a silent overwrite', async ({ browser }) => {
    const owner = email('owner'), team = `Owls ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    await a.context.setOffline(true); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
    // The same owner on a second device takes over scoring (the phone with the game is "lost").
    await signIn(a2.page, owner);
    const games = a2.page.getByRole('region', { name: 'Games and sync' });
    await expect(games).toContainText('Scoring on another device', { timeout: 15_000 });
    a2.page.once('dialog', d => void d.accept()); await games.getByRole('button', { name: 'Take over scoring' }).click();
    await expect(a2.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    await strikeout(a2.page); await expect(pill(a2.page)).toHaveText('Cloud Saved');
    // The first device comes back: its offline play is not forced into the cloud, and it can no longer score this game.
    await a.context.setOffline(false);
    await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 20_000 });
    await expect(a.page.getByRole('status', { name: 'Scoring authority' })).toContainText('Scoring: you, on another device.'); // v0.9.4 (B-104)
    // #148 (D-111): Score's Take over uses the same last accepted play fact and explanation.
    a.page.once('dialog', d => void d.dismiss());
    const scoreTakeOver = a.page.waitForEvent('dialog');
    await a.page.getByRole('button', { name: 'Take over scoring' }).click();
    expect((await scoreTakeOver).message()).toMatch(/^The scoring device's last play reached the team at .+\. Plays it recorded after that will not be added\. They stay on that device, where they can be downloaded\. Take over scoring on this device\?$/u);
    await expect(a.page.getByRole('button', { name: /^K\b/ })).toBeDisabled();
    await openAccount(a.page);
    const conflicts = a.page.getByRole('region', { name: 'Conflicts' });
    await expect(conflicts).toContainText('Scoring was taken over by another device while this device was scoring offline.');
    // Sync details for troubleshooting: collapsed by default, it explains why this game stopped uploading and holds the copyable report.
    const details = a.page.getByRole('region', { name: 'Sync details' });
    await expect(details.getByRole('button', { name: 'Copy report' })).toBeHidden();
    await details.getByText('Sync details for troubleshooting').click();
    await expect(details.getByRole('list', { name: 'Why games are or are not uploading' })).toContainText('Uploads for this game are paused by a Conflict (C4).');
    await expect(details.getByRole('textbox', { name: 'Full report' })).toHaveValue(/scorer: another device \S+ \(this account\)[\s\S]*Conflict: C4 \|/);
    await expect(details.getByRole('button', { name: 'Copy report' })).toBeEnabled();
    const download = a.page.waitForEvent('download'); await conflicts.getByRole('button', { name: 'Download my version' }).click();
    const mine = JSON.parse(await (await (await download).createReadStream()).toArray().then(c => Buffer.concat(c).toString('utf8')));
    expect(mine.events).toHaveLength(2);
    a.page.once('dialog', d => void d.accept());
    const second = a.page.waitForEvent('download'); await conflicts.getByRole('button', { name: 'Use the cloud game' }).click(); await second;
    // The open game is now the cloud's copy (with the new scorer's play); this device follows it read-only.
    await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    await expect(pill(a.page)).toHaveText('Synced'); // v1.2.5 (#46): a followed copy says "Synced"; only the scorer says "Cloud Saved"
    await expect(a.page.getByRole('status', { name: 'Scoring authority' })).toBeVisible();
    await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Conflicts' })).toHaveCount(0);
    await a.context.close(); await a2.context.close();
  });

  test('a paused or unreachable cloud never signs the scorer out: plays stay Local Saved and upload when it answers again', async ({ browser }) => {
    const owner = email('owner'), team = `Bats ${nextSeq()}`;
    const a = await device(browser);
    await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    await a.context.route(`${SIM_URL}/**`, r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Project paused"}' }));
    await strikeout(a.page); await strikeout(a.page);
    await expect(pill(a.page)).toHaveText('● Local Saved');
    await openAccount(a.page);
    await expect(a.page.getByText('The cloud cannot be reached. Plays stay saved on this device and upload when it is back.')).toBeVisible({ timeout: 15_000 });
    await expect(a.page.getByText(`Signed in as ${owner}`)).toBeVisible();
    await a.context.unroute(`${SIM_URL}/**`);
    await tap(a.page, 'Sync now'); await back(a.page);
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 15_000 });
    await a.context.close();
  });

  test('an offline signed-in team and its game survive reload and automatically upload on reconnect', async ({ browser }) => {
    const owner = email('owner'), team = `Offline club ${nextSeq()}`;
    const a = await device(browser);
    await allow(a.page, owner); await signIn(a.page, owner);
    await a.context.route(`${SIM_URL}/**`, route => route.abort());
    await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page);
    await expect(a.page.getByText(/Upload pending/u).first()).toBeVisible();
    const gameId = await activeId(a.page);
    await a.page.reload(); await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    await a.context.unroute(`${SIM_URL}/**`);
    await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 20_000 });
    expect(await cloudEvents(a.page, gameId)).toBe(1);
    const b = await device(browser); await signIn(b.page, owner);
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    await openTeams(b.page);
    // D-94 (1): signed in, TEAMS opens the team screen by name, where the Captain edits the roster.
    await expect(b.page.getByRole('button', { name: `Open ${team}` })).toHaveCount(1);
    await tap(b.page, `Open ${team}`);
    await b.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
    await expect(b.page.getByRole('button', { name: '+ Add player' })).toBeVisible();
    await a.context.close(); await b.context.close();
  });

  test('confirmed membership removal hides shared rosters and scorebooks across tabs and after offline reload', async ({ browser }) => {
    const owner = email('owner'), mate = email('mate'), team = `Shared club ${nextSeq()}`;
    const localTeam = 'Device-only club', localOpponent = 'Local Foxes';
    const a = await device(browser), b = await device(browser);
    try {
      await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
      await startFor(a.page, team); await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('Cloud Saved');
      await openAccount(a.page); await tap(a.page, 'Team access');
      await a.page.getByLabel('Their email').fill(mate); await a.page.getByLabel('Invite as').selectOption('viewer');
      await tap(a.page, 'Create invitation');
      const code = await a.page.getByLabel('Code to send').inputValue();

      await b.page.goto('./'); await openAccount(b.page); await makeTeam(b.page, localTeam);
      await signIn(b.page, mate);
      await b.page.getByLabel('Invitation code').fill(code); await tap(b.page, 'Join', { exact: true });
      await tap(b.page, 'Join this team');
      await expect(b.page.getByText(/You joined /)).toBeVisible();
      await openSetupFromHome(b.page);
      await b.page.getByLabel('Playing for').selectOption({ label: `${localTeam} · 3 active · On this device only` }); // D-100
      await b.page.getByLabel('Opponent').fill(localOpponent); await b.page.getByLabel('Game date').fill('2026-11-29');
      await tap(b.page, 'Next · lineup →'); await tap(b.page, 'Next · confirm league rules →');
      await b.page.getByRole('button', { name: 'ROE OFF', exact: true }).click(); await tap(b.page, 'Start game →');
      await strikeout(b.page); await expect(pill(b.page)).toHaveText('● Saved on this device');
      // D-94 (2): in-game Teams shows the game's own team (the device team); the shared roster is on its team screen from TEAMS.
      await gameTab(b.page, 'Teams').click();
      await expect(b.page.getByRole('heading', { name: localTeam, exact: true })).toBeVisible();
      await b.page.locator('a.brand').click(); await openTeams(b.page); await tap(b.page, `Open ${team}`);
      await b.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
      await expect(b.page.getByRole('list', { name: `${team} roster` })).toContainText('Ann');

      const peer = await b.context.newPage();
      // Only the first tab can confirm removal online; the second must react without navigation or a server answer.
      await peer.route(`${SIM_URL}/**`, route => route.abort());
      await peer.goto('./'); await openGameStats(peer);
      await peer.getByLabel('Team and season').selectOption({ label: `${team} · 2026 (1 game)` });
      const gamesTab = peer.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true });
      const sharedGame = peer.getByRole('heading', { name: /Northside Owls/, level: 1 });
      // The game list's row (this tab also shows the Return to scoring bar for the game scored here, D-95 (1)).
      const localGame = peer.locator('.game-list').getByRole('button', { name: /Local Foxes/ });
      await gamesTab.click(); await tap(peer, /Northside Owls/);
      await expect(sharedGame).toBeVisible();
      await b.page.bringToFront(); await openAccount(b.page);

      // Team access now opens the dashboard Access section, which fetches current members on open.
      await openAccount(a.page);
      await tap(a.page, 'Team access');
      await expect(a.page).toHaveURL(/#\/teams\/[^/]+\/access$/u);
      const member = a.page.locator('.team-access').getByRole('listitem').filter({ has: a.page.getByLabel(`Role of ${mate}`) });
      await expect(member).toBeVisible();
      a.page.once('dialog', d => void d.accept());
      await member.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(a.page.getByText('Member removed.', { exact: true })).toBeVisible();
      await b.page.bringToFront(); await tap(b.page, 'Sync now');
      await expect(sharedGame).toHaveCount(0, { timeout: 15_000 });
      await expect(peer.getByRole('button', { name: 'Download JSON backup' })).toHaveCount(0);
      // A confirmed access change can remount Stats; the peer stays on this page without a reload.
      await peer.goto('./#/stats');
      await gamesTab.click();
      await expect(localGame).toBeVisible();
      await expect(peer.getByRole('button', { name: /Northside Owls/ })).toHaveCount(0);
      // The signed-in TEAMS list shows the rosters this device still holds (in-game Teams shows the game's own team, D-94 (2)).
      await back(b.page); await b.page.locator('a.brand').click(); await openTeams(b.page);
      const rosters = b.page.getByRole('region', { name: 'Teams and rosters' });
      await expect(rosters).toContainText(localTeam); await expect(rosters).not.toContainText(team);

      // Keep the app origin available for reload (the browser harness blocks service workers).
      await b.context.route(`${SIM_URL}/**`, route => route.abort());
      await b.page.reload(); await peer.reload();
      await expect(rosters).toContainText(localTeam); await expect(rosters).not.toContainText(team);
      await gamesTab.click(); await expect(localGame).toBeVisible();
      await expect(peer.getByRole('button', { name: /Northside Owls/ })).toHaveCount(0);
      const downloadJson = async (page: typeof peer, button: string) => {
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), tap(page, button, { exact: true })]);
        return Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8');
      };
      await openAccount(b.page); // D-94 (5): signed in, the team files are on Account
      const rosterBackup = JSON.parse(await downloadJson(b.page, 'Export teams (JSON)')) as { teams: { name: string }[] };
      expect(rosterBackup.teams.map(t => t.name)).toEqual([localTeam]);
      const gamesBackup = JSON.parse(await downloadJson(peer, 'Back up all games')) as { games: { json: string }[] };
      expect(gamesBackup.games.map(g => JSON.parse(g.json).config.opponent)).toEqual([localOpponent]);
    } finally {
      await a.context.close(); await b.context.close();
    }
  });
});
