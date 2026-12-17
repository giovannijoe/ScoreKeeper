// v0.9.3: game-day lineups. F1 the call-up mark no longer pushes the ⋮ menu off its row; F3 roster players who are not here are listed as
// Not attending today (Bat / Bench bring them back with the same identity); F4 drag between the bench and the batting order (the ⋮ menu
// stays the button path); F5 lineups made and edited in the team's Lineups section; F6 the batter's line in this game on the NOW line;
// F8 only the current version of each rule profile.
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openGame, rowAction, storedGame, storedProfiles, tap } from './support.ts';
import { fixture, play } from './fixtures.ts';
import { batters, bench, importTeams, names, openSetup, SLUGGERS, startGame, toConfirm, toLineup } from './setup-helpers.ts';
import type { Team } from '../../src/domain/teams.ts';

const CALLUP: Team = { ...SLUGGERS, players: SLUGGERS.players.map(p => p.id === 'b' ? { ...p, rosterStatus: 'call_up' as const } : p) };
const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const grip = (scope: Page | Locator, name: string) => scope.getByRole('button', { name: `Drag ${name} to reorder (arrow keys also move it)` });
async function pickSluggers(page: Page, team: Team = SLUGGERS) {
  await openSetup(page); await importTeams(page, [team]);
  await page.getByLabel('Playing for').selectOption({ label: `${team.name} · 6 active` });
  await toLineup(page);
}
async function dragTo(page: Page, from: string, onto: string, where: 'above' | 'below', scope: Page | Locator = page) {
  await grip(scope, from).scrollIntoViewIfNeeded();
  const a = (await grip(scope, from).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  const row = (await scope.locator('li.roster-row').filter({ hasText: onto }).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, where === 'above' ? row.y + row.height * 0.25 : row.y + row.height * 0.75, { steps: 12 });
  await expect(scope.locator('li.roster-row.dragging')).toHaveCount(1);
  await page.mouse.up();
  await expect(scope.locator('li.roster-row.dragging')).toHaveCount(0);
}

test.describe('Game setup lineup (v0.9.3)', () => {
  for (const size of [{ width: 360, height: 800, text: '100%' }, { width: 360, height: 800, text: '200%' }, { width: 390, height: 844, text: '200%' }, { width: 820, height: 1180, text: '100%' }]) {
    test(`F1: a call-up's ⋮ menu stays on its row and opens inside the screen at ${size.width} px, ${size.text} text`, async ({ page }) => {
      await page.setViewportSize(size);
      await pickSluggers(page, CALLUP);
      await page.evaluate(t => { document.documentElement.style.fontSize = t; }, size.text);
      const row = batters(page).filter({ has: page.getByLabel('Bo is a call-up') });
      await expect(row.locator('.row-extra .badge')).toHaveText('Call-up');
      const menu = row.locator('details.row-menu > summary'), name = row.locator('input.player-name');
      const [m, n] = [(await menu.boundingBox())!, (await name.boundingBox())!];
      expect(Math.abs((m.y + m.height / 2) - (n.y + n.height / 2)), 'the ⋮ sits on the name line').toBeLessThan(m.height);
      await menu.click();
      const list = (await row.locator('.row-menu-list').boundingBox())!;
      expect(list.x).toBeGreaterThanOrEqual(0); expect(list.x + list.width).toBeLessThanOrEqual(size.width + 0.5);
      expect(await sideways(page)).toBe(0);
    });
  }

  test('F3: roster players who are not batting or on the bench are listed as Not attending today; Bat and Bench bring them back with the same id', async ({ page }) => {
    await pickSluggers(page);
    const away = page.getByRole('region', { name: 'Not attending today' });
    await expect(away).toContainText('Every Regular and Call-up on the roster is batting or on the bench.');
    await rowAction(page, 'Remove Cy'); await rowAction(page, 'Remove Flo');
    await expect(away.locator('li')).toHaveCount(2);
    await expect(away).toContainText('Cy'); await expect(away).toContainText('Flo'); await expect(away).not.toContainText('Gus'); // inactive: not listed
    await tap(page, 'Put Cy in the batting order'); await tap(page, 'Put Flo on the bench');
    expect(await names(batters(page))).toEqual(['Bo', 'Ann', 'Di', 'Cy']);
    expect(await names(bench(page))).toEqual(['Ed', 'Flo']);
    await rowAction(page, 'Remove Ed');
    await toConfirm(page); await startGame(page);
    const game = await storedGame(page);
    expect(game.config.roster.map(p => p.id)).toEqual(['b', 'a', 'd', 'c', 'f']);
    expect(game.config.lineup.map(s => s.playerId)).toEqual(['b', 'a', 'd', 'c']);
  });

  test('F4: drag a bench player into the batting order and a batter onto the bench; the ⋮ menu still does the same', async ({ page }) => {
    await pickSluggers(page);
    await dragTo(page, 'Ed', 'Ann', 'above');
    expect(await names(batters(page))).toEqual(['Bo', 'Ed', 'Ann', 'Cy', 'Di']);
    expect(await names(bench(page))).toEqual(['Flo']);
    await dragTo(page, 'Cy', 'Flo', 'below');
    expect(await names(batters(page))).toEqual(['Bo', 'Ed', 'Ann', 'Di']);
    expect(await names(bench(page))).toEqual(['Flo', 'Cy']);
    await rowAction(page, 'Move Flo to batting order');
    expect(await names(batters(page))).toEqual(['Bo', 'Ed', 'Ann', 'Di', 'Flo']);
    await toConfirm(page); await startGame(page);
    expect((await storedGame(page)).config.lineup.map(s => s.playerId)).toEqual(['b', 'e', 'a', 'd', 'f']);
  });
});

test.describe('Team lineups (v0.9.3, F5)', () => {
  async function lineups(page: Page) {
    await openSetup(page); await importTeams(page, [SLUGGERS]);
    await tap(page, 'Manage teams & rosters'); await tap(page, 'Edit Sluggers');
    await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
  }
  test('a new lineup is made from the roster, committed with Save team, and offered in game setup', async ({ page }) => {
    await lineups(page);
    await tap(page, '+ New lineup');
    const editor = page.getByRole('region', { name: 'New lineup' });
    await editor.getByLabel('Lineup name').fill('Rain');
    await expect(editor.getByRole('list', { name: 'Batting order' }).locator('li')).toHaveCount(6); // every Regular and Call-up; Gus is inactive
    await rowAction(page, 'Move Ann to bench'); await rowAction(page, 'Move Di to the top');
    await tap(page, 'Done');
    await expect(page.getByRole('region', { name: 'Saved lineups' })).toContainText('Rain');
    await expect(page.getByRole('region', { name: 'Saved lineups' })).toContainText('Bats: Di, Bo, Cy, Ed, Flo. Bench: Ann.');
    await tap(page, 'Save team');
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect.poll(async () => (await storedTeams(page)).find(t => t.teamId === 'team-sluggers')?.presets?.find(x => x.name === 'Rain')).toMatchObject({ lineup: ['d', 'b', 'c', 'e', 'f'], bench: ['a'] });
    const saved = (await storedTeams(page)).find(t => t.teamId === 'team-sluggers')!;
    expect(saved.presets?.find(x => x.name === 'Rain')).toMatchObject({ lineup: ['d', 'b', 'c', 'e', 'f'], bench: ['a'] });
    await page.locator('a.brand').click();
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 6 active' });
    await toLineup(page);
    await page.getByRole('combobox', { name: /^Lineup/ }).selectOption({ label: 'Rain' });
    expect(await names(batters(page))).toEqual(['Di', 'Bo', 'Cy', 'Ed', 'Flo']);
  });
  test('editing keeps the lineup’s identity; a name already used and an empty batting order are explained', async ({ page }) => {
    await lineups(page);
    await tap(page, 'Edit lineup Night');
    const editor = page.getByRole('region', { name: 'Lineup “Night”' });
    await editor.getByLabel('Lineup name').fill('  ');
    await tap(page, 'Done'); await expect(editor.getByRole('alert')).toHaveText('Name this lineup first.');
    await editor.getByLabel('Lineup name').fill('Late');
    await dragTo(page, 'Bo', 'Di', 'above', editor);
    await tap(page, 'Done');
    await tap(page, 'Edit default lineup');
    for (const who of ['Bo', 'Ann', 'Cy', 'Di']) await rowAction(page, `Move ${who} to bench`);
    await tap(page, 'Done'); await expect(page.getByRole('alert')).toHaveText('Put at least one player in the batting order.');
    await tap(page, 'Cancel');
    await tap(page, 'Save team');
    await expect(page.getByText('Draft saved on this device only. Select Save team to commit these changes.')).toHaveCount(0);
    await expect.poll(async () => (await storedTeams(page)).find(t => t.teamId === 'team-sluggers')?.presets).toEqual([{ id: 'preset-night', name: 'Late', lineup: ['b', 'd', 'f', 'e', 'a'], bench: ['c'] }]);
    const saved = (await storedTeams(page)).find(t => t.teamId === 'team-sluggers')!;
    expect(saved.presets).toEqual([{ id: 'preset-night', name: 'Late', lineup: ['b', 'd', 'f', 'e', 'a'], bench: ['c'] }]);
    expect(saved.defaultLineup).toEqual(SLUGGERS.defaultLineup);
  });
  test('the lineup editor fits 360 px at 200 % text and 820 px without sideways scrolling', async ({ page }) => {
    for (const size of [{ width: 360, height: 800, text: '200%' }, { width: 820, height: 1180, text: '100%' }]) {
      await page.setViewportSize(size);
      await lineups(page); await tap(page, '+ New lineup');
      await page.evaluate(t => { document.documentElement.style.fontSize = t; }, size.text);
      expect(await sideways(page), `${size.width} px`).toBe(0);
    }
  });
});

test('F8: League rules and Rule profiles list the current version of each profile only; older versions stay stored', async ({ page }) => {
  await openSetup(page); await toConfirm(page);
  await page.getByText('Save these rules as a profile version').click();
  await tap(page, 'Save as Generic baseline (no association) v2');
  await expect(page.getByRole('status').filter({ hasText: 'Saved Generic baseline (no association) v2.' })).toBeVisible();
  const labels = await page.getByLabel('League profile').locator('option').allTextContents();
  expect(labels.filter(l => l.startsWith('Generic baseline'))).toEqual(['Generic baseline (no association) · v2 · draft']);
  await tap(page, '← Lineup'); await tap(page, '← Game');
  await tap(page, 'Rule profiles');
  const region = page.getByRole('region', { name: 'Rule profiles' });
  const generic = region.getByRole('list', { name: 'Built-in profiles' }).getByRole('listitem').filter({ hasText: 'Generic baseline' });
  await expect(generic).toHaveCount(1);
  await expect(generic).toContainText('v2 · draft'); await expect(generic).toContainText('your saved version');
  expect((await storedProfiles(page)).filter(p => p.name === 'Generic baseline (no association)').map(p => p.version), 'the saved version stays stored').toEqual([2]);
});

test('F6: NOW shows the batter\'s line in this game where "slot N" was; On deck and In the hole keep name and number; the strip does not grow', async ({ page }) => {
  await openGame(page, play(play(play(fixture({ players: 3, bench: 0 }), 'K'), '1B'), 'K')); // Mike struck out, Giovanni singled, Chris struck out
  const rows = page.locator('.upcoming li');
  await expect(rows.nth(0)).toContainText('NOW · 0-for-1'); await expect(rows.nth(0)).toContainText('Mike #10');
  await expect(rows.nth(1)).toHaveText(/^ON DECK\s*Giovanni #11$/); await expect(rows.nth(2)).toHaveText(/^IN HOLE\s*Chris #12$/);
  const heights = await rows.evaluateAll(list => list.map(li => Math.round(li.getBoundingClientRect().height)));
  expect(heights[1], 'On deck stays one line').toBeLessThan(40); expect(heights[2], 'In the hole stays one line').toBeLessThan(40);
});
