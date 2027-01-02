// v0.9.5 (JF-1): a real game-log disagreement can be kept as a new cloud game; the old log is never edited.
import { expect, test } from '@playwright/test';
import type { Download, Page } from '@playwright/test';
import { activeId, allow, cloudEvents, device, email, makeTeam, openAccount, pill, signIn, SIM_URL, startFor, strikeout } from './cloud-support.ts';

const gameRow = (page: Page, id: string) => page.evaluate(async (id) => {
  const r = await fetch(`http://127.0.0.1:54399/__sim/game?id=${encodeURIComponent(id)}`);
  if (!r.ok) return null;
  return await r.json();
}, id) as Promise<{ version: number; head_hash: string; discarded_at: string | null } | null>;

/** Invite a member through Team access and accept the invitation on their device. */
async function inviteAndJoin(owner: Page, member: Page, team: string, memberEmail: string, role: 'Scorer' | 'Co-Captain') {
  await openAccount(owner);
  await owner.getByRole('button', { name: 'Team access' }).click();
  await owner.getByLabel('Their email').fill(memberEmail);
  if (role === 'Co-Captain') await owner.getByLabel('Invite as').selectOption('co_captain');
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  const code = await owner.getByLabel('Code to send').inputValue();

  await signIn(member, memberEmail);
  await member.getByLabel('Invitation code').fill(code);
  await member.getByRole('button', { name: 'Join', exact: true }).click();
  await member.getByRole('button', { name: 'Join this team' }).click();
  await expect(member.getByText(`You joined ${team} as ${role}`)).toBeVisible({ timeout: 20_000 });
}

