// v0.9.1: taking over scoring where this browser already holds a separate copy of the game that is not linked to the signed-in account
// (a leftover from another account on a shared browser, or from before accounts). It used to stop with a dead end. Now it says what the
// copy holds, downloads it, keeps a copy inside the browser, and only then replaces it, on the person's explicit choice.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gameTab } from './support.ts';
import { activeId, allow, cloudEvents, device, email, makeTeam, nextSeq, pill, signIn, startFor, strikeout } from './cloud-support.ts';

const record = (page: Page, key: string) => page.evaluate(k => new Promise<unknown>(resolve => {
  const o = indexedDB.open('diamond-ledger-v4'); o.onsuccess = () => { const r = o.result.transaction('snapshots', 'readonly').objectStore('snapshots').get(k); r.onsuccess = () => { o.result.close(); resolve(r.result); }; };
}), key);
const put = (page: Page, key: string, value: unknown) => page.evaluate(([k, v]) => new Promise<void>((resolve, reject) => {
  const o = indexedDB.open('diamond-ledger-v4'); o.onerror = () => reject(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('snapshots', 'readwrite'); tx.objectStore('snapshots').put(v, k as string); tx.oncomplete = () => { o.result.close(); resolve(); }; };
}), [key, value] as const);
const archived = (page: Page) => page.evaluate(() => new Promise<string[]>(resolve => {
  const o = indexedDB.open('diamond-ledger-v4'); o.onsuccess = () => { const r = o.result.transaction('archive', 'readonly').objectStore('archive').getAll(); r.onsuccess = () => { o.result.close(); resolve((r.result as { json: string }[]).map(x => x.json)); }; };
}));

test.describe('Take over scoring with a separate copy on this browser', () => {
  test.describe.configure({ timeout: 180_000 });
  test('says what the copy holds, downloads it, keeps it, replaces it only after the person agrees, and then scores', async ({ browser }) => {
    const owner = email('owner'), team = `Knights ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    const gameId = await activeId(a.page);
    // The second browser holds an older, unlinked copy of the same game: its saved record plus a link to some other account.
    const saved = await record(a.page, `game:${gameId}`) as { json: string };
    await b.page.goto('./'); await expect(b.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    await put(b.page, `game:${gameId}`, saved);
    const { teamId } = await record(a.page, `cloud-team:${gameId}`) as { teamId: string };
    await put(b.page, `cloud-team:${gameId}`, { kind: 'cloud-team-1', gameId, userId: 'someone-else', teamId });
    await signIn(b.page, owner);
    await expect(b.page.getByRole('region', { name: 'Games and sync' })).toContainText('Scoring on another device', { timeout: 20_000 });
    const messages: string[] = []; b.page.on('dialog', d => { messages.push(d.message()); void d.accept(); });
    const download = b.page.waitForEvent('download');
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/replaced-copy\.json$/);
    expect(JSON.parse(await (await file.createReadStream()).toArray().then(c => Buffer.concat(c).toString('utf8'))).events).toHaveLength(1);
    await expect(b.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    expect(messages.length).toBe(2);
    expect(messages[0]).toMatch(/^The scoring device's last play reached the team at .+\. Plays it recorded after that will not be added\. They stay on that device, where they can be downloaded\. Take over scoring on this device\?$/u);
    expect(messages[1]).toContain('separate copy of this game (1 play)');
    expect(messages[1]).toContain('downloaded first');
    expect(await archived(b.page)).toEqual([saved.json]); // the replaced copy is kept inside the browser, byte for byte
    expect(await record(b.page, `cloud-team:${gameId}`)).toMatchObject({ userId: expect.not.stringMatching(/^someone-else$/), gameId });
    await strikeout(b.page); await expect(pill(b.page)).toHaveText('Cloud Saved');
    await expect.poll(() => cloudEvents(b.page, gameId), { timeout: 20_000 }).toBe(2);
    await a.context.close(); await b.context.close();
  });

  test('declining the question leaves the copy, its link and the cloud exactly as they were', async ({ browser }) => {
    const owner = email('owner'), team = `Owls ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    const gameId = await activeId(a.page);
    const saved = await record(a.page, `game:${gameId}`) as { json: string };
    await b.page.goto('./'); await expect(b.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    const { teamId } = await record(a.page, `cloud-team:${gameId}`) as { teamId: string };
    const link = { kind: 'cloud-team-1', gameId, userId: 'someone-else', teamId };
    await put(b.page, `game:${gameId}`, saved); await put(b.page, `cloud-team:${gameId}`, link);
    await signIn(b.page, owner);
    await expect(b.page.getByRole('region', { name: 'Games and sync' })).toContainText('Scoring on another device', { timeout: 20_000 });
    let asked = 0; b.page.on('dialog', d => { asked += 1; void (asked === 1 ? d.accept() : d.dismiss()); });
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('region', { name: 'Games and sync' })).toContainText('Nothing was replaced.');
    expect(asked).toBe(2);
    expect(await record(b.page, `game:${gameId}`)).toEqual(saved);
    expect(await record(b.page, `cloud-team:${gameId}`)).toEqual(link);
    expect(await archived(b.page)).toEqual([]);
    await gameTab(a.page, 'Score').click(); await strikeout(a.page); // the first device is still the scorer
    await expect.poll(() => cloudEvents(a.page, gameId), { timeout: 20_000 }).toBe(2);
    await a.context.close(); await b.context.close();
  });

  test('a copy that belongs to another team is never offered for replacement', async ({ browser }) => {
    const owner = email('owner'), team = `Pilots ${nextSeq()}`;
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner);
    await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    const gameId = await activeId(a.page);
    const saved = await record(a.page, `game:${gameId}`) as { json: string };
    await b.page.goto('./'); await expect(b.page.getByRole('heading', { name: '1 · Game' })).toBeVisible();
    const link = { kind: 'cloud-team-1', gameId, userId: 'someone-else', teamId: 'a-different-team' };
    await put(b.page, `game:${gameId}`, saved); await put(b.page, `cloud-team:${gameId}`, link);
    await signIn(b.page, owner);
    await expect(b.page.getByRole('region', { name: 'Games and sync' })).toContainText('Scoring on another device', { timeout: 20_000 });
    const messages: string[] = []; b.page.on('dialog', d => { messages.push(d.message()); void d.accept(); });
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('region', { name: 'Games and sync' })).toContainText('belongs to another team. Nothing was replaced.');
    expect(messages).toHaveLength(1); // only the usual take-over question; no replacement was offered
    expect(await record(b.page, `game:${gameId}`)).toEqual(saved);
    expect(await record(b.page, `cloud-team:${gameId}`)).toEqual(link);
    expect(await archived(b.page)).toEqual([]);
    await a.context.close(); await b.context.close();
  });
});
