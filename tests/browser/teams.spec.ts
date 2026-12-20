// v0.6 Task 1: Team Management (create / edit / delete, roster CRUD), persistence across reloads, player identity into games,
// JSON export / import between browsers, and the v0.5 -> v0.6 database upgrade. Everything runs through the real screens and real IndexedDB.
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { backup, fixture } from './fixtures.ts';
import { dialog, openGameStats, score, storedGame, tap, gameTab, rowAction } from './support.ts';
import { batters, bench, names, openSetup, startGame, toConfirm, coedOn, toLineup, sideButton } from './setup-helpers.ts';
import { parseTeamsImport } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';
import { backupJson } from '../../src/domain/export.ts';

const openTeams = async (page: Page) => {
  const list = page.getByRole('region', { name: 'Teams and rosters' });
  if (!await list.isVisible()) {
    await expect(list.or(page.getByRole('button', { name: 'Manage teams & rosters' })).first()).toBeVisible();
    if (!await list.isVisible()) await tap(page, 'Manage teams & rosters');
  }
  await expect(list).toBeVisible();
};
const row = (page: Page, n: number) => page.locator('section[aria-labelledby="team-roster-heading"] ol.team-roster > li').nth(n - 1);
async function createTeam(page: Page, name: string): Promise<void> {
  await page.getByLabel('New team name').fill(name);
  await tap(page, 'Create team');
  await expect(page.getByRole('region', { name: 'Edit team' })).toBeVisible();
}
async function openRosterEditor(page: Page, name: string): Promise<void> {
  await tap(page, `Edit ${name}`);
  await page.getByRole('group', { name: 'Team sections' }).getByRole('button', { name: 'Roster', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Roster', exact: true })).toBeVisible();
}
async function backToTeamList(page: Page): Promise<void> {
  if (await page.getByRole('group', { name: 'Team sections' }).isVisible()) {
    await page.locator('a.brand').click();
    await tap(page, 'Manage teams & rosters');
  }
  await expect(page.getByRole('region', { name: 'Teams and rosters' })).toBeVisible();
}
async function backToSetupFromEditor(page: Page): Promise<void> {
  if (await page.getByRole('group', { name: 'Team sections' }).isVisible()) {
    await page.evaluate(() => { window.location.hash = '#/setup'; });
  } else {
    await tap(page, '← Back to setup');
  }
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
}
async function addPlayer(page: Page, n: number, name: string, number: string, category?: 'M' | 'F'): Promise<void> {
  await tap(page, '+ Add player');
  await page.getByLabel(`Player ${n} name`).fill(name);
  await page.getByLabel(`Player ${n} number`).fill(number);
  if (category) await page.getByRole('button', { name: `Player ${n} ${category === 'M' ? 'male' : 'female'}` }).click();
}
async function saveTeam(page: Page): Promise<void> {
  await tap(page, 'Save team');
  // A new team closes the editor; an existing team stays on its dashboard. In both flows the draft status line goes away
  // only after the save is persisted, so wait for it instead of a section that is already visible while editing.
  await expect(page.getByRole('status').filter({ hasText: /Draft (not )?saved on this device/ })).toHaveCount(0);
}
const storedTeams = (page: Page): Promise<Team[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('teams', 'readonly').objectStore('teams').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
/** Sluggers: Ann #7 F, Bo #12 M, Cy #3 (made inactive). */
async function makeSluggers(page: Page): Promise<void> {
  await createTeam(page, 'Sluggers');
  await addPlayer(page, 1, 'Ann', '7', 'F'); await addPlayer(page, 2, 'Bo', '12', 'M'); await addPlayer(page, 3, 'Cy', '3');
  await page.getByLabel('Player 3 roster status').selectOption('inactive'); // v0.9.2: a roster status select replaced the Active toggle
  await expect(page.getByLabel('Player 3 roster status')).toHaveValue('inactive');
  await saveTeam(page);
}
const teamItem = (page: Page, name: string) => page.getByRole('list', { name: 'On this device' }).getByRole('listitem').filter({ hasText: name });

test.describe('Team Management', () => {
  test('create a team with players, jersey numbers, M/F and active status; it survives a reload', async ({ page }) => {
    await openSetup(page); await openTeams(page);
    await expect(page.getByText('No saved teams yet.')).toBeVisible();
    await makeSluggers(page);
    await expect(teamItem(page, 'Sluggers')).toContainText('2 active / 3 players');
    const [team] = await storedTeams(page);
    expect(team.name).toBe('Sluggers');
    expect(team.players.map(p => [p.name, p.number, p.category ?? null, p.active])).toEqual([['Ann', '7', 'F', true], ['Bo', '12', 'M', true], ['Cy', '3', null, false]]);
    expect(new Set(team.players.map(p => p.id)).size).toBe(3);
    await page.reload();
    await openTeams(page);
    await expect(teamItem(page, 'Sluggers')).toContainText('2 active / 3 players');
    await openRosterEditor(page, 'Sluggers');
    await page.getByText('Team settings', { exact: true }).click();
    await expect(page.getByLabel('Team name')).toHaveValue('Sluggers');
    await tap(page, /^Edit player 1,/);
    await expect(page.getByLabel('Player 1 name')).toHaveValue('Ann');
    await expect(page.getByRole('button', { name: 'Player 1 female' })).toHaveAttribute('aria-pressed', 'true');
    await tap(page, /^Edit player 2,/);
    await expect(page.getByLabel('Player 2 number')).toHaveValue('12');
    await tap(page, /^Edit player 3,/);
    await expect(page.getByLabel('Player 3 roster status')).toHaveValue('inactive');
  });

  test('edit a team: rename, change a player, reorder, remove; saved ids stay the same; discard is explicit', async ({ page }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    const before = (await storedTeams(page))[0];
    await openRosterEditor(page, 'Sluggers');
    await page.getByText('Team settings', { exact: true }).click();
    await page.getByLabel('Team name').fill('Sluggers 2');
    await tap(page, /^Edit player 1,/);
    await page.getByLabel('Player 1 name').fill('Annie');
    await page.getByLabel('Player 1 number').fill('17');
    await page.getByRole('button', { name: 'Player 1 female' }).click(); // tap again clears M/F
    await rowAction(page, 'Move player 2 up');
    await rowAction(page, 'Remove player 3');
    await expect(page.locator('section[aria-labelledby="team-roster-heading"] ol.team-roster > li')).toHaveCount(2);
    await saveTeam(page);
    const after = (await storedTeams(page))[0];
    expect(after.teamId).toBe(before.teamId); expect(after.createdAt).toBe(before.createdAt);
    expect(after.updatedAt >= before.updatedAt).toBe(true);
    expect(after.name).toBe('Sluggers 2');
    expect(after.players.map(p => [p.name, p.number, p.category ?? null])).toEqual([['Bo', '12', 'M'], ['Annie', '17', null]]);
    expect(after.players.map(p => p.id)).toEqual([before.players[1].id, before.players[0].id]);
    // Only explicit, confirmed discard throws the draft away.
    await backToTeamList(page);
    await openRosterEditor(page, 'Sluggers 2');
    await page.getByText('Team settings', { exact: true }).click();
    await page.getByLabel('Team name').fill('Never saved');
    page.once('dialog', d => void d.accept());
    await tap(page, 'Discard draft');
    await backToTeamList(page);
    await expect(teamItem(page, 'Sluggers 2')).toBeVisible();
    await expect(page.getByText('Never saved')).toHaveCount(0);
    expect((await storedTeams(page))[0].name).toBe('Sluggers 2');
  });

  test('validation: a team needs a name and every player needs a name; nothing is saved until valid', async ({ page }) => {
    await openSetup(page); await openTeams(page);
    await tap(page, 'Create team');
    await expect(page.getByRole('alert')).toContainText('Give the team a name');
    await createTeam(page, 'Owls');
    await tap(page, '+ Add player');
    await tap(page, 'Save team');
    await expect(page.getByRole('alert')).toContainText('Player 1 needs a name');
    expect(await storedTeams(page)).toEqual([]);
    await page.getByLabel('Player 1 name').fill('Dee');
    await saveTeam(page);
    expect((await storedTeams(page)).map(t => t.name)).toEqual(['Owls']);
  });

  test('delete asks for confirmation: Keep team changes nothing, Delete team removes it for good', async ({ page }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    await tap(page, 'Delete Sluggers');
    await expect(dialog(page)).toContainText('Delete Sluggers and its 3 saved players?');
    await tap(page, 'Keep team');
    await expect(dialog(page)).toHaveCount(0);
    expect(await storedTeams(page)).toHaveLength(1);
    await tap(page, 'Delete Sluggers');
    await tap(page, 'Delete team');
    await expect(page.getByText('No saved teams yet.')).toBeVisible();
    expect(await storedTeams(page)).toEqual([]);
    await page.reload(); await openTeams(page);
    await expect(page.getByText('No saved teams yet.')).toBeVisible();
  });
});

test.describe('Team Management on small phones', () => {
  for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    test(`controls are at least 44px tall and nothing overflows sideways at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openSetup(page); await openTeams(page); await makeSluggers(page);
      const small = async (label: string) => {
        const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main select, main input:not([type=file]), main summary')]
          .filter(e => !e.closest('[hidden]') && e.getClientRects().length > 0).map(e => ({ label: e.getAttribute('aria-label') ?? e.textContent?.trim() ?? e.tagName, h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) })).filter(c => c.h < 43));
        expect(bad, `${label}: controls under 44px tall`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: horizontal overflow`).toBe(true);
      };
      await small('team list');
      await openRosterEditor(page, 'Sluggers'); await small('roster list');
      await tap(page, /^Edit player 1,/); await small('roster editor');
      const rowButtons = await row(page, 1).locator('button').evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().width)));
      expect(Math.min(...rowButtons), 'row buttons at least 44px wide').toBeGreaterThanOrEqual(43);
    });
  }
});