test.describe('Keep my game', () => {
  test.describe.configure({ timeout: 240_000 });
  test('the local log becomes a new cloud game and the old log is soft-discarded unchanged', async ({ browser }) => {
    const owner = email('owner'), team = 'Keep Mine Team';
    const a = await device(browser), b = await device(browser);
    await allow(a.page, owner); await signIn(a.page, owner); await makeTeam(a.page, team);
    await startFor(a.page, team); await strikeout(a.page); await expect(pill(a.page)).toHaveText('Cloud Saved');
    const oldId = await activeId(a.page);
    await a.context.setOffline(true); await strikeout(a.page); await strikeout(a.page);
    await signIn(b.page, owner);
    b.page.once('dialog', d => void d.accept());
    await b.page.getByRole('region', { name: 'Games and sync' }).getByRole('button', { name: 'Take over scoring' }).click();
    await expect(b.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await strikeout(b.page); await strikeout(b.page);
    await expect(pill(b.page)).toHaveText('Cloud Saved', { timeout: 20_000 });

    await a.context.setOffline(false);
    await expect(pill(a.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
    await openAccount(a.page);
    const conflicts = a.page.getByRole('region', { name: 'Conflicts' });
    await expect(conflicts).toBeVisible();
    const before = await gameRow(a.page, oldId);
    expect(before).not.toBeNull();
    const downloads: Download[] = [];
    a.page.on('download', d => downloads.push(d));
    a.page.on('dialog', d => void d.accept());
    await conflicts.getByRole('button', { name: 'Keep my game' }).click();
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(() => activeId(a.page), { timeout: 30_000 }).not.toBe(oldId);

    const newId = await activeId(a.page);
    expect(newId).not.toBe(oldId);
    await expect.poll(() => cloudEvents(a.page, newId), { timeout: 30_000 }).toBe(3);
    const mine = downloads.find(file => file.suggestedFilename().endsWith('-my-version.json'));
    expect(mine).toBeDefined();
    const stream = await mine!.createReadStream();
    const backup = JSON.parse(Buffer.concat(await stream.toArray()).toString('utf8'));
    const published = await a.page.evaluate(async ([sim, id]) => {
      const { accessToken } = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1')!);
      const response = await fetch(`${sim}/rest/v1/game_events?select=event_id,at,action&game_id=eq.${id}&seq=gt.0&order=seq.asc`,
        { headers: { apikey: 'x', Authorization: `Bearer ${accessToken}` } });
      if (!response.ok) throw Error('Could not read the published plays.');
      const rows: { event_id: string; at: string; action: unknown }[] = await response.json();
      return rows.map(row => ({ id: row.event_id, at: row.at, action: row.action }));
    }, [SIM_URL, newId] as const);
    expect(published).toEqual(backup.events);
    await expect(pill(a.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    const after = await gameRow(a.page, oldId);
    expect(after?.version).toBe(before!.version);
    expect(after?.head_hash).toBe(before!.head_hash);
    expect(after?.discarded_at).not.toBeNull();
    await openAccount(a.page);
    await expect(a.page.getByRole('region', { name: 'Conflicts' })).toHaveCount(0);
    await a.context.close(); await b.context.close();
  });

  test('a Scorer gets no Keep my game, sees why, and keeps Download and Use the cloud game', async ({ browser }) => {
    const ownerEmail = email('owner'), scorerEmail = email('scorer'), team = 'Scorer Keep Team';
    const owner = await device(browser), scorer = await device(browser);
    await allow(owner.page, ownerEmail);
    await signIn(owner.page, ownerEmail);
    await makeTeam(owner.page, team);
    await inviteAndJoin(owner.page, scorer.page, team, scorerEmail, 'Scorer');
    await startFor(scorer.page, team);
    await strikeout(scorer.page);
    await expect(pill(scorer.page)).toHaveText('Cloud Saved');
    const oldId = await activeId(scorer.page);
    await scorer.context.setOffline(true);
    await strikeout(scorer.page); await strikeout(scorer.page);

    await openAccount(owner.page);
    const games = owner.page.getByRole('region', { name: 'Games and sync' });
    await expect(games.getByRole('button', { name: 'Take over scoring' })).toBeVisible({ timeout: 30_000 });
    owner.page.once('dialog', d => void d.accept());
    await games.getByRole('button', { name: 'Take over scoring' }).click();
    await expect(owner.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await strikeout(owner.page); await strikeout(owner.page);

    await scorer.context.setOffline(false);
    await expect(pill(scorer.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
    await openAccount(scorer.page);
    const conflicts = scorer.page.getByRole('region', { name: 'Conflicts' });
    await expect(conflicts).toBeVisible();
    await expect(conflicts.getByRole('button', { name: 'Keep my game' })).toHaveCount(0);
    await expect(conflicts).toContainText('Only a Captain or Co-Captain can keep this version as a separate game. Your version stays on this device, and you can download it.');
    const download = conflicts.getByRole('button', { name: 'Download my version' });
    await expect(download).toBeVisible();
    await expect(conflicts.getByRole('button', { name: 'Use the cloud game' })).toBeVisible();
    const downloads: string[] = [];
    scorer.page.on('download', d => downloads.push(d.suggestedFilename()));
    scorer.page.on('dialog', d => void d.accept());
    await download.click();
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
    const after = await gameRow(owner.page, oldId);
    expect(after?.discarded_at).toBeNull();
    await owner.context.close(); await scorer.context.close();
  });

  test('a Co-Captain can keep the local log; the old game is discarded and the published log stays intact', async ({ browser }) => {
    const ownerEmail = email('owner'), coCaptainEmail = email('cocaptain'), team = 'Co-Captain Keep Team';
    const owner = await device(browser), coCaptain = await device(browser);
    await allow(owner.page, ownerEmail);
    await signIn(owner.page, ownerEmail);
    await makeTeam(owner.page, team);
    await inviteAndJoin(owner.page, coCaptain.page, team, coCaptainEmail, 'Co-Captain');
    await startFor(coCaptain.page, team);
    await strikeout(coCaptain.page);
    await expect(pill(coCaptain.page)).toHaveText('Cloud Saved');
    const oldId = await activeId(coCaptain.page);
    await coCaptain.context.setOffline(true);
    await strikeout(coCaptain.page); await strikeout(coCaptain.page);

    await openAccount(owner.page);
    const games = owner.page.getByRole('region', { name: 'Games and sync' });
    await expect(games.getByRole('button', { name: 'Take over scoring' })).toBeVisible({ timeout: 30_000 });
    owner.page.once('dialog', d => void d.accept());
    await games.getByRole('button', { name: 'Take over scoring' }).click();
    await expect(owner.page.getByRole('region', { name: 'Score', exact: true })).toBeVisible({ timeout: 20_000 });
    await strikeout(owner.page); await strikeout(owner.page);
    await expect(pill(owner.page)).toHaveText('Cloud Saved', { timeout: 20_000 });

    await coCaptain.context.setOffline(false);
    await expect(pill(coCaptain.page)).toHaveText('▲ Conflict', { timeout: 30_000 });
    await openAccount(coCaptain.page);
    const conflicts = coCaptain.page.getByRole('region', { name: 'Conflicts' });
    await expect(conflicts).toBeVisible();
    const keep = conflicts.getByRole('button', { name: 'Keep my game' });
    await expect(keep).toBeVisible();
    const before = await gameRow(coCaptain.page, oldId);
    expect(before).not.toBeNull();
    const downloads: Download[] = [];
    coCaptain.page.on('download', d => downloads.push(d));
    coCaptain.page.on('dialog', d => void d.accept());
    await keep.click();
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(() => activeId(coCaptain.page), { timeout: 30_000 }).not.toBe(oldId);
    const newId = await activeId(coCaptain.page);
    expect(newId).not.toBe(oldId);
    await expect.poll(() => cloudEvents(coCaptain.page, newId), { timeout: 30_000 }).toBe(3);
    const mine = downloads.find(file => file.suggestedFilename().endsWith('-my-version.json'));
    expect(mine).toBeDefined();
    const stream = await mine!.createReadStream();
    const backup = JSON.parse(Buffer.concat(await stream.toArray()).toString('utf8'));
    const published = await coCaptain.page.evaluate(async ([sim, id]) => {
      const { accessToken } = JSON.parse(localStorage.getItem('scorekeeper-cloud-session-1')!);
      const response = await fetch(`${sim}/rest/v1/game_events?select=event_id,at,action&game_id=eq.${id}&seq=gt.0&order=seq.asc`,
        { headers: { apikey: 'x', Authorization: `Bearer ${accessToken}` } });
      if (!response.ok) throw Error('Could not read the published plays.');
      const rows: { event_id: string; at: string; action: unknown }[] = await response.json();
      return rows.map(row => ({ id: row.event_id, at: row.at, action: row.action }));
    }, [SIM_URL, newId] as const);
    expect(published).toEqual(backup.events);
    await expect(pill(coCaptain.page)).toHaveText('Cloud Saved', { timeout: 30_000 });
    const after = await gameRow(coCaptain.page, oldId);
    expect(after?.version).toBe(before!.version);
    expect(after?.head_hash).toBe(before!.head_hash);
    expect(after?.discarded_at).not.toBeNull();
    await openAccount(coCaptain.page);
    await expect(coCaptain.page.getByRole('region', { name: 'Conflicts' })).toHaveCount(0);
    await owner.context.close(); await coCaptain.context.close();
  });
});
