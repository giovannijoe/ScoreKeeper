// v0.9.5 (SK-10): a prepared game keeps its own lineup and opens in Setup with Start Scoring.
import { expect, test } from '@playwright/test';
import { openSetup, importTeams, SLUGGERS, batters } from './setup-helpers.ts';
import { tap, gameTab } from './support.ts';
import { activeId, allow, back, device, email, makeTeam, openAccount, openTeams, pill, signIn, SIM_URL } from './cloud-support.ts';

test.describe('scheduled games', () => {
  test('a Captain prepares a game with its own lineup and starts it from Upcoming', async ({ page }) => {
    await openSetup(page);
    await importTeams(page, [SLUGGERS]);
    await tap(page, 'Manage teams & rosters');
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    await tap(page, '+ Schedule a game');
    const editor = page.getByRole('region', { name: 'Scheduled game' });
    await editor.getByLabel('Opponent').fill('Northside Owls');
    await editor.getByLabel('Game date').fill('2026-12-20');
    await editor.getByLabel('Time (optional)').fill('18:30');
    await editor.getByRole('button', { name: 'Edit lineup' }).click();
    // Move Flo from the bench to the batting order with the accessible row action.
    const flo = page.locator('li.roster-row', { hasText: 'Flo' });
    await flo.locator('summary').click();
    await page.getByRole('button', { name: 'Move Flo to batting order' }).click();
    await tap(page, 'Done');
    await tap(page, 'Save scheduled game');
    await expect(page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Sluggers' })).toBeVisible();

    await page.locator('a.brand').click();
    await tap(page, 'Manage teams & rosters');
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    const upcoming = page.getByRole('list', { name: 'Upcoming games' });
    await expect(upcoming).toContainText('Northside Owls');
    await expect(upcoming).toContainText('18:30');
    await tap(page, 'Start scoring');

    // Setup opens prefilled from the plan: its opponent, date and the exact prepared lineup.
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(page.getByLabel('Opponent')).toHaveValue('Northside Owls');
    await expect(page.getByLabel('Game date')).toHaveValue('2026-12-20');
    await tap(page, 'Next · lineup →');
    await expect(batters(page).locator('input:not(.jersey)')).toHaveCount(5, { timeout: 5000 });
    await tap(page, 'Next · confirm league rules →');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →');
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();

    // The plan is now Started and opens that game rather than creating a second one.
    await gameTab(page, 'Teams').click();
    await tap(page, 'Edit Sluggers');
    await tap(page, 'Games');
    await expect(page.getByRole('list', { name: 'Started scheduled games' })).toContainText('Northside Owls');
  });

  test('a Scorer starts a prepared game offline and links it when back online', async ({ browser }) => {
    test.setTimeout(240_000);
    const ownerEmail = email('schedule-owner'), scorerEmail = email('schedule-scorer'), team = 'Scorer Schedule Team';
    const owner = await device(browser), scorer = await device(browser);
    await scorer.page.clock.install(); // D-81 (#96): the outage below lasts over two minutes
    await allow(owner.page, ownerEmail);
    await signIn(owner.page, ownerEmail);
    await makeTeam(owner.page, team);

    // Invite the Scorer through the real team-access flow.
    await openAccount(owner.page);
    await tap(owner.page, 'Team access');
    await owner.page.getByLabel('Their email').fill(scorerEmail);
    await tap(owner.page, 'Create invitation');
    const code = await owner.page.getByLabel('Code to send').inputValue();
    await allow(scorer.page, scorerEmail, false);
    await signIn(scorer.page, scorerEmail);
    await scorer.page.getByLabel('Invitation code').fill(code);
    await tap(scorer.page, 'Join', { exact: true });
    await tap(scorer.page, 'Join this team');
    await expect(scorer.page.getByText(`You joined ${team} as Scorer`)).toBeVisible({ timeout: 20_000 });

    // The Captain prepares one game with its own lineup.
    await owner.page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
    await tap(owner.page, '+ Schedule a game');
    const editor = owner.page.getByRole('region', { name: 'Scheduled game' });
    await editor.getByLabel('Opponent').fill('Offline Owls');
    await editor.getByLabel('Game date').fill('2026-12-21');
    await tap(owner.page, 'Save scheduled game');
    await expect(owner.page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
    await expect(owner.page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect(owner.page.getByRole('heading', { name: team })).toBeVisible();
    await openTeams(owner.page);
    await expect(owner.page.getByRole('region', { name: 'Teams you own' }).getByRole('listitem').filter({ hasText: team })).toContainText('Cloud Saved', { timeout: 30_000 });
    // Wait for the Captain's plan to reach the cloud before the Scorer pulls it.
    await openAccount(owner.page);
    await tap(owner.page, 'Sync now');
    await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    await back(owner.page);

    // The Scorer starts it with the cloud unreachable. The plan marker is written in the account-scoped copy.
    // WP-5a (NEW-9): joining opens the team screen; Sync now is on Account & sync.
    await openAccount(scorer.page);
    await tap(scorer.page, 'Sync now');
    await expect(scorer.page.getByRole('region', { name: 'Teams in the cloud' }).getByRole('listitem').filter({ hasText: team })).toContainText('In the cloud', { timeout: 30_000 });
    await openTeams(scorer.page);
    await expect(scorer.page.getByRole('button', { name: `Upcoming games for ${team}` })).toBeVisible({ timeout: 30_000 });
    await tap(scorer.page, `Upcoming games for ${team}`);
    await expect(scorer.page.getByRole('list', { name: 'Upcoming games' })).toContainText('Offline Owls', { timeout: 30_000 });
    await scorer.context.setOffline(true);
    // D-81 (#96): well past the old 30-second fresh-role window, the role verified in this sign-in session still starts the game.
    await scorer.page.clock.fastForward('02:05');
    await tap(scorer.page, 'Start scoring');
    await tap(scorer.page, 'Next · lineup →');
    await tap(scorer.page, 'Next · confirm league rules →');
    await scorer.page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(scorer.page, 'Start game →');
    await expect(scorer.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();

    // D-94 (2): signed in, in-game Teams is the game's team screen, so the team list's Upcoming dialog is reached from TEAMS.
    await scorer.page.locator('a.brand').click(); await openTeams(scorer.page);
    await tap(scorer.page, `Upcoming games for ${team}`);
    await expect(scorer.page.getByRole('list', { name: 'Upcoming games' })).toContainText('Start saved on this device · cloud link pending');
    await tap(scorer.page, 'Cancel and close');

    // Back online, the same game id is linked and the plan becomes Started (no second game is created).
    await scorer.context.setOffline(false);
    await openAccount(scorer.page);
    await tap(scorer.page, 'Sync now');
    await expect(pill(scorer.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    await back(scorer.page);
    await scorer.page.locator('a.brand').click(); await openTeams(scorer.page);
    await tap(scorer.page, `Upcoming games for ${team}`);
    const started = scorer.page.getByRole('list', { name: 'Started scheduled games' });
    await expect(started).toContainText('Offline Owls', { timeout: 30_000 });

    // #48: the Captain discards from a different device while the Scorer still has the Started card.
    const gameId = await activeId(scorer.page);
    const discarded = await owner.page.evaluate(async ([sim, id]) => {
      const { accessToken } = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1')!);
      const response = await fetch(`${sim}/rest/v1/rpc/discard_game`, {
        method: 'POST',
        headers: { apikey: 'x', Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_game_id: id, p_expected_version: 0 }),
      });
      return response.ok && (await response.json()).ok;
    }, [SIM_URL, gameId] as const);
    expect(discarded).toBe(true);
    await started.getByRole('button', { name: 'Open game', exact: true }).click();
    await expect(scorer.page.getByRole('alert')).toContainText('This game was discarded for the team');
    expect(await activeId(scorer.page)).toBe(gameId);
    await expect(scorer.page).toHaveURL(/#\/teams$/u); // the person stays where they were

    await owner.context.close(); await scorer.context.close();
  });
});
