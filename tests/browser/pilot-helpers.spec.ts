import { expect, test } from '@playwright/test';
import { account, saved, sync } from '../pilot/app.ts';
import { localCopy } from '../pilot/scenarios/discard.ts';
import { switchAccountAndOpenSetup } from '../pilot/scenarios/setup.ts';
import { SIM_URL, activeId, allow, device, email, makeTeam, nextSeq, signIn, startFor, strikeout } from './cloud-support.ts';

test('pilot navigation waits for an account screen that is still loading without a header button', async ({ page }) => {
  await page.setContent('<main>Opening your scorebook…</main>');
  const opening = account(page);
  await page.locator('main').evaluate(main => { main.innerHTML = '<h2>Account &amp; sync</h2>'; });
  await opening;
});

test('pilot sync can cache a game before Open game and return through Account on reload', async ({ browser }) => {
  test.setTimeout(90_000);
  const owner = email('pilot'), team = `QA-Pilot-${nextSeq()}`;
  const a = await device(browser), b = await device(browser);
  try {
    await allow(a.page, owner);
    await signIn(a.page, owner);
    await makeTeam(a.page, team);
    await sync(a.page);
    await saved(a.page);
    await startFor(a.page, team);
    await strikeout(a.page);
    await saved(a.page);
    const id = await activeId(a.page);

    await signIn(b.page, owner);
    await sync(b.page);
    await expect.poll(() => localCopy(b.page, id)).not.toBeNull();
    const before = await localCopy(b.page, id);
    expect(await localCopy(b.page, 'missing')).toBeNull();
    await b.page.reload();
    await sync(b.page);
    expect(await localCopy(b.page, id)).toBe(before);
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

for (const active of [false, true]) {
  test(`pilot check 6 opens Setup after an account switch ${active ? 'with' : 'without'} a previous cloud game open`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { page, context } = await device(browser);
    const owner = email('initial'), other = email('other'), team = `QA-Switch-${nextSeq()}`;
    try {
      await allow(page, owner);
      await allow(page, other);
      await signIn(page, owner);
      await makeTeam(page, team);
      await sync(page);
      await saved(page);
      if (active) {
        await startFor(page, team);
        await strikeout(page);
        await saved(page);
      }
      const id = active ? await activeId(page) : null;
      await switchAccountAndOpenSetup(page, team, other, {
        before: async () => new Set<string>(),
        async code(address) {
          const response = await page.request.get(`${SIM_URL}/__sim/otp?email=${encodeURIComponent(address)}`);
          expect(response.ok()).toBe(true);
          return (await response.json()).code as string;
        },
      });
      await expect(page.getByLabel('Opponent', { exact: true })).toBeVisible();
      if (id) expect(await activeId(page)).toBe(id);
    } finally {
      await context.close();
    }
  });
}
