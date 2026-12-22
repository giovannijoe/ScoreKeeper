// Older clients saved private rule profiles. Keep exact versions available for existing schedules.
import { expect, test } from '@playwright/test';
import { SEED_PROFILES } from '../../src/domain/profiles.ts';
import { tap } from './support.ts';
import { allow, device, email, makeTeam, nextSeq, openAccount, openSetupFromHome, signIn, SIM_URL } from './cloud-support.ts';

const teamIdOf = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise<string>(resolve => {
  const o = indexedDB.open('diamond-ledger-v4');
  o.onsuccess = () => { const r = o.result.transaction('teams', 'readonly').objectStore('teams').getAll(); r.onsuccess = () => { o.result.close(); resolve((r.result as { team: { teamId: string } }[])[0].team.teamId); }; };
}));
const profileStoreSize = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise<number>(resolve => {
  const o = indexedDB.open('diamond-ledger-v4');
  o.onsuccess = () => { const r = o.result.transaction('profiles', 'readonly').objectStore('profiles').count(); r.onsuccess = () => { o.result.close(); resolve(r.result); }; };
}));

test.describe('Team league profiles', () => {
  test.describe.configure({ timeout: 180_000 });
  test('legacy team profiles stay out of new-game pickers and still resolve an existing schedule', async ({ browser }) => {
    const owner = email('owner'), mate = email('mate'), team = `Hawks ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await openAccount(a.page); await expect(a.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · Captain`);
    // Profiles the team already holds in the cloud (saved by an earlier version): two versions of one league and a second league.
    const teamId = await teamIdOf(a.page);
    const profiles = [{ ...SEED_PROFILES[0], profileId: 'thursday-league', version: 1, name: 'Thursday league' }, { ...SEED_PROFILES[0], profileId: 'thursday-league', version: 2, name: 'Thursday league (2027 tweaks)' }, { ...SEED_PROFILES[0], profileId: 'friday-night', version: 1, name: 'Friday night' }];
    const statuses = await a.page.evaluate(async ([sim, id, list]) => {
      const s = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
      return Promise.all((list as unknown[]).map(async p => (await fetch(`${sim}/rest/v1/rpc/add_profile_version`, { method: 'POST', headers: { apikey: 'x', Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_team_id: id, p_profile: p }) })).status));
    }, [SIM_URL, teamId, profiles] as const);
    expect(statuses).toEqual([200, 200, 200]);
    await a.page.getByRole('button', { name: 'Team access' }).click();
    await a.page.getByLabel('Their email').fill(mate); await a.page.getByLabel('Invite as').selectOption('viewer');
    await tap(a.page, 'Create invitation');
    const code = await a.page.getByLabel('Code to send').inputValue();
    await openAccount(a.page);
    await tap(a.page, 'Sync now');
    await signIn(b.page, mate);
    await b.page.getByLabel('Invitation code').fill(code); await tap(b.page, 'Join');
    await expect(b.page.getByRole('group', { name: 'Confirm joining' })).toContainText('You are joining'); await tap(b.page, 'Join this team');
    await expect(b.page.getByText(/^You joined /)).toBeVisible();
    for (const page of [b.page, a.page]) {
      await openSetupFromHome(page);
      const value = await page.getByLabel('Playing for').locator('option', { hasText: team }).getAttribute('value');
      await page.getByLabel('Playing for').selectOption(value!);
      await page.getByLabel('Opponent').fill('Northside Owls'); await page.getByLabel('Game date').fill('2026-11-29');
      await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
      const choose = page.getByLabel('League profile');

      await expect(choose.locator('option', { hasText: 'Thursday league' })).toHaveCount(0);
      await expect(choose.locator('option', { hasText: 'Friday night' })).toHaveCount(0);
      await expect(choose.locator('option', { hasText: SEED_PROFILES[0].name })).toBeAttached();
    }
    const scheduled = await a.page.evaluate(async ([sim, teamId]) => {
      const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null');
      const headers = { apikey: 'x', Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' };
      const players = await (await fetch(`${sim}/rest/v1/team_players?select=player_id&team_id=eq.${teamId}`, { headers })).json();
      const date = new Date();
      const p_game_date = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const res = await fetch(`${sim}/rest/v1/rpc/save_scheduled_game`, { method: 'POST', headers, body: JSON.stringify({
        p_team_id: teamId, p_plan_id: 'old-plan', p_expected_row_version: 0, p_opponent: 'Legacy Owls',
        p_game_date, p_game_time: '', p_side: 'away', p_profile_id: 'thursday-league', p_profile_version: 1,
        p_lineup: players.map((p: { player_id: string }) => p.player_id), p_bench: [], p_not_attending: [],
      }) });
      return res.json();
    }, [SIM_URL, teamId] as const);
    expect(scheduled).toMatchObject({ ok: true });
    await a.page.goto('./#/account'); await tap(a.page, 'Sync now');
    await a.page.locator('a.brand').click();
    await tap(a.page, `Open ${team}`);
    await a.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
    await tap(a.page, 'Start scoring', { exact: true });
    await tap(a.page, 'Next · lineup →'); await tap(a.page, 'Next · confirm league rules →');
    await expect(a.page.getByRole('paragraph').filter({ hasText: 'Scheduled rules: Thursday league · v1' })).toBeVisible();
    expect(await profileStoreSize(b.page), 'nothing from the cloud is written to the device profile list').toBe(0);
    await a.context.close(); await b.context.close();
  });
});
