// v0.6 Task 3: compact Confirm Game, Edit rules, ROE inheritance from saved profiles, unresolved-rule reporting, and frozen game snapshots.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { storedGame, tap, gameTab } from './support.ts';
import { openRules, openSetup, toConfirm } from './setup-helpers.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';

const GENERIC = 'Generic baseline (no association) · v1 · draft', MLS = 'MLS Coed · v1 · partly confirmed';
const profileSelect = (page: Page) => page.getByLabel('League profile');
const roeGroup = (page: Page) => page.getByRole('group', { name: 'ROE for this game' });
const start = (page: Page) => page.getByRole('button', { name: 'Start game →' });
const unresolved = (page: Page) => page.getByRole('note', { name: 'Rules that may need an umpire ruling' });
const summary = (page: Page) => page.getByRole('region', { name: 'Effective rules' });
const savedProfiles = (page: Page): Promise<(LeagueProfile & { roeConfigured?: boolean })[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('diamond-ledger-v4');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const get = open.result.transaction('profiles', 'readonly').objectStore('profiles').getAll(); get.onsuccess = () => { open.result.close(); resolve(get.result as never); }; };
}));
async function confirm(page: Page, profile?: string): Promise<void> {
  await openSetup(page); await toConfirm(page);
  if (profile) await profileSelect(page).selectOption({ label: profile });
}
/** From a started game to the next game's Confirm screen (the page is NOT reloaded, so nothing is restored over it). */
async function nextGame(page: Page): Promise<void> {
  page.once('dialog', d => void d.accept());
  await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
  await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
  await page.getByLabel('Opponent').fill('Owls'); await toConfirm(page);
}
async function saveAsNew(page: Page, name: string): Promise<void> {
  await page.getByText('Save these rules as a profile version').click();
  await page.getByLabel('New profile name (clone)').fill(name);
  await tap(page, 'Save as new profile');
  await expect(page.getByRole('status').filter({ hasText: `Saved ${name} v1.` })).toBeVisible();
}

