import { expect, test } from '@playwright/test';
import { importTeams, openSetup, SLUGGERS } from './setup-helpers.ts';
import { tap } from './support.ts';
import type { ScheduledPlan } from '../../src/domain/teams.ts';

test('a roster opens only the selected player and keeps edits attached through a move', async ({ page }) => {
  await openSetup(page);
  await importTeams(page, [{ ...SLUGGERS, teamType: 'coed' }]);
  await tap(page, 'Manage teams & rosters');
  await tap(page, 'Edit Sluggers');
  await tap(page, 'Roster', { exact: true });
  const roster = page.getByRole('list', { name: 'Sluggers roster' });
  await expect(roster.getByRole('listitem')).toHaveCount(7);
  await expect(roster.getByRole('textbox')).toHaveCount(0);
  await expect(roster.getByRole('button', { name: /^Edit player 7,/ })).toContainText('Inactive');
  await tap(page, /^Edit player 1, Ann/);
  await expect(page.getByLabel('Player 1 name')).toBeFocused();
  await page.getByLabel('Player 1 roster status').selectOption('call_up');
  await roster.getByRole('button', { name: /^Drag Ann/ }).press('ArrowDown');
  await expect(page.getByLabel('Player 2 name')).toHaveValue('Ann');
  await tap(page, 'Done editing player');
  const ann = roster.getByRole('button', { name: /^Edit player 2, Ann/ });
  await expect(ann).toBeFocused();
  await expect(ann).toContainText('Call-up');
  await expect(roster.getByRole('textbox')).toHaveCount(0);
  await tap(page, 'Save team');
  await expect(page.getByText(/Draft saved on this device only/)).toHaveCount(0);
  await page.reload();
  await expect(ann).toContainText('Call-up');
});

test('editing the second game of a doubleheader keeps separate times, profiles and batting orders', async ({ page }) => {
  const first: ScheduledPlan = {
    id: 'early', opponent: 'Hawks', date: '2026-12-20', time: '19:00', side: 'home', status: 'scheduled',
    profileId: 'seed-mls-coed', profileVersion: 1, lineup: ['b', 'a', 'c', 'd'], bench: ['e', 'f'], notAttending: [],
  };
  const second: ScheduledPlan = {
    ...first, id: 'late', opponent: 'Wolves', time: '20:30', side: 'away', profileId: 'seed-whitby',
    lineup: ['d', 'f', 'e'], bench: ['a'], notAttending: ['b', 'c'],
  };
  await openSetup(page);
  await importTeams(page, [{ ...SLUGGERS, scheduledGames: [second, first] }]);
  await tap(page, 'Manage teams & rosters');
  await tap(page, 'Edit Sluggers');
  await tap(page, 'Games', { exact: true });
  const cards = page.getByRole('list', { name: 'Upcoming games' }).getByRole('listitem');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('19:00');
  await expect(cards.first()).toContainText('vs Hawks');
  await expect(cards.first()).toContainText('Home · MLS Coed');
  await expect(cards.first()).toContainText('4 batting · 2 bench');
  await expect(cards.last()).toContainText('20:30');
  await expect(cards.last()).toContainText('Away · Whitby Coed');
  await expect(cards.last()).toContainText('3 batting · 1 bench · 2 not attending');
  await page.getByLabel(/Manage game against Wolves/).click();
  await tap(page, 'Edit game and lineup');
  await page.getByLabel('Time (optional)').fill('20:45');
  await tap(page, 'Save scheduled game');
  await expect(page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
  await expect(page.getByText(/Draft saved on this device only/)).toHaveCount(0);
  await page.reload();
  await expect(cards).toHaveCount(2);
  await expect(cards.last()).toContainText('20:45');
  await expect(page.getByRole('list', { name: 'Started scheduled games' })).toHaveCount(0);
  const saved = await page.evaluate(() => new Promise<ScheduledPlan[]>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('teams').objectStore('teams').get('team-sluggers');
      get.onsuccess = () => { open.result.close(); resolve(get.result.scheduledGames); };
      get.onerror = () => reject(get.error);
    };
  }));
  expect(saved).toHaveLength(2);
  expect(saved).toEqual(expect.arrayContaining([first, { ...second, time: '20:45' }]));
});
