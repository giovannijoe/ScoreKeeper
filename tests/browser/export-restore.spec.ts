// Workflow 7: Export and restore.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { activityCsv, inningsCsv, playByPlayCsv, statsCsv } from '../../src/domain/export.ts';
import { backup, exec, fixture, pendingGame, play } from './fixtures.ts';
import { gameTab, halfStat, openGame, score, storedEventCount, tap } from './support.ts';

/** v0.7.2: exports, "Set up a new game" and Restore live in the More view during a game. */
const toMore = async (page: Page) => {
  const nav = page.getByRole('navigation', { name: 'Game views' });
  await expect(nav.or(page.getByRole('heading', { name: '1 · Set up your game' }))).toBeVisible(); // wait for Setup or a game, then decide
  if (await nav.count()) await gameTab(page, 'More').click();
};
async function download(page: Page, button: string): Promise<{ name: string; text: string }> {
  await toMore(page);
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).click()]);
  return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
}
const restoreInput = (page: Page) => ({ setInputFiles: async (f: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => { await toMore(page); await page.locator('input[type=file]').setInputFiles(f); } });
const file = (name: string, text: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test.describe('Export', () => {
  test('every CSV and the raw JSON backup download with the exact content the engine computes for this game', async ({ page }) => {
    const state = exec(play(play(play(fixture({ innings: 3 }), 'K'), '1B'), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' });
    await openGame(page, state);
    const json = await download(page, 'Raw JSON backup');
    expect(json.name).toBe('diamond-ledger-v0.5-backup.json');
    expect(json.text, 'the backup is byte-identical to the history that was loaded').toBe(backup(state));
    expect(JSON.parse(json.text)).toMatchObject({ schemaVersion: 4, engine: 'diamond-v4' });

    const strict = await download(page, 'Strict stats CSV');
    expect(strict.name).toBe('batting-stats.csv');
    const expectedStrict = statsCsv(state, 'strict');
    expect(expectedStrict.ok).toBe(true);
    expect(strict.text).toBe(expectedStrict.ok ? expectedStrict.csv : '');
    expect(strict.text.startsWith('\uFEFF"STRICT STATISTICS"')).toBe(true);
    expect(strict.text).toContain('"Mike","10"');
    expect(strict.text).toContain('"TEAM TOTAL"');

    const provisional = await download(page, 'Provisional stats CSV');
    expect(provisional.name).toBe('batting-stats-PROVISIONAL-INCOMPLETE.csv');
    expect(provisional.text.startsWith('\uFEFF"PROVISIONAL — INCOMPLETE STATISTICS"')).toBe(true);

    const activity = await download(page, 'Activity CSV');
    expect(activity.name).toBe('activity.csv');
    expect(activity.text).toBe(activityCsv(state));

    const pbp = await download(page, 'Play-by-play CSV');
    expect(pbp.name).toBe('play-by-play.csv');
    expect(pbp.text).toBe(playByPlayCsv(state));
    expect(pbp.text.split('\r\n').filter(Boolean)).toHaveLength(1 + 4); // header + K, 1B, HR(I), end of half

    const innings = await download(page, 'Innings CSV');
    expect(innings.name).toBe('innings.csv');
    expect(innings.text).toBe(inningsCsv(state));
  });

  test('strict stats export is blocked while credit is pending, with the reason shown; the provisional export is labelled incomplete', async ({ page }) => {
    const state = pendingGame();
    await openGame(page, state);
    await toMore(page);
    await tap(page, 'Strict stats CSV');
    await expect(page.getByRole('alert')).toContainText('Strict statistics are blocked: 1 pending credit entry');
    const provisional = await download(page, 'Provisional stats CSV');
    expect(provisional.text).toContain('PROVISIONAL — INCOMPLETE STATISTICS');
    expect(provisional.text).toContain('PENDING AB/H/TB');
  });

  test('exports include undone history in the raw backup and mark it UNDONE in play-by-play', async ({ page }) => {
    await openGame(page, play(fixture(), 'K'));
    await gameTab(page, 'Scorebook').click();
    await page.getByRole('button', { name: /^Undo:/ }).click();
    await expect.poll(() => storedEventCount(page)).toBe(2);
    const pbp = await download(page, 'Play-by-play CSV');
    expect(pbp.text).toContain('"UNDONE"');
    expect(pbp.text).toContain('"UNDO"');
    const json = JSON.parse((await download(page, 'Raw JSON backup')).text);
    expect(json.events).toHaveLength(2);
  });
});

test.describe('Restore', () => {
  test('a backup made in the browser restores the same game after "Set up a new game" (round trip)', async ({ page }) => {
    await openGame(page, play(play(fixture(), '1B'), 'K'));
    const backupFile = await download(page, 'Raw JSON backup');
    page.once('dialog', d => { expect(d.message()).toContain('Set up a new game?'); void d.accept(); });
    await gameTab(page, 'More').click(); await tap(page, 'Set up a new game');
    await expect(page.getByRole('heading', { name: '1 · Set up your game' })).toBeVisible();
    await restoreInput(page).setInputFiles(file('round-trip.json', backupFile.text));
    await expect(page.getByRole('region', { name: 'Score', exact: true })).toBeVisible();
    expect(await halfStat(page, 0)).toBe('1/3');
    await expect(page.locator('.base-1 strong')).toHaveText('Mike');
    expect(await storedEventCount(page)).toBe(2);
    await page.reload();
    await expect(page.locator('.base-1 strong')).toHaveText('Mike');
    expect((await download(page, 'Raw JSON backup')).text, 'restore then export is lossless').toBe(backupFile.text);
  });

  test('restoring over an active game asks first; declining changes nothing, accepting replaces it', async ({ page }) => {
    await openGame(page, play(fixture(), 'HRI')); // 1–0
    const other = exec(play(play(fixture({ innings: 3 }), 'HRI'), 'HRI'), { type: 'endHalf', reason: 'early', note: 'agreed' }); // 2–0, bottom 1
    let message = '';
    page.once('dialog', d => { message = d.message(); void d.dismiss(); });
    await restoreInput(page).setInputFiles(file('other.json', backup(other)));
    await expect.poll(() => message).toContain('Replace the active v0.5 game?');
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    expect(await storedEventCount(page)).toBe(1);
    page.once('dialog', d => void d.accept());
    await restoreInput(page).setInputFiles(file('other.json', backup(other)));
    await expect(page.getByText('▼ BOTTOM 1 of 3 · NORTHSIDE OWLS BATTING')).toBeVisible();
    expect(await score(page)).toEqual({ us: '2', them: '0' });
    expect(await storedEventCount(page)).toBe(3);
  });

  test('invalid files are rejected with a message and the active game is untouched', async ({ page }) => {
    await openGame(page, play(fixture(), 'HRI'));
    for (const [name, text] of [['junk.json', 'this is not json'], ['wrong-schema.json', JSON.stringify({ schemaVersion: 99, engine: 'x', events: [] })], ['tampered.json', backup(play(fixture(), 'HRI')).replace('"outcome": "HRI"', '"outcome": "nonsense"')]] as const) {
      await restoreInput(page).setInputFiles(file(name, text));
      await expect(page.getByRole('alert'), name).toContainText('Backup rejected without changing game');
      expect(await score(page), name).toEqual({ us: '1', them: '0' });
      expect(await storedEventCount(page), name).toBe(1);
    }
  });

  test('older-version backups (schema 1/2 and 3) open read-only and never replace the active game', async ({ page }) => {
    await openGame(page, play(fixture(), 'HRI'));
    await restoreInput(page).setInputFiles(file('v04.json', readFileSync('tests/fixtures/v04-schema3.json', 'utf8')));
    await expect(page.getByRole('heading', { name: 'Previous-version game · read-only' })).toBeVisible();
    await expect(page.getByText(/Opened through the frozen v0\.4 replay/)).toBeVisible();
    await tap(page, 'Close');
    await restoreInput(page).setInputFiles(file('v03.json', readFileSync('tests/fixtures/legacy-v03-schema2.json', 'utf8')));
    await expect(page.getByText(/Opened through the frozen v0\.3 replay/)).toBeVisible();
    await tap(page, 'Close');
    expect(await score(page)).toEqual({ us: '1', them: '0' });
    expect(await storedEventCount(page)).toBe(1);
  });
});
