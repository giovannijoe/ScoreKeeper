// v1.2.1 (#89, #48): opening a game never replaces this device's own plays, the conflict download is this device's version,
// and the team's Started card never brings back a game discarded for the team or removed from this device without asking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
installFakeIndexedDb();
const { FakeCloud } = await import('../../src/sync/fakeGateway.ts');
const { SyncStore } = await import('../../src/sync/syncStore.ts');
const { SyncEngine } = await import('../../src/sync/engine.ts');
const { conflictExportJson } = await import('../../src/storage/scopedAccess.ts');
import type { LocalData } from '../../src/sync/engine.ts';
import type { Role } from '../../src/sync/gateway.ts';
import { historyOfBackup, keepsHistory } from '../../src/sync/history.ts';
import { createGame, proposePlay } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { importDecision } from '../../src/domain/library.ts';
import type { GameState } from '../../src/domain/types.ts';
import type { Team } from '../../src/domain/teams.ts';
import { confirmationAction, exec, makeConfig, play } from '../v05/helpers.ts';

const NOW = '2026-12-25T12:00:00.000Z';
const allow = () => true;
let n = 0;
function newGame(id: string): GameState { const r = createGame({ ...makeConfig(), id }); if (!r.ok) throw Error(r.error.message); return r.state; }
/** Each call records a new play with a new event ID, as a second device scoring the same batter would. */
const strikeout = (s: GameState) => play(s, 'K');
const walk = (s: GameState) => play(s, 'BB');

test('keepsHistory: a copy replaces another only when it holds every play of it in order', () => {
  const base = walk(walk(newGame('g-h')));
  const ahead = strikeout(base);
  const divergedSameLength = strikeout(walk(newGame('g-h')));
  const other = walk(walk(newGame('g-other')));
  assert.equal(keepsHistory(base, base), true, 'the same copy');
  assert.equal(keepsHistory(base, ahead), true, 'a continuation (a follower catching up)');
  assert.equal(keepsHistory(ahead, base), false, 'this device has a play the incoming copy lacks');
  // E3: the scorer has BB K K, the team has BB K BB. Same length, different third play.
  const scorer = strikeout(strikeout(walk(newGame('g-e3'))));
  const team = { config: scorer.config, events: [...scorer.events.slice(0, 2), walk(strikeout(walk(newGame('g-e3')))).events[2]] };
  assert.equal(keepsHistory(scorer, team), false, 'a different play at the same position');
  assert.notDeepEqual(divergedSameLength.events.map(e => e.id), base.events.map(e => e.id));
  assert.equal(keepsHistory(base, divergedSameLength), false, 'equal length, independently recorded');
  assert.equal(keepsHistory(base, other), false, 'another game');
  assert.equal(keepsHistory(newGame('g-h'), base), true, 'an empty copy is always kept by a later one');
});

test('historyOfBackup reads a game backup and refuses anything else', () => {
  const s = walk(newGame('g-b'));
  assert.deepEqual(historyOfBackup(backupJson(s))?.events.map(e => e.id), s.events.map(e => e.id));
  assert.equal(historyOfBackup('{"kept":"game"}'), null);
  assert.equal(historyOfBackup('not json'), null);
});

test('#89: reused event IDs cannot disguise a different play, timestamp or game configuration', async () => {
  const original = newGame('g-reused');
  const mine = strikeout(original);
  const eventId = mine.events[0].id;
  const differentPlay = exec(original, confirmationAction(proposePlay(original, 'BB', eventId)), eventId);
  const differentTime = { ...mine, events: [{ ...mine.events[0], at: '2026-12-26T12:00:00Z' }] };
  const differentConfig = { ...mine, config: { ...mine.config, opponent: 'Different opponent' } };
  const store = new SyncStore(`guard-export-${++n}`);
  const userId = 'u-reused', teamId = 't-reused';
  await store.confirmRosterRoles(userId, await store.beginRosterRoleCheck(userId), [[teamId, 'scorer']]);
  const saved = await store.addConflict({ userId, teamId, gameId: mine.config.id, case: 'C4', createdAt: NOW, detail: 'take-over', json: backupJson(mine) });
  for (const version of [differentPlay, differentTime, differentConfig]) {
    assert.ok(importBackup(backupJson(version)).ok);
    assert.equal(keepsHistory(mine, version), false);
    assert.equal(await conflictExportJson(userId, store, saved, backupJson(version), allow), saved.json);
  }
  const continued = walk(mine);
  assert.equal(keepsHistory(mine, continued), true);
  assert.equal(await conflictExportJson(userId, store, saved, backupJson(continued), allow), backupJson(continued));
});

test('Download my version returns the saved conflict copy unless this device has only added plays to it since (#89)', async () => {
  const store = new SyncStore(`guard-export-${++n}`), account = 'u-export', teamId = 't-export';
  const check = await store.beginRosterRoleCheck(account);
  await store.confirmRosterRoles(account, check, [[teamId, 'scorer']]);
  const mine = strikeout(strikeout(walk(newGame('g-x'))));                 // BB K K, saved when the take-over was found
  const conflict = await store.addConflict({ userId: account, teamId, gameId: 'g-x', case: 'C4', createdAt: NOW, detail: 'take-over', json: backupJson(mine) });
  // The detour in E3 replaced the device's copy with the team's BB K BB before the person downloaded "my version".
  const teams = { ...mine, events: [...mine.events.slice(0, 2), walk(strikeout(walk(newGame('g-x')))).events[2]] };
  const replaced = await conflictExportJson(account, store, conflict, backupJson(teams), allow);
  assert.equal(replaced, conflict.json, 'a different history in the working copy never stands in for this device\'s version');
  const kept = importBackup(replaced!); assert.ok(kept.ok);
  assert.deepEqual(kept.state.events.map(e => e.id), mine.events.map(e => e.id));
  // C10 keeps scoring on this device: newer plays on top of the saved copy are this device's version too.
  const continued = backupJson(walk(mine));
  assert.equal(await conflictExportJson(account, store, conflict, continued, allow), continued);
  assert.equal(await conflictExportJson(account, store, conflict, undefined, allow), conflict.json);
  assert.equal(await conflictExportJson('someone-else', store, conflict, continued, allow), null, 'still scoped to the account');
});

