// v0.9.6 (B-206): Team_Dashboard sections, role-aware Primary_Action, the Standard User Captain workflow,
// a Device_Team, and offline scoring from the dashboard. Database role `owner` is Captain; the accountable
// Owner is teams.owned_by, so a Standard User Captain keeps every Captain action (D-42).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { activeId, allow, back, cloudEvents, device, email, makeTeam, nextSeq, openAccount, pill, signIn, SIM_URL, startFor, strikeout } from './cloud-support.ts';
import { seasonGame } from './fixtures.ts';
import { importTeams, openSetup, SLUGGERS, toConfirm, toLineup } from './setup-helpers.ts';
import { gameTab, tap } from './support.ts';
import { gamesFile } from './v13x-support.ts';

const appNav = (page: Page) => page.getByRole('navigation', { name: 'App views' });
const appLink = (page: Page, name: 'HOME' | 'TEAMS' | 'STATS' | 'ACCOUNT') => appNav(page).getByRole('link', { name, exact: true });
const teamSections = (page: Page) => page.getByRole('group', { name: 'Team sections' });
const section = (page: Page, name: 'Overview' | 'Roster' | 'Games' | 'Access') =>
  teamSections(page).getByRole('button', { name, exact: true });
const primary = (page: Page) => page.locator('section[aria-labelledby="team-overview-heading"] button.primary.big.full:visible');

