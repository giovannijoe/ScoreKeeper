// v1.3.x WP-6 (#82, #55): one read-only Game page per game (D-91), one game file (D-92) and the launch landing (D-93).
// Red-first: written before the code, each test fails on feature/v1.3.x at 36e238e at its first new step, named in the
// verification map of .kiro/specs/v1.3.x-team-game-navigation/requirements.md. Viewing must never write the scoring slot.
import { expect, test } from '@playwright/test';
import type { Dialog, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { activeId, allow, device, email, LOCAL_URL, nextSeq, openAccount, phone, pill, signIn, startFor, strikeout } from './cloud-support.ts';
import { backup, fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { dialog, freezeClock, gameTab, openGame, openGameStats, openWithLibrary, storedActiveId, storedGame, tap } from './support.ts';
import { withBases } from '../v05/helpers.ts';
import type { GameState } from '../../src/domain/types.ts';
import {
  appLink, endGame, escapeRe, expectNoDialog, gameNav, gamePage, gamePageBack, gamePageHref, gamePageUrl, gamePageView,
  goHome, hasActiveGame, invite, join, listItem, openTeamFromHome, playByPlay, schedulePlan, scoreRegion, scoreText,
  startPreparedGame, statsView, syncedCloudTeam, syncNow, teamPrimary, teamSection,
} from './v13x-support.ts';

const PAST = SEASON_GAMES.map(seasonGame);
const current = (): GameState => play(play(withBases(fixture(), 0b001), 'HRI'), 'K');

test.describe('v1.3.x Game page on this device (signed out)', () => {
  test('G1: Back from a past game returns to Stats → Games with the live game still open (Requirements 6, 8, 9)', async ({ page }) => {
    await freezeClock(page);
    await openWithLibrary(page, PAST, current());
    await gameTab(page, 'Score').click();
    const before = await storedGame(page), score = await scoreText(page);
    await openGameStats(page);
    await statsView(page, 'Games').click();
    await tap(page, /^vs Harbour Hawks/);
    // Red today: Stats → Games opens its own inline box score at #/game/stats.
    await expect(page).toHaveURL(gamePageUrl('season-3', 'summary'));
    await expect(gamePage(page).getByRole('heading', { name: 'vs Harbour Hawks', exact: true })).toBeVisible();
    await expect(gamePageView(page, 'Summary')).toHaveAttribute('aria-pressed', 'true');
    await expect(gamePage(page).locator('table.line-score')).toBeVisible();
    await expect(gameNav(page)).toBeVisible();
    await gamePageView(page, 'Play-by-play').click();
    await expect(page).toHaveURL(gamePageUrl('season-3', 'plays'));
    await expect(playByPlay(page).getByRole('listitem')).not.toHaveCount(0);
    await expect(playByPlay(page).getByRole('button', { name: /^Undo/ })).toHaveCount(0);
    await gamePageBack(page).click();
    await expect(page).toHaveURL(/#\/game\/stats$/);
    await expect(statsView(page, 'Games')).toHaveAttribute('aria-pressed', 'true');
    await expect(gameNav(page)).toBeVisible();
    expect(await storedActiveId(page)).toBe(current().config.id);
    expect(await storedGame(page)).toEqual(before);
    // Browser Back leaves the Game page the same way; changing views adds no history entry.
    await tap(page, /^vs Harbour Hawks/);
    await gamePageView(page, 'Play-by-play').click();
    await page.goBack();
    await expect(page).toHaveURL(/#\/game\/stats$/);
    await gameTab(page, 'Score').click();
    expect(await scoreText(page)).toBe(score);
    expect(await storedGame(page)).toEqual(before);
  });

  test('G7: a guest opens a past game on the Game page from Stats, with box score and play-by-play and no prompt (Requirement 12)', async ({ page }) => {
    await freezeClock(page);
    await openWithLibrary(page, PAST.slice(0, 2), PAST[2]);
    await page.goto('./#/stats');
    await statsView(page, 'Games').click();
    await expectNoDialog(page, async () => {
      await tap(page, /^@ Lakeview Lumber/);
      // Red today: the guest's past game opens as an inline box score with no play-by-play.
      await expect(page).toHaveURL(gamePageUrl('season-2'));
      await expect(gamePage(page).locator('table.line-score')).toBeVisible();
      await gamePageView(page, 'Play-by-play').click();
      await expect(playByPlay(page).getByRole('listitem')).not.toHaveCount(0);
    });
    await expect(gamePage(page).getByText(/cloud|sign in/i)).toHaveCount(0);
  });

  test('G13: the Game page views fit on one row at 360 and 390 pixels, with full-size touch targets (#82, D-96)', async ({ page }) => {
    await freezeClock(page);
    await openWithLibrary(page, PAST.slice(0, 2), PAST[2]);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(gamePageHref('season-2', 'summary'));
      const views = ['Summary', 'Play-by-play', 'Game file'] as const;
      const boxes = await Promise.all(views.map(async name => (await gamePageView(page, name).boundingBox())!));
      for (const [i, box] of boxes.entries()) {
        expect(box.y, `${views[i]} at ${width}px`).toBe(boxes[0].y);
        expect(box.height, `${views[i]} at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width, `${views[i]} at ${width}px`).toBeLessThanOrEqual(width);
      }
    }
  });

  test('G10: "Save game file" has one label and one file name in Game ⋯ and on the Game page, and restores the same game (Requirement 15)', async ({ page, browser }) => {
    await freezeClock(page);
    await openWithLibrary(page, PAST, current());
    await tap(page, 'Game ⋯');
    // On v1.3.x before the fix, Game ⋯ offered "Save game file (JSON)" and saved diamond-ledger-v0.5-backup.json.
    const own = dialog(page).getByRole('button', { name: 'Save game file', exact: true });
    await expect(own).toBeVisible();
    const [ownFile] = await Promise.all([page.waitForEvent('download'), own.click()]);
    expect(ownFile.suggestedFilename()).toBe('diamond-ledger-2026-11-18-Northside-Owls.json');
    await dialog(page).getByRole('button', { name: 'Cancel and close' }).click();
    await openGameStats(page);
    await statsView(page, 'Games').click();
    await tap(page, /^vs Harbour Hawks/);
    await gamePageView(page, 'Game file').click();
    await expect(page).toHaveURL(gamePageUrl('season-3', 'file'));
    const [file] = await Promise.all([page.waitForEvent('download'), gamePage(page).getByRole('button', { name: 'Save game file', exact: true }).click()]);
    expect(file.suggestedFilename()).toBe('diamond-ledger-2026-11-12-Harbour-Hawks.json');
    const json = readFileSync(await file.path(), 'utf8');
    expect(json).toBe(backup(PAST[2]));
    // A fresh profile restores the same game ID and plays from that file.
    const context = await browser.newContext({ ...phone, baseURL: LOCAL_URL });
    try {
      const fresh = await context.newPage();
      await fresh.goto('./');
      await expect(fresh.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await fresh.locator('input[type=file]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(json) });
      await expect(fresh.getByText('● Saved on this device')).toBeVisible();
      await expect(fresh.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await expect.poll(() => storedActiveId(fresh)).toBe('season-3');
      expect((await storedGame(fresh)).events).toEqual(PAST[2].events);
    } finally { await context.close(); }
  });

  test('G12: a guest bare launch with a Final in the slot opens Game Setup, not Score (Requirement 17, D-93)', async ({ page }) => {
    await openGame(page, PAST[2]);
    await page.goto('./');
    // Red today: D-47 sends a bare launch to Score for any game in the slot, including a Final.
    await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await expect(scoreRegion(page)).toHaveCount(0);
  });
});

test.describe('v1.3.x Game page for team games (signed in)', () => {
  test.describe.configure({ timeout: 300_000 });

  test('G2: Home, the team\'s Games, the Started card and Stats → Games open the same Game page (Requirement 7)', async ({ browser }) => {
    const ownerEmail = email('g2-owner'), team = `G2 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await schedulePlan(a.page, team, 'Entry Owls', '2026-12-29');
      await startPreparedGame(a.page, team, 'Entry Owls');
      const id = await activeId(a.page);
      // The Started card opens the live game's Game page; the game stays open for scoring.
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      await listItem(a.page.getByRole('list', { name: 'Started scheduled games' }), 'Entry Owls').getByRole('button', { name: 'Open game' }).click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a.page).getByRole('heading', { name: /Entry Owls/, level: 1 })).toBeVisible();
      await a.page.goto('./'); // D-93: this device is scoring, so the bare launch returns to Score.
      await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
      await strikeout(a.page);
      await endGame(a.page);
      await goHome(a.page);
      const recentGame = listItem(a.page.getByRole('list', { name: 'Recent scores' }), 'Entry Owls').getByRole('button', { name: 'View game' });
      await expect(recentGame).toBeVisible();
      await recentGame.click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a.page).getByRole('heading', { name: /Entry Owls/, level: 1 })).toBeVisible();
      const seen = await gamePage(a.page).innerText();
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      await listItem(a.page.getByRole('list', { name: 'Final games' }), 'Entry Owls').getByRole('button', { name: 'View game' }).click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a.page).getByRole('heading', { name: /Entry Owls/, level: 1 })).toBeVisible();
      expect(await gamePage(a.page).innerText()).toBe(seen);
      await appLink(a.page, 'STATS').click();
      await statsView(a.page, 'Games').click();
      await a.page.getByRole('button', { name: /Entry Owls/ }).first().click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a.page).getByRole('heading', { name: /Entry Owls/, level: 1 })).toBeVisible();
      expect(await gamePage(a.page).innerText()).toBe(seen);
    } finally { await a.context.close(); }
  });

  test('G3, G5: a Viewer reads a Final\'s play-by-play without the Score view; the Viewer and the Captain get their actions (Requirements 8, 10)', async ({ browser }) => {
    const ownerEmail = email('g3-owner'), viewerEmail = email('g3-viewer'), team = `G3 ${nextSeq()}`;
    const a = await device(browser), v = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      const code = await invite(a.page, viewerEmail, 'viewer');
      await join(v.page, viewerEmail, code, team, 'Viewer');
      await startFor(a.page, team, { opponent: 'Viewer Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await endGame(a.page);
      await syncNow(v.page);
      await openTeamFromHome(v.page, team);
      await expect(teamPrimary(v.page)).toHaveText('View Game Summary', { timeout: 30_000 });
      expect(await hasActiveGame(v.page)).toBe(false);
      await teamPrimary(v.page).click();
      // Red today: View Game Summary installs the game in the scoring slot and opens Score.
      await expect(v.page).toHaveURL(gamePageUrl(id));
      await expect(scoreRegion(v.page)).toHaveCount(0);
      await gamePageView(v.page, 'Play-by-play').click();
      await expect(playByPlay(v.page).getByRole('listitem')).not.toHaveCount(0);
      expect(await hasActiveGame(v.page)).toBe(false);
      const viewerDiscard = gamePage(v.page).getByRole('button', { name: 'Discard for the team' });
      await expect(viewerDiscard).toBeDisabled();
      await expect(viewerDiscard).toHaveAccessibleDescription(/\S/);
      await expect(gamePage(v.page).getByRole('button', { name: 'Reopen this game' })).toHaveCount(0);
      await expect(gamePage(v.page).getByRole('button', { name: 'Take over scoring' })).toHaveCount(0);
      // The Captain (role `owner`) who scored it gets Reopen and Discard for the team on the same page.
      await goHome(a.page);
      await appLink(a.page, 'STATS').click();
      await statsView(a.page, 'Games').click();
      await a.page.getByRole('button', { name: /Viewer Owls/ }).first().click();
      await expect(a.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a.page).getByRole('button', { name: 'Reopen this game' })).toBeEnabled();
      await expect(gamePage(a.page).getByRole('button', { name: 'Discard for the team' })).toBeEnabled();
    } finally { await a.context.close(); await v.context.close(); }
  });

  test('#82: a Captain discards a zero-play game from the team’s Games on a second device without taking over', async ({ browser }) => {
    test.setTimeout(120_000);
    const ownerEmail = email('empty-owner'), team = `Empty ${nextSeq()}`, opponent = 'Empty Owls';
    const a = await device(browser), b = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent, date: '2026-12-29' });
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      await signIn(b.page, ownerEmail);
      await syncNow(b.page);
      await openTeamFromHome(b.page, team);
      await teamSection(b.page, 'Games').click();
      const live = listItem(b.page.getByRole('list', { name: 'In progress', exact: true }), opponent);
      await live.getByRole('button', { name: 'Follow' }).click();
      await expect(gamePage(b.page).getByRole('button', { name: 'Take over scoring' })).toBeVisible();
      await expect(gamePage(b.page).getByRole('button', { name: 'Remove from this device' })).toHaveCount(0);
      const discard = gamePage(b.page).getByRole('button', { name: 'Discard for the team' });
      const prompts: string[] = [];
      const cancel = (d: Dialog) => { prompts.push(d.message()); void d.dismiss(); };
      b.page.on('dialog', cancel);
      await discard.click();
      b.page.off('dialog', cancel);
      expect(prompts).toEqual([expect.stringContaining('for the whole team?')]);
      await expect(discard).toBeEnabled();
      b.page.once('dialog', d => void d.accept());
      await discard.click();
      await expect(b.page.getByRole('status').filter({ hasText: 'for the team.' })).toBeVisible({ timeout: 30_000 });
      await expect(gamePage(b.page)).toHaveCount(0);
      await expect(b.page.getByRole('region', { name: 'Team games' })).toBeVisible();
      await expect(live).toHaveCount(0);
      expect(await hasActiveGame(b.page)).toBe(false);
      await syncNow(a.page);
      await expect(a.page.getByRole('status').filter({ hasText: 'discarded for the team, so it was closed and removed from this device' })).toBeVisible({ timeout: 30_000 });
    } finally { await a.context.close(); await b.context.close(); }
  });

  test('G6: a game another device scores opens on the Game page as followed, with Take over for the Captain and no Resume (Requirement 11)', async ({ browser }) => {
    const ownerEmail = email('g6-owner'), team = `G6 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Live Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      // The same Captain follows on a second device.
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await goHome(a2.page);
      // Before WP-6 a teammate's game showed Resume (IA-06); now it opens the Game page (D-103).
      const live = a2.page.getByRole('list', { name: 'In progress' });
      await expect(listItem(live, 'Live Owls')).toBeVisible({ timeout: 30_000 });
      await expect(a2.page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
      await listItem(live, 'Live Owls').getByRole('button', { name: 'Follow' }).click();
      await expect(a2.page).toHaveURL(gamePageUrl(id));
      await expect(gamePage(a2.page).getByRole('button', { name: 'Take over scoring' })).toBeVisible();
      await expect(gamePage(a2.page).getByRole('button', { name: /^Resume/ })).toHaveCount(0);
      expect(await hasActiveGame(a2.page)).toBe(false);
      await gamePageView(a2.page, 'Play-by-play').click();
      const plays = await playByPlay(a2.page).getByRole('listitem').count();
      await strikeout(a.page);
      await endGame(a.page);
      await syncNow(a2.page);
      await a2.page.goto(gamePageHref(id, 'plays'));
      await expect(playByPlay(a2.page).getByRole('listitem')).not.toHaveCount(plays);
      await gamePageView(a2.page, 'Summary').click();
      await expect(gamePage(a2.page).getByText('Final', { exact: true })).toBeVisible();
      await expect(gamePage(a2.page).getByRole('button', { name: 'Take over scoring' })).toHaveCount(0);
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('G8: offline, a held Final opens on the Game page with box score and play-by-play and no prompt (Requirement 13)', async ({ browser }) => {
    const ownerEmail = email('g8-owner'), team = `G8 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Offline Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await endGame(a.page);
      await a.context.setOffline(true);
      await expectNoDialog(a.page, async () => {
        await goHome(a.page);
        // Red today: Home's "Recent scores" cannot be tapped, and there is no Game page.
        const recentGame = listItem(a.page.getByRole('list', { name: 'Recent scores' }), 'Offline Owls').getByRole('button', { name: 'View game' });
        await expect(recentGame).toBeVisible();
        await recentGame.click();
        await expect(a.page).toHaveURL(gamePageUrl(id));
        await expect(gamePage(a.page).locator('table.line-score')).toBeVisible();
        await gamePageView(a.page, 'Play-by-play').click();
        await expect(playByPlay(a.page).getByRole('listitem')).not.toHaveCount(0);
      });
    } finally { await a.context.close(); }
  });

  test('G14: a reopened game shows in one place on every device, and Take over opens it in Score to end it again (#82, D-27, D-104)', async ({ browser }) => {
    const ownerEmail = email('g14-owner'), team = `G14 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    const inList = (page: Page, name: string) => listItem(page.getByRole('list', { name, exact: true }), 'Reopen Owls');
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await schedulePlan(a.page, team, 'Reopen Owls', '2026-12-29');
      await startPreparedGame(a.page, team, 'Reopen Owls');
      const id = await activeId(a.page);
      await strikeout(a.page);
      await endGame(a.page);
      // The same Captain (role `owner`) reopens it on a second device; the first device still holds scoring.
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await a2.page.goto(gamePageHref(id));
      let asked = '';
      a2.page.once('dialog', d => { asked = d.message(); void d.accept(); });
      await gamePage(a2.page).getByRole('button', { name: 'Reopen this game' }).click();
      const takeOver = gamePage(a2.page).getByRole('button', { name: 'Take over scoring' });
      await expect(takeOver).toBeEnabled({ timeout: 30_000 });
      expect(asked).toMatch(/^Reopen this Final game for the team\?/);
      // D-104: the plays still end the game, but the team reopened it, so it is listed in one place only.
      await expect(gamePage(a2.page).getByText('Reopened', { exact: true })).toBeVisible();
      await expect(gamePage(a2.page).getByText('Final', { exact: true })).toHaveCount(0);
      await syncNow(a.page);
      await goHome(a.page);
      await expect(inList(a.page, 'In progress')).toBeVisible({ timeout: 30_000 });
      await expect(inList(a.page, 'Recent scores')).toHaveCount(0);
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      await expect(inList(a.page, 'Started scheduled games')).toBeVisible();
      await expect(inList(a.page, 'Final games')).toHaveCount(0);
      await a2.page.goto(gamePageHref(id));
      // Red before the fix: Take over moved scoring but left the person on the Game page.
      a2.page.once('dialog', d => void d.accept());
      const takeOverDialog = a2.page.waitForEvent('dialog');
      await gamePage(a2.page).getByRole('button', { name: 'Take over scoring' }).click();
      expect((await takeOverDialog).message()).toMatch(/^The scoring device's last play reached the team at .+\. Plays it recorded after that will not be added\. They stay on that device, where they can be downloaded\. Take over scoring on this device\?$/u);
      await expect(scoreRegion(a2.page)).toBeVisible({ timeout: 30_000 });
      expect(await activeId(a2.page)).toBe(id);
      // The plays are still Final: undo the ending in the Scorebook, then end the game again.
      await gameTab(a2.page, 'Scorebook').click();
      await a2.page.getByRole('button', { name: /^Undo: / }).click();
      await gameTab(a2.page, 'Score').click();
      await endGame(a2.page);
      await a2.page.goto(gamePageHref(id));
      await expect(gamePage(a2.page).getByText('Final', { exact: true })).toBeVisible();
      await expect(gamePage(a2.page).getByRole('button', { name: 'Reopen this game' })).toBeEnabled({ timeout: 30_000 });
      await expect(gamePage(a2.page).getByRole('button', { name: 'Take over scoring' })).toHaveCount(0);
      await syncNow(a.page);
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      await expect(inList(a.page, 'Started scheduled games')).toHaveCount(0, { timeout: 30_000 });
      await expect(inList(a.page, 'Final games')).toBeVisible();
    } finally { await a.context.close(); await a2.context.close(); }
  });

  test('G11: a Game page link opens for a member, falls back to the team\'s Games, and shows nothing to another account (Requirements 9, 16)', async ({ browser }) => {
    const ownerEmail = email('g11-owner'), otherEmail = email('g11-other'), team = `G11 ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Link Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await endGame(a.page);
      const teamId = await openTeamFromHome(a.page, team);
      const tab = await a.context.newPage();
      await tab.goto(gamePageHref(id, 'plays'));
      // Red today: #/games/... is not a route, so the link lands on Home.
      await expect(gamePage(tab)).toBeVisible({ timeout: 30_000 });
      await expect(playByPlay(tab).getByRole('listitem')).not.toHaveCount(0);
      await gamePageBack(tab).click();
      await expect(tab).toHaveURL(new RegExp(`#/teams/${escapeRe(encodeURIComponent(teamId))}/games$`));
      await allow(b.page, otherEmail, false);
      await signIn(b.page, otherEmail);
      await b.page.goto(gamePageHref(id, 'summary'));
      await expect(b.page.getByText(/^This game isn.t available to this account\.$/)).toBeVisible({ timeout: 30_000 });
      await expect(b.page.getByText('Link Owls')).toHaveCount(0);
    } finally { await a.context.close(); await b.context.close(); }
  });

  test('G12: a signed-in bare launch with a Final in the slot lands on Home (Requirement 17, D-93)', async ({ browser }) => {
    const ownerEmail = email('g12-owner'), team = `G12 ${nextSeq()}`;
    const a = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Launch Owls', date: '2026-12-29' });
      await strikeout(a.page);
      await endGame(a.page);
      await a.page.goto('./');
      // Red today: D-47 sends the launch to the Final game's Score view.
      await expect(a.page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
      await expect(scoreRegion(a.page)).toHaveCount(0);
    } finally { await a.context.close(); }
  });
});

