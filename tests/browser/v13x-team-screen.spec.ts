// v1.3.x WP-7 (#70, #72, #85, #71, #131): one team screen for every signed-in path (D-94), hidden sections explained, Back to the
// origin, in-game Teams showing the game's team, Discarded games in the team's Games, no duplicate Quick links, signed-in TEAMS
// without Setup-era controls, a Standard User's team on this device, and the Captain's preview of a discarded game (G9, Requirement 14). Red-first: each test fails on feature/v1.3.x at 36e238e
// at the step named in the verification map of .kiro/specs/v1.3.x-team-game-navigation/requirements.md.
import { expect, test } from '@playwright/test';
import { activeId, allow, device, email, nextSeq, openAccount, pill, signIn, SIM_URL, startFor, strikeout } from './cloud-support.ts';
import { gameTab, openGameStats, tap } from './support.ts';
import {
  appLink, discardForTeam, endGame, gameNav, gamePage, gamePageUrl, gamePageView, goHome, invite, join, libraryKeys, listItem,
  openTeamFromHome, playByPlay, returnBar, scoreRegion, scoreText, statsView, syncedCloudTeam, syncNow, teamPrimary, teamSection, teamSections,
} from './v13x-support.ts';

const OWNER_SECTIONS = ['Overview', 'Roster', 'Games', 'Access'], MEMBER_SECTIONS = ['Overview', 'Roster', 'Games'];

