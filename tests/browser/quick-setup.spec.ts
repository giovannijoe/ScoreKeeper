// v0.6 Task 4: quick game setup for a returning user. Every game is created through the real screens; results are read back from IndexedDB.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { importBackup } from '../../src/domain/export.ts';
import type { GameConfig } from '../../src/domain/types.ts';
import type { Team } from '../../src/domain/teams.ts';
import { halfStat, storedGame, storedProfiles, tap, gameTab, rowAction } from './support.ts';
import { batters, bench, names, openSetup, returningUser, SLUGGERS, startGame, toConfirm, sideButton, toLineup } from './setup-helpers.ts';

const summary = (page: Page) => page.getByRole('region', { name: 'Game summary' });
// v0.8.1: Start is in the Game page summary and in the Lineup page footer; whichever page is showing.
const quickStart = (page: Page) => page.getByRole('button', { name: 'Start game →' });
const lineupNames = (page: Page) => names(batters(page)); const benchNames = (page: Page) => names(bench(page));
const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
/** Fill the game-specific inputs, Start from the summary, and wait for the saved game. */
async function startQuick(page: Page, opponent = 'Owls', date = '2026-11-25'): Promise<void> {
  if (!(await page.getByLabel('Opponent').isVisible())) await tap(page, '← Game'); // v0.8.1: opponent and date are on the Game page
  await page.getByLabel('Opponent').fill(opponent);
  await page.getByLabel('Game date').fill(date);
  await quickStart(page).click();
  await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
  await expect(page.getByText('● Saved on this device')).toBeVisible();
}
/** A reload of New Game stays in Setup and leaves the active slot intact until Start. */
async function reloadToNewGame(page: Page): Promise<void> {
  const before = (await storedGame(page)).config.id;
  await page.reload();
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  expect((await storedGame(page)).config.id).toBe(before);
}
const withoutId = (c: GameConfig) => { const { id: _id, ...rest } = c; return rest; };

