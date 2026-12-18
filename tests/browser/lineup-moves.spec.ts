// v0.8.1: faster lineup moves on the Lineup page and in the team editor: Move to the top / bottom in the ⋮ menu, and drag to reorder
// (a grip on each row: drag it, or focus it and use the arrow keys). Setup's Game page holds "Playing for" first.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { rowAction, storedGame, tap } from './support.ts';
import { batters, names, openSetup, startGame, toConfirm, toLineup, SLUGGERS, OWLS } from './setup-helpers.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';

const SAMPLE = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey'];
const grip = (page: Page, name: string) => page.getByRole('button', { name: `Drag ${name} to reorder (arrow keys also move it)` });
/** Drags a row's grip with the mouse onto another row (pointer events, as a finger on iPhone Safari). */
async function dragOnto(page: Page, from: string, onto: string, where: 'above' | 'below') {
  await grip(page, from).scrollIntoViewIfNeeded();
  const a = (await grip(page, from).boundingBox())!, row = (await page.locator('li.roster-row', { has: grip(page, onto) }).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  const y = where === 'above' ? row.y + row.height * 0.25 : row.y + row.height * 0.75;
  await page.mouse.move(a.x + a.width / 2, y, { steps: 8 });
  await expect(page.locator('li.roster-row.dragging')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('li.roster-row.dragging')).toHaveCount(0);
}

test.describe('Lineup page moves', () => {
  test('Move to the top and Move to the bottom in the ⋮ menu; the first row cannot go higher, the last cannot go lower', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    await rowAction(page, 'Move Riley to the top');
    expect(await names(batters(page))).toEqual(['Riley', 'Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Morgan', 'Casey']);
    await rowAction(page, 'Move Mike to the bottom');
    expect((await names(batters(page))).slice(-2)).toEqual(['Casey', 'Mike']);
    await expect(page.getByRole('button', { name: 'Move Riley to the top', includeHidden: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move Mike to the bottom', includeHidden: true })).toBeDisabled();
    await toConfirm(page); await startGame(page);
    expect((await storedGame(page)).config.lineup[0].playerId).toBe('riley-5');
  });

  test('drag to reorder with the grip: down and up; numbers travel with their players', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    await dragOnto(page, 'Mike', 'Alex', 'below');
    expect((await names(batters(page))).slice(0, 4)).toEqual(['Giovanni', 'Chris', 'Alex', 'Mike']);
    await dragOnto(page, 'Jordan', 'Giovanni', 'above');
    expect((await names(batters(page))).slice(0, 3)).toEqual(['Jordan', 'Giovanni', 'Chris']);
    await expect(batters(page).nth(0).locator('input.jersey')).toHaveValue('9');
    expect((await names(batters(page))).sort()).toEqual([...SAMPLE].sort());
  });

  test('the grip moves a player with the arrow keys and keeps focus on that player', async ({ page }) => {
    await openSetup(page); await toLineup(page);
    await grip(page, 'Chris').focus();
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    expect((await names(batters(page))).slice(0, 3)).toEqual(['Chris', 'Mike', 'Giovanni']);
    await page.keyboard.press('ArrowUp'); // already first: nothing moves
    expect((await names(batters(page)))[0]).toBe('Chris');
    await grip(page, 'Casey').focus(); await page.keyboard.press('ArrowDown'); // already last
    expect((await names(batters(page))).at(-1)).toBe('Casey');
  });
});

test('Playing for is the first field of the Game page; the team editor has the same moves', async ({ page }) => {
  await openSetup(page);
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS, OWLS], '2026-11-01T10:00:00.000Z')) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
  await tap(page, 'Edit Sluggers');
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
  await rowAction(page, 'Move player 6 to the top');
  await expect(page.locator('.team-roster .player-summary strong').nth(0)).toHaveText('Flo');
  await page.getByRole('button', { name: 'Drag Flo to reorder (arrow keys also move it)' }).focus(); await page.keyboard.press('ArrowDown');
  await expect(page.locator('.team-roster .player-summary strong').nth(1)).toHaveText('Flo');
  await tap(page, 'Save team');
  await page.evaluate(() => { window.location.hash = '#/setup'; });
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  const first = page.locator('form label, form select, form input').first();
  await expect(first).toContainText('Playing for');
  await page.getByLabel('Playing for').selectOption({ label: 'Owls B · 2 active' });
  await expect(page.getByLabel('Our team')).toHaveValue('Owls B');
  await toLineup(page);
  expect(await names(batters(page))).toEqual(['Oli', 'Ora']);
});

// v0.9.0 M5 fix-forward. Choosing a ⋮ action hands focus back to that row's ⋮ on the next animation frame (RowMenu in RosterParts.tsx). That late step must
// not pull focus away from a control the person has already reached, such as the row's drag grip; before the fix it did, and the grip's arrow keys then went
// nowhere. The menu's frame callback is held while the action is chosen and run after the grip has focus, so the order is exact and not a matter of timing.
test('a ⋮ action hands focus back to its row only when nobody has moved on; a grip reached first keeps focus and its arrow keys work', async ({ page }) => {
  await openSetup(page);
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS, OWLS], '2026-11-01T10:00:00.000Z')) });
  await expect(page.getByRole('status').filter({ hasText: /Imported/ })).toBeVisible();
  await tap(page, 'Edit Sluggers');
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
  const menu = page.locator('details.row-menu', { has: page.getByRole('button', { name: 'Move player 6 to the top', exact: true, includeHidden: true }) });
  await menu.locator('summary').click();
  const queued = await page.evaluate(() => { // hold the menu's focus-return callback for the length of this one click, then let frames run normally again
    const held: FrameRequestCallback[] = [], real = window.requestAnimationFrame;
    (window as unknown as { heldFrames: FrameRequestCallback[] }).heldFrames = held;
    window.requestAnimationFrame = cb => { held.push(cb); return 0; };
    try { document.querySelector<HTMLButtonElement>('button[aria-label="Move player 6 to the top"]')?.click(); } finally { window.requestAnimationFrame = real; }
    return held.length;
  });
  expect(queued).toBeGreaterThan(0); // the menu did schedule its focus return: the frame run below is the one under test, so this cannot pass by doing nothing
  await expect(page.locator('.team-roster .player-summary strong').nth(0)).toHaveText('Flo');
  const flo = page.getByRole('button', { name: 'Drag Flo to reorder (arrow keys also move it)' });
  await flo.focus();
  await page.evaluate(() => { // the late frame arrives now, after the grip was reached
    const held = (window as unknown as { heldFrames: FrameRequestCallback[] }).heldFrames;
    held.splice(0).forEach(cb => cb(performance.now()));
  });
  await expect(flo).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.team-roster .player-summary strong').nth(1)).toHaveText('Flo');
  // Nobody moved focus: the row's ⋮ gets it back, as before.
  const third = await page.locator('.team-roster .player-summary strong').nth(2).innerText();
  await rowAction(page, 'Move player 3 up');
  await expect(page.locator('details.row-menu > summary:focus')).toHaveAttribute('aria-label', `${third}: move or remove`);
});

test('Enter on the Game page goes to the Lineup page, never past it', async ({ page }) => {
  await openSetup(page);
  await page.getByLabel('Opponent').press('Enter');
  await expect(page.getByRole('heading', { name: '2 · Lineup' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '3 · League rules' })).toHaveCount(0);
});
