// Workflow 9: Setup roster editing (reorder, remove, add batter / bench), then Start, checking player identity and batting slots in the saved game.
// Nothing is restored from a backup here: every game in this file is created through the real Setup → Confirm → Start screens.
import { expect, test } from '@playwright/test';
import { dialog, storedGame, tap, rowAction } from './support.ts';
import { batters, bench, names, openSetup, startGame, toConfirm, toLineup, coedOn } from './setup-helpers.ts';
const SAMPLE = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey'];
test.describe('Setup · roster editing', () => {
  test('starts with the 10-batter sample lineup and one bench player', async ({ page }) => {
    await openSetup(page);
    expect(await names(batters(page))).toEqual(SAMPLE);
    expect(await names(bench(page))).toEqual(['Pat']);
    await expect(page.getByRole('button', { name: 'Move Mike up', includeHidden: true }), 'first batter cannot move up').toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move Casey down', includeHidden: true }), 'last batter cannot move down').toBeDisabled();
  });
  test('Move up / down swaps neighbours, keeps each player’s own number, and the saved game uses the new batting order', async ({ page }) => {
    await openSetup(page);
    await rowAction(page, 'Move Giovanni up');
    expect((await names(batters(page))).slice(0, 3)).toEqual(['Giovanni', 'Mike', 'Chris']);
    await rowAction(page, 'Move Casey up');
    await rowAction(page, 'Move Casey up');
    expect((await names(batters(page))).slice(-4)).toEqual(['Sam', 'Casey', 'Riley', 'Morgan']);
    await rowAction(page, 'Move Mike down');
    // Numbers travel with their players (Mike #12, Giovanni #24, Chris #7).
    await expect(batters(page).nth(0).locator('input.jersey')).toHaveValue('24');
    await expect(batters(page).nth(1).locator('input.jersey')).toHaveValue('7');
    await expect(batters(page).nth(2).locator('input.jersey')).toHaveValue('12');
    await expect(batters(page).nth(0).locator('.order-number')).toHaveText('1');
    const order = await names(batters(page));
    expect(order.slice(0, 3)).toEqual(['Giovanni', 'Chris', 'Mike']);
    await toConfirm(page);
    await startGame(page);
    const saved = await storedGame(page);
    const lineupNames = saved.config.lineup.map(s => saved.config.roster.find(p => p.id === s.playerId)!.name);
    expect(lineupNames).toEqual(order);
    expect(saved.config.roster.find(p => p.name === 'Mike')).toMatchObject({ id: 'mike-12', number: '12' });
    expect(saved.config.roster.find(p => p.name === 'Giovanni')).toMatchObject({ id: 'giovanni-24', number: '24' });
    // The first batter due is the player now in slot 1, not the one who was first in the sample.
    await expect(page.locator('.upcoming li.now .who')).toContainText('Giovanni');
    await expect(page.locator('.upcoming li.deck .who')).toContainText('Chris');
    await expect(page.locator('.upcoming li.hole .who')).toContainText('Mike');
  });
  test('Remove deletes exactly that player, renumbers the slots, and the removed player is absent from the saved roster', async ({ page }) => {
    await openSetup(page);
    await rowAction(page, 'Remove Chris');
    await rowAction(page, 'Remove Pat');
    const remaining = SAMPLE.filter(n => n !== 'Chris');
    expect(await names(batters(page))).toEqual(remaining);
    await expect(batters(page).locator('.order-number')).toHaveText(remaining.map((_, i) => String(i + 1)));
    await expect(bench(page)).toHaveCount(0);
    await toConfirm(page);
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.roster.map(p => p.name)).toEqual(remaining);
    expect(saved.config.lineup).toHaveLength(9);
    expect(saved.config.lineup.map(s => s.playerId)).toEqual(['mike-12', 'giovanni-24', 'alex-18', 'taylor-31', 'jordan-9', 'sam-42', 'riley-5', 'morgan-16', 'casey-33']);
    await tap(page, 'Manage lineup / substitutes');
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem')).toHaveCount(9);
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').nth(2)).toContainText('3. Alex #18');
  });
  test('Add batter and Add bench player append a blank row; a blank name blocks Next, a filled one is saved at the end of the order and the bench', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    await page.getByRole('button', { name: '+ Add batter' }).click();
    await page.getByRole('button', { name: '+ Add bench player' }).click();
    await expect(batters(page)).toHaveCount(11);
    await expect(bench(page)).toHaveCount(2);
    await toLineup(page); await tap(page, 'Next · confirm league rules →');
    // The blank name field is `required`: the browser blocks the submit, so Setup stays on screen with that field flagged.
    await expect(page.getByRole('heading', { name: '2 · Lineup' }), 'a rejected form stays on Setup').toBeVisible();
    await expect(page.getByLabel('Batting order 11 name')).toHaveJSProperty('validity.valueMissing', true);
    await page.getByLabel('Batting order 11 name').fill('Dana');
    await page.getByLabel('Batting order 11 number').fill('77');
    await page.getByLabel('Bench 2 name').fill('Eli');
    await page.getByLabel('Bench 2 number').fill('88');
    await toConfirm(page);
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.lineup).toHaveLength(11);
    const dana = saved.config.roster.find(p => p.name === 'Dana')!;
    expect(dana).toMatchObject({ number: '77' });
    expect(saved.config.lineup[10].playerId).toBe(dana.id);
    const eli = saved.config.roster.find(p => p.name === 'Eli')!;
    expect(eli).toMatchObject({ number: '88' });
    expect(saved.config.lineup.map(s => s.playerId)).not.toContain(eli.id);
    expect(new Set(saved.config.roster.map(p => p.id)).size, 'every player id is unique').toBe(saved.config.roster.length);
    await tap(page, 'Manage lineup / substitutes');
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').nth(10)).toContainText('11. Dana #77');
    await tap(page, /^Bench \(2\)/);
    await expect(dialog(page).getByRole('list', { name: 'Bench' }).getByRole('listitem')).toHaveText([/^Pat #3/, /^Eli #88/]);
    await tap(page, 'Batting order');
  });
  test('reorder, remove and add combine: identities follow the player, and Back from Confirm keeps every edit', async ({ page }) => {
    await openSetup(page);
    await rowAction(page, 'Move Taylor up'); // Taylor and Alex swap
    await rowAction(page, 'Remove Mike');
    await page.getByRole('button', { name: '+ Add batter' }).click();
    await page.getByLabel('Batting order 10 name').fill('Dana');
    const expected = ['Giovanni', 'Chris', 'Taylor', 'Alex', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey', 'Dana'];
    expect(await names(batters(page))).toEqual(expected);
    await toConfirm(page);
    await page.getByRole('button', { name: '← Lineup' }).click();
    await expect(page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible(); // v0.8.1: Back from League rules lands on the Lineup page
    expect(await names(batters(page))).toEqual(expected);
    expect(await names(bench(page))).toEqual(['Pat']);
    await expect(page.getByLabel('Opponent')).toHaveValue('Northside Owls');
    await toConfirm(page);
    await startGame(page);
    const saved = await storedGame(page);
    expect(saved.config.lineup.map(s => saved.config.roster.find(p => p.id === s.playerId)!.name)).toEqual(expected);
    expect(saved.config.roster.map(p => p.name)).not.toContain('Mike');
    await expect(page.locator('.upcoming li.now .who')).toContainText('Giovanni');
  });
  test('an empty batting order is rejected', async ({ page }) => {
    await openSetup(page);
    for (const n of SAMPLE) await rowAction(page, `Remove ${n}`);
    await toLineup(page); await tap(page, 'Next · confirm league rules →');
    await expect(page.getByRole('alert')).toHaveText('Add at least one batter.');
  });
  test('coed: the M / F mark stays with the player through reorder and removal, and every player must be marked', async ({ page }) => {
    await openSetup(page);
    await coedOn(page);
    await toLineup(page); await tap(page, 'Next · confirm league rules →');
    await expect(page.getByRole('alert')).toContainText('Coed game: tap M or F for Mike, Giovanni, Chris');
    const mark = async (name: string, cat: 'M' | 'F') => page.getByRole('group', { name: `${name}: male or female (coed walk rule)` }).getByRole('button', { name: cat, exact: true }).click();
    for (const n of [...SAMPLE, 'Pat']) await mark(n, n === 'Giovanni' || n === 'Taylor' ? 'F' : 'M');
    await rowAction(page, 'Move Taylor up');
    await rowAction(page, 'Remove Chris');
    await expect(page.getByRole('group', { name: 'Taylor: male or female (coed walk rule)' }).getByRole('button', { name: 'F', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Alex: male or female (coed walk rule)' }).getByRole('button', { name: 'M', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await toConfirm(page);
    await startGame(page);
    const saved = await storedGame(page);
    const cat = (name: string) => saved.config.roster.find(p => p.name === name)!.category;
    expect([cat('Giovanni'), cat('Taylor'), cat('Mike'), cat('Alex'), cat('Pat')]).toEqual(['F', 'F', 'M', 'M', 'M']);
    expect(saved.config.league.gameplay.coed.enabled).toBe(true);
    expect(saved.config.lineup.map(s => saved.config.roster.find(p => p.id === s.playerId)!.name).slice(0, 4)).toEqual(['Mike', 'Giovanni', 'Taylor', 'Alex']);
  });
});
