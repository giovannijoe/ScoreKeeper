// v1.3.4 Task 6 (#125, D-110, Requirement 36): the Started card's ⋯ menu on a phone.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { activeId, cloudEvents, device, email, nextSeq, pill, SIM_URL, strikeout } from './cloud-support.ts';
import { invite, join, openTeamFromHome, schedulePlan, startPreparedGame, syncedCloudTeam, syncNow, teamSection } from './v13x-support.ts';

const OFFLINE = 'The cloud cannot be reached. Removing or linking a started scheduled game needs the team cloud, so try again when you are online.';
const started = (page: Page) => page.getByRole('list', { name: 'Started scheduled games' });
const menuNamed = (page: Page, opponent: string) => started(page).getByLabel(`Manage started game against ${opponent}`);

async function openGames(page: Page, team: string) {
  await openTeamFromHome(page, team);
  await teamSection(page, 'Games').click();
}
async function openStartedMenu(page: Page, opponent: string) {
  const summary = menuNamed(page, opponent);
  await expect(summary).toBeVisible();
  if (!(await summary.evaluate(el => (el.closest('details') as HTMLDetailsElement).open))) await summary.click();
  return summary;
}

type Target = { id: string; opponent: string; date: string };
/** A second team game for the link list. Its config starts from the real cloud game so the simulator's validation stays representative. */
async function createCloudGame(page: Page, teamId: string, sourceId: string, target: Target): Promise<void> {
  const result = await page.evaluate(async ({ sim, teamId, sourceId, target }) => {
    const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null') as { accessToken?: string } | null;
    if (!session?.accessToken) return { ok: false, detail: 'no cloud session' };
    const headers = { apikey: 'x', Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' };
    const read = await fetch(`${sim}/rest/v1/games?select=config&id=eq.${encodeURIComponent(sourceId)}`, { headers });
    const rows = await read.json() as { config?: Record<string, unknown> }[];
    if (!read.ok || !rows[0]?.config) return { ok: false, detail: `could not read source game: ${read.status}` };
    const config = { ...rows[0].config, id: target.id, opponent: target.opponent, date: target.date };
    const response = await fetch(`${sim}/rest/v1/rpc/create_game`, {
      method: 'POST', headers,
      body: JSON.stringify({ p_team_id: teamId, p_config: config, p_device_id: 'link-target-device' }),
    });
    const body = await response.json() as { ok?: boolean };
    return { ok: response.ok && body.ok === true, detail: JSON.stringify(body) };
  }, { sim: SIM_URL, teamId, sourceId, target });
  expect(result.ok, result.detail).toBe(true);
}

async function scheduledRowPointsTo(page: Page, teamId: string, gameId: string): Promise<boolean> {
  return page.evaluate(async ({ sim, teamId, gameId }) => {
    const session = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1') ?? 'null') as { accessToken?: string } | null;
    const response = await fetch(`${sim}/rest/v1/scheduled_games?select=started_game_id&team_id=eq.${encodeURIComponent(teamId)}`, {
      headers: { apikey: 'x', Authorization: `Bearer ${session?.accessToken ?? ''}` },
    });
    const rows = await response.json() as { started_game_id: string | null }[];
    return response.ok && rows.some(row => row.started_game_id === gameId);
  }, { sim: SIM_URL, teamId, gameId });
}

test.describe('v1.3.4 Started scheduled-game menu', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a Co-Captain sees ⋯ and both actions; offline they are disabled with the reason; a Scorer sees no menu', async ({ browser }) => {
    const ownerEmail = email('started-owner'), coEmail = email('started-co'), scorerEmail = email('started-scorer');
    const team = `Started roles ${nextSeq()}`;
    const owner = await device(browser), co = await device(browser), scorer = await device(browser);
    try {
      await syncedCloudTeam(owner.page, ownerEmail, team);
      const coCode = await invite(owner.page, coEmail, 'co_captain');
      const scorerCode = await invite(owner.page, scorerEmail, 'scorer');
      await join(co.page, coEmail, coCode, team, 'Co-Captain');
      await join(scorer.page, scorerEmail, scorerCode, team, 'Scorer');
      await syncNow(co.page); await syncNow(scorer.page);

      await schedulePlan(owner.page, team, 'Menu Owls', '2026-12-20');
      await startPreparedGame(owner.page, team, 'Menu Owls');
      await strikeout(owner.page);
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await syncNow(co.page); await syncNow(scorer.page);

      await openGames(co.page, team);
      await expect(started(co.page)).toContainText('Menu Owls');
      await openStartedMenu(co.page, 'Menu Owls');
      await expect(started(co.page).getByRole('button', { name: 'Remove from schedule', exact: true })).toBeVisible();
      await expect(started(co.page).getByRole('button', { name: 'Link to a different game', exact: true })).toBeVisible();

      await co.context.setOffline(true);
      await openGames(co.page, team);
      await openStartedMenu(co.page, 'Menu Owls');
      const remove = started(co.page).getByRole('button', { name: 'Remove from schedule', exact: true });
      const link = started(co.page).getByRole('button', { name: 'Link to a different game', exact: true });
      await expect(remove).toBeDisabled();
      await expect(link).toBeDisabled();
      const reason = started(co.page).getByText(OFFLINE, { exact: true });
      await expect(reason).toBeVisible();
      await expect(remove).toHaveAttribute('aria-describedby', (await reason.getAttribute('id'))!);
      await expect(link).toHaveAttribute('aria-describedby', (await reason.getAttribute('id'))!);

      await openGames(scorer.page, team);
      await expect(started(scorer.page)).toContainText('Menu Owls');
      await expect(menuNamed(scorer.page, 'Menu Owls')).toHaveCount(0);
    } finally {
      await owner.context.close(); await co.context.close(); await scorer.context.close();
    }
  });

  test('Remove from schedule confirms, removes only the Started entry, and keeps the game and its plays', async ({ browser }) => {
    const ownerEmail = email('started-remove'), team = `Started remove ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await syncedCloudTeam(owner.page, ownerEmail, team);
      await schedulePlan(owner.page, team, 'Remove Owls', '2026-12-20');
      await startPreparedGame(owner.page, team, 'Remove Owls');
      await strikeout(owner.page);
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      const gameId = await activeId(owner.page);
      await openGames(owner.page, team);
      await openStartedMenu(owner.page, 'Remove Owls');

      let message = '';
      const mutationIds: unknown[] = [];
      owner.page.on('request', request => {
        if (!request.url().includes('/rpc/manage_started_scheduled_game')) return;
        const body = request.postDataJSON() as { p_mutation_id?: unknown } | null;
        mutationIds.push(body?.p_mutation_id);
      });
      owner.page.once('dialog', dialog => { message = dialog.message(); void dialog.accept(); });
      await started(owner.page).getByRole('button', { name: 'Remove from schedule', exact: true }).click();
      await expect.poll(() => message).toContain("The game and its plays stay in the team's games.");
      await expect(started(owner.page)).toHaveCount(0, { timeout: 30_000 });
      await expect(owner.page.getByRole('list', { name: 'In progress' })).toContainText('Remove Owls');
      expect(await cloudEvents(owner.page, gameId)).toBe(1);
      expect(mutationIds).toHaveLength(1);
      expect(mutationIds[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/u);
    } finally {
      await owner.context.close();
    }
  });

  test('Link to a different game lists this date first and repoints the Started entry', async ({ browser }) => {
    const ownerEmail = email('started-link'), team = `Started link ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await syncedCloudTeam(owner.page, ownerEmail, team);
      await schedulePlan(owner.page, team, 'Link Plan Owls', '2026-12-20');
      const teamId = new URL(owner.page.url()).hash.match(/#\/teams\/([^/]+)/)?.[1];
      expect(teamId).toBeTruthy();
      await startPreparedGame(owner.page, team, 'Link Plan Owls');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      const sourceId = await activeId(owner.page);
      const other: Target = { id: `link-other-${nextSeq()}`, opponent: 'Other Date Owls', date: '2026-12-21' };
      const same: Target = { id: `link-same-${nextSeq()}`, opponent: 'Same Date Owls', date: '2026-12-20' };
      await createCloudGame(owner.page, decodeURIComponent(teamId!), sourceId, other);
      await createCloudGame(owner.page, decodeURIComponent(teamId!), sourceId, same);

      await openGames(owner.page, team);
      await openStartedMenu(owner.page, 'Link Plan Owls');
      await started(owner.page).getByRole('button', { name: 'Link to a different game', exact: true }).click();
      const dialog = owner.page.getByRole('dialog', { name: 'Link to a different game' });
      await expect(dialog).toBeVisible();
      const targets = dialog.getByRole('list', { name: 'Games to link' }).getByRole('button');
      await expect(targets).toHaveCount(2);
      const labels = await targets.allTextContents();
      expect(labels[0]).toContain('Same Date Owls');
      expect(labels[0]).toContain('2026-12-20');
      expect(labels[1]).toContain('Other Date Owls');
      expect(labels.join(' ')).not.toContain('Link Plan Owls');

      await targets.first().click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => scheduledRowPointsTo(owner.page, decodeURIComponent(teamId!), same.id)).toBe(true);
      await expect(started(owner.page)).toContainText('Link Plan Owls');
    } finally {
      await owner.context.close();
    }
  });

  test('a retried Link reuses its mutation ID after a failed response', async ({ browser }) => {
    const ownerEmail = email('started-retry-link'), team = `Started retry link ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await syncedCloudTeam(owner.page, ownerEmail, team);
      await schedulePlan(owner.page, team, 'Retry Link Owls', '2026-12-20');
      const teamId = new URL(owner.page.url()).hash.match(/#\/teams\/([^/]+)/)?.[1];
      expect(teamId).toBeTruthy();
      await startPreparedGame(owner.page, team, 'Retry Link Owls');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      const sourceId = await activeId(owner.page);
      const target: Target = { id: `retry-link-${nextSeq()}`, opponent: 'Retry Target Owls', date: '2026-12-20' };
      await createCloudGame(owner.page, decodeURIComponent(teamId!), sourceId, target);

      const mutationIds: unknown[] = [];
      let first = true;
      await owner.page.route('**/rest/v1/rpc/manage_started_scheduled_game', async route => {
        const body = route.request().postDataJSON() as { p_mutation_id?: unknown } | null;
        mutationIds.push(body?.p_mutation_id);
        if (first) { first = false; await route.abort('failed'); } else await route.continue();
      });
      await openGames(owner.page, team);
      await openStartedMenu(owner.page, 'Retry Link Owls');
      await started(owner.page).getByRole('button', { name: 'Link to a different game', exact: true }).click();
      const failed = owner.page.getByRole('dialog', { name: 'Link to a different game' });
      await failed.getByRole('button', { name: /Retry Target Owls/u }).click();
      await expect(failed.getByRole('alert')).toContainText(/cloud cannot be reached/iu);
      await failed.getByRole('button', { name: 'Cancel and close', exact: true }).click();
      await expect(failed).toHaveCount(0);

      await openStartedMenu(owner.page, 'Retry Link Owls');
      await started(owner.page).getByRole('button', { name: 'Link to a different game', exact: true }).click();
      const retried = owner.page.getByRole('dialog', { name: 'Link to a different game' });
      await retried.getByRole('button', { name: /Retry Target Owls/u }).click();
      await expect(retried).toHaveCount(0, { timeout: 30_000 });
      await expect.poll(() => scheduledRowPointsTo(owner.page, decodeURIComponent(teamId!), target.id)).toBe(true);
      expect(mutationIds.length).toBeGreaterThanOrEqual(2);
      expect(mutationIds[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/u);
      expect(mutationIds[1]).toBe(mutationIds[0]);
      await owner.page.unroute('**/rest/v1/rpc/manage_started_scheduled_game');
    } finally {
      await owner.context.close();
    }
  });

  test('a superseded Link dialog ignores the earlier request completion', async ({ browser }) => {
    const ownerEmail = email('started-stale-link'), team = `Started stale link ${nextSeq()}`;
    const owner = await device(browser);
    try {
      await syncedCloudTeam(owner.page, ownerEmail, team);
      await schedulePlan(owner.page, team, 'Stale Link Owls', '2026-12-20');
      const teamId = new URL(owner.page.url()).hash.match(/#\/teams\/([^/]+)/)?.[1];
      expect(teamId).toBeTruthy();
      await startPreparedGame(owner.page, team, 'Stale Link Owls');
      await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      const sourceId = await activeId(owner.page);
      const target: Target = { id: `stale-link-${nextSeq()}`, opponent: 'Stale Target Owls', date: '2026-12-20' };
      await createCloudGame(owner.page, decodeURIComponent(teamId!), sourceId, target);

      await openGames(owner.page, team);
      await openStartedMenu(owner.page, 'Stale Link Owls');
      await started(owner.page).getByRole('button', { name: 'Link to a different game', exact: true }).click();
      const firstDialog = owner.page.getByRole('dialog', { name: 'Link to a different game' });
      await expect(firstDialog.getByRole('button', { name: /Stale Target Owls/u })).toBeVisible();

      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await owner.page.route('**/rest/v1/rpc/manage_started_scheduled_game', async route => { await gate; await route.continue(); });
      await firstDialog.getByRole('button', { name: /Stale Target Owls/u }).click();
      await owner.page.getByRole('button', { name: 'Cancel and close', exact: true }).click();
      await expect(firstDialog).toHaveCount(0);

      await openStartedMenu(owner.page, 'Stale Link Owls');
      await started(owner.page).getByRole('button', { name: 'Link to a different game', exact: true }).click();
      const reopened = owner.page.getByRole('dialog', { name: 'Link to a different game' });
      await expect(reopened).toBeVisible();
      release();
      await expect(reopened.getByRole('button', { name: /Stale Target Owls/u })).toBeEnabled({ timeout: 30_000 });
      await expect(reopened).toBeVisible();
      await expect(reopened.getByRole('alert')).toHaveCount(0);
      await owner.page.unroute('**/rest/v1/rpc/manage_started_scheduled_game');
    } finally {
      await owner.context.close();
    }
  });
});