test.describe('Compact Confirm Game', () => {
  test('opens on a short summary of the effective rules; the long editor is hidden until Edit rules', async ({ page }) => {
    await confirm(page);
    await expect(summary(page)).toBeVisible();
    for (const row of ['Scheduled innings', 'Ordinary half run cap', 'Fence HR limit mode', 'Absent batter policy', 'Substitution re-entry', 'Coed game (M/F walk rule)', 'Time limit', 'Mercy / run-ahead', 'Called / unfinished game score']) await expect(summary(page)).toContainText(row);
    await expect(summary(page)).toContainText('7 innings'); await expect(summary(page)).toContainText('5 runs per half');
    await expect(summary(page).locator('.status-chip').first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'Fence mode' }), 'detailed editor hidden').toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Mercy / run-ahead' })).toHaveCount(0);
    await expect(roeGroup(page), 'ROE stays one tap away').toBeVisible();
    const compact = await page.locator('main').evaluate(m => m.getBoundingClientRect().height);
    await openRules(page);
    await expect(page.getByRole('group', { name: 'Fence mode' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Effective rules' })).toHaveCount(0);
    expect(await page.locator('main').evaluate(m => m.getBoundingClientRect().height), 'the detailed view is much longer').toBeGreaterThan(compact * 1.8);
    await tap(page, 'Done editing rules');
    await expect(page.getByRole('group', { name: 'Fence mode' })).toHaveCount(0);
  });

  test('edits made under Edit rules are kept and shown in the summary, and become the game snapshot', async ({ page }) => {
    await confirm(page, MLS);
    await expect(summary(page)).toContainText('12-run lead after inning 5');
    await openRules(page);
    await page.getByRole('region', { name: 'Mercy / run-ahead' }).getByLabel('Lead of at least').fill('9');
    await page.getByRole('region', { name: 'Scheduled innings' }).getByLabel('Run cap / half').fill('8');
    await tap(page, 'Done editing rules');
    await expect(summary(page)).toContainText('9-run lead after inning 5'); await expect(summary(page)).toContainText('8 runs per half');
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →');
    await expect(page.getByText('● Saved on this device')).toBeVisible();
    const g = await storedGame(page);
    expect(g.config.league.gameplay.mercy.threshold).toBe(9); expect(g.config.rules.runCap).toBe(8);
    expect(g.config.league.valueOrigins.mercy).toBe('override');
    expect(g.config.league.fieldStatus.fence).toBe('confirmed');   // rule-confidence metadata travels with the snapshot
    expect(g.config.league.provenance).toContain('Fence HRs: 2, then up 1');
  });
});

test.describe('ROE inheritance', () => {
  test('a seed profile always asks: no preselection, Start blocked, even after a game was played with it', async ({ page }) => {
    await confirm(page, GENERIC);
    await expect(roeGroup(page).getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(start(page)).toBeDisabled();
    await expect(page.getByRole('alert').filter({ hasText: 'Before Start:' })).toContainText('Choose whether ROE is enabled');
    await roeGroup(page).getByRole('button', { name: 'ROE ON' }).click();
    await expect(start(page)).toBeEnabled();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    await nextGame(page);
    await expect(roeGroup(page).getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(start(page)).toBeDisabled();
  });

  test('saving rules with ROE chosen preloads it into the next game; Start needs no ROE tap; the game snapshot records it', async ({ page }) => {
    await confirm(page, MLS);
    await roeGroup(page).getByRole('button', { name: 'ROE ON' }).click();
    await saveAsNew(page, 'Friday Rec');
    const [stored] = await savedProfiles(page);
    expect(stored).toMatchObject({ name: 'Friday Rec', roeConfigured: true }); expect(stored.gameplay.roeEnabled).toBe(true);
    await page.reload();
    await openSetup(page); await toConfirm(page);
    await expect(profileSelect(page).locator('option:checked'), 'opens on the profile saved most recently').toHaveText(/^Friday Rec/);
    await expect(roeGroup(page).getByRole('button', { name: 'ROE ON' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Using the ROE choice saved in this profile (ON)')).toBeVisible();
    await expect(start(page)).toBeEnabled();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    const g = await storedGame(page);
    expect(g.config.league.gameplay.roeEnabled).toBe(true);
    expect(g.config.league).toMatchObject({ profileName: 'Friday Rec', profileVersion: 1 }); expect(g.config.league.valueOrigins.roe).toBe('profile');
  });

  test('an explicit OFF is a decision too: it is remembered as OFF and not asked again', async ({ page }) => {
    await confirm(page, GENERIC);
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();
    await saveAsNew(page, 'No ROE League');
    await page.reload(); await openSetup(page); await toConfirm(page);
    await expect(roeGroup(page).getByRole('button', { name: 'ROE OFF' })).toHaveAttribute('aria-pressed', 'true');
    await expect(start(page)).toBeEnabled();
  });

  test('saving without choosing ROE does not turn it into OFF: it is still asked, and the screen says so', async ({ page }) => {
    await confirm(page, GENERIC);
    await saveAsNew(page, 'Undecided');
    await expect(page.getByText('ROE was not chosen, so it is not saved')).toBeVisible();
    expect((await savedProfiles(page))[0]).toMatchObject({ roeConfigured: false });
    await page.reload(); await openSetup(page); await toConfirm(page);
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^Undecided/);
    await expect(roeGroup(page).getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(start(page)).toBeDisabled();
  });

  test('a profile saved by v0.5 (no flag, ROE stored as true) is not trusted: ROE is asked once, then remembered when saved again', async ({ page }) => {
    await page.goto('./'); await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('diamond-ledger-v4');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const get = open.result.transaction('profiles', 'readonly').objectStore('profiles').getAll();
        get.onsuccess = () => {
          const base = (get.result[0] as Record<string, unknown> | undefined) ?? null; void base;
          const tx = open.result.transaction('profiles', 'readwrite');
          const fieldStatus = Object.fromEntries(['innings', 'runCap', 'openLastInning', 'fence', 'fenceCount', 'fencePenalty', 'roe', 'extraErrorRbi', 'absence', 'reentry', 'coed', 'time', 'mercy', 'calledScore'].map(f => [f, 'proposed']));
          tx.objectStore('profiles').put({ profileId: 'local-v05', version: 1, name: 'Saved in v0.5', provenance: 'Cloned in v0.5.', status: 'draft', savedAt: '2026-10-01T10:00:00.000Z', extraErrorRbi: 'inherit', fieldStatus, notes: {},
            gameplay: { innings: null, runCap: null, openLastInning: null, fence: { mode: 'unlimited', total: null, initial: null, lead: null, label: '', scope: 'game', capException: false, walkoffException: true, penalty: 'unconfirmed' }, roeEnabled: true, absence: { policy: 'unresolved', repeat: 'each-turn', stat: 'pending' }, reentry: 'unconfirmed', coed: { enabled: false, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] }, time: { minutes: null, expiry: 'finish-inning' }, mercy: { enabled: false, threshold: null, afterInning: null, homeLeadAfterTop: false, homeBattingEnds: false }, calledScore: 'unconfirmed' } }, 'local-v05@1');
          tx.oncomplete = () => { open.result.close(); resolve(); }; tx.onerror = () => reject(tx.error);
        };
      };
    }));
    await page.reload(); await openSetup(page); await toConfirm(page);
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^Saved in v0.5/);
    await expect(roeGroup(page).getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(start(page)).toBeDisabled();
    await roeGroup(page).getByRole('button', { name: 'ROE ON' }).click();
    await page.getByText('Save these rules as a profile version').click();
    await tap(page, 'Save as Saved in v0.5 v2');
    await expect(page.getByRole('status').filter({ hasText: 'Saved Saved in v0.5 v2.' })).toBeVisible();
    await page.reload(); await openSetup(page); await toConfirm(page);
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/v2/);
    await expect(roeGroup(page).getByRole('button', { name: 'ROE ON' })).toHaveAttribute('aria-pressed', 'true');
    await expect(start(page)).toBeEnabled();
  });

  test('changing ROE for one game does not change the saved profile; cloning a saved profile keeps its ROE choice', async ({ page }) => {
    await confirm(page, MLS);
    await roeGroup(page).getByRole('button', { name: 'ROE ON' }).click();
    await saveAsNew(page, 'Original');
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();                  // this game only
    await expect(page.getByText('Chosen for this game. Save these rules as a profile to remember it.')).toBeVisible();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    expect((await storedGame(page)).config.league.gameplay.roeEnabled).toBe(false);
    expect((await savedProfiles(page)).find(p => p.name === 'Original')!.gameplay.roeEnabled).toBe(true);
    await nextGame(page);
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^Original/);
    await expect(roeGroup(page).getByRole('button', { name: 'ROE ON' })).toHaveAttribute('aria-pressed', 'true');
    await saveAsNew(page, 'Copy of Original');
    expect((await savedProfiles(page)).find(p => p.name === 'Copy of Original')).toMatchObject({ roeConfigured: true });
  });
});

