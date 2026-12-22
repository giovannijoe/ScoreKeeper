import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Team } from '../../src/domain/teams.ts';
import { rosterDraftKey } from '../../src/storage/rosterDrafts.ts';
import { importTeams, openSetup, SLUGGERS } from './setup-helpers.ts';
import { rowAction, tap } from './support.ts';

const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll();
    get.onsuccess = () => { open.result.close(); resolve(get.result); };
    get.onerror = () => reject(get.error);
  };
}));

test('15 partial rows recover after hard refresh, Back and Forward without committing any roster', async ({ page }) => {
  test.slow();
  await openSetup(page);
  await tap(page, 'Manage teams & rosters');
  await page.getByLabel('New team name').fill('Weekend Owls');
  await tap(page, 'Create team');
  for (let i = 1; i <= 15; i++) {
    await tap(page, '+ Add player');
    if (i !== 15) await page.getByLabel(`Player ${i} name`, { exact: true }).fill(`Name ${i}`);
  }
  await page.getByLabel('Player 15 number', { exact: true }).fill('99');
  await page.getByRole('button', { name: 'Player 15 female' }).click();
  await rowAction(page, 'Move player 15 to the top');
  await expect(page.getByText(/Draft saved on this device only/)).toBeVisible();
  const draft = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('diamond-ledger-roster-draft-1:'))!;
    return JSON.parse(localStorage.getItem(key)!).team as Team;
  });
  expect(await storedTeams(page)).toEqual([]);
  await page.reload();
  await tap(page, /Resume draft · Weekend Owls/);
  await tap(page, /^Edit player 1,/);
  await expect(page.getByLabel('Player 1 name', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Player 1 number', { exact: true })).toHaveValue('99');
  await expect(page.getByRole('button', { name: 'Player 1 female' })).toHaveAttribute('aria-pressed', 'true');
  await tap(page, /^Edit player 15,/);
  await expect(page.getByLabel('Player 15 name', { exact: true })).toHaveValue('Name 14');
  await page.goBack();
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.goForward();
  await tap(page, /Resume draft · Weekend Owls/);
  await tap(page, 'Save team');
  await expect(page.getByRole('alert')).toContainText('Player 1 needs a name.');
  expect(await storedTeams(page)).toEqual([]);
  await tap(page, /^Edit player 1,/);
  await page.getByLabel('Player 1 name', { exact: true }).fill('New Captain');
  await page.once('dialog', d => void d.dismiss());
  await tap(page, 'Discard draft');
  await expect(page.getByLabel('Player 1 name', { exact: true })).toHaveValue('New Captain');
  await tap(page, 'Save team');
  await expect(page.getByText('Saved Weekend Owls.')).toBeVisible();
  const [committed] = await storedTeams(page);
  expect(committed.teamId).toBe(draft.teamId);
  expect(committed.players.map(p => p.id)).toEqual(draft.players.map(p => p.id));
  expect(new Set(committed.players.map(p => p.id)).size).toBe(15);
  expect(await page.evaluate(key => localStorage.getItem(key), rosterDraftKey(null, draft.teamId))).toBeNull();
});

test('a concurrent saved roster never gets replaced by a stale draft; failed commit retains it', async ({ page, context }) => {
  test.slow();
  await openSetup(page);
  await importTeams(page, [SLUGGERS]);
  await tap(page, 'Manage teams & rosters');
  await tap(page, 'Edit Sluggers');
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
  await page.getByText('Team settings', { exact: true }).click();
  await page.getByLabel('Team name').fill('Uncommitted name');
  const anotherTab = await context.newPage();
  await anotherTab.goto(page.url());
  await anotherTab.evaluate(team => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('teams', 'readwrite');
      tx.objectStore('teams').put({ ...team, name: 'Other tab roster' }, team.teamId);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), SLUGGERS);
  await tap(page, 'Save team');
  await expect(page.getByText('Team not saved. Your roster draft was kept.')).toBeVisible();
  expect((await storedTeams(page))[0].name).toBe('Other tab roster');
  await page.reload();
  await page.getByText('Team settings', { exact: true }).click();
  await expect(page.getByLabel('Team name')).toHaveValue('Uncommitted name');
  await expect(page.getByRole('button', { name: 'Save team' })).toBeDisabled();
  await page.once('dialog', d => void d.accept());
  await tap(page, 'Discard draft');
  await page.locator('a.brand').click();
  await tap(page, 'Manage teams & rosters');
  await expect(page.getByRole('button', { name: 'Edit Other tab roster' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Device roster drafts' })).toHaveCount(0);
  await anotherTab.close();
});
