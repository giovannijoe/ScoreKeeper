import { expect, test } from '@playwright/test';
import { seasonGame } from './fixtures.ts';
import { batters, importTeams, names, openSetup, sideButton, SLUGGERS, startGame, toConfirm } from './setup-helpers.ts';
import { dialog, gameTab, rowAction, tap } from './support.ts';

test('a scheduled game rolls the previous final and allows a different leadoff in Setup', async ({ page }) => {
  // WP-4 (D-87, Requirement 1.5): the previous final is the team's own game, by team ID, never a same-name game restored from a file.
  // So the earlier game is scored for the team here (three strikeouts, then ended), with the batting order the fixture's game had.
  const final = seasonGame({ id: 'first', opponent: 'Owls', date: '2026-11-18', side: 'away',
    ours: [[]], theirs: [0], build: { players: 4, bench: 0 } });
  await openSetup(page);
  await importTeams(page, [{ ...SLUGGERS, name: final.config.teamName,
    players: final.config.roster.map(p => ({ ...p, active: true })),
    defaultLineup: { lineup: ['p0', 'p1', 'p2', 'p3'], bench: [] }, presets: [] }]);
  await page.getByLabel('Playing for').selectOption({ label: `${final.config.teamName} · 4 active` });
  await page.getByLabel('Opponent').fill('Owls'); await page.getByLabel('Game date').fill('2026-11-18');
  await sideButton(page, 'away').click();
  await toConfirm(page); await startGame(page);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /^K\b/ }).click();
  await tap(page, 'Game ⋯');
  const ending = dialog(page);
  await ending.getByRole('button', { name: 'End game', exact: true }).click();
  await ending.getByRole('button', { name: /^Keep actual score/ }).click();
  await ending.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
  await ending.getByRole('button', { name: 'End Game', exact: true }).click();
  await expect(page.getByText('Final', { exact: true })).toBeVisible();
  page.once('dialog', d => void d.accept());
  await gameTab(page, 'More').click();
  await tap(page, 'Set up a new game');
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
