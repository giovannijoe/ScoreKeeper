// Regression: a background sync that downloads a teammate's game must not blank the open screen and send it back to the top.
// The download bumps the game-access epoch; the open game's access check used to drop to "Opening scorebook…" while it was re-read.
import { expect, test } from '@playwright/test';
import { gameTab, tap } from './support.ts';
import { activeId, allow, device, email, makeTeam, nextSeq, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';

test.describe.configure({ timeout: 180_000 });

test('the Scorebook keeps its scroll position when a sync downloads a teammate\'s game', async ({ browser }) => {
  const owner = email('owner'), mate = email('mate'), team = `Scroll ${nextSeq()}`;
  // A short screen so a few plays make the Scorebook scroll.
  const a = await device(browser, { width: 390, height: 480 }), b = await device(browser);
  await allow(a.page, owner);
  await signIn(a.page, owner); await makeTeam(a.page, team);
  await openAccount(a.page); await a.page.getByRole('button', { name: 'Team access' }).click();
  await a.page.getByLabel('Their email').fill(mate); await a.page.getByLabel('Invite as').selectOption('scorer');
  await tap(a.page, 'Create invitation');
  const code = await a.page.getByLabel('Code to send').inputValue();
  await signIn(b.page, mate);
  await b.page.getByLabel('Invitation code').fill(code); await tap(b.page, 'Join', { exact: true }); await tap(b.page, 'Join this team');
  await expect(b.page.getByText(`You joined ${team} as Scorer.`)).toBeVisible();

  await startFor(a.page, team);
  await strikeout(a.page); await strikeout(a.page);
  await expect(pill(a.page)).toHaveText('Cloud Saved');
  await gameTab(a.page, 'Scorebook').click();
  await expect(a.page.getByRole('heading', { name: 'Scorebook', exact: true })).toBeVisible();
  const bottom = await a.page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return window.scrollY; });
  expect(bottom).toBeGreaterThan(0);
  // Record the lowest scroll position and whether the placeholder ever replaced the Scorebook from here on.
  await a.page.evaluate(() => {
    const w = window as unknown as { minScroll: number; blanked: boolean };
    w.minScroll = window.scrollY; w.blanked = false;
    window.addEventListener('scroll', () => { w.minScroll = Math.min(w.minScroll, window.scrollY); });
    new MutationObserver(() => { if (document.body.textContent?.includes('Opening scorebook…')) w.blanked = true; }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });

  // A teammate scores another game for the team; this device downloads it on its next sync.
  await startFor(b.page, team, { opponent: 'Harbour Cats', date: '2026-11-30' }); await strikeout(b.page);
  await expect(pill(b.page)).toHaveText('Cloud Saved');
  const otherId = await activeId(b.page);
  await a.page.evaluate(() => window.dispatchEvent(new Event('online'))); // sync now, as when the network returns
  await expect.poll(() => a.page.evaluate(id => new Promise<boolean>(resolve => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onsuccess = () => { const r = open.result.transaction('snapshots', 'readonly').objectStore('snapshots').getAll(); r.onsuccess = () => { open.result.close(); resolve(JSON.stringify(r.result).includes(id)); }; };
  }), otherId), { timeout: 20_000 }).toBe(true);
  // Let the access re-check that follows the download finish before reading the result.
  await a.page.waitForTimeout(1_000);

  await expect(a.page.getByRole('heading', { name: 'Scorebook', exact: true })).toBeVisible();
  const seen = await a.page.evaluate(() => { const w = window as unknown as { minScroll: number; blanked: boolean }; return { minScroll: w.minScroll, blanked: w.blanked, now: window.scrollY }; });
  expect(seen.blanked).toBe(false);
  expect(seen.minScroll).toBe(bottom);
  expect(seen.now).toBe(bottom);
  await a.context.close(); await b.context.close();
});
