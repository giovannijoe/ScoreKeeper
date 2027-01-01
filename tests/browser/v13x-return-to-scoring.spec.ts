// v1.3.x WP-7 (#72, #70): the Return to scoring bar, Home sections, the team's main action, past-dated scheduled games, and the
// Account and Home links (D-95, with the Home names of D-103). Red-first: each test fails on feature/v1.3.x at 36e238e at the step
// named in the verification map of .kiro/specs/v1.3.x-team-game-navigation/requirements.md. Returning must never change the game:
// same batter, runners, outs and plays.
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { teamsExportJson } from '../../src/domain/teams.ts';
import { SLUGGERS } from './setup-helpers.ts';
import { activeId, device, email, nextSeq, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { fixture, play } from './fixtures.ts';
import { freezeClock, gameTab, openGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import {
  appLink, endGame, escapeRe, expectNoDialog, gamePage, gamePageUrl, goHome, listItem, openTeamFromHome, returnBar, schedulePlan, scoreRegion,
  scoreText, syncedCloudTeam, syncNow, teamPrimary, teamSection,
} from './v13x-support.ts';

// D-103: one In progress card (Resume only for a game this device controls), Scheduled games and Recent scores. My Teams keeps its
// baseline name, which openTeamFromHome also uses.
const HOME_SECTIONS = ['In progress', 'Scheduled games', 'Recent scores', 'My Teams', 'Join a team', 'Quick game'];
const brandHome = async (page: Page) => { await page.locator('a.brand').click(); await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible(); };
/** Taps the Return to scoring bar and checks that Score shows exactly the game state it left. */
async function returnTo(page: Page, score: string) {
  await returnBar(page).click();
  await expect(scoreRegion(page)).toBeVisible();
  expect(await scoreText(page)).toBe(score);
  await expect(returnBar(page)).toHaveCount(0); // Game_Nav's Score tab is the control there
}

test.describe('v1.3.x return to scoring (signed out)', () => {
  test('R1: a guest returns from the guest Home and Teams & rosters to the same batter and runners (Requirement 26)', async ({ page }) => {
    await freezeClock(page);
    await openGame(page, play(play(withBases(fixture(), 0b001), 'HRI'), 'K'));
    const score = await scoreText(page);
    await expect(returnBar(page)).toHaveCount(0);
    await page.locator('a.brand').click();
    await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    // Red today: the guest Home offers "Resume game", but no Return to scoring bar.
    await expect(returnBar(page)).toHaveAccessibleName(/^Return to scoring · .+ vs Northside Owls · (Top|Bottom) \d+$/);
    await returnTo(page, score);
    await page.locator('a.brand').click();
    await page.getByRole('button', { name: 'Manage teams & rosters' }).click();
    await expect(page.getByRole('heading', { name: 'Teams & rosters' })).toBeVisible();
    await returnTo(page, score);
  });
});

test.describe('v1.3.x return to scoring and Home (signed in)', () => {
  test.describe.configure({ timeout: 300_000 });

  test('R1: one tap returns to the same play from Home, TEAMS, STATS, ACCOUNT and Account opened in the game, online and offline (Requirement 26)', async ({ browser }) => {
    const ownerEmail = email('r1-owner'), team = `R1 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Errand Owls', date: '2026-12-29' });
      await strikeout(a.page);
      const score = await scoreText(a.page);
      await expect(returnBar(a.page)).toHaveCount(0);
      await brandHome(a.page);
      // Red today: there is no Return to scoring bar.
      await expect(returnBar(a.page)).toHaveAccessibleName(new RegExp(`^Return to scoring · ${escapeRe(team)} vs Errand Owls · (Top|Bottom) 1$`));
      for (const destination of ['HOME', 'TEAMS', 'STATS', 'ACCOUNT'] as const) {
        await brandHome(a.page);
        await appLink(a.page, destination).click();
        await returnTo(a.page, score);
      }
      await a.page.getByRole('button', { name: /Open Account & sync/ }).click();
      await expect(a.page.getByRole('heading', { name: 'Account & sync' })).toBeVisible();
      await returnTo(a.page, score);
      await a.context.setOffline(true);
      await expectNoDialog(a.page, async () => {
        await brandHome(a.page);
        await appLink(a.page, 'TEAMS').click();
        await returnTo(a.page, score);
      });
    } finally { await a.context.close(); }
  });

  test('R2: the bar shows only while this device scores an unfinished game: not on a follower, not after the Final (Requirement 26)', async ({ browser }) => {
    const ownerEmail = email('r2-owner'), team = `R2 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Held Owls', date: '2026-12-29' });
      await strikeout(a.page);
      await brandHome(a.page);
      // Red today: no bar on the scoring device.
      await expect(returnBar(a.page)).toBeVisible();
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await goHome(a2.page);
      await expect(a2.page.getByRole('list', { name: 'In progress' })).toContainText('Held Owls', { timeout: 30_000 });
      await expect(returnBar(a2.page)).toHaveCount(0);
      // Requirement 26.5 (task D7): after a handoff this device no longer scores, so there is no bar; a claim brings it back.
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await openAccount(a.page);
      await tap(a.page, 'Hand off scoring');
      await expect(a.page.getByText(/^Scoring handed off\./)).toBeVisible({ timeout: 30_000 });
      await brandHome(a.page);
      await expect(returnBar(a.page)).toHaveCount(0);
      await openAccount(a.page);
      await tap(a.page, 'Score this game here');
      await expect(a.page.getByText('This device is now the scorer.').or(scoreRegion(a.page))).toBeVisible({ timeout: 30_000 });
      await brandHome(a.page);
      await expect(returnBar(a.page)).toBeVisible();
      await returnBar(a.page).click();
      await endGame(a.page);
      await brandHome(a.page);
      await expect(returnBar(a.page)).toHaveCount(0);
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('R3: Home lists sections in order; "In progress" offers Resume only on the scoring device, and Follow for a teammate\'s live game (Requirement 27, D-103)', async ({ browser }) => {
    const ownerEmail = email('r3-owner'), team = `R3 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Section Owls', date: '2026-12-29' });
      await strikeout(a.page);
      await brandHome(a.page);
      // Red today: Home has no Join a team or Quick game section, and Scheduled games comes first.
      const headings = (await a.page.getByRole('heading', { level: 2 }).allInnerTexts()).filter(h => HOME_SECTIONS.includes(h));
      expect(headings).toEqual(HOME_SECTIONS);
      await expect(listItem(a.page.getByRole('list', { name: 'In progress' }), 'Section Owls').getByRole('button', { name: 'Resume' })).toBeVisible();
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await goHome(a2.page);
      const live = listItem(a2.page.getByRole('list', { name: 'In progress' }), 'Section Owls');
      await expect(live).toBeVisible({ timeout: 30_000 });
      await expect(live.getByRole('button', { name: 'Follow' })).toBeVisible();
      await expect(a2.page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('R4: the team\'s main action is "Follow Live Game" while another device scores, and "Resume Scoring" only on the scoring device (Requirement 28)', async ({ browser }) => {
    const ownerEmail = email('r4-owner'), team = `R4 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Main Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await openTeamFromHome(a.page, team);
      await expect(teamPrimary(a.page)).toHaveText('Resume Scoring');
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await openTeamFromHome(a2.page, team);
      // Red today: a teammate's live game in this device's library makes "Resume Scoring" (IA-06).
      await expect(teamPrimary(a2.page)).toHaveText('Follow Live Game', { timeout: 30_000 });
      await teamPrimary(a2.page).click();
      await expect(a2.page).toHaveURL(gamePageUrl(id));
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('R5: a scheduled game whose date has passed shows "Not started" after today\'s and future ones, and can still be started (Requirement 27)', async ({ browser }) => {
    const ownerEmail = email('r5-owner'), team = `R5 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await schedulePlan(a.page, team, 'Past Owls', '2020-05-01');
      await schedulePlan(a.page, team, 'Future Owls', '2099-05-01');
      await goHome(a.page);
      // Red today: Home's "Scheduled games" lists the missed game first, unmarked.
      const next = a.page.getByRole('list', { name: 'Scheduled games' }).getByRole('listitem');
      await expect(next).toHaveCount(2);
      await expect(next.nth(0)).toContainText('Future Owls');
      await expect(next.nth(1)).toContainText('Past Owls');
      await expect(next.nth(1)).toContainText(/Not started · /);
      await expect(next.nth(1).getByRole('button', { name: /^Start scoring/i })).toBeVisible();
    } finally { await a.context.close(); }
  });

  test('R6: Account offers Rule profiles and Home offers Join a team (Requirement 29)', async ({ browser }) => {
    const ownerEmail = email('r6-owner'), team = `R6 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await openAccount(a.page);
      // Red today: Rule profiles is reachable only from Setup (IA-14).
      const rules = a.page.getByRole('button', { name: 'Rule profiles', exact: true });
      await expect(rules).toBeVisible();
      await rules.click();
      await expect(a.page.getByRole('heading', { name: 'Rule templates' })).toBeVisible();
      await goHome(a.page);
      await expect(a.page.getByRole('region', { name: 'Join a team' }).getByLabel('Invitation code')).toBeVisible();
    } finally { await a.context.close(); }
  });
});

/** Audit B2: `control` is neither overlapped by the Return to scoring bar nor hidden under it (a tap at its centre reaches it). */
async function expectClearOfBar(page: Page, control: Locator, what: string) {
  await expect(returnBar(page)).toBeVisible();
  await expect(control).toBeVisible();
  for (const scroll of ['top', 'bottom'] as const) {
    await page.evaluate(where => window.scrollTo(0, where === 'top' ? 0 : document.documentElement.scrollHeight), scroll);
    const bar = (await returnBar(page).boundingBox())!, box = (await control.boundingBox())!;
    const overlaps = box.y < bar.y + bar.height && bar.y < box.y + box.height;
    expect(overlaps, `${what} (${scroll}): the bar overlaps it`).toBe(false);
    const inView = box.y >= 0 && box.y + box.height <= (page.viewportSize()?.height ?? 0);
    if (inView) {
      const hit = await control.evaluate((el, [x, y]) => { const at = document.elementFromPoint(x, y); return !!at && (at === el || el.contains(at)); },
        [box.x + box.width / 2, box.y + box.height / 2] as const);
      expect(hit, `${what} (${scroll}): a tap at its centre reaches it`).toBe(true);
    }
  }
}

for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
  test.describe(`v1.3.x return to scoring layout ${viewport.width}x${viewport.height} (audit B2)`, () => {
    test.use({ viewport });
    test('R7: the bar never covers Setup\'s sticky Next or the team screen\'s sticky Save team', async ({ page }) => {
      await freezeClock(page);
      await openGame(page, play(play(withBases(fixture(), 0b001), 'HRI'), 'K'));
      await page.locator('a.brand').click();
      page.once('dialog', d => void d.accept()); // "Set up a new game? This game stays in Stats → Games."
      await tap(page, 'Set up a new game');
      await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      // Red before: the sticky Next bar sat under the fixed Return to scoring bar.
      await expectClearOfBar(page, page.getByRole('button', { name: /^Next · lineup/ }), 'Setup Next');
      await page.locator('a.brand').click();
      await tap(page, 'Manage teams & rosters');
      await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(teamsExportJson([SLUGGERS], '2026-11-01T10:00:00.000Z')) });
      await tap(page, `Edit ${SLUGGERS.name}`);
      await teamSection(page, 'Roster').click();
      await tap(page, '+ Add player');
      await page.getByLabel(/^Player \d+ name$/).last().fill('Late Arrival');
      await expectClearOfBar(page, page.getByRole('button', { name: 'Save team', exact: true }), 'Save team');
    });
  });
}

test.describe('v1.3.x Home lists and previews (audit B4, M3)', () => {
  test.describe.configure({ timeout: 300_000 });

  test('R8 (audit B4): a teammate\'s game stays on Home after its download is removed: In progress with Follow, then Recent scores', async ({ browser }) => {
    const ownerEmail = email('r8-owner'), team = `R8 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Removal Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await goHome(a2.page);
      const inProgress = listItem(a2.page.getByRole('list', { name: 'In progress' }), 'Removal Owls');
      await inProgress.getByRole('button', { name: 'Follow' }).click({ timeout: 30_000 });
      await expect(a2.page).toHaveURL(gamePageUrl(id));
      a2.page.once('dialog', d => void d.accept());
      await gamePage(a2.page).getByRole('button', { name: 'Remove from this device' }).click();
      await goHome(a2.page);
      // Red before: Home listed only this device's copies, so the game vanished while the team's Games still offered Follow.
      await expect(inProgress.getByRole('button', { name: 'Follow' })).toBeVisible({ timeout: 30_000 });
      await inProgress.getByRole('button', { name: 'Follow' }).click();
      await expect(a2.page).toHaveURL(gamePageUrl(id));
      await endGame(a.page);
      await expect.poll(async () => {
        await syncNow(a2.page); await goHome(a2.page);
        return listItem(a2.page.getByRole('list', { name: 'Recent scores' }), 'Removal Owls').count();
      }, { timeout: 60_000 }).toBe(1);
      await expect(listItem(a2.page.getByRole('list', { name: 'In progress' }), 'Removal Owls')).toHaveCount(0);
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('R9 (audit M3): the bar shows over a previous-version preview, and one tap closes it and returns to the same play', async ({ page }) => {
    await freezeClock(page);
    await openGame(page, play(play(withBases(fixture(), 0b001), 'HRI'), 'K'));
    const score = await scoreText(page);
    await gameTab(page, 'More').click();
    await page.locator('input[type=file]').setInputFiles({ name: 'v04.json', mimeType: 'application/json', buffer: Buffer.from(readFileSync('tests/fixtures/v04-schema3.json', 'utf8')) });
    await expect(page.getByRole('heading', { name: 'Previous-version game · read-only' })).toBeVisible();
    // Red before: the preview hid the bar, so the scorer had to find Close first.
    await returnTo(page, score);
    await expect(page.getByRole('heading', { name: 'Previous-version game · read-only' })).toHaveCount(0);
  });
});