async function expectSections(page: Page, labels: ('Overview' | 'Roster' | 'Games' | 'Access')[]) {
  await expect(teamSections(page).getByRole('button')).toHaveText(labels);
}
async function expectPrimary(page: Page, label: 'Schedule Game' | 'Prepare Lineup' | 'Start Scoring' | 'Resume Scoring' | 'View Game Summary') {
  await expect(primary(page)).toHaveText(label);
}
async function expectNoPrimary(page: Page) {
  await expect(primary(page)).toHaveCount(0);
}
async function expectBadge(page: Page, label: 'Owner' | 'Captain' | 'Co-Captain' | 'Scorer' | 'Viewer' | 'On this device only') {
  await expect(page.locator('.section-heading .badge').first()).toHaveText(label);
}
async function goHome(page: Page) {
  if (await appNav(page).isVisible()) await appLink(page, 'HOME').click();
  else await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
}
async function openTeamFromHome(page: Page, team: string) {
  await goHome(page);
  const item = page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('listitem').filter({ hasText: team });
  await expect(item).toBeVisible();
  await item.getByRole('button', { name: `Open ${team}` }).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await expect(teamSections(page)).toBeVisible();
}
async function invite(page: Page, team: string, address: string, role: 'owner' | 'co_captain' | 'scorer' | 'viewer'): Promise<string> {
  await openAccount(page);
  await tap(page, 'Team access');
  await expect(page).toHaveURL(/#\/teams\/[^/]+\/access$/u);
  const access = page.locator('.team-access');
  await expect(access).toBeVisible();
  await access.getByLabel('Their email').fill(address);
  await access.getByLabel('Invite as').selectOption(role);
  await tap(page, 'Create invitation');
  const code = access.getByLabel('Code to send');
  await expect(code).toBeVisible();
  return code.inputValue();
}
async function makeCloudTeam(page: Page, team: string) {
  await makeTeam(page, team);
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
async function join(page: Page, address: string, code: string, team: string, role: 'Captain' | 'Co-Captain' | 'Scorer' | 'Viewer') {
  await allow(page, address, false);
  await signIn(page, address);
  await page.getByLabel('Invitation code').fill(code);
  await tap(page, 'Join', { exact: true });
  await tap(page, 'Join this team');
  await expect(page.getByText(`You joined ${team} as ${role}.`)).toBeVisible();
}
async function syncRole(page: Page, team: string, role: 'Captain' | 'Co-Captain' | 'Scorer' | 'Viewer') {
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · ${role}`, { timeout: 30_000 });
}
async function changeRole(page: Page, team: string, address: string, role: 'co_captain' | 'scorer' | 'viewer') {
  await openAccount(page);
  await tap(page, 'Team access');
  const access = page.locator('.team-access');
  const select = access.getByLabel(`Role of ${address}`);
  await expect(select).toBeVisible({ timeout: 30_000 });
  await select.selectOption(role);
  await expect(access.getByText('Role changed.', { exact: true })).toBeVisible();
}
async function schedulePlan(page: Page, team: string, opponent: string, date: string, time?: string, emptyLineup = false) {
  await openTeamFromHome(page, team);
  await section(page, 'Games').click();
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill(opponent);
  await editor.getByLabel('Game date').fill(date);
  if (time) await editor.getByLabel('Time (optional)').fill(time);
  if (emptyLineup) {
    await editor.getByRole('button', { name: /^Edit lineup ·/ }).click();
    for (const name of ['Ann', 'Bo', 'Cy']) {
      const batting = page.getByRole('region', { name: 'Batting order' });
      const row = batting.locator('li.roster-row').filter({ hasText: name }).first();
      await row.locator('summary').click();
      await page.getByRole('button', { name: `Move ${name} to bench`, exact: true }).click();
    }
    await tap(page, 'Done');
    await expect(editor.getByRole('button', { name: /^Edit lineup · 0 batting/ })).toBeVisible();
  }
  await tap(page, 'Save scheduled game');
  await expect(page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
  await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Upcoming games' })).toContainText(opponent);
  // The plan must reach the cloud before another account's dashboard can show its Primary_Action.
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
async function startPreparedGame(page: Page, opponent: string, date: string) {
  await tap(page, 'Start Scoring');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await expect(page.getByLabel('Opponent')).toHaveValue(opponent);
  await expect(page.getByLabel('Game date')).toHaveValue(date);
  await toLineup(page);
  await toConfirm(page);
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
  await tap(page, 'Start game →');
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
}

test.describe('v0.9.6 Team dashboard', () => {
  test.describe.configure({ timeout: 240_000 });

  test('sections and Primary_Action for Owner, Captain, Co-Captain, Scorer and Viewer', async ({ browser }) => {
    const ownerEmail = email('dashboard-owner'), memberEmail = email('dashboard-member');
    const team = `Dashboard roles ${nextSeq()}`;
    const owner = await device(browser), member = await device(browser);
    try {
      await allow(owner.page, ownerEmail);
      await signIn(owner.page, ownerEmail);
      await makeCloudTeam(owner.page, team);

      // Owner: accountable Owner, every section and the scheduling action.
      await openTeamFromHome(owner.page, team);
      await expectSections(owner.page, ['Overview', 'Roster', 'Games', 'Access']);
      await expectBadge(owner.page, 'Owner');
      await expectPrimary(owner.page, 'Schedule Game');
      await expect(owner.page.getByText('Captains manage members and invitations.', { exact: true })).toHaveCount(0); // D-94 (3): the Owner sees Access itself

      // A Standard User invited as Captain keeps Captain sections and actions, but not Owner powers.
      const captainCode = await invite(owner.page, team, memberEmail, 'owner');
      await join(member.page, memberEmail, captainCode, team, 'Captain');
      await openTeamFromHome(member.page, team);
      await expectSections(member.page, ['Overview', 'Roster', 'Games', 'Access']);
      await expectBadge(member.page, 'Captain');
      await expectPrimary(member.page, 'Schedule Game');
      await section(member.page, 'Access').click();
      await expect(member.page.getByLabel('Invite as').locator('option[value="owner"]')).toHaveCount(0);

      // Co-Captain: no Access; an empty plan lineup asks for preparation.
      await changeRole(owner.page, team, memberEmail, 'co_captain');
      await syncRole(member.page, team, 'Co-Captain');
      await openTeamFromHome(member.page, team);
      await expectSections(member.page, ['Overview', 'Roster', 'Games']);
      await expectBadge(member.page, 'Co-Captain');
      await expectPrimary(member.page, 'Schedule Game');
      // #71: no Quick links panel; Schedule Game stays the one-tap main action and Roster stays a section.
      await expect(member.page.getByRole('heading', { name: 'Quick links' })).toHaveCount(0);
      await expect(section(member.page, 'Roster')).toBeVisible();
      await expect(member.page.getByText('Captains manage members and invitations.', { exact: true })).toBeVisible(); // D-94 (3)

      await schedulePlan(owner.page, team, 'Empty Owls', '2026-12-20', '18:30', true);
      await syncRole(member.page, team, 'Co-Captain');
      await openTeamFromHome(member.page, team);
      await expectPrimary(member.page, 'Prepare Lineup');

      // Scorer: an empty saved lineup still starts; game-only changes happen at setup (D-24).
      await changeRole(owner.page, team, memberEmail, 'scorer');
      await syncRole(member.page, team, 'Scorer');
      await openTeamFromHome(member.page, team);
      await expectSections(member.page, ['Overview', 'Roster', 'Games']);
      await expectBadge(member.page, 'Scorer');
      await expectPrimary(member.page, 'Start Scoring');
      await expect(member.page.getByRole('button', { name: 'Schedule Game', exact: true })).toHaveCount(0);
      await expect(member.page.getByRole('button', { name: 'Prepare Lineup', exact: true })).toHaveCount(0);
      await expect(member.page.getByRole('heading', { name: 'Quick links' })).toHaveCount(0);
      await expect(member.page.getByText('Captains manage members and invitations.', { exact: true })).toBeVisible(); // D-94 (3)

      // Viewer: only View Game Summary or no action, never scoring or scheduling.
      await changeRole(owner.page, team, memberEmail, 'viewer');
      await syncRole(member.page, team, 'Viewer');
      await openTeamFromHome(member.page, team);
      await expectSections(member.page, ['Overview', 'Roster', 'Games']);
      await expectBadge(member.page, 'Viewer');
      await expectNoPrimary(member.page);
      await expect(member.page.getByRole('heading', { name: 'Quick links' })).toHaveCount(0);
      await expect(member.page.getByText('Captains manage members and invitations.', { exact: true })).toBeVisible(); // D-94 (3)

      const base = seasonGame({ id: `viewer-final-${nextSeq()}`, opponent: 'Final Owls', date: '2026-12-19', side: 'home', ours: [['K', 'K', 'K']], theirs: [0] });
      const final = { ...base, config: { ...base.config, teamName: team } };
      // D-87: the team's games are its cloud record by team ID (a same-name game restored on this device is not one of them), so the
      // Owner adds the Final game to the team (D-67) and the Viewer's device downloads it.
      await openTeamFromHome(owner.page, team);
      await section(owner.page, 'Games').click();
      await owner.page.getByLabel('Import games (JSON)').setInputFiles(gamesFile([final]));
      await expect(owner.page.getByRole('status').filter({ hasText: /^Imported / })).toContainText(`1 added to ${team}`);
      await expect.poll(() => cloudEvents(owner.page, final.config.id), { timeout: 30_000 }).toBe(final.events.length);
      await syncRole(member.page, team, 'Viewer');
      await openTeamFromHome(member.page, team);
      await expectPrimary(member.page, 'View Game Summary');
      for (const label of ['Schedule Game', 'Prepare Lineup', 'Start Scoring', 'Resume Scoring']) {
        await expect(member.page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
      }
      await tap(member.page, 'View Game Summary');
      await expect(member.page.getByText('Final', { exact: true })).toBeVisible();
    } finally {
      await owner.context.close(); await member.context.close();
    }
  });

  test('a Standard User Captain manages the roster, schedules a game and scores it', async ({ browser }) => {
    const ownerEmail = email('captain-owner'), captainEmail = email('standard-captain');
    const team = `Standard Captain ${nextSeq()}`;
    const owner = await device(browser), captain = await device(browser);
    try {
      await allow(owner.page, ownerEmail);
      await signIn(owner.page, ownerEmail);
      await makeCloudTeam(owner.page, team);
      const code = await invite(owner.page, team, captainEmail, 'owner');
      await join(captain.page, captainEmail, code, team, 'Captain');

      // Captain and League Admin are separate facts: this account does not create its own cloud teams.
      await openAccount(captain.page);
      const account = captain.page.getByRole('region', { name: 'League Admin' });
      await expect(account).toContainText('This account does not create its own cloud teams.');
      await expect(account.getByRole('list', { name: 'Teams you are Captain of' })).toContainText(team);

      await openTeamFromHome(captain.page, team);
      await expectBadge(captain.page, 'Captain');
      await expectSections(captain.page, ['Overview', 'Roster', 'Games', 'Access']);

      // Roster edit is saved on this device and then to the cloud.
      await section(captain.page, 'Roster').click();
      await tap(captain.page, '+ Add player');
      await captain.page.getByLabel('Player 4 name').fill('Dee');
      await captain.page.getByLabel('Player 4 number').fill('4');
      await tap(captain.page, 'Save team');
      await expect(captain.page.getByText('4 active of 4')).toBeVisible();
      await expect(captain.page.getByLabel('Player 4 name')).toHaveValue('Dee');

      // Scheduling is a Captain action; the new plan has the roster's default lineup.
      await section(captain.page, 'Games').click();
      await tap(captain.page, '+ Schedule a game');
      const editor = captain.page.getByRole('region', { name: 'Scheduled game' });
      await editor.getByLabel('Opponent').fill('Captain Owls');
      await editor.getByLabel('Game date').fill('2026-12-21');
      await editor.getByLabel('Time (optional)').fill('18:30');
      await tap(captain.page, 'Save scheduled game');
      await expect(captain.page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
      await expect(captain.page.getByRole('list', { name: 'Upcoming games' })).toContainText('Captain Owls');

      await section(captain.page, 'Overview').click();
      await expectPrimary(captain.page, 'Start Scoring');
      await startPreparedGame(captain.page, 'Captain Owls', '2026-12-21');
      await strikeout(captain.page);
      // B-219: the upload finishing removes the "Upload pending" pill and shrinks the header by a row. If that happens
      // between mouse-down and mouse-up, the Resume button moves out from under the pointer and the click is lost.
      // Wait for the settled state (as cloud-visual.spec.ts does) so this test exercises the Captain workflow, not that race.
      await expect(pill(captain.page)).toHaveText('Cloud Saved', { timeout: 30_000 });

      // The open non-Final game makes the dashboard's action Resume Scoring.
      await openTeamFromHome(captain.page, team);
      await expectPrimary(captain.page, 'Resume Scoring');
      await tap(captain.page, 'Resume Scoring');
      await expect(captain.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    } finally {
      await owner.context.close(); await captain.context.close();
    }
  });

  test('a Device_Team offers every local roster, lineup and scheduling action, with no Access section', async ({ page }) => {
    await openSetup(page);
    await importTeams(page, [SLUGGERS]);
    await tap(page, 'Manage teams & rosters');
    await tap(page, 'Edit Sluggers');

    await expect(page).toHaveURL(/#\/teams\/team-sluggers\/overview$/u);
    await expectSections(page, ['Overview', 'Roster', 'Games']);
    await expectBadge(page, 'On this device only'); // D-100
    await expectPrimary(page, 'Schedule Game');
    // #71: no Quick links panel; Schedule Game stays the main action and Roster a section. A Device_Team has no Access line (D-94 (3)).
    await expect(page.getByRole('heading', { name: 'Quick links' })).toHaveCount(0);
    await expect(section(page, 'Roster')).toBeVisible();
    await expect(page.getByText('Captains manage members and invitations.', { exact: true })).toHaveCount(0);

    await section(page, 'Roster').click();
    await tap(page, /^Edit player 1,/);
    await expect(page.getByLabel('Player 1 name')).toHaveValue('Ann');
    await expect(page.getByRole('button', { name: '+ Add player' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Saved lineups' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save team' })).toBeVisible();

    await section(page, 'Games').click();
    await expect(page.getByRole('button', { name: '+ Schedule a game' })).toBeVisible();

    await section(page, 'Overview').click();
    await tap(page, 'Schedule Game');
    await expect(page).toHaveURL(/#\/teams\/team-sluggers\/games$/u);
    await expect(page.getByRole('button', { name: '+ Schedule a game' })).toBeVisible();
    await expect(section(page, 'Access')).toHaveCount(0);
  });

  test('a Scorer starts and continues a team game offline from the dashboard', async ({ browser }) => {
    const ownerEmail = email('offline-owner'), scorerEmail = email('offline-scorer');
    const team = `Offline dashboard ${nextSeq()}`;
    const owner = await device(browser), scorer = await device(browser);
    try {
      await scorer.page.clock.install(); // D-81 (#96): the outage below lasts over two minutes
      await allow(owner.page, ownerEmail);
      await signIn(owner.page, ownerEmail);
      await makeCloudTeam(owner.page, team);
      await schedulePlan(owner.page, team, 'Offline Owls', '2026-12-22', '18:30');
      await openAccount(owner.page);
      await tap(owner.page, 'Sync now');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });

      const code = await invite(owner.page, team, scorerEmail, 'scorer');
      await join(scorer.page, scorerEmail, code, team, 'Scorer');
      await syncRole(scorer.page, team, 'Scorer');
      await openTeamFromHome(scorer.page, team);
      await expectBadge(scorer.page, 'Scorer');
      await expectPrimary(scorer.page, 'Start Scoring');

      await scorer.context.setOffline(true);
      // D-81 (#96): well past the old 30-second fresh-role window, the role verified in this sign-in session still starts the game.
      await scorer.page.clock.fastForward('02:05');
      await startPreparedGame(scorer.page, 'Offline Owls', '2026-12-22');
      await strikeout(scorer.page);

      // Offline, the dashboard still sees the open local game and resumes it.
      await openTeamFromHome(scorer.page, team);
      await expectPrimary(scorer.page, 'Resume Scoring');
      await tap(scorer.page, 'Resume Scoring');
      await expect(scorer.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await strikeout(scorer.page);
      await expect(scorer.page.locator('.saved-play-bar')).toBeVisible();
    } finally {
      await owner.context.close(); await scorer.context.close();
    }
  });
});
// v1.2.1 (WP-1): opening a game from a list never replaces this device's own plays (#89), and summaries never show a game the
// current account cannot read (#90). Both reproduce the independent audit's E3 and E4 and failed before the fix.
test.describe('v1.2.1 protect plays and private results', () => {
  test.describe.configure({ timeout: 300_000 });
  const downloadMine = async (page: Page): Promise<{ events: { id: string }[] }> => {
    await openAccount(page);
    const conflicts = page.getByRole('region', { name: 'Conflicts' });
    const download = page.waitForEvent('download');
    await conflicts.getByRole('button', { name: 'Download my version' }).click();
    const stream = await (await download).createReadStream();
    return JSON.parse(Buffer.concat(await stream.toArray()).toString('utf8'));
  };
  test('after an offline take-over, the Started card does not replace this device\'s plays, and Download my version stays this device\'s (#89)', async ({ browser }) => {
    const ownerEmail = email('guard-owner'), team = `Guard ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await allow(a.page, ownerEmail);
      await signIn(a.page, ownerEmail);
      await makeCloudTeam(a.page, team);
      await schedulePlan(a.page, team, 'Guard Owls', '2026-12-27');
      await openTeamFromHome(a.page, team);
      await startPreparedGame(a.page, 'Guard Owls', '2026-12-27');
      await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await a.context.setOffline(true); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
      // The same account takes over on a second device and records a different second play.
      await signIn(a2.page, ownerEmail);
      const games = a2.page.getByRole('region', { name: 'Games and sync' });
      await expect(games).toContainText('Scoring on another device', { timeout: 15_000 });
      a2.page.once('dialog', d => void d.accept()); await games.getByRole('button', { name: 'Take over scoring' }).click();
      await expect(a2.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await strikeout(a2.page); await expect(pill(a2.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await a.context.setOffline(false);
      await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
      const before = await downloadMine(a.page);
      expect(before.events).toHaveLength(2);
      // The detour: the team's Started card for the same game.
      await openTeamFromHome(a.page, team);
      await section(a.page, 'Games').click();
      // D-104 (3): another device now scores it, so the Started card reads Follow (it opens the Game page, as Open game did).
      await a.page.getByRole('list', { name: 'Started scheduled games' }).getByRole('button', { name: 'Follow' }).click();
      await expect(a.page.getByText('This device has plays for this game that the copy being opened does not have, so nothing was replaced.', { exact: false })).toBeVisible();
      const after = await downloadMine(a.page);
      expect(after.events.map(e => e.id)).toEqual(before.events.map(e => e.id));
    } finally {
      await a.context.close(); await a2.context.close();
    }
  });
  test('after sign-out, a same-named device team shows nothing of the account\'s open game (#90)', async ({ browser }) => {
    const ownerEmail = email('namesake-owner'), team = `Comets ${nextSeq()}`;
    const a = await device(browser);
    try {
      await allow(a.page, ownerEmail);
      await signIn(a.page, ownerEmail);
      await makeCloudTeam(a.page, team);
      await startFor(a.page, team, { opponent: 'Private Hawks', date: '2026-12-26' });
      await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      a.page.once('dialog', d => void d.accept());
      await openAccount(a.page); await tap(a.page, 'Sign out');
      await expect(a.page.getByRole('region', { name: 'Sign in' })).toBeVisible();
      await back(a.page);
      await expect(a.page.getByRole('heading', { name: 'Scorebook belongs to another account' })).toBeVisible();
      await tap(a.page, 'Set up a new game');
      await expect(a.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await makeTeam(a.page, team);   // a device team with the cloud team's name
      await tap(a.page, 'Manage teams & rosters');
      await tap(a.page, `Edit ${team}`);
      await expect(a.page.getByRole('heading', { name: team, exact: true })).toBeVisible();
      await expectPrimary(a.page, 'Schedule Game');   // not Resume Scoring for the other account's game
      await expect(a.page.locator('section[aria-labelledby="team-overview-heading"]')).not.toContainText('Private Hawks');
      await section(a.page, 'Games').click();
      await expect(a.page.locator('.team-dashboard')).toBeVisible();
      await expect(a.page.locator('.team-dashboard')).not.toContainText('Private Hawks');
      await a.page.reload();
      await expect(a.page.locator('.team-dashboard')).toBeVisible();
      await expect(a.page.locator('.team-dashboard')).not.toContainText('Private Hawks');
    } finally {
      await a.context.close();
    }
  });
});

// v1.2.4 (WP-3a): one record per game. A follower with the game open receives the Final within one sync (#98, reconciliation
// pilot check 6), and the Started card follows its game: it leaves when the game is discarded for the team and returns with a
// restore (#100, pilot check 8). Both failed before the change.
test.describe('v1.2.4 one record per game', () => {
  test.describe.configure({ timeout: 300_000 });
  const rpc = (page: Page, name: 'discard_game' | 'undiscard_game', body: Record<string, unknown>) => page.evaluate(async ([sim, fn, args]) => {
    const { accessToken } = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1')!);
    const response = await fetch(`${sim}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { apikey: 'x', Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
    });
    return response.ok && (await response.json()).ok === true;
  }, [SIM_URL, name, body] as const);
  const syncNow = async (page: Page) => {
    await openAccount(page);
    await tap(page, 'Sync now');
  };
  test('a follower with the game open shows Final within one sync, with no Resume (#98)', async ({ browser }) => {
    const ownerEmail = email('follow-owner'), team = `Follow ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await allow(a.page, ownerEmail);
      await signIn(a.page, ownerEmail);
      await makeCloudTeam(a.page, team);
      await startFor(a.page, team, { opponent: 'Follow Owls', date: '2026-12-28' });
      await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // The same account follows on a second device, with the game open.
      await signIn(a2.page, ownerEmail);
      await tap(a2.page, 'Sync now');
      await goHome(a2.page);
      const live = a2.page.getByRole('list', { name: 'In progress' }).getByRole('listitem').filter({ hasText: 'Follow Owls' });
      await expect(live).toBeVisible({ timeout: 30_000 });
      await live.getByRole('button', { name: 'Follow' }).click();
      await expect(a2.page.getByRole('region', { name: 'Game page' })).toBeVisible();
      await expect(a2.page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
      // The scorer ends the game.
      await tap(a.page, 'Game ⋯');
      const dlg = a.page.getByRole('dialog');
      await dlg.getByRole('button', { name: 'End game', exact: true }).click();
      await dlg.getByRole('button', { name: /^Keep actual score/ }).click(); await dlg.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
      await dlg.getByRole('button', { name: 'End Game', exact: true }).click();
      await expect(a.page.getByText('Final', { exact: true })).toBeVisible();
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // One sync on the follower.
      await syncNow(a2.page);
      await back(a2.page);
      await expect(a2.page.getByText('Final', { exact: true })).toBeVisible({ timeout: 30_000 });
      await goHome(a2.page);
      await expect(a2.page.getByText('No games in progress.')).toBeVisible();
      await expect(a2.page.getByRole('list', { name: 'Recent scores' })).toContainText('Follow Owls');
    } finally {
      await a.context.close(); await a2.context.close();
    }
  });
  test('the Started card leaves when its game is discarded for the team and returns when it is restored (#100)', async ({ browser }) => {
    const ownerEmail = email('started-owner'), team = `Started ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await allow(a.page, ownerEmail);
      await signIn(a.page, ownerEmail);
      await makeCloudTeam(a.page, team);
      await schedulePlan(a.page, team, 'Card Owls', '2026-12-28');
      await openTeamFromHome(a.page, team);
      await startPreparedGame(a.page, 'Card Owls', '2026-12-28');
      await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      const gameId = await activeId(a.page);
      // The other device sees the live game under Started.
      await signIn(a2.page, ownerEmail);
      await tap(a2.page, 'Sync now');
      await expect(a2.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(team, { timeout: 30_000 });
      await openTeamFromHome(a2.page, team);
      await section(a2.page, 'Games').click();
      await expect(a2.page.getByRole('list', { name: 'Started scheduled games' })).toContainText('Card Owls', { timeout: 30_000 });
      // Discarded for the team: after one sync the card leaves Started (and is not under Upcoming).
      expect(await rpc(a.page, 'discard_game', { p_game_id: gameId, p_expected_version: await cloudEvents(a.page, gameId) })).toBe(true);
      await syncNow(a2.page);
      await openTeamFromHome(a2.page, team);
      await section(a2.page, 'Games').click();
      await expect(a2.page.getByRole('list', { name: 'Started scheduled games' })).toHaveCount(0, { timeout: 30_000 });
      await expect(a2.page.getByText('No upcoming games.', { exact: false })).toBeVisible();
      // Restored: the card comes back with its game.
      expect(await rpc(a.page, 'undiscard_game', { p_game_id: gameId })).toBe(true);
      await syncNow(a2.page);
      await openTeamFromHome(a2.page, team);
      await section(a2.page, 'Games').click();
      await expect(a2.page.getByRole('list', { name: 'Started scheduled games' })).toContainText('Card Owls', { timeout: 30_000 });
    } finally {
      await a.context.close(); await a2.context.close();
    }
  });
});

test('#100: a signed-out device can reopen a live scheduled game and its Final leaves Started', async ({ page }) => {
  await openSetup(page);
  await importTeams(page, [SLUGGERS]);
  await tap(page, 'Manage teams & rosters');
  await tap(page, 'Edit Sluggers');
  await section(page, 'Games').click();
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill('Local Owls');
  await editor.getByLabel('Game date').fill('2026-12-28');
  await tap(page, 'Save scheduled game');
  await section(page, 'Overview').click();
  await startPreparedGame(page, 'Local Owls', '2026-12-28');
  const id = await activeId(page);
  await strikeout(page);

  await page.goto('/#/teams/team-sluggers/games');
  const started = page.getByRole('list', { name: 'Started scheduled games' });
  await started.getByRole('button', { name: 'Open game' }).click();
  await expect(page.getByRole('region', { name: 'Game page' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  expect(await activeId(page)).toBe(id);
  await tap(page, 'Game ⋯');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'End game', exact: true }).click();
  await dialog.getByRole('button', { name: /^Keep actual score/ }).click();
  await dialog.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
  await dialog.getByRole('button', { name: 'End Game', exact: true }).click();
  await expect(page.getByText('Final', { exact: true })).toBeVisible();

  await page.goto('/#/teams/team-sluggers/games');
  await expect(started).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Team games' }).getByText(/(?:Win|Loss|Tie) \d+–\d+/u)).toBeVisible();
});
