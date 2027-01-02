// #93: a Captain can take over a started team game whose first play has not reached the cloud. Before the fix the game was missing
// from Account & sync → Games in the cloud on the second device (the in-progress list required at least one accepted play), so there
// was no Take over scoring control.
import { expect, test } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, pill, signIn, startFor, strikeout } from './cloud-support.ts';

test.describe('#93 take over a game with no plays in the cloud yet', () => {
  test.describe.configure({ timeout: 180_000 });
  test('the scorer starts online, loses signal before the first play, and the Captain takes over on another device', async ({ browser }) => {
    const owner = email('take-empty'), team = `Empty ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    try {
      await allow(a.page, owner);
      await signIn(a.page, owner); await makeTeam(a.page, team);
      await startFor(a.page, team);
      await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 20_000 });
      const id = await activeId(a.page);
      expect(await cloudEvents(a.page, id)).toBe(0);
      // The first play stays on the scorer's phone.
      await a.context.setOffline(true);
      await strikeout(a.page);
      await expect(pill(a.page)).toHaveText('● Local Saved');
      await signIn(b.page, owner);
      const games = b.page.getByRole('region', { name: 'Games and sync' });
      await expect(games).toContainText('Scoring on another device', { timeout: 20_000 });
      b.page.once('dialog', d => void d.accept());
      const takeOverDialog = b.page.waitForEvent('dialog');
      await games.getByRole('button', { name: 'Take over scoring' }).click();
      // No play has reached the team, so only the time sentence is omitted (#148, D-111).
      expect((await takeOverDialog).message()).toBe('Plays it recorded after that will not be added. They stay on that device, where they can be downloaded. Take over scoring on this device?');
      await expect(b.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(b.page.getByText("isn't linked to a cloud team")).toHaveCount(0);
      await strikeout(b.page);
      await expect(pill(b.page)).toHaveText('Cloud Saved', { timeout: 20_000 });
      expect(await cloudEvents(b.page, id)).toBe(1);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});
