// Regression: a mouse wheel or trackpad scroll over a statistics table must scroll the page. `.table-scroll` used the
// `overscroll-behavior: contain` shorthand, which also stopped vertical scrolling from reaching the page, so over the Box Score
// and Season batting tables (which fill most of a phone screen) the wheel did nothing in Chrome. Sideways overscroll stays contained.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fixture, play, SEASON_GAMES, seasonGame } from './fixtures.ts';
import { gameTab, openGame } from './support.ts';
import { device, email, nextSeq } from './cloud-support.ts';
import { openCloudSeason, teamWithGames } from './v13x-support.ts';
import { withBases } from '../v05/helpers.ts';

/** Wheel down with the pointer over the first batting table; the page itself must move. */
async function wheelOverTable(page: Page) {
  const table = page.locator('.batting-scroll').first();
  await expect(table).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  let box = (await table.boundingBox())!;
  // Controls above the table (the Season sort row) can push it below the reachable pointer row: scroll it up, then measure the wheel from there.
  if (box.y > page.viewportSize()!.height - 240) { await page.evaluate(top => window.scrollTo(0, top - 200), box.y); box = (await table.boundingBox())!; }
  const startY = await page.evaluate(() => window.scrollY);
  const y = Math.min(box.y + box.height / 2, page.viewportSize()!.height - 120);
  expect(await page.evaluate(([x, py]) => !!document.elementFromPoint(x, py)?.closest('.table-scroll'), [box.x + box.width / 2, y]), 'the pointer is over the table').toBe(true);
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(startY);
  expect(await table.evaluate(e => getComputedStyle(e).overscrollBehaviorX)).toBe('contain');
}

test('the wheel scrolls the page over the Box Score batting table', async ({ page }) => {
  await openGame(page, play(play(withBases(fixture(), 0b001), 'HRI'), 'K'));
  await gameTab(page, 'Box Score').click();
  await wheelOverTable(page);
});

// D-87: season statistics are a cloud team's, so the Season table is shown for a signed-in team whose record holds the games.
test('the wheel scrolls the page over the Season batting table', async ({ browser }) => {
  test.setTimeout(150_000);
  const run = `${Date.now().toString(36)}-${nextSeq()}`;
  const { page, context } = await device(browser);
  try {
    await teamWithGames(page, email('wheel'), 'Sunday Sluggers', SEASON_GAMES.map(spec => seasonGame({ ...spec, id: `${spec.id}-wheel-${run}` })));
    await openCloudSeason(page, 'Sunday Sluggers');
    await wheelOverTable(page);
  } finally {
    await context.close();
  }
});