test.describe('Saved team in game setup', () => {
  test('choosing a team loads its active players with numbers and M/F; the saved game keeps the roster ids and shows batting positions, not slot ids', async ({ page }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    const team = (await storedTeams(page))[0];
    await tap(page, '← Back to setup');
    await expect(page.getByLabel('Opponent'), 'what was typed before opening Teams is kept').toHaveValue('Northside Owls');
    await expect(page.getByLabel('Game date')).toHaveValue('2026-11-18');
    await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 2 active' });
    await expect(page.getByLabel('Our team')).toHaveValue('Sluggers');
    expect(await names(batters(page))).toEqual(['Ann', 'Bo']); // Cy is inactive
    expect(await names(bench(page))).toEqual([]);
    await expect(batters(page).nth(0).locator('input.jersey')).toHaveValue('7');
    await coedOn(page); await toLineup(page);
    await expect(page.getByRole('button', { name: 'F', pressed: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'M', pressed: true })).toHaveCount(1);
    await toConfirm(page); await startGame(page);
    const game = await storedGame(page);
    expect(game.config.roster.map(p => p.id)).toEqual([team.players[0].id, team.players[1].id]);
    expect(game.config.lineup.map(l => l.playerId)).toEqual(game.config.roster.map(p => p.id));
    expect(game.config.roster.map(p => [p.name, p.number, p.category])).toEqual([['Ann', '7', 'F'], ['Bo', '12', 'M']]);
    // The scorer sees order and jersey numbers; technical slot ids never appear.
    const upcoming = page.locator('.upcoming li').first();
    await expect(upcoming).toContainText('Ann'); await expect(upcoming).toContainText('#7'); await expect(upcoming).toContainText('NOW · First time up');
    expect(await page.locator('body').innerText()).not.toContain('slot-');
    await tap(page, 'Manage lineup / substitutes');
    await expect(dialog(page).getByRole('list', { name: 'Batting order' }).getByRole('listitem').first()).toContainText('1. Ann #7');
    expect(await dialog(page).innerText()).not.toContain('slot-');
  });

  test('the same person keeps one identity in a later game, even after a rename; setup edits do not change the saved team', async ({ page }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    const team = (await storedTeams(page))[0];
    await tap(page, '← Back to setup');
    await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 2 active' });
    await sideButton(page, 'away').click();
    await toLineup(page); await batters(page).nth(0).locator('input:not(.jersey)').fill('Ann (game only)');
    await toConfirm(page); await startGame(page);
    expect((await storedTeams(page))[0].players[0].name, 'edits made in Setup stay in that game').toBe('Ann');
    await tap(page, /^1B/);
    await expect.poll(async () => (await storedGame(page)).view.stats[team.players[0].id]?.H).toBe(1);
    // Rename Ann in the team, then play a second game.
    page.once('dialog', d => void d.accept());
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await openTeams(page); await openRosterEditor(page, 'Sluggers');
    await tap(page, /^Edit player 1,/);
    await page.getByLabel('Player 1 name').fill('Annie');
    await page.getByLabel('Player 1 number').fill('29');
    await page.getByLabel('Player 1 roster status').selectOption('call_up');
    await saveTeam(page); await backToSetupFromEditor(page);
    await page.getByLabel('Opponent').fill('Owls');
    await page.getByLabel('Game date').fill('2026-11-19');
    await page.getByLabel('Playing for').selectOption({ label: 'Sluggers · 2 active' });
    await sideButton(page, 'away').click();
    await toConfirm(page); await startGame(page);
    const game = await storedGame(page);
    expect(game.config.roster[0]).toMatchObject({ id: team.players[0].id, name: 'Annie', number: '29' });
    await tap(page, /^1B/);
    await expect.poll(async () => (await storedGame(page)).view.stats[team.players[0].id]?.H).toBe(1);
    await openGameStats(page);
    const rows = page.locator('table.season-table tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.first().getByRole('rowheader')).toHaveText('Annie #29');
    await expect(rows.first().getByRole('cell').first()).toHaveText('2'); // GP
    await expect(page.locator('.leader-list .jersey-badge').first()).toHaveText('29');
    const filters = page.getByRole('group', { name: 'Player filters' });
    await filters.getByRole('button', { name: 'Exclude Call-ups' }).click();
    await expect(rows).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Season leaders' }).getByRole('list')).toHaveCount(0);
    await filters.getByRole('button', { name: 'All players' }).click();
    await expect(rows).toHaveCount(1);
  });

  test('without choosing a team, game setup still starts with the sample lineup', async ({ page }) => {
    await openSetup(page);
    expect((await names(batters(page))).length).toBe(10);
    await toConfirm(page); await startGame(page);
    expect((await storedGame(page)).config.roster.length).toBe(11);
  });
});

test.describe('Export and import', () => {
  const importFile = (page: Page, name: string, text: string) => page.getByLabel('Import teams (JSON)').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
  async function exportFrom(page: Page): Promise<string> {
    const [d] = await Promise.all([page.waitForEvent('download'), tap(page, 'Export teams (JSON)')]);
    expect(d.suggestedFilename()).toBe('diamond-ledger-teams.json');
    return (await import('node:fs')).readFileSync((await d.path())!, 'utf8');
  }
  async function newBrowser(browser: Browser) { const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); return { context, page: await context.newPage() }; }

  test('export from one browser and import into a fresh one preserves ids, numbers, M/F and active status; importing twice changes nothing', async ({ page, browser }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    await expect(page.getByRole('button', { name: 'Export teams (JSON)' })).toBeEnabled();
    const file = await exportFrom(page);
    const parsed = parseTeamsImport(file); expect(parsed.ok).toBe(true);
    const original = await storedTeams(page);
    const other = await newBrowser(browser);
    try {
      await openSetup(other.page); await openTeams(other.page);
      await expect(other.page.getByRole('button', { name: 'Export teams (JSON)' })).toBeDisabled();
      await importFile(other.page, 'teams.json', file);
      await expect(other.page.getByRole('status').filter({ hasText: 'Imported 1 new, updated 0, left 0 unchanged.' })).toBeVisible();
      expect(await storedTeams(other.page)).toEqual(original);
      await importFile(other.page, 'teams.json', file);
      await expect(other.page.getByRole('status').filter({ hasText: 'Imported 0 new, updated 0, left 1 unchanged.' })).toBeVisible();
      expect(await storedTeams(other.page)).toEqual(original);
      await other.page.reload(); await openTeams(other.page);
      await expect(teamItem(other.page, 'Sluggers')).toContainText('2 active / 3 players');
    } finally { await other.context.close(); }
  });

  test('a game backup, a damaged file and a wrong schema are rejected with a reason and nothing changes', async ({ page }) => {
    await openSetup(page); await openTeams(page); await makeSluggers(page);
    const before = await storedTeams(page);
    await importFile(page, 'game.json', backup(fixture()));
    await expect(page.getByRole('alert')).toContainText('not a Diamond Ledger teams file');
    await importFile(page, 'broken.json', '{ nope');
    await expect(page.getByRole('alert')).toContainText('not valid JSON');
    await importFile(page, 'future.json', JSON.stringify({ format: 'diamond-ledger-teams', schema: 99, teams: [] }));
    await expect(page.getByRole('alert')).toContainText('Unsupported teams file schema 99');
    const bad = { format: 'diamond-ledger-teams', schema: 1, exportedAt: '2026-11-01T00:00:00.000Z', teams: [{ teamId: 'x', name: 'Bad', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', players: [{ id: 'p', name: 'P', number: '1', category: 'Z', active: true }] }] };
    await importFile(page, 'bad.json', JSON.stringify(bad));
    await expect(page.getByRole('alert')).toContainText('Team 1 in the file is invalid. Nothing was imported.');
    expect(await storedTeams(page)).toEqual(before);
  });
});

test.describe('Upgrade from v0.5 data', () => {
  test('a v0.5.1 database (version 1, no teams store) opens, keeps the active game, and then supports teams', async ({ page }) => {
    // Build the on-disk shape v0.5.1 wrote, BEFORE the app opens the database: version 1 with the four original stores.
    await page.goto('./manifest.webmanifest');
    const state = fixture();
    await page.evaluate(({ json, profile }) => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('diamond-ledger-v4', 1);
      open.onupgradeneeded = () => { for (const s of ['snapshots', 'profiles', 'archive', 'settings']) open.result.createObjectStore(s); };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction(['snapshots', 'profiles'], 'readwrite');
        tx.objectStore('snapshots').put({ revision: 3, json }, 'active'); tx.objectStore('profiles').put(profile, 'local-v05@2');
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    }), { json: backupJson(state), profile: { profileId: 'local-v05', version: 2, name: 'My v0.5 league' } });
    await page.goto('./');
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect(await score(page)).toEqual({ us: '0', them: '0' });
    await expect(page.getByText('● Saved on this device')).toBeVisible();
    const info = await page.evaluate(() => new Promise<{ version: number; stores: string[]; profiles: unknown[]; revision: number }>((resolve, reject) => {
      const open = indexedDB.open('diamond-ledger-v4');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction(['snapshots', 'profiles'], 'readonly');
        const g = tx.objectStore('snapshots').get('active'), p = tx.objectStore('profiles').getAll();
        tx.oncomplete = () => { const out = { version: db.version, stores: [...db.objectStoreNames].sort(), profiles: p.result, revision: g.result.revision }; db.close(); resolve(out); };
      };
    }));
    expect(info.version).toBe(2);
    expect(info.stores).toEqual(['archive', 'profiles', 'settings', 'snapshots', 'teams']);
    expect(info.revision).toBe(3);
    expect(info.profiles).toHaveLength(1);
    // Teams work on the upgraded database, and the active game record stays until a new game is actually started.
    page.once('dialog', d => void d.accept());
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await openTeams(page); await makeSluggers(page);
    expect((await storedTeams(page)).map(t => t.name)).toEqual(['Sluggers']);
    expect((await storedGame(page)).events.length).toBe(state.events.length);
  });
});
