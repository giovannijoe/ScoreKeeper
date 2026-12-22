import { expect, test } from '@playwright/test';
import { seasonGame } from './fixtures.ts';
import { batters, importTeams, names, SLUGGERS } from './setup-helpers.ts';
import { gameTab, openGame, rowAction, tap } from './support.ts';

test('a scheduled game rolls the previous final and allows a different leadoff in Setup', async ({ page }) => {
  const final = seasonGame({ id: 'first', opponent: 'Owls', date: '2026-11-18', side: 'away',
    ours: [[]], theirs: [0], build: { players: 4, bench: 0 } });
  await openGame(page, final);
  page.once('dialog', d => void d.accept());
  await gameTab(page, 'More').click();
  await tap(page, 'Set up a new game');
  await importTeams(page, [{ ...SLUGGERS, name: final.config.teamName,
    players: final.config.roster.map(p => ({ ...p, active: true })),
    defaultLineup: { lineup: ['p1', 'p0', 'p2', 'p3'], bench: [] }, presets: [] }]);
  await tap(page, 'Manage teams & rosters');
  await tap(page, 'Edit Sunday Sluggers');
  await tap(page, 'Games');
  await tap(page, '+ Schedule a game');
  const editor = page.getByRole('region', { name: 'Scheduled game' });
  await editor.getByLabel('Opponent').fill('Falcons');
  await editor.getByLabel('Game date').fill('2026-11-19');
  await editor.getByRole('button', { name: /^Edit lineup/ }).click();
  await tap(page, 'Roll Previous Lineup');
  await tap(page, 'Done');
  await tap(page, 'Save scheduled game');
  await expect(page.getByText('Device draft', { exact: true })).toHaveCount(0); // D-68: Save scheduled game saved the team; no Save team step
  await expect(page.getByText(/Draft saved on this device only/)).toHaveCount(0);
  await tap(page, 'Start scoring');
  await tap(page, 'Next · lineup →');
  expect(await names(batters(page))).toEqual(['Alex', 'Mike', 'Giovanni', 'Chris']);
  await rowAction(page, 'Set as Leadoff Batter: Giovanni');
  expect(await names(batters(page))).toEqual(['Giovanni', 'Chris', 'Alex', 'Mike']);
  await rowAction(page, 'Move Alex to bench');
  await tap(page, 'Roll Previous Lineup');
  expect(await names(batters(page))).toEqual(['Mike', 'Giovanni', 'Chris']);
});