test.describe('Quick setup · returning user', () => {
  test('opponent, date and Start are all it takes: no players, no M/F taps, no ROE confirmation', async ({ page }) => {
    await returningUser(page);
    // The game-specific inputs come first; the remembered selections are summarised.
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(page.getByLabel('Opponent')).toHaveValue('');
    await expect(sideButton(page, 'home')).toHaveAttribute('aria-pressed', 'true');
    await expect(summary(page)).toContainText('Sluggers'); await expect(summary(page)).toContainText('Default lineup');
    await expect(summary(page)).toContainText('4 batting · 2 on the bench');
    await expect(summary(page)).toContainText('Not coed');
    await expect(summary(page)).toContainText('7 innings · 5 runs per half');
    await expect(summary(page)).toContainText('MLS Coed v1');
    await expect(summary(page)).toContainText('ON (team default)');
    await expect(summary(page).getByLabel('Rules that may need an umpire ruling')).toContainText('absent batter policy'); // v0.8.1: MLS is based on NSA, which settles the over-limit fence penalty
    expect(await lineupNames(page)).toEqual(['Bo', 'Ann', 'Cy', 'Di']); expect(await benchNames(page)).toEqual(['Ed', 'Flo']);
    await toLineup(page); await expect(batters(page).nth(1).getByRole('button', { name: 'F', pressed: true }), 'M/F comes from the roster').toBeVisible();
    await expect(page.getByRole('heading', { name: '3 · League rules' })).toHaveCount(0);
    const first = await storedGame(page);
    await startQuick(page);
    const g = await storedGame(page);
    expect(g.config.id).not.toBe(first.config.id);
    expect(g.config).toMatchObject({ teamName: 'Sluggers', opponent: 'Owls', date: '2026-11-25', side: 'home' });
    expect(g.config.lineup).toEqual([{ slotId: 'slot-b', playerId: 'b' }, { slotId: 'slot-a', playerId: 'a' }, { slotId: 'slot-c', playerId: 'c' }, { slotId: 'slot-d', playerId: 'd' }]);
    expect(g.config.roster.map(p => [p.id, p.number, p.category])).toEqual([['b', '12', 'M'], ['a', '7', 'F'], ['c', '3', 'M'], ['d', '9', 'F'], ['e', '21', 'M'], ['f', '5', 'F']]);
    expect(g.config.league).toMatchObject({ profileName: 'MLS Coed', profileVersion: 1 });
    expect(g.config.league.gameplay).toMatchObject({ roeEnabled: true, coed: { enabled: false }, fence: { mode: 'match', initial: 2, lead: 1 } });
    expect(g.config.league.valueOrigins.roe).toBe('override');
    expect(g.events).toHaveLength(0);
    // We are home, so the opponent bats first.
    await expect(page.locator('.half-label')).toContainText('TOP 1');
  });

  test('remembered selections survive a reload: team, preset, side, and the chosen template', async ({ page }) => {
    await returningUser(page, { preset: 'Night', side: 'away' });
    await reloadToNewGame(page);
    await expect(page.getByText('Quick setup', { exact: true })).toBeVisible();
    await expect(summary(page)).toContainText('Night');
    expect(await lineupNames(page)).toEqual(['Di', 'Flo', 'Ed', 'Ann']); expect(await benchNames(page)).toEqual(['Bo', 'Cy']);
    await expect(sideButton(page, 'away')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('checkbox', { name: /Coed game/ })).not.toBeChecked();
    await expect(page.getByLabel('League rules').locator('option:checked')).toHaveText(/^MLS Coed · v1/);
    await expect(page.getByLabel('Playing for')).toHaveValue('team-sluggers');
    await expect(page.getByLabel('Lineup')).toHaveValue('preset-night');
  });

  test('final lineup adjustments apply to this game only: the saved team, lineup and profile are unchanged', async ({ page }) => {
    await returningUser(page);
    const teamsBefore = await storedTeams(page), profilesBefore = await storedProfiles(page);
    await rowAction(page, 'Move Di up');
    await rowAction(page, 'Move Bo to bench');
    await rowAction(page, 'Move Flo to batting order');
    await tap(page, '← Game'); // v0.8.1: the summary is on the Game page
    await expect(summary(page)).toContainText('4 batting · 2 on the bench');
    await startQuick(page);
    expect((await storedGame(page)).config.lineup.map(l => l.playerId)).toEqual(['a', 'd', 'c', 'f']);
    expect(await storedTeams(page)).toEqual(teamsBefore);
    expect(await storedProfiles(page)).toEqual(profilesBefore);
    // Next time starts again from the saved default lineup, not from this game's changes.
    page.once('dialog', d => void d.accept()); await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    expect(await lineupNames(page)).toEqual(['Bo', 'Ann', 'Cy', 'Di']);
  });

  test('any saved selection can be changed before Start: league rules, team and lineup; the new choice is remembered', async ({ page }) => {
    await returningUser(page);
    // This team's unset ROE default requires a game choice.
    await page.getByLabel('Playing for').selectOption({ label: 'Owls B · 2 active' });
    await page.getByLabel('League rules').selectOption({ label: 'Generic baseline (no association) · v1 · draft' });
    await expect(summary(page)).toContainText('Generic baseline (no association) v1');
    await expect(summary(page)).toContainText('Ask before this game');
    await expect(summary(page).locator('.notice')).toContainText('Choose whether to track ROE');
    const before = await storedGame(page);
    await page.getByLabel('Opponent').fill('Owls');
    await quickStart(page).click();
    await expect(page.getByRole('alert')).toContainText('Choose whether to track ROE');
    expect((await storedGame(page)).config.id, 'nothing was created').toBe(before.config.id);
    // Choose a different template, then review the game and make the one-time ROE choice.
    await page.getByLabel('League rules').selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
    await page.getByLabel('Playing for').selectOption({ label: 'Owls B · 2 active' });
    await expect(summary(page)).toContainText('Owls B'); await expect(summary(page)).toContainText('2 batting · 0 on the bench');
    await expect(page.getByLabel('Our team')).toHaveValue('Owls B');
    await page.getByLabel('Opponent').fill('Hawks');
    await toLineup(page); await tap(page, 'Next · confirm league rules →');
    await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    const g = await storedGame(page);
    expect(g.config).toMatchObject({ teamName: 'Owls B', opponent: 'Hawks' }); expect(g.config.roster.map(p => p.id)).toEqual(['o1', 'o2']);
    page.once('dialog', d => void d.accept()); await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await expect(summary(page)).toContainText('Owls B');
  });

  test('the complete configuration is validated before anything is created', async ({ page }) => {
    await returningUser(page);
    const before = await storedGame(page);
    await quickStart(page).click(); // no opponent yet
    await expect(page.getByRole('alert')).toContainText('Enter the opponent.');
    await page.getByLabel('Opponent').fill('Owls');
    await page.getByRole('checkbox', { name: /Coed game/ }).check();
    await toLineup(page); await tap(page, '+ Add bench player');
    await bench(page).nth(2).locator('input:not(.jersey)').fill('Guest');
    await tap(page, '← Game'); await expect(summary(page).locator('.notice')).toContainText('Coed: tap M or F for Guest'); await toLineup(page);
    await quickStart(page).click();
    await expect(page.getByRole('alert')).toContainText('Coed game: tap M or F for Guest.');
    for (const n of ['Bo', 'Ann', 'Cy', 'Di']) await rowAction(page, `Remove ${n}`);
    await quickStart(page).click();
    await expect(page.getByRole('alert')).toContainText('Add at least one batter.');
    expect((await storedGame(page)).config.id).toBe(before.config.id);
    // Fixing everything starts the game.
    await bench(page).nth(2).getByRole('button', { name: 'M', exact: true }).click();
    await rowAction(page, 'Move Guest to batting order');
    await startQuick(page);
    expect((await storedGame(page)).config.roster.find(p => p.name === 'Guest')).toMatchObject({ category: 'M' });
  });

  test('Next · confirm league rules opens on the chosen profile with ROE preloaded, and builds the same game as the quick path', async ({ page }) => {
    await returningUser(page);
    await startQuick(page, 'Owls', '2026-11-25');
    const quick = (await storedGame(page)).config;
    page.once('dialog', d => void d.accept()); await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await page.getByLabel('Opponent').fill('Owls'); await page.getByLabel('Game date').fill('2026-11-25');
    await toConfirm(page);
    await expect(page.getByLabel('League profile').locator('option:checked')).toHaveText(/^MLS Coed · v1/);
    await expect(page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE ON' })).toHaveAttribute('aria-pressed', 'true');
    await tap(page, 'Start game →');
    await expect(page.getByText('● Saved on this device')).toBeVisible();
    const viaRules = (await storedGame(page)).config;
    expect(withoutId(viaRules)).toEqual(withoutId(quick));
    expect(viaRules.league.hash).toBe(quick.league.hash);
  });

  test('a quick-started game scores, undoes and exports like any other game', async ({ page }) => {
    await returningUser(page, { side: 'away' });
    await startQuick(page);
    await tap(page, /^K/);
    expect(await halfStat(page, 0)).toBe('1/3');
    await tap(page, '↶ Undo');
    expect(await halfStat(page, 0)).toBe('0/3');
    await tap(page, /^1B/);
    const saved = await storedGame(page);
    await tap(page, 'Game ⋯'); // v0.8.1: Save game file is in the Game menu
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save game file (JSON)', exact: true }).click()]);
    const restored = importBackup(readFileSync((await d.path())!, 'utf8'));
    expect(restored.ok).toBe(true);
    if (restored.ok) { expect(restored.state.config).toEqual(saved.config); expect(restored.state.view.score).toEqual(saved.view.score); }
  });
});

test.describe('Quick setup · when it does not apply', () => {
  test('a new user, or one who never used a saved team, keeps the original setup screen', async ({ page }) => {
    await openSetup(page);
    await expect(page.getByRole('button', { name: 'Start game →' }), 'v0.8.1: the setup without remembered selections has no Start on the Game page').toHaveCount(0);
    await expect(page.getByText('Quick setup', { exact: true })).toHaveCount(0);
    await toConfirm(page); await startGame(page);
    page.once('dialog', d => void d.accept()); await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await expect(page.getByRole('button', { name: 'Start game →' }), 'v0.8.1: the setup without remembered selections has no Start on the Game page').toHaveCount(0);
    await expect(page.getByText('Quick setup', { exact: true })).toHaveCount(0);
    expect(await lineupNames(page)).toHaveLength(10);
  });

  test('if the remembered team was deleted, the original setup screen returns', async ({ page }) => {
    await returningUser(page);
    await tap(page, 'Manage teams & rosters');
    await tap(page, `Delete ${SLUGGERS.name}`); await tap(page, 'Delete team');
    await expect(page.getByRole('status').filter({ hasText: `Deleted ${SLUGGERS.name}.` })).toBeVisible();
    await tap(page, '← Back to setup');
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await reloadToNewGame(page);
    await expect(page.getByRole('button', { name: 'Start game →' }), 'v0.8.1: the setup without remembered selections has no Start on the Game page').toHaveCount(0);
    await expect(page.getByText('Quick setup', { exact: true })).toHaveCount(0);
  });
});

test.describe('Quick setup on small phones', () => {
  for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    test(`primary inputs and Start are on the first screens, controls are tappable, nothing overflows at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await returningUser(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const startTop = await quickStart(page).evaluate(b => b.getBoundingClientRect().top + window.scrollY);
      expect(startTop, 'Start is reached before the lineup, within about two screens').toBeLessThan(size.height * 2);
      // A checkbox is tapped through its whole label (the touch-targets spec measures that hit area), so the label is what is measured here.
      const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main select, main input:not([type=file]):not([type=checkbox]), main summary, main label.check')]
        .filter(e => !e.closest('[hidden]') && e.getClientRects().length > 0).map(e => ({ label: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter(c => c.h < 43));
      expect(bad).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