test.describe('Unresolved rules', () => {
  test('every seed lists what may need the umpire, from values not labels; nothing unknown is shown as off', async ({ page }) => {
    await confirm(page, GENERIC);
    await expect(unresolved(page)).toContainText('Absent batter policy');
    await expect(unresolved(page)).toContainText('Substitution re-entry'); await expect(unresolved(page)).toContainText('Called / unfinished game score');
    await expect(unresolved(page)).not.toContainText('Fence HR limit mode');
    await expect(summary(page)).toContainText('Umpire decides each time'); await expect(summary(page)).toContainText('Not known: umpire check each time');
    await profileSelect(page).selectOption({ label: MLS });
    await expect(unresolved(page)).not.toContainText('Excess fence penalty'); // v0.8.1: MLS is based on NSA, where an over-limit fence HR is an out
    // v0.8.1: no built-in profile has an undefined fence rule any more; enter one by hand.
    await profileSelect(page).selectOption({ label: GENERIC });
    await openRules(page);
    await page.getByRole('group', { name: 'Fence mode' }).getByRole('button', { name: 'Unconfirmed named mode' }).click();
    await page.getByLabel('League’s own label').fill('match-and (=)');
    await page.getByRole('button', { name: 'Done editing rules' }).click();
    await expect(unresolved(page)).toContainText('“match-and (=)” is not defined');
    await expect(summary(page)).toContainText('“match-and (=)” (not defined)');
    await profileSelect(page).selectOption({ label: 'Whitby Coed · v1 · draft' }); // its own limits are not supplied yet: mostly unconfirmed
    await expect(page.getByLabel('Rules not confirmed with your league')).toContainText('mercy / run-ahead — no mercy rule');
  });

  test('confirming a status label does not settle a rule; setting its value does, and a saved profile then stops asking', async ({ page }) => {
    await confirm(page, GENERIC);
    await openRules(page);
    await page.getByRole('region', { name: 'Absent batter policy' }).getByLabel('Absent batter policy status').selectOption('confirmed');
    await tap(page, 'Done editing rules');
    await expect(unresolved(page)).toContainText('Absent batter policy');          // confirmed label, still unresolved value
    await openRules(page);
    await page.getByRole('region', { name: 'Absent batter policy' }).locator('label').filter({ hasText: /^Absent batter/ }).locator('select').selectOption('skip');
    await page.getByRole('region', { name: 'Substitution re-entry' }).getByRole('combobox').last().selectOption('allowed');
    await page.getByRole('region', { name: 'Called / unfinished game score' }).getByRole('combobox').last().selectOption('actual');
    await tap(page, 'Done editing rules');
    await expect(unresolved(page)).toHaveCount(0);
    await expect(summary(page)).toContainText('Skip the slot');
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();
    await saveAsNew(page, 'All settled');
    await page.reload(); await openSetup(page); await toConfirm(page);
    await expect(profileSelect(page).locator('option:checked')).toHaveText(/^All settled/);
    await expect(unresolved(page), 'no repeated prompts for rules the profile settles').toHaveCount(0);
    await expect(start(page)).toBeEnabled();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    const g = (await storedGame(page)).config.league;
    expect(g.gameplay).toMatchObject({ absence: { policy: 'skip' }, reentry: 'allowed', calledScore: 'actual' });
    expect(g.fieldStatus.absence).toBe('confirmed');
  });

  test('unresolved values are carried into the game unchanged: End Game still asks which score is official', async ({ page }) => {
    await confirm(page, GENERIC);
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    const g = (await storedGame(page)).config.league.gameplay;
    expect(g).toMatchObject({ absence: { policy: 'unresolved' }, reentry: 'unconfirmed', calledScore: 'unconfirmed' });
    await tap(page, 'Game ⋯');
    await page.getByRole('dialog').getByRole('button', { name: 'End game', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Official score (league rule unconfirmed — choose explicitly)');
  });
});

test.describe('Snapshots stay frozen', () => {
  test('saving or editing a profile afterwards never changes a game already started', async ({ page }) => {
    await confirm(page, MLS);
    await roeGroup(page).getByRole('button', { name: 'ROE ON' }).click();
    await tap(page, 'Start game →'); await expect(page.getByText('● Saved on this device')).toBeVisible();
    const before = (await storedGame(page)).config;
    await nextGame(page); await profileSelect(page).selectOption({ label: MLS });
    await openRules(page);
    await page.getByRole('region', { name: 'Mercy / run-ahead' }).getByLabel('Lead of at least').fill('5');
    await roeGroup(page).getByRole('button', { name: 'ROE OFF' }).click();
    await page.getByText('Save these rules as a profile version').click();
    await tap(page, 'Save as MLS Coed v2');
    await expect(page.getByRole('status').filter({ hasText: 'Saved MLS Coed v2.' })).toBeVisible();
    const after = (await storedGame(page)).config;
    expect(after).toEqual(before);
    expect(after.league.gameplay.mercy.threshold).toBe(12); expect(after.league.profileVersion).toBe(1);
  });
});

test.describe('Compact Confirm Game on small phones', () => {
  for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    test(`summary, ROE and Edit rules are tappable and nothing overflows at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await confirm(page, 'Whitby Coed · v1 · draft');
      const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main select, main summary')].filter(e => e.getClientRects().length > 0)
        .map(e => ({ label: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter(c => c.h < 43));
      expect(bad).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(page.getByRole('button', { name: 'Edit rules' })).toBeVisible();
    });
  }
});
