// v1.2.2 (WP-2): a prepared game starts once, as prepared. #94 its team, opponent, date and side are fixed at Setup and changing
// them means Start as an unscheduled game; #60 (D-82) a refresh restores the prepared lineup and plan link, never sample players;
// #95 Start Quick Game opens an empty setup and the prepared setup stays reachable from its plan; #96 (D-81) a start after two
// minutes offline works from Home under the role verified in this sign-in session; #97 (D-68) Save scheduled game names the
// other draft changes it saves.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, openAccount, pill, signIn, SIM_URL, strikeout } from './cloud-support.ts';
import { batters, names, toConfirm, toLineup } from './setup-helpers.ts';
import { rowAction, tap } from './support.ts';

async function cloudTeam(page: Page, team: string) {
  await makeTeam(page, team);
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
async function openTeam(page: Page, team: string, section: 'Games' | 'Roster' | 'Access' | 'Overview') {
  // App_Nav is not shown on Setup or in a game; the brand link goes Home from anywhere.
  await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('listitem').filter({ hasText: team }).getByRole('button', { name: `Open ${team}` }).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: section, exact: true }).click();
}
async function schedule(page: Page, opponent: string, date: string) {
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill(opponent);
  await editor.getByLabel('Game date').fill(date);
  await tap(page, 'Save scheduled game');
  await expect(page.getByRole('list', { name: 'Upcoming games' })).toContainText(opponent);
}
const upcoming = (page: Page) => page.getByRole('list', { name: 'Upcoming games' });
const SAMPLE = ['Mike', 'Giovanni', 'Chris'];

