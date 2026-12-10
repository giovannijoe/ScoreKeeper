// v0.9.1 fix 2: a "scoring was taken over" Conflict no longer traps plays on a device that is the scorer again.
// The iPad scenario: a device scores offline, another device of the same owner takes over and hands off, and the first device claims scoring again.
// Its game contains every cloud play, so the Conflict ends and the waiting plays upload. The result of each Conflict button shows beside it.
import { expect, test } from '@playwright/test';
import { activeId, allow, back, cloudEvents, device, email, makeTeam, openAccount, pill, signIn, startFor, strikeout } from './cloud-support.ts';

test.describe('Conflict after another device scored', () => {
  test.describe.configure({ timeout: 240_000 });
  test('the old scorer claims scoring again: the Conflict ends, the waiting plays upload, and each button says what it did', async ({ browser }) => {
    const owner = email('owner'), team = 'Wolves Conflict';
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('✓ Cloud Saved');
    const gameId = await activeId(a.page);
    await a.context.setOffline(true); await strikeout(a.page); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
    // The second device takes over (the cloud holds 1 play) and hands scoring off without scoring.
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await openAccount(b.page);
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Hand off scoring' }).click();
    await expect(b.page.getByText('Scoring handed off.')).toBeVisible({ timeout: 20_000 });
    // The first device comes back: its upload is refused (scoring was taken over), so it shows a Conflict and keeps its 3 plays.
    await a.context.setOffline(false);
    await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
    await openAccount(a.page);
    const conflicts = a.page.getByRole('region', { name: 'Conflicts' });
    await expect(conflicts).toContainText('Scoring was taken over by another device while this device was scoring offline.');
    // "Download my version" says what happened and changes nothing.
    const download = a.page.waitForEvent('download');
    await conflicts.getByRole('button', { name: 'Download my version' }).click(); await download;
    await expect(conflicts.getByText('Your version was saved as a file. Nothing else changed: the Conflict is still open.')).toBeVisible();
    expect(await cloudEvents(a.page, gameId)).toBe(1);
    // It claims scoring again. Its own game holds the cloud's play and its 2 offline plays, so nothing disagrees.
    const games = a.page.getByRole('region', { name: 'Games and sync' });
    await a.page.getByRole('region', { name: 'Account and sync' }).getByRole('button', { name: 'Sync now' }).click();
    await games.getByRole('button', { name: 'Score this game here' }).click();
    await expect(a.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => cloudEvents(a.page, gameId), { timeout: 40_000 }).toBe(3);
    await expect(pill(a.page)).toHaveText('✓ Cloud Saved', { timeout: 30_000 });
    await openAccount(a.page);
    await expect(a.page.getByRole('region', { name: 'Conflicts' })).toHaveCount(0);
    await a.context.close(); await b.context.close();
  });

  test('a real disagreement is kept: the device that scored different plays still has its Conflict and nothing is sent over the other scorer', async ({ browser }) => {
    const owner = email('owner'), team = 'Wolves Disagree';
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('✓ Cloud Saved');
    const gameId = await activeId(a.page);
    await a.context.setOffline(true); await strikeout(a.page); await expect(pill(a.page)).toHaveText('● Local Saved');
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await strikeout(b.page); await strikeout(b.page); await expect(pill(b.page)).toHaveText('✓ Cloud Saved');
    await a.context.setOffline(false);
    await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
    await openAccount(a.page);
    await expect(a.page.getByRole('region', { name: 'Conflicts' })).toBeVisible();
    // A negative check: give two sync rounds time to run, then confirm nothing changed. (Device A is not the scorer, so the Conflict must stay.)
    for (let i = 0; i < 2; i++) { await a.page.getByRole('region', { name: 'Account and sync' }).getByRole('button', { name: 'Sync now' }).click(); await a.page.waitForTimeout(2500); }
    await expect(a.page.getByRole('region', { name: 'Conflicts' })).toBeVisible();
    expect(await cloudEvents(b.page, gameId)).toBe(3);
    await a.context.close(); await b.context.close();
  });
});