// ---- The team's Started card: SyncEngine.latest() and its reasons ----
function memoryLocal() {
  let active: GameState | null = null; const lib = new Map<string, GameState>(); const teams = new Map<string, Team>();
  const local: LocalData & { score(s: GameState): void; game(id: string): GameState | undefined; drop(id: string): void } = {
    score(s) { if (active && active.config.id !== s.config.id) lib.set(active.config.id, active); active = s; lib.set(s.config.id, s); },
    game: id => (active?.config.id === id ? active : lib.get(id)) ?? undefined,
    drop(id) { lib.delete(id); if (active?.config.id === id) active = null; },
    activeGame: async () => active,
    libraryGames: async () => [...lib.values()],
    async importGames(states) { for (const s of states) { if (s.config.id === active?.config.id) continue; const d = importDecision(lib.get(s.config.id)?.events ?? null, s.events); if (d === 'add' || d === 'update') lib.set(s.config.id, s); } },
    async replaceGame(s) { if (s.config.id !== active?.config.id) lib.set(s.config.id, s); },
    async removeLibraryGame(id) { if (active?.config.id !== id) lib.delete(id); },
    teams: async () => [...teams.values()],
    async saveTeam(t) { teams.set(t.teamId, structuredClone(t)); },
    profiles: async () => [],
    async addProfile() {},
  };
  return local;
}
function world() {
  const cloud = new FakeCloud(); const k = ++n;
  const owner = cloud.addUser(`guard-owner${k}@example.com`), viewer = cloud.addUser(`guard-viewer${k}@example.com`);
  const device = (u: { id: string }, d: string) => {
    const ctx = { gateway: cloud.gateway(u.id, d), store: new SyncStore(`guard-${d}-${k}`), userId: u.id, now: () => NOW };
    const local = memoryLocal();
    return { ctx, local, engine: new SyncEngine({ ctx, local, random: () => 0.5, now: () => 0 }) };
  };
  return { cloud, owner, viewer, device };
}
const team = (id: string): Team => ({ teamId: id, name: 'Mavericks', createdAt: NOW, updatedAt: NOW, players: [
  { id: 'p1', name: 'Ana', number: '7', active: true }, { id: 'p2', name: 'Ben', number: '12', active: true }, { id: 'p3', name: 'Cy', number: '3', active: true }] });
async function invite(w: ReturnType<typeof world>, from: ReturnType<ReturnType<typeof world>['device']>, teamId: string, user: { id: string; email: string }, role: Role) {
  const inv = await from.ctx.gateway.createInvitation(teamId, user.email, role) as { ok: boolean; code: string };
  assert.ok(inv.ok); const r = await w.cloud.gateway(user.id, 'x').acceptInvitation(inv.code); assert.ok(r.ok);
}

test('latest() says why a game cannot be opened: removed from this device asks first, discarded for the team is refused (#48)', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.engine.shareTeam(team('t-l')); await invite(w, a, 't-l', w.viewer, 'viewer');
  a.local.score(strikeout(walk(newGame('g-l')))); await a.engine.assign('g-l', 't-l'); await a.engine.syncNow();
  await v.engine.syncNow();
  const fresh = await v.engine.latest('g-l');
  assert.ok(fresh.ok, 'a teammate opens the team game'); assert.equal(fresh.state.events.length, 2); assert.equal(fresh.source.upload, false);
  assert.deepEqual(await v.engine.latest('g-unknown'), { ok: false, reason: 'unavailable' });
  // Removed from this device: the Started card no longer downloads it silently.
  await v.engine.forget('g-l'); v.local.drop('g-l');
  assert.deepEqual(await v.engine.latest('g-l'), { ok: false, reason: 'hidden' });
  const again = await v.engine.latest('g-l', { includeHidden: true });
  assert.ok(again.ok, 'the person chose to download it again');
  assert.deepEqual(await v.engine.latest('g-l'), { ok: false, reason: 'hidden' }, 'it stays removed until the open succeeds');
  await v.engine.keepHere('g-l');
  assert.ok((await v.engine.latest('g-l')).ok, 'kept on this device after the person opened it');
  // Discarded for the team: no device brings it back from the Started card, including a fresh one.
  assert.equal(await a.engine.discardForTeam('g-l'), null);
  await v.engine.syncNow();
  assert.deepEqual(await v.engine.latest('g-l'), { ok: false, reason: 'discarded' });
  assert.deepEqual(await v.engine.latest('g-l', { includeHidden: true }), { ok: false, reason: 'discarded' });
  const fresh2 = w.device(w.owner, 'fresh'); await fresh2.engine.syncNow();
  assert.deepEqual(await fresh2.engine.latest('g-l'), { ok: false, reason: 'discarded' });
});