// Independent review of v1.3.1 and v1.3.2 (2026-12-31): each test reproduces one Blocking or Major finding and fails on `3d8568f`.
test.describe('v1.3.x Game page review fixes (#82)', () => {
  test('G15: cancelling the switch to another game leaves scoring where it was, so Take over never moves it first (Requirement 10.8)', async ({ browser }) => {
    test.setTimeout(120_000);
    const ownerEmail = email('g15-owner'), team = `G15 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Held Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // The same Captain (role `owner`) scores another game on a second device, then opens the first one's Game page.
      await signIn(a2.page, ownerEmail);
      await startFor(a2.page, team, { opponent: 'Own Owls', date: '2026-12-30' });
      const own = await activeId(a2.page);
      await syncNow(a2.page);
      await a2.page.goto(gamePageHref(id));
      const asked: string[] = [];
      a2.page.on('dialog', d => { asked.push(d.message()); void (asked.length === 1 ? d.accept() : d.dismiss()); });
      await gamePage(a2.page).getByRole('button', { name: 'Take over scoring' }).click();
      await expect.poll(() => asked.length).toBe(2);
      expect(asked[1]).toMatch(/^Open (vs|@) Held Owls \(2026-12-29\) on this device\?/u);
      // Cancel changed nothing: this device's game is still open, and the first device still scores (Take over is still offered).
      expect(await activeId(a2.page)).toBe(own);
      await syncNow(a2.page);
      await a2.page.goto(gamePageHref(id));
      await expect(gamePage(a2.page).getByRole('button', { name: 'Take over scoring' })).toBeEnabled({ timeout: 30_000 });
      await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    } finally { await a.context.close(); await a2.context.close(); }
  });
  test('G16: the team\'s Games follow an unscheduled live game, also once it is removed from this device (Requirements 7.1, 13.3)', async ({ browser }) => {
    test.setTimeout(120_000);
    const ownerEmail = email('g16-owner'), team = `G16 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    const live = (page: Page) => listItem(page.getByRole('list', { name: 'In progress', exact: true }), 'Unscheduled Owls');
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Unscheduled Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // The scoring device resumes it from the team's Games (red before: only a Started scheduled game had an entry).
      await openTeamFromHome(a.page, team);
      await teamSection(a.page, 'Games').click();
      await expect(live(a.page).getByRole('button', { name: 'Resume' })).toBeVisible();
      // A teammate's device follows it there.
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await openTeamFromHome(a2.page, team);
      await teamSection(a2.page, 'Games').click();
      await live(a2.page).getByRole('button', { name: 'Follow' }).click();
      await expect(a2.page).toHaveURL(gamePageUrl(id));
      expect(await hasActiveGame(a2.page)).toBe(false);
      // Removed from this device, it stays in the team's Games, from the team record.
      a2.page.on('dialog', d => void (/for the whole team\?/u.test(d.message()) ? d.dismiss() : d.accept()));
      await gamePage(a2.page).getByRole('button', { name: 'Remove from this device' }).click();
      await syncNow(a2.page);
      await openTeamFromHome(a2.page, team);
      await teamSection(a2.page, 'Games').click();
      await expect(live(a2.page).getByRole('button', { name: 'Follow' })).toBeVisible({ timeout: 30_000 });
    } finally { await a.context.close(); await a2.context.close(); }
  });
  test('G18: Remove from this device asks about this device only, and offline the removed game keeps its date and opponent (Requirements 13.2, 13.3)', async ({ browser }) => {
    test.setTimeout(120_000);
    const ownerEmail = email('g18-owner'), team = `G18 ${nextSeq()}`;
    const a = await device(browser), a2 = await device(browser);
    try {
      await syncedCloudTeam(a.page, ownerEmail, team);
      await startFor(a.page, team, { opponent: 'Removed Owls', date: '2026-12-29' });
      const id = await activeId(a.page);
      await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
      // The same Captain (role `owner`) follows it on a second device and removes that copy.
      await signIn(a2.page, ownerEmail);
      await syncNow(a2.page);
      await a2.page.goto(gamePageHref(id));
      const asked: string[] = [];
      a2.page.on('dialog', d => { asked.push(d.message()); void (/for the whole team\?/u.test(d.message()) ? d.dismiss() : d.accept()); });
      await gamePage(a2.page).getByRole('button', { name: 'Remove from this device' }).click();
      // Red before: the Captain was first asked to discard it for the whole team.
      await expect.poll(() => asked.length).toBeGreaterThan(0);
      expect(asked[0]).toMatch(/^Remove (vs|@) Removed Owls from this device only\?/u);
      expect(asked[0]).toContain('stays in the cloud for the team');
      await expect(a2.page).not.toHaveURL(gamePageUrl(id));
      expect(asked).toHaveLength(1);
      await syncNow(a2.page);
      // Offline, its Game page names the game and its date (Requirement 13.2).
      await a2.context.setOffline(true);
      await a2.page.evaluate(href => { window.location.hash = href; }, `#/games/${encodeURIComponent(id)}/summary`);
      await expect(gamePage(a2.page).getByRole('heading', { name: /^(vs|@) Removed Owls$/u })).toBeVisible();
      await expect(gamePage(a2.page).getByText('Dec 29, 2026')).toBeVisible();
      await expect(gamePage(a2.page).getByText("Play-by-play loads when you're online.")).toBeVisible();
      await a2.context.setOffline(false);
    } finally { await a.context.close(); await a2.context.close(); }
  });
  test('G17: signed in, a saved game of a device team keeps Discard from this device and Add this game to <team> (Requirements 10.7, 4.3)', async ({ browser }) => {
    test.setTimeout(90_000);
    const ownerEmail = email('g17-owner'), team = `G17 ${nextSeq()}`;
    const { page, context } = await device(browser);
    try {
      await syncedCloudTeam(page, ownerEmail, team);
      // A device team with the cloud team's name (teams imported signed in stay on this device).
      // D-94 (5): signed in, the team files are on Account; the imported team is then listed in TEAMS.
      await openAccount(page);
      const now = '2026-11-20T12:00:00.000Z';
      await page.getByLabel('Import teams (JSON)').setInputFiles({ name: 'teams.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        format: 'diamond-ledger-teams', schema: 1, exportedAt: now,
        teams: [{ teamId: `device-${nextSeq()}-${Date.now().toString(36)}`, name: team, players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], createdAt: now, updatedAt: now }],
      })) });
      await appLink(page, 'TEAMS').click();
      await expect(page.getByRole('list', { name: 'On this device only' }).getByRole('listitem').filter({ hasText: team })).toBeVisible();
      // Score a game for the device team and end it.
      await goHome(page);
      await tap(page, 'Start Quick Game');
      const playingFor = page.getByLabel('Playing for');
      await playingFor.selectOption((await playingFor.locator('option').filter({ hasText: new RegExp(`^${escapeRe(team)} · .* · On this device only$`, 'u') }).getAttribute('value'))!);
      await page.getByLabel('Opponent').fill('Garage Owls'); await page.getByLabel('Game date').fill('2026-12-29');
      await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
      await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
      await tap(page, 'Start game →');
      await expect(scoreRegion(page)).toBeVisible();
      const id = await activeId(page);
      await strikeout(page);
      await tap(page, 'Game ⋯');
      const ending = dialog(page);
      await ending.getByRole('button', { name: 'End game', exact: true }).click();
      await ending.getByRole('button', { name: /^Keep actual score/ }).click();
      await ending.getByLabel(/Reason \/ umpire decision \(required\)/).fill('Time');
      await ending.getByRole('button', { name: 'End Game', exact: true }).click();
      await expect(page.getByText('Final', { exact: true })).toBeVisible();
      await page.goto(gamePageHref(id));
      await expect(gamePage(page).getByRole('heading', { name: /^(vs|@) Garage Owls$/u })).toBeVisible();
      // Red before: any team ID made it a team game, so these were hidden and "Discard for the team" showed, disabled.
      await expect(gamePage(page).getByRole('button', { name: 'Discard from this device' })).toBeVisible();
      await expect(gamePage(page).getByRole('button', { name: `Add this game to ${team}` })).toBeVisible();
      await expect(gamePage(page).getByRole('button', { name: 'Discard for the team' })).toHaveCount(0);
    } finally { await context.close(); }
  });
  test('G19: Resume on the Game page opens a game this device controls that is not the open game (#141, Requirement 10.6)', async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await device(browser);
    const quickGame = async (opponent: string) => {
      await goHome(page);
      await tap(page, 'Start Quick Game');
      await expect(page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
      await page.getByLabel('Opponent').fill(opponent); await page.getByLabel('Game date').fill('2026-12-29');
      await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
      await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click();
      await tap(page, 'Start game →');
      await expect(scoreRegion(page)).toBeVisible();
      await strikeout(page);
      return activeId(page);
    };
    try {
      const address = email('g19');
      await allow(page, address);
      await signIn(page, address);
      page.on('dialog', d => void d.accept());
      // Two device-only games: the first moves to Stats → Games, still unfinished, when the second starts.
      const first = await quickGame('First Owls');
      const second = await quickGame('Second Owls');
      expect(second).not.toBe(first);
      await page.goto(gamePageHref(first));
      const resume = gamePage(page).getByRole('button', { name: 'Resume', exact: true });
      await expect(resume).toBeVisible();
      // Red before: Resume acted only for the game in the slot, so nothing happened.
      await resume.click();
      await expect(scoreRegion(page)).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => activeId(page)).toBe(first);
    } finally { await context.close(); }
  });
});