test.describe('v1.3.x one team screen', () => {
  test.describe.configure({ timeout: 300_000 });

  test('S1: Home, a link, Account, League Admin and TEAMS open the same team screen with the same sections and main action (Requirement 18)', async ({ browser }) => {
    const ownerEmail = email('s1-owner'), scorerEmail = email('s1-scorer'), team = `S1 ${nextSeq()}`;
    const a = await device(browser), s = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      const code = await invite(a.page, scorerEmail, 'scorer');
      await join(s.page, scorerEmail, code, team, 'Scorer');
      for (const [page, sections, owner] of [[a.page, OWNER_SECTIONS, true], [s.page, MEMBER_SECTIONS, false]] as const) {
        const teamId = await openTeamFromHome(page, team);
        await expect(teamSections(page).getByRole('button')).toHaveText(sections);
        const main = await teamPrimary(page).allInnerTexts();
        const same = async () => {
          await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
          await expect(teamSections(page).getByRole('button')).toHaveText(sections);
          expect(await teamPrimary(page).allInnerTexts()).toEqual(main);
        };
        await page.goto(`./#/teams/${encodeURIComponent(teamId)}/overview`);
        await same();
        if (owner) {
          await openAccount(page);
          await page.getByRole('region', { name: 'League Admin' }).getByRole('button', { name: 'Open team' }).click();
          await same();
        }
        // Red today: TEAMS rows offer "Edit <team>", not the team name (D-94 (1)).
        await appLink(page, 'TEAMS').click();
        const byName = page.getByRole('button', { name: `Open ${team}`, exact: true });
        await expect(byName).toBeVisible();
        await byName.click();
        await same();
        await expect(page.getByRole('button', { name: 'Save team' })).toHaveCount(0); // never the older editor
      }
    } finally { await a.context.close(); await s.context.close(); }
  });

  test('S2: a Scorer sees why Access is hidden, also when following a link to it (Requirement 19)', async ({ browser }) => {
    const ownerEmail = email('s2-owner'), scorerEmail = email('s2-scorer'), team = `S2 ${nextSeq()}`;
    const a = await device(browser), s = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      const teamId = await openTeamFromHome(a.page, team);
      const code = await invite(a.page, scorerEmail, 'scorer');
      await join(s.page, scorerEmail, code, team, 'Scorer');
      await openTeamFromHome(s.page, team);
      await expect(teamSections(s.page).getByRole('button')).toHaveText(MEMBER_SECTIONS);
      const why = s.page.getByText('Captains manage members and invitations.', { exact: true });
      // Red today: the section is hidden without a word.
      await expect(why).toBeVisible();
      await s.page.goto(`./#/teams/${encodeURIComponent(teamId)}/access`);
      await expect(s.page).toHaveURL(/\/overview$/);
      await expect(why).toBeVisible();
    } finally { await a.context.close(); await s.context.close(); }
  });

  test('S3: the team screen\'s Back returns to Home, to Account, or to TEAMS from a link (Requirement 20)', async ({ browser }) => {
    const ownerEmail = email('s3-owner'), team = `S3 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      const teamId = await openTeamFromHome(a.page, team);
      const teamBack = a.page.getByRole('button', { name: '← Back', exact: true });
      // Red today: the team screen has no Back of its own.
      await expect(teamBack).toBeVisible();
      await teamBack.click();
      await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await openAccount(a.page);
      await tap(a.page, 'Team access');
      await expect(teamSections(a.page)).toBeVisible();
      await teamBack.click();
      await expect(a.page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
      const tab = await a.context.newPage();
      await tab.goto(`./#/teams/${encodeURIComponent(teamId)}/overview`);
      await expect(teamSections(tab)).toBeVisible({ timeout: 30_000 });
      await tab.getByRole('button', { name: '← Back', exact: true }).click();
      await expect(tab).toHaveURL(/#\/teams$/);
    } finally { await a.context.close(); }
  });

  test('S4: during a game, Teams shows the game\'s team inside the game shell; a roster edit leaves Score unchanged (Requirement 21)', async ({ browser }) => {
    const ownerEmail = email('s4-owner'), team = `S4 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Roster Owls', date: '2026-12-29' });
      await strikeout(a.page);
      const score = await scoreText(a.page);
      await gameTab(a.page, 'Teams').click();
      // Red today: in-game Teams opens the device-wide "Teams & rosters" list and the older editor.
      await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await expect(teamSections(a.page).getByRole('button')).toHaveText(OWNER_SECTIONS);
      await expect(gameNav(a.page)).toBeVisible();
      await expect(a.page.getByRole('heading', { name: 'Teams & rosters' })).toHaveCount(0);
      await teamSection(a.page, 'Roster').click();
      await tap(a.page, '+ Add player');
      await a.page.getByLabel('Player 4 name').fill('Dee');
      await a.page.getByLabel('Player 4 number').fill('4');
      await tap(a.page, 'Save team');
      await expect(a.page.getByText('4 active of 4')).toBeVisible();
      await gameTab(a.page, 'Score').click();
      expect(await scoreText(a.page)).toBe(score);
    } finally { await a.context.close(); }
  });

  test('S5: a Captain restores a discarded game from the team\'s Games; Access no longer lists it and a Co-Captain sees no Discarded group (Requirement 22)', async ({ browser }) => {
    const ownerEmail = email('s5-owner'), coEmail = email('s5-co'), team = `S5 ${nextSeq()}`;
    const a = await device(browser), c = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      const code = await invite(a.page, coEmail, 'co_captain');
      await join(c.page, coEmail, code, team, 'Co-Captain');
      await startFor(a.page, team, { opponent: 'Bin Owls', date: '2026-12-29' });
      await strikeout(a.page);
      await endGame(a.page);
      await openGameStats(a.page);
      await discardForTeam(a.page, 'Bin Owls');
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      const discarded = a.page.getByRole('region', { name: 'Discarded games' });
      // Red today: the list is under Access.
      await expect(discarded).toBeVisible({ timeout: 30_000 });
      await expect(discarded).toContainText('Discarded games are kept until a Captain restores them. Nothing is deleted automatically.');
      await expect(listItem(discarded, 'Bin Owls')).toBeVisible();
      // Audit A: while the game is still discarded, Access lists no discarded games and the Co-Captain sees no Discarded group.
      await teamSection(a.page, 'Access').click();
      await expect(a.page.locator('.team-access')).toBeVisible();
      await expect(a.page.getByRole('list', { name: 'Discarded games' })).toHaveCount(0);
      await expect(a.page.getByText('Discarded games', { exact: true })).toHaveCount(0);
      await syncNow(c.page);
      await openTeamFromHome(c.page, team);
      await teamSection(c.page, 'Games').click();
      await expect(c.page.getByRole('heading', { name: 'Final games' })).toBeVisible();
      await expect(c.page.getByRole('region', { name: 'Discarded games' })).toHaveCount(0);
      await expect(c.page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
      // The Captain's list still holds it (the game is discarded for everyone), then the Captain restores it there.
      await teamSection(a.page, 'Games').click();
      await listItem(discarded, 'Bin Owls').getByRole('button', { name: 'Restore' }).click();
      await expect(a.page.getByText(/^Restored\./)).toBeVisible({ timeout: 30_000 });
      await teamSection(a.page, 'Access').click();
      await expect(a.page.getByRole('list', { name: 'Discarded games' })).toHaveCount(0);
    } finally { await a.context.close(); await c.context.close(); }
  });

  test('S6: the team screen has no Quick links panel, and Schedule Game and Roster stay one tap away (Requirement 23)', async ({ browser }) => {
    const ownerEmail = email('s6-owner'), team = `S6 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await openTeamFromHome(a.page, team);
      await expect(teamPrimary(a.page)).toHaveText('Schedule Game');
      // Red today: Quick links repeats Schedule a game and the Roster tab (#71).
      await expect(a.page.getByRole('heading', { name: 'Quick links' })).toHaveCount(0);
      await expect(teamSection(a.page, 'Roster')).toBeVisible();
    } finally { await a.context.close(); }
  });

  test('S7: signed-in TEAMS has no Setup-era controls; game files open from Stats → Games and team files from Account (Requirement 24)', async ({ browser }) => {
    const ownerEmail = email('s7-owner'), team = `S7 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await goHome(a.page);
      await appLink(a.page, 'TEAMS').click();
      await expect(a.page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
      // Red today: signed-in TEAMS shows "← Back to setup" and "Restore / open JSON backup" (IA-14).
      await expect(a.page.getByRole('button', { name: '← Back to setup' })).toHaveCount(0);
      await expect(a.page.getByText('Restore / open JSON backup')).toHaveCount(0);
      await appLink(a.page, 'STATS').click();
      await statsView(a.page, 'Games').click();
      await expect(a.page.getByLabel('Open a game file')).toBeAttached();
      await openAccount(a.page);
      await expect(a.page.getByRole('button', { name: 'Export teams (JSON)' })).toBeVisible();
      await expect(a.page.getByLabel('Import teams (JSON)')).toBeAttached();
    } finally { await a.context.close(); }
  });

  test('S8: a signed-in account without League Admin creates a team on this device, with no cloud write (Requirement 25)', async ({ browser }) => {
    const address = email('s8-standard'), team = `S8 Device ${nextSeq()}`;
    const p = await device(browser);
    try {
      await allow(p.page, address, false);
      await signIn(p.page, address);
      await goHome(p.page);
      await appLink(p.page, 'TEAMS').click();
      // Red today: "League Admins create cloud teams, and your teams on this device still work." and no form (#131).
      await expect(p.page.getByLabel('New team name')).toBeVisible();
      await p.page.getByLabel('New team name').fill(team);
      await tap(p.page, 'Create team');
      await goHome(p.page);
      await appLink(p.page, 'TEAMS').click();
      const local = p.page.getByRole('region', { name: 'On this device only' });
      await expect(local).toContainText(team);
      await local.getByRole('button', { name: `Open ${team}`, exact: true }).click();
      await expect(teamSections(p.page).getByRole('button')).toHaveText(MEMBER_SECTIONS);
      const cloudNames = await p.page.evaluate(async sim => {
        const s = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
        const r = await fetch(`${sim}/rest/v1/teams?select=name`, { headers: { apikey: 'x', Authorization: `Bearer ${s.accessToken}` } });
        return ((await r.json()) as { name: string }[]).map(t => t.name);
      }, SIM_URL);
      expect(cloudNames).not.toContain(team);
    } finally { await p.context.close(); }
  });

  test('G9: a Captain previews a team-discarded game from the team\'s Discarded games, with Restore as its only action (Requirement 14)', async ({ browser }) => {
    const ownerEmail = email('g9-owner'), team = `G9 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Gone Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await endGame(a.page);
      await openGameStats(a.page);
      await discardForTeam(a.page, 'Gone Owls');
      const before = await libraryKeys(a.page);
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      // Red today: Discarded games are listed only under Access, with no preview.
      const discarded = a.page.getByRole('region', { name: 'Discarded games' });
      await expect(discarded).toBeVisible({ timeout: 30_000 });
      await listItem(discarded, 'Gone Owls').getByRole('button', { name: 'View game' }).click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await gamePageView(a.page, 'Play-by-play').click();
      await expect(playByPlay(a.page).getByRole('listitem')).not.toHaveCount(0);
      await expect(gamePage(a.page).getByRole('button', { name: 'Restore' })).toBeVisible();
      for (const other of ['Discard for the team', 'Reopen this game', 'Take over scoring', 'Resume', 'Save game file']) {
        await expect(gamePage(a.page).getByRole('button', { name: other, exact: true })).toHaveCount(0);
      }
      expect(await libraryKeys(a.page)).toEqual(before);
    } finally { await a.context.close(); }
  });

  test('S9 (audit B3): signed in, Resume draft continues on the team screen, and a new team\'s draft is created from TEAMS, never the older editor', async ({ browser }) => {
    const ownerEmail = email('s9-owner'), team = `S9 ${nextSeq()}`, draftTeam = `S9 Draft ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Roster').click();
      await tap(a.page, '+ Add player');
      await a.page.getByLabel('Player 4 name').fill('Dee');
      await expect(a.page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toBeVisible();
      await appLink(a.page, 'TEAMS').click();
      // Red before: Resume draft opened the older "Edit team" editor.
      await a.page.getByRole('button', { name: `Resume draft · ${team}` }).click();
      await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await expect(teamSection(a.page, 'Roster')).toHaveAttribute('aria-pressed', 'true');
      await expect(a.page.getByRole('region', { name: 'Edit team' })).toHaveCount(0);
      // The same draft continues there: its added player and the draft notice.
      await expect(a.page.getByText('4 active of 4')).toBeVisible();
      await expect(a.page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toBeVisible();
      // A new team's draft kept from before v1.3.3 (Create team no longer makes one when signed in).
      await a.page.evaluate(([name]) => {
        const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null') as { userId: string };
        const teamId = `draft-team-${Date.now().toString(36)}`, at = '2026-12-01T00:00:00.000Z';
        const key = `diamond-ledger-roster-draft-1:${encodeURIComponent(JSON.stringify(session.userId))}:${encodeURIComponent(teamId)}`;
        localStorage.setItem(key, JSON.stringify({ baseline: null, team: { teamId, name, createdAt: at, updatedAt: at, players: [{ id: 'p1', name: 'Eve', number: '5', active: true }] } }));
      }, [draftTeam] as const);
      await goHome(a.page);
      await appLink(a.page, 'TEAMS').click();
      await a.page.getByRole('button', { name: `Resume draft · ${draftTeam}` }).click();
      await expect(a.page.getByRole('region', { name: 'Edit team' })).toHaveCount(0);
      await expect(a.page.getByLabel('New team name')).toHaveValue(draftTeam);
      await tap(a.page, 'Create team');
      await expect(a.page.getByRole('heading', { name: draftTeam, exact: true })).toBeVisible();
      await expect(a.page.getByText('1 active of 1')).toBeVisible();
      await expect(a.page.locator('.team-dashboard')).toContainText('Eve');
      await appLink(a.page, 'TEAMS').click();
      await expect(a.page.getByRole('button', { name: `Resume draft · ${draftTeam}` })).toHaveCount(0);
    } finally { await a.context.close(); }
  });

  test('S10 (audit B1): a Standard User who creates a team before the account\'s capabilities loaded gets a team on this device, never a refused cloud team', async ({ browser }) => {
    const address = email('s10-standard'), team = `S10 Device ${nextSeq()}`;
    const p = await device(browser);
    try {
      await allow(p.page, address, false);
      // The account's capabilities have not loaded: account_status fails during sign-in and the first syncs, then answers again.
      await p.context.route(`${SIM_URL}/rest/v1/rpc/account_status*`, route => route.abort());
      await signIn(p.page, address);
      await goHome(p.page);
      await appLink(p.page, 'TEAMS').click();
      await p.context.unroute(`${SIM_URL}/rest/v1/rpc/account_status*`);
      await p.page.getByLabel('New team name').fill(team);
      // Red before: Create team queued a cloud team, which the Server refused at the next sync (it asks the Server first now).
      await tap(p.page, 'Create team');
      await expect(p.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await syncNow(p.page);
      await expect(pill(p.page)).not.toHaveText(/Conflict/);
      await expect(p.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · On this device only`, { timeout: 30_000 });
      await appLink(p.page, 'TEAMS').click();
      await expect(p.page.getByRole('region', { name: 'On this device only' })).toContainText(team);
      const cloudNames = await p.page.evaluate(async sim => {
        const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
        const r = await fetch(`${sim}/rest/v1/teams?select=name`, { headers: { apikey: 'x', Authorization: `Bearer ${session.accessToken}` } });
        return ((await r.json()) as { name: string }[]).map(t => t.name);
      }, SIM_URL);
      expect(cloudNames).not.toContain(team);
    } finally { await p.context.close(); }
  });

  test('S11 (audit M2): Back from a Game page opened in the in-game team\'s Games returns to Games, inside the game shell', async ({ browser }) => {
    const ownerEmail = email('s11-owner'), team = `S11 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Earlier Owls', date: '2026-12-27' });
      await strikeout(a.page);
      await endGame(a.page);
      await startFor(a.page, team, { opponent: 'Today Owls', date: '2026-12-29' });
      await strikeout(a.page);
      await gameTab(a.page, 'Teams').click();
      await teamSection(a.page, 'Games').click();
      await listItem(a.page.getByRole('list', { name: 'Final games' }), 'Earlier Owls').getByRole('button', { name: 'View game' }).click();
      await expect(gamePage(a.page)).toBeVisible();
      await gamePage(a.page).getByRole('button', { name: '← Back' }).click();
      // Red before: the team screen came back on Overview.
      await expect(teamSection(a.page, 'Games')).toHaveAttribute('aria-pressed', 'true');
      await expect(gameNav(a.page)).toBeVisible();
      await expect(a.page).toHaveURL(/#\/game\/teams$/u);
    } finally { await a.context.close(); }
  });

  test('S12 (audit m2, Requirement 18.1): on Home and TEAMS the team\'s name is the button that opens its team screen', async ({ browser }) => {
    const ownerEmail = email('s12-owner'), team = `S12 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await goHome(a.page);
      const onHome = a.page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('button', { name: `Open ${team}`, exact: true });
      // Red before: the name was plain text beside a separate "Open" button.
      await expect(onHome).toContainText(team);
      await expect(a.page.getByRole('button', { name: 'Open', exact: true })).toHaveCount(0);
      await appLink(a.page, 'TEAMS').click();
      const onTeams = a.page.getByRole('region', { name: 'Teams and rosters' }).getByRole('button', { name: `Open ${team}`, exact: true });
      await expect(onTeams).toContainText(team);
      await onTeams.click();
      await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await expect(teamSections(a.page)).toBeVisible();
    } finally { await a.context.close(); }
  });

  test('S13 (D-107, #144): a Standard User\'s team the cloud refuses stays on this device with its game, and scoring goes on', async ({ browser }) => {
    const address = email('s13-standard'), team = `S13 Refused ${nextSeq()}`;
    const p = await device(browser);
    try {
      await allow(p.page, address, false);
      // No capability answer arrives (account_status fails), so the new team keeps its cloud intent and the Server decides. The
      // creation request is held until a game is scored for the team, so the refusal also moves that game.
      await p.context.route(`${SIM_URL}/rest/v1/rpc/account_status*`, route => route.abort());
      await p.context.route(`${SIM_URL}/rest/v1/rpc/create_team*`, route => route.abort());
      await signIn(p.page, address);
      await goHome(p.page);
      await appLink(p.page, 'TEAMS').click();
      await p.page.getByLabel('New team name').fill(team);
      await tap(p.page, 'Create team');
      await expect(p.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      for (const [i, [n, no]] of [['Ann', '7'], ['Bo', '12'], ['Cy', '3']].entries()) {
        await tap(p.page, '+ Add player'); await p.page.getByLabel(`Player ${i + 1} name`).fill(n); await p.page.getByLabel(`Player ${i + 1} number`).fill(no);
      }
      await tap(p.page, 'Save team');
      await expect(p.page.getByText('3 active of 3')).toBeVisible();
      await expect(p.page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
      await startFor(p.page, team, { opponent: 'Refusal Owls', date: '2026-12-29' });
      const id = await activeId(p.page);
      await strikeout(p.page);
      const score = await scoreText(p.page);
      await p.context.unroute(`${SIM_URL}/rest/v1/rpc/create_team*`);
      await syncNow(p.page);
      // Red before: the team showed "League Admins create cloud teams…" as a problem and the game waited to upload forever.
      await expect(p.page.getByText(`${team} is saved on this device only. League Admins create cloud teams.`)).toBeVisible({ timeout: 30_000 });
      await expect(p.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · On this device only`);
      await expect(p.page.getByRole('region', { name: 'Games and sync' })).not.toContainText('Refusal Owls');
      await returnBar(p.page).click();
      await expect(scoreRegion(p.page)).toBeVisible();
      expect(await scoreText(p.page)).toBe(score);
      expect(await activeId(p.page)).toBe(id);
      await strikeout(p.page);
      await expect(pill(p.page)).toHaveText(/Saved on this device/u, { timeout: 30_000 });
      await p.page.locator('a.brand').click();
      await appLink(p.page, 'TEAMS').click();
      await expect(p.page.getByRole('region', { name: 'On this device only' })).toContainText(team);
      const cloudNames = await p.page.evaluate(async sim => {
        const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
        const r = await fetch(`${sim}/rest/v1/teams?select=name`, { headers: { apikey: 'x', Authorization: `Bearer ${session.accessToken}` } });
        return ((await r.json()) as { name: string }[]).map(t => t.name);
      }, SIM_URL);
      expect(cloudNames).not.toContain(team);
    } finally { await p.context.close(); }
  });
});