test.describe('v1.2.2 prepared games start once, as prepared', () => {
  test.describe.configure({ timeout: 240_000 });

  test('#94: Retry save links the original game and accepts a play while the start is in flight', async ({ browser }) => {
    const captain = email('retry'), team = `Retry ${nextSeq()}`;
    const { page, context } = await device(browser);
    let release!: () => void;
    const held = new Promise<void>(done => { release = done; });
    try {
      await allow(page, captain);
      await signIn(page, captain);
      await cloudTeam(page, team);
      await openTeam(page, team, 'Games');
      await schedule(page, 'Retry Owls', '2026-12-30');
      await upcoming(page).getByRole('button', { name: 'Start scoring', exact: true }).click();
      await toConfirm(page);
      await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();

      const rpc = `${SIM_URL}/rest/v1/rpc/start_scheduled_game`;
      const starts: { p_config: { id: string }; p_team_id: string; p_plan_id: string }[] = [];
      await page.route(rpc, async route => {
        if (route.request().method() === 'POST') {
          starts.push(route.request().postDataJSON());
          await held;
        }
        await route.continue();
      });
      // Abort the whole first game transaction, including the queued binding write, exactly once.
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
          const request = put.call(this, value, key);
          if (this.name === 'snapshots' && key === 'active') {
            IDBObjectStore.prototype.put = put;
            this.transaction.abort();
          }
          return request;
        };
      });
      await tap(page, 'Start game →');
      await expect(page.getByRole('button', { name: 'Retry save' })).toBeVisible();
      expect(starts).toHaveLength(0);
      await tap(page, 'Retry save');
      await expect.poll(() => starts.length).toBe(1);
      const id = await activeId(page);
      expect(starts[0].p_config.id).toBe(id);
      await strikeout(page);
      await expect(pill(page)).not.toHaveText('Cloud Saved');
      release();
      await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      expect(await cloudEvents(page, id)).toBe(1);
      const rows = await page.evaluate(async ([sim, teamId]) => {
        const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1')!);
        const headers = { apikey: 'x', Authorization: `Bearer ${session.accessToken}` };
        const read = async (query: string) => (await fetch(`${sim}/rest/v1/${query}&team_id=eq.${teamId}`, { headers })).json();
        return { games: await read('games?select=id'), plans: await read('scheduled_games?select=plan_id,started_game_id') };
      }, [SIM_URL, starts[0].p_team_id] as const);
      expect(rows).toEqual({ games: [{ id }], plans: [{ plan_id: starts[0].p_plan_id, started_game_id: id }] });
    } finally { release(); await context.close(); }
  });

  test('#94 #60 #95: fixed identity, refresh keeps the prepared lineup, Quick Game starts clean, unscheduled start leaves the plan', async ({ browser }) => {
    const captain = email('prepared'), team = `Prepared ${nextSeq()}`;
    const a = await device(browser);
    try {
      await allow(a.page, captain);
      await signIn(a.page, captain);
      await cloudTeam(a.page, team);
      await openTeam(a.page, team, 'Games');
      await schedule(a.page, 'Pinned Owls', '2026-12-30');
      await schedule(a.page, 'Other Owls', '2026-12-29');
      const startPlan = (opponent: string) => upcoming(a.page).getByRole('listitem').filter({ hasText: opponent }).getByRole('button', { name: 'Start scoring', exact: true }).click();
      await startPlan('Pinned Owls');

      // #94: the plan's team, opponent, date and side are fixed; a Captain may edit the plan or start unscheduled.
      await expect(a.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await expect(a.page.getByLabel('Opponent')).toHaveValue('Pinned Owls');
      await expect(a.page.getByLabel('Opponent')).toHaveAttribute('readonly', '');
      await expect(a.page.getByLabel('Game date')).toHaveAttribute('readonly', '');
      await expect(a.page.getByLabel('Playing for')).toBeDisabled();
      await expect(a.page.getByRole('group', { name: 'We are' }).getByRole('button', { name: 'Home · bat bottom' })).toBeDisabled();
      await expect(a.page.getByRole('button', { name: 'Edit the scheduled game' })).toBeVisible();
      await expect(a.page.getByRole('button', { name: 'Start as an unscheduled game' })).toBeVisible();

      // Today's lineup still changes (D-24): Cy goes to the bench.
      await toLineup(a.page);
      await rowAction(a.page, 'Move Cy to bench');
      expect(await names(batters(a.page))).toEqual(['Ann', 'Bo']);

      // #60: a refresh at Lineup restores the prepared lineup and plan link; never the sample players.
      await a.page.reload();
      await expect(a.page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible();
      await expect.poll(() => names(batters(a.page))).toEqual(['Ann', 'Bo']);
      for (const sample of SAMPLE) expect(await names(batters(a.page))).not.toContain(sample);
      await tap(a.page, '← Game');
      await expect(a.page.getByLabel('Opponent')).toHaveValue('Pinned Owls');
      await expect(a.page.getByLabel('Opponent')).toHaveAttribute('readonly', '');

      await openTeam(a.page, team, 'Games');
      await startPlan('Other Owls');
      await a.page.reload();
      await expect(a.page.getByLabel('Opponent')).toHaveValue('Other Owls');
      await toLineup(a.page);
      expect(await names(batters(a.page))).toEqual(['Ann', 'Bo', 'Cy']);

      // #95: Home → Start Quick Game opens an empty setup: no opponent, no plan link.
      await a.page.locator('a.brand').click();
      await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await tap(a.page, 'Start Quick Game');
      await expect(a.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await expect(a.page.getByLabel('Opponent')).toHaveValue('');
      await expect(a.page.getByLabel('Opponent')).not.toHaveAttribute('readonly', '');
      await expect(a.page.getByRole('button', { name: 'Start as an unscheduled game' })).toHaveCount(0);
      await a.page.reload();
      await expect(a.page.getByLabel('Opponent')).toHaveValue('');
      await expect(a.page.getByLabel('Opponent')).not.toHaveAttribute('readonly', '');
      await expect(a.page.getByRole('button', { name: 'Start as an unscheduled game' })).toHaveCount(0);

      // The abandoned prepared setup is still reachable from its plan, restored from the Setup draft.
      await openTeam(a.page, team, 'Games');
      await startPlan('Pinned Owls');
      await expect(a.page.getByLabel('Opponent')).toHaveValue('Pinned Owls');
      await toLineup(a.page);
      expect(await names(batters(a.page))).toEqual(['Ann', 'Bo']);

      // Changing the date means Start as an unscheduled game: the game cannot start as that plan.
      await tap(a.page, '← Game');
      a.page.once('dialog', d => void d.accept());
      await tap(a.page, 'Start as an unscheduled game');
      await expect(a.page.getByLabel('Opponent')).not.toHaveAttribute('readonly', '');
      await a.page.getByLabel('Game date').fill('2026-12-31');
      await toConfirm(a.page);
      await a.page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
      await tap(a.page, 'Start game →');
      await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await openTeam(a.page, team, 'Games');
      await expect(upcoming(a.page)).toContainText('Pinned Owls');
      await expect(upcoming(a.page).getByRole('listitem').filter({ hasText: 'Pinned Owls' }).getByRole('button', { name: 'Start scoring', exact: true })).toBeVisible();
      await expect(a.page.getByRole('list', { name: 'Started scheduled games' })).toHaveCount(0);
    } finally { await a.context.close(); }
  });

  test('#60: a revoked draft and its notice never disclose schedule details across accounts', async ({ browser }) => {
    const captain = email('private-captain'), scorer = email('private-scorer'), other = email('private-other');
    // Never today: a cleared Setup shows today's date, so a fixed date fails this check on that day (CI run 52654066262).
    // Two days ahead (UTC, as the devices are) also survives a run that crosses midnight.
    const team = `Private ${nextSeq()}`, opponent = 'Private Owls', date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const owner = await device(browser), shared = await device(browser);
    const { page } = shared;
    try {
      await allow(owner.page, captain);
      await signIn(owner.page, captain);
      await cloudTeam(owner.page, team);
      await openTeam(owner.page, team, 'Games');
      await schedule(owner.page, opponent, date);
      await openAccount(owner.page);
      await tap(owner.page, 'Sync now');
      await expect(pill(owner.page)).toHaveText('Cloud Saved');
      await tap(owner.page, 'Team access');
      await owner.page.getByLabel('Their email').fill(scorer);
      await tap(owner.page, 'Create invitation');
      const invite = await owner.page.getByLabel('Code to send').inputValue();

      await allow(page, scorer, false);
      await signIn(page, scorer);
      await page.getByLabel('Invitation code').fill(invite);
      await tap(page, 'Join', { exact: true });
      await tap(page, 'Join this team');
      await expect(page.getByText(`You joined ${team} as Scorer.`)).toBeVisible();
      await openTeam(page, team, 'Games');
      await upcoming(page).getByRole('button', { name: 'Start scoring', exact: true }).click();
      await expect(page.getByLabel('Opponent')).toHaveValue(opponent);
      await page.reload();
      await expect(page.getByLabel('Opponent')).toHaveValue(opponent);

      await owner.page.bringToFront();
      // The Access section fetches members when it opens; the one opened for the invitation predates the join.
      await openAccount(owner.page);
      await tap(owner.page, 'Team access');
      const member = owner.page.locator('.team-access').getByRole('listitem').filter({ hasText: scorer });
      await expect(member).toBeVisible();
      owner.page.once('dialog', d => void d.accept());
      await member.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(owner.page.getByText('Member removed.')).toBeVisible();
      await page.bringToFront();
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      const lost = page.getByText('The saved setup is no longer available.', { exact: false });
      await expect(lost).toBeVisible({ timeout: 35_000 });
      const expectPrivateSetupCleared = async () => {
        await expect(page.getByLabel('Opponent')).toHaveValue('');
        await expect(page.getByLabel('Game date')).not.toHaveValue(date);
        await expect(page.locator('main')).not.toContainText(opponent);
        await expect(page.getByRole('button', { name: 'Start as an unscheduled game' })).toHaveCount(0);
      };
      await expectPrivateSetupCleared();

      // Use the same mounted page for sign-out and the other account.
      await openAccount(page);
      page.once('dialog', d => void d.accept());
      await tap(page, 'Sign out');
      await expect(page.getByRole('region', { name: 'Sign in' })).toBeVisible();
      await page.evaluate(() => { window.location.hash = '#/setup'; });
      await expectPrivateSetupCleared();
      await expect(lost).toHaveCount(0);

      await allow(page, other, false);
      await openAccount(page);
      await page.getByLabel('Email').fill(other);
      await tap(page, 'Email me a code');
      await expect(page.getByLabel('6-digit code')).toBeVisible();
      const { code } = await (await page.request.get(`${SIM_URL}/__sim/otp?email=${encodeURIComponent(other)}`)).json();
      await page.getByLabel('6-digit code').fill(code);
      await tap(page, 'Sign in', { exact: true });
      await expect(page.getByText(`Signed in as ${other}`)).toBeVisible();
      await page.evaluate(() => { window.location.hash = '#/setup'; });
      await expectPrivateSetupCleared();
      await expect(lost).toHaveCount(0);
    } finally { await owner.context.close(); await shared.context.close(); }
  });

  test('#96: a cached team role in a new sign-in shows the read-only state before Setup', async ({ browser }) => {
    const captain = email('recheck'), team = `Recheck ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await allow(page, captain);
      await signIn(page, captain);
      await cloudTeam(page, team);
      await openTeam(page, team, 'Games');
      await schedule(page, 'Recheck Owls', '2026-12-30');
      await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Overview' }).click();
      await expect(page.getByRole('button', { name: 'Start Scoring', exact: true })).toBeVisible();

      // Keep the app shell online and prevent the new synthetic sign-in from reaching the role endpoint.
      const api = `${SIM_URL}/rest/v1/**`;
      await page.route(api, route => route.abort());
      await page.evaluate(() => {
        const key = 'scorekeeper-cloud-session-1', session = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...session, signInId: `${session.signInId}-new` }));
      });
      await page.reload();
      const connect = page.getByText('Connect to confirm scoring access for this team before starting a game.', { exact: true });
      await expect(connect).toBeVisible();
      await expect(page.getByRole('button', { name: 'Start Scoring', exact: true })).toHaveCount(0);
      await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games' }).click();
      await expect(connect).toBeVisible();
      await expect(upcoming(page).getByRole('button', { name: 'Start scoring', exact: true })).toHaveCount(0);

      await page.unroute(api);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await upcoming(page).getByRole('button', { name: 'Start scoring', exact: true }).click({ timeout: 30_000 });
      await expect(page.getByLabel('Opponent')).toHaveValue('Recheck Owls');
    } finally { await context.close(); }
  });

  test('#96 (D-81): two minutes offline, a Captain starts a team game from Home; it waits for the team to confirm, then uploads', async ({ browser }) => {
    const captain = email('offline-home'), team = `Field ${nextSeq()}`;
    const a = await device(browser);
    try {
      await a.page.clock.install();
      await allow(a.page, captain);
      await signIn(a.page, captain);
      await cloudTeam(a.page, team);
      await a.context.setOffline(true);
      await a.page.clock.fastForward('02:05');
      await a.page.locator('a.brand').click();
      await tap(a.page, 'Start Quick Game');
      const value = await a.page.getByLabel('Playing for').locator('option', { hasText: team }).getAttribute('value');
      await a.page.getByLabel('Playing for').selectOption(value!);
      await a.page.getByLabel('Opponent').fill('Field Owls'); await a.page.getByLabel('Game date').fill('2026-12-30');
      await toConfirm(a.page);
      await a.page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
      await tap(a.page, 'Start game →');
      await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await expect(a.page.getByText('read-only here')).toHaveCount(0);
      await a.page.getByRole('button', { name: /^K\b/ }).click();
      await expect(a.page.getByText(/Upload pending · Waiting for the team to confirm this game/u).first()).toBeVisible();
      await a.context.setOffline(false);
      await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    } finally { await a.context.close(); }
  });

  test('#97 (D-68): Save scheduled game lists the other draft changes it saves; with none, nothing extra is shown', async ({ browser }) => {
    const captain = email('disclose'), team = `Disclose ${nextSeq()}`;
    const a = await device(browser);
    try {
      await allow(a.page, captain);
      await signIn(a.page, captain);
      await cloudTeam(a.page, team);
      await openTeam(a.page, team, 'Games');
      await tap(a.page, '+ Schedule a game');
      await expect(a.page.getByRole('note', { name: 'Other changes saved with the game' })).toHaveCount(0);
      await tap(a.page, 'Cancel');
      // A roster change waits in the draft; Save scheduled game will save it too, so it is named first.
      await a.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
      await tap(a.page, '+ Add player');
      await a.page.getByLabel('Player 4 name').fill('Zed');
      await a.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
      await tap(a.page, '+ Schedule a game');
      const note = a.page.getByRole('note', { name: 'Other changes saved with the game' });
      await expect(note).toContainText('Save scheduled game also saves these team changes:');
      await expect(note).toContainText('Added Zed');
      const editor = a.page.getByRole('region', { name: 'Scheduled game' });
      await editor.getByLabel('Opponent').fill('Told Owls');
      await editor.getByLabel('Game date').fill('2026-12-30');
      await tap(a.page, 'Save scheduled game');
      await expect(upcoming(a.page)).toContainText('Told Owls');
      await expect(a.page.getByRole('note', { name: 'Other changes saved with the game' })).toHaveCount(0);
      // D-68 unchanged: the whole draft, Zed included, was saved with the game.
      await expect(a.page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    } finally { await a.context.close(); }
  });
});
