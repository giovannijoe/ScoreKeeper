// D-67: a signed-in import adds the file's games to a cloud team, and they upload so the team's other devices have them. From a
// team's dashboard the games join that team; from Stats the person chooses the team, or keeps the games on this device. Only teams
// where the account is Scorer or higher are offered (database role `owner` is Captain; the Server decides, permissions.ts mirrors).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { allow, appLink, cloudEvents, device, email, makeTeam, nextSeq, openAccount, pill, signIn } from './cloud-support.ts';
import { SEASON_GAMES, seasonGame } from './fixtures.ts';
import { tap } from './support.ts';
import { backupJson } from '../../src/domain/export.ts';
import { libraryExportJson } from '../../src/domain/library.ts';
import type { GameState } from '../../src/domain/types.ts';

const SAVED = '2026-11-01T10:00:00.000Z';
/** A finished past game with an id unique to this run (the cloud simulator is shared by every spec). */
const pastGame = (index: number): GameState => {
  const g = seasonGame(SEASON_GAMES[index]);
  return { ...g, config: { ...g.config, id: `import-${index}-${Date.now().toString(36)}-${nextSeq()}` } };
};
const gamesFile = (games: GameState[]) => ({ name: 'games.json', mimeType: 'application/json',
  buffer: Buffer.from(libraryExportJson(games.map(g => ({ gameId: g.config.id, savedAt: SAVED, json: backupJson(g) })), SAVED)) });
const importInput = (page: Page) => page.getByLabel('Import games (JSON)');
const info = (page: Page) => page.getByRole('status').filter({ hasText: /^Imported / });

async function cloudTeam(page: Page, team: string) {
  await makeTeam(page, team);
  await openAccount(page);
  await tap(page, 'Sync now');
  await expect(pill(page)).toHaveText('Cloud Saved', { timeout: 30_000 });
}
async function openTeamGames(page: Page, team: string) {
  await appLink(page, 'HOME').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.getByRole('list', { name: 'My Teams', exact: true }).getByRole('listitem').filter({ hasText: team }).getByRole('button', { name: `Open ${team}` }).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Games', exact: true }).click();
}
async function openStatsGames(page: Page) {
  await appLink(page, 'STATS').click();
  await page.getByRole('group', { name: 'Stats views' }).getByRole('button', { name: 'Games', exact: true }).click();
}
async function invite(page: Page, address: string, role: 'scorer' | 'viewer'): Promise<string> {
  await openAccount(page);
  await tap(page, 'Team access');
  const access = page.locator('.team-access');
  await expect(access).toBeVisible();
  await access.getByLabel('Their email').fill(address);
  await access.getByLabel('Invite as').selectOption(role);
  await tap(page, 'Create invitation');
  const code = access.getByLabel('Code to send');
  await expect(code).toBeVisible();
  return code.inputValue();
}
async function join(page: Page, address: string, code: string, team: string, role: 'Scorer' | 'Viewer') {
  await allow(page, address, false);
  await signIn(page, address);
  await page.getByLabel('Invitation code').fill(code);
  await tap(page, 'Join', { exact: true });
  await tap(page, 'Join this team');
  await expect(page.getByText(`You joined ${team} as ${role}.`)).toBeVisible();
  await openAccount(page); // WP-5a (NEW-9): joining opens the team screen
  await tap(page, 'Sync now');
  await expect(page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(`${team} · In the cloud · ${role}`, { timeout: 30_000 });
}

test.describe('Import games into a cloud team (D-67)', () => {
  test('from the team dashboard the games join that team, upload, and appear on the account’s other device', async ({ browser }) => {
    test.setTimeout(180_000);
    const captain = email('import-captain'), team = `Imported ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, captain);
    await signIn(a.page, captain);
    await cloudTeam(a.page, team);
    const games = [pastGame(0), pastGame(1)];
    await openTeamGames(a.page, team);
    await expect(a.page.getByRole('region', { name: 'Games', exact: true }).first()).toContainText(`Games in the file are added to ${team} and upload to the cloud for every member.`);
    await importInput(a.page).setInputFiles(gamesFile(games));
    await expect(info(a.page)).toContainText(`2 added to ${team}`);
    for (const g of games) await expect.poll(() => cloudEvents(a.page, g.config.id), { timeout: 30_000 }).toBe(g.events.length);
    // Importing the same file again changes nothing and still reports the games as the team's.
    await importInput(a.page).setInputFiles(gamesFile(games));
    await expect(info(a.page)).toContainText('2 already here');
    await expect(info(a.page)).toContainText(`2 added to ${team}`);
    // The account's other device downloads them.
    await signIn(b.page, captain);
    await tap(b.page, 'Sync now');
    await expect(b.page.getByRole('region', { name: 'Teams in the cloud' })).toContainText(team, { timeout: 30_000 });
    await openStatsGames(b.page);
    for (const g of games) await expect(b.page.locator('.game-list')).toContainText(g.config.opponent, { timeout: 30_000 });
    await a.context.close(); await b.context.close();
  });

  test('from Stats the person chooses the team; a Viewer is never offered it and keeps the games on this device', async ({ browser }) => {
    test.setTimeout(240_000);
    const captain = email('import-stats-captain'), viewer = email('import-viewer'), team = `Chosen ${nextSeq()}`;
    const a = await device(browser), v = await device(browser);
    await allow(a.page, captain);
    await signIn(a.page, captain);
    await cloudTeam(a.page, team);
    // Captain: Stats asks which team.
    const chosen = pastGame(0), local = pastGame(1);
    await openStatsGames(a.page);
    await importInput(a.page).setInputFiles(gamesFile([chosen]));
    const choose = a.page.getByRole('dialog', { name: 'Add imported games to a team' });
    await expect(choose).toBeVisible();
    await choose.getByRole('button', { name: `Add to ${team}` }).click();
    await expect(info(a.page)).toContainText(`1 added to ${team}`);
    await expect.poll(() => cloudEvents(a.page, chosen.config.id), { timeout: 30_000 }).toBe(chosen.events.length);
    // "Keep on this device only" adds the game here and sends nothing.
    await importInput(a.page).setInputFiles(gamesFile([local]));
    await a.page.getByRole('dialog', { name: 'Add imported games to a team' }).getByRole('button', { name: 'Keep on this device only' }).click();
    await expect(info(a.page)).toContainText('Imported 1 new game');
    await expect(info(a.page)).not.toContainText('added to');
    await openAccount(a.page); await tap(a.page, 'Sync now');
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    expect(await cloudEvents(a.page, local.config.id)).toBe(0);
    // Viewer: no import on the team's dashboard, and Stats imports to this device without asking.
    const code = await invite(a.page, viewer, 'viewer');
    await join(v.page, viewer, code, team, 'Viewer');
    await openTeamGames(v.page, team);
    await expect(v.page.getByRole('region', { name: 'Games', exact: true }).first()).toBeVisible();
    await expect(importInput(v.page)).toHaveCount(0);
    const viewerGame = pastGame(2);
    await openStatsGames(v.page);
    await importInput(v.page).setInputFiles(gamesFile([viewerGame]));
    await expect(info(v.page)).toContainText('Imported 1 new game');
    await expect(v.page.getByRole('dialog')).toHaveCount(0);
    await expect(info(v.page)).not.toContainText('added to');
    expect(await cloudEvents(a.page, viewerGame.config.id)).toBe(0);
    await a.context.close(); await v.context.close();
  });
});
