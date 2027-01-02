// v0.9.0 Milestone 4: the SyncEngine on several simulated devices against the in-memory server (same rules as the database).
// Outages, lost answers, a paused project, expired sessions, take-overs during an outage, a cloud rolled back by a restore, and a
// seeded randomized run. Invariants: the cloud log always replays; no play is applied twice; no local play is ever lost (it is in
// the cloud or in a downloadable conflict copy); nothing is overwritten silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
installFakeIndexedDb();
const { FakeCloud } = await import('../../src/sync/fakeGateway.ts');
const { SyncStore, conflictLocalGameId } = await import('../../src/sync/syncStore.ts');
const { SyncEngine, retryDelay, RETRY_MAX_MS, RETRY_MIN_MS } = await import('../../src/sync/engine.ts');
import type { LocalData } from '../../src/sync/engine.ts';
import { GatewayError } from '../../src/sync/gateway.ts';
import { explainGame, formatDiagnostics } from '../../src/sync/diagnostics.ts';
import { keepsHistory } from '../../src/sync/history.ts';
import { showsAsStarted } from '../../src/sync/gameIndex.ts';
import type { Role } from '../../src/sync/gateway.ts';
import { createGame, replay } from '../../src/domain/engine.ts';
import { statsCsv, importBackup, backupJson } from '../../src/domain/export.ts';
import { importDecision } from '../../src/domain/library.ts';
import { rollPreviousLineup } from '../../src/domain/rollingLineup.ts';
import type { GameState } from '../../src/domain/types.ts';
import type { BoundStart, GameTeamBinding } from '../../src/storage/persistence.ts';
import type { Team } from '../../src/domain/teams.ts';import type { LeagueProfile } from '../../src/domain/profiles.ts';
import { endHalf, exec, makeConfig, play } from '../v05/helpers.ts';

let n = 0;
const outcomes = ['1B', 'K', '2B', 'BB', 'K', '1B', 'HR', 'K'] as const;
function scoreMore(s: GameState, count: number): GameState {
  for (let i = 0; i < count; i++) {
    try { s = play(s, outcomes[s.events.length % outcomes.length]); continue; } catch { /* not our half */ }
    try { s = endHalf(s); continue; } catch { /* the half is still open */ }
    s = exec(s, { type: 'opponentOut' });
  }
  return s;
}
function newGame(id: string): GameState { const r = createGame({ ...makeConfig(), id }); if (!r.ok) throw Error(r.error.message); return r.state; }

/** One device's own database, with the same library rules as src/storage/persistence.ts (sync never writes the active slot). */
function memoryLocal() {
  const starts = new Map<string, BoundStart>();
  let active: GameState | null = null; const lib = new Map<string, GameState>(); const teams = new Map<string, Team>(); const profiles: LeagueProfile[] = [];
  /** The account's team binding of each copy, as persistence.ts keeps it (kept when a discarded copy is removed). */
  const bindings = new Map<string, string>();
  const closes = { refuse: false, closed: [] as { id: string; kept: boolean }[] };
  const local: LocalData & { score(s: GameState): void; game(id: string): GameState | undefined; open(id: string | null): void; drop(id: string): void;
    put(s: GameState, teamId?: string): void; bind(id: string, teamId: string): void; closes: typeof closes } = {
    closes,
    score(s) { if (active && active.config.id !== s.config.id) lib.set(active.config.id, active); active = s; lib.set(s.config.id, s); },
    put(s, teamId) { lib.set(s.config.id, s); if (teamId) bindings.set(s.config.id, teamId); },
    bind(id, teamId) { bindings.set(id, teamId); },
    game: id => (active?.config.id === id ? active : lib.get(id)) ?? undefined,
    open(id) { active = id ? lib.get(id) ?? null : null; },
    drop(id) { lib.delete(id); if (active?.config.id === id) active = null; },
    activeGame: async () => active,
    preparedStarts: {
      list: async () => [...starts.values()],
      get: async id => starts.get(id)?.prepared,
      change: async (gameId, teamId, before, prepared) => {
        if (!lib.has(gameId) || starts.get(gameId)?.prepared !== before) return false;
        starts.set(gameId, { teamId, gameId, prepared }); return true;
      },
    },
    libraryGames: async () => [...lib.values()],
    async importGames(states, teamOf) { for (const s of states) { if (s.config.id === active?.config.id) continue; const d = importDecision(lib.get(s.config.id)?.events ?? null, s.events); if (d === 'add' || d === 'update') { lib.set(s.config.id, s); const t = teamOf.get(s.config.id); if (t && !bindings.has(s.config.id)) bindings.set(s.config.id, t); } } },
    gameTeams: async () => new Map([...bindings].filter(([id]) => lib.has(id) || active?.config.id === id).map(([id, teamId]) => [id, { teamId, kind: 'cloud' as const }])),
    async gameCopy(id) {
      const s = active?.config.id === id ? active : lib.get(id), teamId = bindings.get(id);
      return s || teamId ? { json: s ? backupJson(s) : '', events: s?.events.length ?? 0, open: active?.config.id === id, ...(teamId ? { teamId } : {}) } : null;
    },
    // D-77: the persistence.ts rules: never the open game, only the copy sync checked, only with this team's binding (which stays).
    async removeDiscardedCopy(id, json, teamId) {
      const s = lib.get(id);
      if (active?.config.id === id || !s || backupJson(s) !== json || bindings.get(id) !== teamId) throw Error('The copy on this device changed. Nothing was removed.');
      lib.delete(id);
    },
    // D-77: the app's guarded close of the open game (src/App.tsx): only the same, unchanged game.
    async closeDiscardedGame(id, json, source, kept) {
      if (closes.refuse || !active || active.config.id !== id || backupJson(active) !== json || bindings.get(id) !== source.teamId) return false;
      closes.closed.push({ id, kept }); lib.delete(id); active = null; return true;
    },
    async replaceGame(s) { if (s.config.id !== active?.config.id) lib.set(s.config.id, s); },
    // #98: the app's guarded update of the open copy (src/App.tsx): only the same game, and only when nothing of it is lost.
    async followOpenGame(s) {
      if (!active || active.config.id !== s.config.id || !keepsHistory(active, s)) return false;
      active = s; lib.set(s.config.id, s); return true;
    },
    async removeLibraryGame(id) { if (active?.config.id !== id) lib.delete(id); },
    teams: async () => [...teams.values()],
    async saveTeam(t) { teams.set(t.teamId, structuredClone(t)); },
    profiles: async () => [...profiles],
    async addProfile(p) { profiles.push(p); },
  };
  return local;
}
const NOW = '2026-11-29T12:00:00.000Z';
function world() {
  const cloud = new FakeCloud(); const k = ++n;
  const owner = cloud.addUser(`owner${k}@example.com`), mate = cloud.addUser(`mate${k}@example.com`), viewer = cloud.addUser(`viewer${k}@example.com`);
  const device = (u: { id: string }, d: string) => {
    const ctx = { gateway: cloud.gateway(u.id, d), store: new SyncStore(`eng-${d}-${k}`), userId: u.id, now: () => NOW };
    const local = memoryLocal(); const changes: string[] = [];
    const engine = new SyncEngine({ ctx, local, random: () => 0.5, now: () => 0, onLocalChange: w => changes.push(w) });
    return { ctx, local, engine, changes };
  };
  return { cloud, owner, mate, viewer, device };
}
const team = (id: string): Team => ({ teamId: id, name: 'Mavericks', createdAt: NOW, updatedAt: NOW, players: [
  { id: 'p1', name: 'Ana', number: '7', active: true }, { id: 'p2', name: 'Ben', number: '12', active: true }, { id: 'p3', name: 'Cy', number: '3', active: true }] });
async function invite(w: ReturnType<typeof world>, from: { ctx: { gateway: { createInvitation: (t: string, e: string, r: Role) => Promise<unknown> } } }, teamId: string, user: { id: string; email: string }, role: Role) {
  const inv = await from.ctx.gateway.createInvitation(teamId, user.email, role) as { ok: boolean; code: string };
  assert.ok(inv.ok); const r = await w.cloud.gateway(user.id, 'x').acceptInvitation(inv.code); assert.ok(r.ok);
}
const cloudIds = (w: ReturnType<typeof world>, id: string) => w.cloud.games.get(id)!.events.map(e => e.event_id);
const status = (d: { engine: InstanceType<typeof SyncEngine> }, id: string) => d.engine.snapshot().games.find(g => g.gameId === id);
/** The cloud's copy, replayed with the real engine. */
function cloudState(w: ReturnType<typeof world>, id: string): GameState {
  const g = w.cloud.games.get(id)!; const r = replay(g.config, g.events.map(e => ({ id: e.event_id, at: e.at, action: e.action })) as never);
  assert.ok(r.ok, 'the cloud log replays'); return (r as { state: GameState }).state;
}

test('definition of done 1, 2, 3 and 5: a team and roster made on one device appear on a teammate\'s device, and so does a scored game with identical statistics', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-dod'));
  assert.equal(await a.engine.shareTeam(team('t-dod')), null, 'the owner puts the team in the cloud');
  await a.engine.syncNow();
  assert.equal(a.engine.isOwner('t-dod'), true, 'the creator is the accountable Owner');
  await invite(w, a, 't-dod', w.mate, 'scorer');
  await b.engine.syncNow();
  const bTeam = (await b.local.teams()).find(t => t.teamId === 't-dod');
  assert.ok(bTeam, 'the roster is on the second device'); assert.deepEqual(bTeam.players.map(p => p.name), ['Ana', 'Ben', 'Cy']);
  assert.ok(b.changes.includes('teams'));
  assert.equal(b.engine.role('t-dod'), 'scorer');
  assert.equal(b.engine.isOwner('t-dod'), false, 'a teammate is not the Owner');

  let s = scoreMore(newGame('g-dod'), 12); a.local.score(s); await a.engine.assign('g-dod', 't-dod');
  await a.engine.syncNow();
  assert.equal(status(a, 'g-dod')?.status, 'cloud-saved'); assert.equal(status(a, 'g-dod')?.scorer, 'this-device');
  assert.equal(cloudIds(w, 'g-dod').length, 12);
  s = scoreMore(s, 30); a.local.score(s);
  await a.engine.syncNow(); await b.engine.syncNow();
  const onB = b.local.game('g-dod'); assert.ok(onB, 'the teammate has the game in Stats');
  assert.deepEqual(onB.events.map(e => e.id), s.events.map(e => e.id));
  assert.deepEqual(statsCsv(onB, 'provisional'), statsCsv(s, 'provisional'), 'statistics are derived from the same events');
  assert.equal(b.engine.scorerOf('g-dod'), 'other-device');
});

test('definition of done 7 and 8: an outage keeps plays Local Saved, backs off, and uploads each play exactly once when the cloud is back', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.engine.shareTeam(team('t-out'));
  let s = scoreMore(newGame('g-out'), 4); a.local.score(s); await a.engine.assign('g-out', 't-out'); await a.engine.syncNow();
  w.cloud.offline = true;
  s = scoreMore(s, 7); a.local.score(s);
  await a.engine.syncNow();
  const snap = a.engine.snapshot();
  assert.equal(snap.phase, 'offline'); assert.ok(snap.nextRetryAt !== null && snap.nextRetryAt >= RETRY_MIN_MS / 2);
  assert.equal(status(a, 'g-out')?.status, 'local-saved'); assert.equal(status(a, 'g-out')?.unsynced, 7);
  await a.engine.syncNow(); // still down: the next wait is longer
  assert.ok(a.engine.snapshot().nextRetryAt! > snap.nextRetryAt!);
  w.cloud.offline = false; w.cloud.loseNextResponse = true; // the first answer after the outage is lost after the server committed
  await a.engine.syncNow();
  assert.equal(a.engine.snapshot().phase, 'offline');
  await a.engine.syncNow();
  assert.equal(a.engine.snapshot().phase, 'idle'); assert.equal(status(a, 'g-out')?.status, 'cloud-saved');
  assert.deepEqual(cloudIds(w, 'g-out'), s.events.map(e => e.id), 'every play once, in order');
});

test('retry waits grow from 2 seconds to at most 5 minutes, with jitter', () => {
  assert.equal(retryDelay(1, () => 0), RETRY_MIN_MS / 2); assert.equal(retryDelay(1, () => 1), RETRY_MIN_MS);
  assert.equal(retryDelay(3, () => 1), 8_000);
  for (let f = 1; f < 40; f++) assert.ok(retryDelay(f, () => 1) <= RETRY_MAX_MS && retryDelay(f, () => 0) >= RETRY_MIN_MS / 2);
  assert.equal(retryDelay(30, () => 1), RETRY_MAX_MS);
});

test('a paused project or a multi-day outage never signs anyone out; a session the server really ended does, without touching local data', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.engine.shareTeam(team('t-p'));
  let s = scoreMore(newGame('g-p'), 3); a.local.score(s); await a.engine.assign('g-p', 't-p'); await a.engine.syncNow();
  const real = a.ctx.gateway; let mode: 'paused' | 'ended' = 'paused';
  a.ctx.gateway = new Proxy(real, { get(t, k) { const v = Reflect.get(t, k); return typeof v === 'function' ? (...args: unknown[]) => { throw new GatewayError(mode === 'paused' ? 'unreachable' : 'signed-out', mode); } : v; } }) as typeof real;
  for (let day = 0; day < 5; day++) { s = scoreMore(s, 3); a.local.score(s); await a.engine.syncNow(); assert.equal(a.engine.snapshot().phase, 'offline'); }
  assert.equal(status(a, 'g-p')?.unsynced, 15);
  mode = 'ended'; await a.engine.syncNow();
  assert.equal(a.engine.snapshot().phase, 'signed-out'); assert.equal(a.local.game('g-p')?.events.length, 18, 'local plays kept');
  a.ctx.gateway = real; await a.engine.syncNow();
  assert.equal(status(a, 'g-p')?.status, 'cloud-saved'); assert.equal(cloudIds(w, 'g-p').length, 18);
});

test('scoring taken over while a device was offline: its later plays become a Conflict with a copy; neither the cloud nor the device loses anything', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-c4'));
  let s = scoreMore(newGame('g-c4'), 5); a.local.score(s); await a.engine.assign('g-c4', 't-c4'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 4); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow();
  const took = await a2.engine.becomeScorer('g-c4', 'take-over');
  assert.ok('state' in took && took.state.events.length === 5);
  let t = scoreMore((took as { state: GameState }).state, 2); a2.local.score(t); await a2.engine.syncNow();
  await a.engine.syncNow();
  const g = status(a, 'g-c4')!;
  assert.equal(g.status, 'conflict'); assert.equal(g.conflict?.case, 'C4'); assert.equal(g.scorer, 'other-device');
  const copy = importBackup(g.conflict!.json); assert.ok(copy.ok && copy.state.events.length === 9, 'the copy holds every play of this device');
  assert.equal(a.local.game('g-c4')?.events.length, 9, 'the device keeps its game');
  assert.equal(cloudIds(w, 'g-c4').length, 7, 'the cloud was not changed by the old scorer');
  // Resolve: use the cloud game (the screen downloads the copy first). The library copy becomes the cloud's; the Conflict ends.
  a.local.open(null);
  const used = await a.engine.useCloudCopy(g.conflict!.id, backupJson(copy.state), false);
  assert.ok(typeof used !== 'string' && used.events.length === 7);
  assert.equal(a.local.game('g-c4')?.events.length, 7); assert.equal(status(a, 'g-c4')?.conflict, null);
  await a.engine.syncNow(); assert.equal(status(a, 'g-c4')?.status, 'cloud-saved');
  t = scoreMore(t, 1); a2.local.score(t); await a2.engine.syncNow(); assert.equal(cloudIds(w, 'g-c4').length, 8);
});

test('v0.9.1 fix 2: a scoring-taken-over Conflict ends, and the waiting plays upload, once this device is the scorer again and its game contains the whole cloud game', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-st'));
  let s = scoreMore(newGame('g-st'), 5); a.local.score(s); await a.engine.assign('g-st', 't-st'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 4); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  // The second device takes over without scoring anything, then hands scoring off.
  await a2.engine.syncNow(); const took = await a2.engine.becomeScorer('g-st', 'take-over'); assert.ok('state' in took && took.state.events.length === 5);
  await a2.engine.syncNow(); assert.equal(await a2.engine.release('g-st'), null);
  await a.engine.syncNow();
  assert.equal(status(a, 'g-st')?.status, 'conflict', 'the old scorer was refused while it was offline');
  assert.equal(cloudIds(w, 'g-st').length, 5);
  // It claims scoring again from its own game, which holds all 5 cloud plays and 4 more.
  const got = await a.engine.becomeScorer('g-st', 'claim'); assert.ok('state' in got && got.state.events.length === 9, 'its own longer game is kept');
  await a.engine.syncNow();
  assert.equal(status(a, 'g-st')?.conflict, null, 'the Conflict no longer describes a disagreement, so it ends');
  assert.equal(status(a, 'g-st')?.status, 'cloud-saved'); assert.equal(cloudIds(w, 'g-st').length, 9, 'the 4 waiting plays reached the cloud');
  assert.equal(a.local.game('g-st')?.events.length, 9);
});

test('v0.9.1 fix 2: a Conflict stays when this device is not the scorer, or when its game does not contain the whole cloud game', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-st2'));
  let s = scoreMore(newGame('g-st2'), 5); a.local.score(s); await a.engine.assign('g-st2', 't-st2'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 4); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow(); const took = await a2.engine.becomeScorer('g-st2', 'take-over'); assert.ok('state' in took);
  const t = scoreMore((took as { state: GameState }).state, 2); a2.local.score(t); await a2.engine.syncNow();
  await a.engine.syncNow();
  assert.equal(status(a, 'g-st2')?.status, 'conflict'); assert.equal(status(a, 'g-st2')?.scorer, 'other-device');
  assert.equal(cloudIds(w, 'g-st2').length, 7);
  await a.engine.syncNow(); assert.equal(status(a, 'g-st2')?.status, 'conflict', 'still a Conflict while the other device scores');
  assert.equal(cloudIds(w, 'g-st2').length, 7, 'nothing was sent over the other device\'s plays');
  assert.equal(importBackup(status(a, 'g-st2')!.conflict!.json).ok, true, 'the copy is kept');
  // Hand off, then claim: this device\'s game has different plays after a common point, so the Conflict stays and nothing is uploaded.
  await a2.engine.syncNow(); assert.equal(await a2.engine.release('g-st2'), null); await a.engine.syncNow();
  const firstId = status(a, 'g-st2')!.conflict!.id;
  const got = await a.engine.becomeScorer('g-st2', 'claim'); assert.ok('state' in got);
  await a.engine.syncNow();
  const left = await a.ctx.store.listConflicts(a.ctx.userId);
  assert.ok(left.some(c => c.id === firstId), 'the original Conflict is still there: a real disagreement is never cleared silently');
  assert.equal(cloudIds(w, 'g-st2').length, 7, 'nothing was sent');
});

test('v0.9.1 fix 2: a Conflict stays when this device\'s game contains the cloud game but the Conflict\'s own copy is not part of it (plays were undone and scored again)', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-st3'));
  let s = scoreMore(newGame('g-st3'), 5); a.local.score(s); await a.engine.assign('g-st3', 't-st3'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 4); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow(); const took = await a2.engine.becomeScorer('g-st3', 'take-over'); assert.ok('state' in took);
  await a2.engine.syncNow(); assert.equal(await a2.engine.release('g-st3'), null); await a.engine.syncNow();
  const c = status(a, 'g-st3')!.conflict!; assert.equal(c.case, 'C4');
  // The kept copy is replaced by one from a different history (as if the first 9 plays were undone and others scored): not a prefix of this device's game.
  const other = scoreMore(newGame('g-st3'), 3);
  await a.ctx.store.removeConflict(c.id);
  await a.ctx.store.addConflict({ ...c, json: backupJson(other) });
  const got = await a.engine.becomeScorer('g-st3', 'claim'); assert.ok('state' in got);
  const before = (await a.ctx.store.listConflicts(a.ctx.userId)).filter(x => x.gameId === 'g-st3').map(x => x.json);
  await a.engine.syncNow();
  const after = (await a.ctx.store.listConflicts(a.ctx.userId)).filter(x => x.gameId === 'g-st3').map(x => x.json);
  assert.ok(after.includes(backupJson(other)), 'the Conflict whose copy is not part of this game is kept'); assert.ok(before.length >= 1);
  assert.equal(cloudIds(w, 'g-st3').length, 5, 'nothing was uploaded while it stands');
});

test('hand off scoring, then a teammate scores the same game: never two scorers at once', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-h')); await invite(w, a, 't-h', w.mate, 'scorer');
  let s = scoreMore(newGame('g-h'), 6); a.local.score(s); await a.engine.assign('g-h', 't-h'); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.ok('reason' in await b.engine.becomeScorer('g-h', 'take-over'), 'a scorer cannot take over another user\'s game');
  s = scoreMore(s, 1); a.local.score(s); a.local.open(null);
  assert.match(String(await a.engine.release('g-h')), /not in the cloud|Sync/);
  await a.engine.syncNow(); assert.equal(await a.engine.release('g-h'), null);
  await b.engine.syncNow(); assert.equal(b.engine.scorerOf('g-h'), 'nobody');
  const got = await b.engine.becomeScorer('g-h', 'claim'); assert.ok('state' in got && got.state.events.length === 7);
  b.local.score(scoreMore((got as { state: GameState }).state, 3)); await b.engine.syncNow();
  assert.equal(cloudIds(w, 'g-h').length, 10); assert.equal(status(b, 'g-h')?.status, 'cloud-saved');
  await a.engine.syncNow(); assert.equal(a.engine.scorerOf('g-h'), 'other-device'); assert.equal(a.local.game('g-h')?.events.length, 10, 'the first scorer now sees the teammate\'s plays');
});

test('team edits: a teammate\'s change arrives; edits made on two devices become a Conflict, never last-write-wins; a viewer\'s local edits are not sent', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b'), v = w.device(w.viewer, 'v');
  await a.local.saveTeam(team('t-e')); await a.engine.shareTeam(team('t-e'));
  await invite(w, a, 't-e', w.mate, 'co_captain'); /* v0.9.4: roster edits need Co-Captain */ await invite(w, a, 't-e', w.viewer, 'viewer');
  await b.engine.syncNow(); await v.engine.syncNow();
  const bt = (await b.local.teams())[0]; await b.local.saveTeam({ ...bt, players: bt.players.map(p => p.id === 'p1' ? { ...p, number: '99' } : p) }); await b.engine.syncNow();
  await a.engine.syncNow(); assert.equal((await a.local.teams())[0].players[0].number, '99');
  const at = (await a.local.teams())[0]; await a.local.saveTeam({ ...at, players: at.players.map(p => p.id === 'p2' ? { ...p, name: 'Benny' } : p) });
  const bt2 = (await b.local.teams())[0]; await b.local.saveTeam({ ...bt2, players: bt2.players.map(p => p.id === 'p2' ? { ...p, name: 'Benjamin' } : p) });
  await b.engine.syncNow(); await a.engine.syncNow();
  assert.equal(w.cloud.players.get('t-e')!.get('p2')!.name, 'Benjamin', 'the first change to arrive is kept');
  assert.equal((await a.local.teams())[0].players[1].name, 'Benny', 'the other device keeps its own edit until the user chooses');
  assert.equal(a.engine.snapshot().conflicts.filter(c => c.case === 'record').length, 1);
  assert.equal(await a.engine.useCloudTeam('t-e'), null);
  assert.equal((await a.local.teams())[0].players[1].name, 'Benjamin'); assert.equal(a.engine.snapshot().conflicts.length, 0);
  const vt = (await v.local.teams())[0]; await v.local.saveTeam({ ...vt, name: 'Viewer was here' }); await v.engine.syncNow();
  assert.equal(w.cloud.teams.get('t-e')!.name, 'Mavericks'); assert.match(v.engine.snapshot().teams[0].problem ?? '', /role/);
  assert.equal(v.engine.snapshot().phase, 'idle', 'the round still completes');
});

test('a cloud restored to an earlier point (C10) is never re-filled automatically; the owner\'s Re-send puts the missing plays back once', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.engine.shareTeam(team('t-10'));
  let s = scoreMore(newGame('g-10'), 8); a.local.score(s); await a.engine.assign('g-10', 't-10'); await a.engine.syncNow();
  const g = w.cloud.games.get('g-10')!;
  g.events = g.events.slice(0, 3); g.version = 3; g.head_hash = g.events[2].chain_hash; g.active_stack = g.active_stack.slice(0, 3); g.ids = new Set(g.events.map(e => e.event_id));
  s = scoreMore(s, 2); a.local.score(s); await a.engine.syncNow();
  assert.equal(status(a, 'g-10')?.status, 'conflict'); assert.equal(status(a, 'g-10')?.conflict?.case, 'C10'); assert.equal(cloudIds(w, 'g-10').length, 3);
  await a.engine.syncNow(); assert.equal(cloudIds(w, 'g-10').length, 3, 'still nothing re-sent');
  assert.equal(await a.engine.resend('g-10', s), null);
  assert.deepEqual(cloudIds(w, 'g-10'), s.events.map(e => e.id)); assert.equal(status(a, 'g-10')?.status, 'cloud-saved');
});

test('a game removed from this device is not downloaded again; a viewer cannot upload a game for the team', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.engine.shareTeam(team('t-r')); await invite(w, a, 't-r', w.viewer, 'viewer');
  a.local.score(scoreMore(newGame('g-r'), 3)); await a.engine.assign('g-r', 't-r'); await a.engine.syncNow();
  await v.engine.syncNow(); assert.ok(v.local.game('g-r'));
  await v.engine.forget('g-r'); v.local.drop('g-r');
  a.local.score(scoreMore(a.local.game('g-r')!, 2)); await a.engine.syncNow(); await v.engine.syncNow();
  assert.equal(v.local.game('g-r'), undefined, 'removed from this device stays removed');
  v.local.score(scoreMore(newGame('g-v'), 2)); await v.engine.assign('g-v', 't-r'); await v.engine.syncNow();
  assert.equal(w.cloud.games.has('g-v'), false); assert.match(status(v, 'g-v')?.problem ?? '', /role/);
  assert.equal(status(v, 'g-v')?.status, 'local-saved', 'the viewer\'s own game stays on the device');
});

test('seeded randomized multi-device run: outages, lost answers and take-overs never lose, duplicate or silently overwrite a play', async () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    let x = seed * 7919; const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    const w = world(); const devs = [w.device(w.owner, 'r1'), w.device(w.owner, 'r2'), w.device(w.mate, 'r3')];
    await devs[0].engine.shareTeam(team('t-rand')); await invite(w, devs[0], 't-rand', w.mate, 'viewer');
    devs[0].local.score(scoreMore(newGame('g-rand'), 2)); await devs[0].engine.assign('g-rand', 't-rand');
    const scored = new Map<number, Set<string>>(devs.map((_, i) => [i, new Set<string>()]));
    for (let step = 0; step < 80; step++) {
      const i = Math.floor(rnd() * 3), d = devs[i], r = rnd();
      w.cloud.offline = r < 0.2; w.cloud.loseNextResponse = !w.cloud.offline && r > 0.9;
      if (i < 2 && rnd() < 0.08 && !w.cloud.offline) { const t = await d.engine.becomeScorer('g-rand', 'take-over'); if ('state' in t) d.local.score(t.state); }
      const g = d.local.game('g-rand');
      if (i < 2 && g && d.engine.scorerOf('g-rand') !== 'other-device' && g.view.status === 'active' && rnd() < 0.7) { const next = scoreMore(g, 1); d.local.score(next); scored.get(i)!.add(next.events[next.events.length - 1].id); }
      await d.engine.syncNow();
    }
    w.cloud.offline = false; w.cloud.loseNextResponse = false;
    for (const d of devs) await d.engine.syncNow();
    const ids = cloudIds(w, 'g-rand');
    assert.equal(new Set(ids).size, ids.length, `seed ${seed}: no play twice`);
    cloudState(w, 'g-rand');
    for (const [i, mine] of scored) {
      const kept = new Set([...ids, ...devs[i].engine.snapshot().conflicts.flatMap(c => { const r = importBackup(c.json); return r.ok ? r.state.events.map(e => e.id) : []; }), ...(devs[i].local.game('g-rand')?.events.map(e => e.id) ?? [])]);
      for (const id of mine) assert.ok(kept.has(id), `seed ${seed}: device ${i}'s play ${id} is in the cloud, a conflict copy or on the device`);
    }
    const viewerCopy = devs[2].local.game('g-rand');
    if (viewerCopy) assert.deepEqual(viewerCopy.events.map(e => e.id), ids.slice(0, viewerCopy.events.length), `seed ${seed}: the viewer only ever has a prefix of the cloud's game`);
  }
});

test('a play saved while a sync round is running is uploaded by one more round, never left waiting for the next poll', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.engine.shareTeam(team('t-race'));
  let s = scoreMore(newGame('g-race'), 2); a.local.score(s); await a.engine.assign('g-race', 't-race');
  const real = a.ctx.gateway; let once = true;
  a.ctx.gateway = new Proxy(real, { get(t, k) { const v = Reflect.get(t, k); if (k === 'listTeams' && once) return async () => { once = false; s = scoreMore(s, 3); a.local.score(s); a.engine.nudge(); return (v as () => Promise<unknown>).call(t); }; return typeof v === 'function' ? v.bind(t) : v; } }) as typeof real;
  a.engine.start(); a.engine.stop(); // started once, so nudge() is honoured; timers are stopped again so only the running round counts
  (a.engine as unknown as { stopped: boolean }).stopped = false;
  await a.engine.syncNow(); a.engine.stop();
  assert.equal(cloudIds(w, 'g-race').length, 5, 'the play saved mid-round went up in the same sync');
  assert.equal(status(a, 'g-race')?.status, 'cloud-saved');
});

test('a game started offline for a cloud team (app reopened with no signal, before any sync) still belongs to the team and uploads later', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.local.saveTeam(team('t-off')); assert.equal(await a.engine.shareTeam(team('t-off')), null);
  w.cloud.offline = true;
  const reopened = new SyncEngine({ ctx: a.ctx, local: a.local, random: () => 0.5, now: () => 0 }); // a fresh app start: nothing pulled yet
  assert.equal(reopened.snapshot().teams.length, 0);
  const s = scoreMore(newGame('g-off'), 5); a.local.score(s);
  assert.equal(await reopened.assignIfCloud('g-off', 't-off'), true, 'known as a cloud team from this device\'s own records');
  assert.equal(await reopened.assignIfCloud('g-off2', 'not-a-cloud-team'), false);
  await reopened.syncNow(); assert.equal(reopened.snapshot().games.find(g => g.gameId === 'g-off')?.status, 'local-saved');
  w.cloud.offline = false; await reopened.syncNow(); reopened.stop();
  assert.deepEqual(cloudIds(w, 'g-off'), s.events.map(e => e.id));
});

test('"Use the cloud game" on the open game changes nothing until the cloud copy is really written; the Conflict stays if it is not', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-u'));
  let s = scoreMore(newGame('g-u'), 4); a.local.score(s); await a.engine.assign('g-u', 't-u'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 2); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow(); const took = await a2.engine.becomeScorer('g-u', 'take-over'); assert.ok('state' in took);
  await a.engine.syncNow(); assert.equal(status(a, 'g-u')?.status, 'conflict');
  s = scoreMore(s, 3); a.local.score(s); // still scored here after the Conflict appeared: only on this device
  assert.equal((await a.engine.localGame('g-u'))?.events.length, 9, 'the screen downloads this current copy, not the older conflict copy');
  const selected = status(a, 'g-u')!.conflict!;
  const downloaded = await a.engine.conflictGameFile(selected.id);
  assert.equal(downloaded, backupJson(s));
  const stale = await a.engine.useCloudCopy(selected.id, selected.json, true, async () => assert.fail('A stale download cannot replace the game.'));
  assert.match(String(stale), /conflict changed/);
  const refused = await a.engine.useCloudCopy(selected.id, downloaded!, true, async () => false);
  assert.equal(typeof refused, 'string'); assert.equal(a.engine.snapshot().conflicts.length, 1, 'the Conflict stays');
  assert.equal(a.local.game('g-u')?.events.length, 9);
  let written: GameState | null = null;
  const used = await a.engine.useCloudCopy(selected.id, downloaded!, true, async st => { written = st; a.local.score(st); return true; });
  assert.ok(typeof used !== 'string' && written !== null); assert.equal(a.engine.snapshot().conflicts.length, 0);
  await a.engine.syncNow(); assert.equal(status(a, 'g-u')?.status, 'cloud-saved');
});

test('a new play shows Local Saved as soon as it is saved, never the previous Cloud Saved, before the next sync round runs', async () => {
  const w = world(); const a = w.device(w.owner, 'a');
  await a.engine.shareTeam(team('t-now'));
  let s = scoreMore(newGame('g-now'), 3); a.local.score(s); await a.engine.assign('g-now', 't-now'); await a.engine.syncNow();
  assert.equal(status(a, 'g-now')?.status, 'cloud-saved'); assert.equal(status(a, 'g-now')?.localEvents, 3);
  a.engine.start(); await new Promise(r => setTimeout(r, 50)); await a.engine.syncNow(); // the start-up round is over; the next poll is 30 s away
  try {
    w.cloud.offline = true; // no round may upload it in the meantime
    s = scoreMore(s, 1); a.local.score(s);
    a.engine.nudge(60_000); // the round is far away; the status must not wait for it
    await new Promise(r => setTimeout(r, 20));
    const g = status(a, 'g-now');
    assert.equal(g?.status, 'local-saved'); assert.equal(g?.unsynced, 1); assert.equal(g?.localEvents, 4);
    assert.equal(cloudIds(w, 'g-now').length, 3);
  } finally { a.engine.stop(); }
});

test('v0.9.2: a roster Conflict can be resolved with "Keep my team": the cloud version is available first, then this device\'s team is sent on top, version-checked', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-keep')); assert.equal(await a.engine.shareTeam(team('t-keep')), null);
  await invite(w, a, 't-keep', w.mate, 'co_captain'); await b.engine.syncNow();
  // Both devices edit Ana's number before either has seen the other's change; the owner reaches the cloud first.
  const aEdit: Team = { ...team('t-keep'), players: team('t-keep').players.map(p => p.id === 'p1' ? { ...p, number: '17' } : p) };
  await a.local.saveTeam(aEdit); await a.engine.syncNow();
  const bEdit: Team = { ...team('t-keep'), players: team('t-keep').players.map(p => p.id === 'p1' ? { ...p, number: '71' } : p), defaultLineup: { lineup: ['p3', 'p2', 'p1'], bench: [] } };
  await b.local.saveTeam(bEdit); await b.engine.syncNow();
  const conflict = b.engine.snapshot().conflicts.find(c => c.teamId === 't-keep' && c.gameId === null);
  assert.ok(conflict, 'the scorer\'s edit is a Conflict, nothing was overwritten'); assert.equal(w.cloud.players.get('t-keep')!.get('p1')!.number, '17');
  assert.equal((await b.local.teams()).find(t => t.teamId === 't-keep')!.players[0].number, '71', 'and the device still holds its own version');
  const snap = (await b.engine.cloudTeamSnapshot('t-keep'))!; assert.equal(JSON.parse(snap.json).teams[0].players[0].number, '17', 'the cloud version can be saved as a file first');
  assert.equal(await b.engine.keepMyTeam('t-keep', snap), null);
  assert.equal(w.cloud.players.get('t-keep')!.get('p1')!.number, '71', 'this device\'s team is now the cloud\'s');
  assert.deepEqual(w.cloud.teams.get('t-keep')!.default_lineup, { lineup: ['p3', 'p2', 'p1'], bench: [] });
  assert.equal(b.engine.snapshot().conflicts.some(c => c.teamId === 't-keep'), false, 'the Conflict is closed');
  assert.equal(b.engine.snapshot().teams.find(t => t.teamId === 't-keep')?.status, 'cloud-saved');
  await a.engine.syncNow(); assert.equal((await a.local.teams()).find(t => t.teamId === 't-keep')!.players[0].number, '71', 'the owner\'s device receives it');
});

test('v0.9.2: "Keep my team" is refused for a viewer', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.local.saveTeam(team('t-keep2')); assert.equal(await a.engine.shareTeam(team('t-keep2')), null);
  await invite(w, a, 't-keep2', w.viewer, 'viewer'); await v.engine.syncNow();
  await v.local.saveTeam({ ...team('t-keep2'), name: 'Viewer rename' });
  const snap = (await v.engine.cloudTeamSnapshot('t-keep2'))!;
  assert.match(String(await v.engine.keepMyTeam('t-keep2', snap)), /role/i, 'a viewer\'s role cannot change the roster');
  assert.equal(w.cloud.teams.get('t-keep2')!.name, 'Mavericks');
});

test('v0.9.2: a teammate\'s change made AFTER the cloud version was saved is never replaced by "Keep my team": it becomes a new Conflict', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-keep3')); assert.equal(await a.engine.shareTeam(team('t-keep3')), null);
  await invite(w, a, 't-keep3', w.mate, 'co_captain'); await b.engine.syncNow();
  const edit = (t: Team, number: string): Team => ({ ...t, players: t.players.map(p => p.id === 'p1' ? { ...p, number } : p) });
  await a.local.saveTeam(edit(team('t-keep3'), '17')); await a.engine.syncNow();
  await b.local.saveTeam(edit(team('t-keep3'), '71')); await b.engine.syncNow();
  assert.ok(b.engine.snapshot().conflicts.some(c => c.teamId === 't-keep3'));
  const snap = (await b.engine.cloudTeamSnapshot('t-keep3'))!;                         // the file the person saved: Ana is #17
  assert.equal(JSON.parse(snap.json).teams[0].players[0].number, '17');
  await a.local.saveTeam(edit(team('t-keep3'), '18')); await a.engine.syncNow();       // the teammate changes Ana again, after that read
  assert.equal(w.cloud.players.get('t-keep3')!.get('p1')!.number, '18');
  const result = await b.engine.keepMyTeam('t-keep3', snap);
  assert.notEqual(result, null, 'the person is told it did not finish');
  assert.equal(w.cloud.players.get('t-keep3')!.get('p1')!.number, '18', 'the teammate\'s newer change is still in the cloud');
  assert.ok(b.engine.snapshot().conflicts.some(c => c.teamId === 't-keep3'), 'and the device has a Conflict again instead of a silent overwrite');
});

test('v0.9.2: a team type set on one device reaches the other through the sync engine, and the cloud stops changing once both agree', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-type')); assert.equal(await a.engine.shareTeam(team('t-type')), null);
  await invite(w, a, 't-type', w.mate, 'co_captain'); await b.engine.syncNow();
  assert.equal((await b.local.teams()).find(t => t.teamId === 't-type')!.teamType, undefined);
  await a.local.saveTeam({ ...team('t-type'), teamType: 'coed' }); await a.engine.syncNow();
  await b.engine.syncNow(); await b.engine.syncNow();
  assert.equal((await b.local.teams()).find(t => t.teamId === 't-type')!.teamType, 'coed', 'the second device received the type');
  assert.equal(w.cloud.teams.get('t-type')!.team_type, 'coed');
  const settled = w.cloud.teams.get('t-type')!.row_version;
  for (let i = 0; i < 3; i++) { await a.engine.syncNow(); await b.engine.syncNow(); }
  assert.equal(w.cloud.teams.get('t-type')!.row_version, settled, 'no device keeps re-sending the team');
  // The other device changes the type: it wins everywhere, with no flip-flopping.
  await b.local.saveTeam({ ...(await b.local.teams()).find(t => t.teamId === 't-type')!, teamType: 'mens' }); await b.engine.syncNow();
  await a.engine.syncNow(); await a.engine.syncNow();
  assert.equal((await a.local.teams()).find(t => t.teamId === 't-type')!.teamType, 'mens'); assert.equal(w.cloud.teams.get('t-type')!.team_type, 'mens');
});

test('v0.9.2: the engine knows whether this account may create teams; a non-admin is told why a new team cannot go to the cloud', async () => {
  const w = world(); const plain = w.cloud.addUser(`plain${n}@example.com`, { teamAdmin: false });
  const a = w.device(w.owner, 'a'), p = w.device(plain, 'p');
  assert.equal(a.engine.snapshot().canCreateTeams, undefined, 'unknown until the cloud has answered');
  await a.engine.syncNow(); await p.engine.syncNow();
  assert.equal(a.engine.snapshot().canCreateTeams, true); assert.equal(p.engine.snapshot().canCreateTeams, false);
  await p.local.saveTeam(team('t-plain'));
  assert.match(String(await p.engine.shareTeam(team('t-plain'))), /League Admin/); // v0.9.6 (B-205): League Admin wording replaces "Captain account"
  assert.equal(w.cloud.teams.has('t-plain'), false);
  w.cloud.offline = true; await a.engine.syncNow(); assert.equal(a.engine.snapshot().canCreateTeams, true, 'an outage keeps the last answer');
});

test('v0.9.2: a team owner shares a device profile with the team; a scorer cannot; a built-in profile is never shared', async () => {
  const { SEED_PROFILES } = await import('../../src/domain/profiles.ts');
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-prof')); assert.equal(await a.engine.shareTeam(team('t-prof')), null); await a.engine.syncNow();
  await invite(w, a, 't-prof', w.mate, 'scorer'); await b.engine.syncNow();
  const mine: LeagueProfile = { ...structuredClone(SEED_PROFILES[0]), profileId: 'custom-thursday', version: 1, name: 'Thursday league', savedAt: NOW } as LeagueProfile;
  assert.match(String(await b.engine.shareProfile('t-prof', mine)), /Captain/i, 'a scorer cannot share a profile');
  assert.equal(w.cloud.profiles.get('t-prof')?.size ?? 0, 0);
  assert.equal(await a.engine.shareProfile('t-prof', mine), null);
  assert.equal(w.cloud.profiles.get('t-prof')!.size, 1);
  assert.equal(await a.engine.shareProfile('t-prof', mine), null, 'sharing the same version again is a no-op');
  assert.match(String(await a.engine.shareProfile('t-prof', { ...mine, name: 'Changed wording' })), /already has a different profile/i, 'a shared version never changes');
  assert.match(String(await a.engine.shareProfile('t-prof', { ...SEED_PROFILES[0] })), /built-in/i);
  assert.equal(w.cloud.profiles.get('t-prof')!.size, 1);
});

test('v0.9.2: when the cloud answers with a server error the message still says it cannot be reached, and now names the HTTP status (diagnosing "Use the cloud game" failing while Sync works)', async () => {
  const { commandFailure } = await import('../../src/sync/engine.ts');
  assert.match(commandFailure(new GatewayError('unreachable', 'The cloud is not available right now.', 503)), /^The cloud cannot be reached right now: it answered with an error \(HTTP 503\)\./);
  assert.equal(commandFailure(new GatewayError('unreachable', 'The cloud cannot be reached.')), 'The cloud cannot be reached. Try again when you are online.');
});

/** v0.9.5 (SK-10): a Scorer starts a prepared game offline; another device wins the plan; the local game survives and the Conflict resolves. */
async function schedulingRace() {
  const w = world();
  const a = w.device(w.owner, 'race-a'), b = w.device(w.owner, 'race-b');
  const plan = { id: 'plan-race', opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: [], notAttending: [], status: 'scheduled' as const };
  const t = { ...team('t-race'), scheduledGames: [plan] };
  await a.local.saveTeam(t);
  assert.equal(await a.engine.shareTeam(t), null);
  await b.engine.syncNow();

  const localBase = scoreMore(newGame('g-local-race'), 2);
  const local = { ...localBase, config: { ...localBase.config, opponent: 'Owls', date: '2026-06-01', side: 'away' as const } };
  a.local.score(local);
  await a.engine.assign('g-local-race', 't-race');
  w.cloud.offline = true;
  assert.deepEqual(await a.engine.startScheduledGame('t-race', plan.id, local.config), { kind: 'offline' });
  assert.equal((await a.local.teams()).find(x => x.teamId === 't-race')?.scheduledGames?.[0].pendingStartGameId, 'g-local-race');
  w.cloud.offline = false;

  const otherBase = scoreMore(newGame('g-other-race'), 3);
  const other = { ...otherBase, config: { ...otherBase.config, opponent: 'Owls', date: '2026-06-01', side: 'away' as const } };
  b.local.score(other);
  assert.deepEqual(await b.engine.startScheduledGame('t-race', plan.id, other.config), { kind: 'cloud-saved' });
  await a.engine.syncNow();
  const conflict = a.engine.snapshot().conflicts.find(c => c.case === 'C6');
  assert.ok(conflict, 'the losing device keeps a Conflict');
  assert.equal(conflict.gameId, 'g-other-race', 'the Conflict points at the cloud game that won the plan');
  assert.equal(conflictLocalGameId(conflict), 'g-local-race', 'and carries the local game identity');
  assert.equal(status(a, 'g-local-race')?.conflict?.id, conflict.id, 'the local game is blocked from uploading behind the Conflict');
  assert.equal(w.cloud.games.has('g-local-race'), false, 'the losing local id is not uploaded as a duplicate');
  assert.equal(a.local.game('g-local-race')?.events.length, local.events.length, 'the local game is preserved');
  const aPlan = (await a.local.teams()).find(x => x.teamId === 't-race')?.scheduledGames?.[0];
  assert.equal(aPlan?.status, 'started'); assert.equal(aPlan?.startedGameId, 'g-other-race');
  return { w, a, b, local, other };
}

test('v1.2.2 (#94, #96): a refused offline start link is reported to the device so it stays visible; every play is kept', async () => {
  const w = world();
  const a = w.device(w.owner, 'refuse-a');
  const plan = { id: 'plan-refuse', opponent: 'Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: [], notAttending: [], status: 'scheduled' as const };
  const t = { ...team('t-refuse'), scheduledGames: [plan] };
  await a.local.saveTeam(t);
  assert.equal(await a.engine.shareTeam(t), null);
  const refusals: [string, string, string, string][] = [];
  a.local.onPreparedStart = ({ teamId, gameId, prepared }) => {
    if (prepared.link === 'refused') refusals.push([teamId, prepared.planId, gameId, prepared.reason!]);
  };
  // A game started from an older build with a different date: the server requires the plan's opponent, date and side.
  const base = scoreMore(newGame('g-refused'), 2);
  const local = { ...base, config: { ...base.config, opponent: 'Owls', date: '2026-06-02', side: 'away' as const } };
  a.local.score(local);
  await a.engine.assign('g-refused', 't-refuse');
  w.cloud.offline = true;
  assert.deepEqual(await a.engine.startScheduledGame('t-refuse', plan.id, local.config), { kind: 'offline' });
  w.cloud.offline = false;
  await a.engine.syncNow();
  assert.deepEqual(refusals, [['t-refuse', 'plan-refuse', 'g-refused', 'INVALID']]);
  const after = (await a.local.teams()).find(x => x.teamId === 't-refuse')?.scheduledGames?.[0];
  assert.equal(after?.pendingStartGameId, undefined, 'a permanent refusal is not retried every round');
  assert.equal(after?.status, 'scheduled');
  assert.equal(a.local.game('g-refused')?.events.length, local.events.length, 'every play stays on the device');
  assert.deepEqual([...w.cloud.games.keys()], [], 'a rejected start never becomes an independent game');
  assert.equal(w.cloud.scheduled.get(t.teamId)?.get(plan.id)?.started_game_id, null);
  assert.equal(status(a, 'g-refused')?.status, 'conflict');
  assert.equal(a.engine.snapshot().index?.get('g-refused')?.copy, 'needs-review');
  await a.engine.syncNow();
  assert.equal(refusals.length, 1, 'reported once');
  assert.deepEqual([...w.cloud.games.keys()], []);
});
test('v0.9.5 scheduling race: Keep my game re-keys the local log and leaves the winning cloud log immutable', async () => {
  const { w, a, local } = await schedulingRace();
  const before = w.cloud.games.get('g-other-race')!;
  const writer = async (state: GameState) => { a.local.score(state); return true; };
  const selected = a.engine.snapshot().conflicts[0];
  const kept = await a.engine.keepMyGame(selected.id, (await a.engine.conflictGameFile(selected.id))!, (await a.engine.cloudGameFile('g-other-race'))!, false, writer);
  assert.equal(typeof kept, 'object');
  const active = await a.local.activeGame();
  assert.ok(active && active.config.id.startsWith('kept-'), 'the device moves to a new game id');
  assert.notEqual(active.config.id, 'g-local-race');
  assert.equal(cloudState(w, active.config.id).events.length, local.events.length);
  assert.equal(a.local.game('g-local-race'), undefined, 'the old local identity is removed');
  assert.equal(a.local.game('g-other-race'), undefined, 'the winning cloud copy is not counted twice locally');
  assert.equal(a.engine.snapshot().conflicts.length, 0, 'the Conflict is resolved');
  assert.equal(w.cloud.games.get('g-other-race')!.version, before.version, 'the winning log is not edited');
  assert.equal(w.cloud.games.get('g-other-race')!.head_hash, before.head_hash);
  assert.notEqual(w.cloud.games.get('g-other-race')!.discarded_at, null, 'the owner soft-discards the earlier cloud game');
});

test('v0.9.5 scheduling race: Use the cloud game replaces the local identity and clears the Conflict', async () => {
  const { w, a } = await schedulingRace();
  const before = w.cloud.games.get('g-other-race')!;
  const writer = async (state: GameState) => { a.local.score(state); return true; };
  const selected = a.engine.snapshot().conflicts[0];
  const used = await a.engine.useCloudCopy(selected.id, (await a.engine.conflictGameFile(selected.id))!, false, writer);
  assert.equal(typeof used, 'object');
  assert.equal((await a.local.activeGame())?.config.id, 'g-other-race');
  assert.equal(a.local.game('g-local-race'), undefined, 'the losing local copy is removed');
  assert.equal(a.engine.snapshot().conflicts.length, 0);
  assert.equal(w.cloud.games.get('g-other-race')!.version, before.version);
  assert.equal(w.cloud.games.get('g-other-race')!.discarded_at, null, 'using the cloud game does not discard it');
});

test('#89: resolving the selected C4 after taking back scoring publishes the same history as its download', async () => {
  const w = world(), a = w.device(w.owner, 'keep-a'), b = w.device(w.owner, 'keep-b');
  const gameId = 'g-keep-conflict', teamId = 't-keep-conflict';
  await a.local.saveTeam(team(teamId));
  assert.equal(await a.engine.shareTeam(team(teamId)), null);
  const common = play(newGame(gameId), 'BB');
  a.local.score(common);
  await a.engine.assign(gameId, teamId);
  await a.engine.syncNow();
  const mine = play(common, 'K');
  a.local.score(mine);

  await b.engine.syncNow();
  const taken = await b.engine.becomeScorer(gameId, 'take-over');
  assert.ok('state' in taken);
  b.local.score(play(taken.state, 'BB'));
  await b.engine.syncNow();
  await a.engine.syncNow();
  const selected = a.engine.snapshot().conflicts.find(c => c.case === 'C4');
  assert.ok(selected);
  const returned = await a.engine.becomeScorer(gameId, 'take-over');
  assert.ok('state' in returned);
  a.local.score(returned.state);
  const other = await a.ctx.store.addConflict({
    userId: a.ctx.userId, gameId, teamId, case: 'C6',
    createdAt: '2026-01-01T00:00:00Z', detail: 'another saved version', json: backupJson(play(common, '1B')),
  });
  const unresolved = (await a.ctx.store.listConflicts(a.ctx.userId)).filter(c => c.id !== selected.id);
  assert.ok(unresolved.some(c => c.id === other.id));

  const file = await a.engine.conflictGameFile(selected.id);
  assert.equal(file, backupJson(mine));
  const cloudFile = await a.engine.cloudGameFile(gameId);
  assert.ok(cloudFile);
  const missing = await a.engine.keepMyGame('missing-conflict', file!, cloudFile, true);
  assert.equal(typeof missing, 'string');
  assert.deepEqual([...w.cloud.games.keys()], [gameId]);
  assert.equal(w.cloud.games.get(gameId)!.discarded_at, null);

  const discard = a.ctx.gateway.discardGame.bind(a.ctx.gateway);
  a.ctx.gateway.discardGame = async (...args) => {
    const newId = [...w.cloud.games.keys()].find(id => id !== gameId);
    assert.ok(newId);
    assert.deepEqual(cloudState(w, newId).events, mine.events, 'the correct plays are published before discarding');
    return discard(...args);
  };
  const kept = await a.engine.keepMyGame(selected.id, file!, cloudFile, true, async state => { a.local.score(state); return true; });
  assert.ok(typeof kept !== 'string');
  const downloaded = importBackup(file!);
  assert.ok(downloaded.ok);
  assert.deepEqual(cloudState(w, kept.state.config.id).events, downloaded.state.events);
  assert.deepEqual(await a.ctx.store.listConflicts(a.ctx.userId), unresolved);
  assert.ok(w.cloud.games.get(gameId)!.discarded_at);
});

test('v0.9.5 JF-1 retries after a lost response reuse the same new game id and leave the old log untouched', async () => {
  const w = world();
  const a = w.device(w.owner, 'keep-retry');
  await a.local.saveTeam(team('t-retry'));
  assert.equal(await a.engine.shareTeam(team('t-retry')), null);
  const old = scoreMore(newGame('g-old-retry'), 2);
  a.local.score(old);
  await a.engine.assign('g-old-retry', 't-retry');
  await a.engine.syncNow();
  const before = w.cloud.games.get('g-old-retry')!;
  const conflict = await a.ctx.store.addConflict({ userId: a.ctx.userId, gameId: 'g-old-retry', teamId: 't-retry', case: 'C6', createdAt: NOW, detail: 'retry test', json: backupJson(old) });
  const mine = await a.engine.conflictGameFile(conflict.id), theirs = await a.engine.cloudGameFile('g-old-retry');
  assert.ok(mine && theirs);

  const writer = async (state: GameState) => { a.local.score(state); return true; };
  // v1.2.3: Keep my game first reads the live head, so the lost response is aimed at the create call itself.
  const create = a.ctx.gateway.createGame.bind(a.ctx.gateway);
  a.ctx.gateway.createGame = async (...args) => { w.cloud.loseNextResponse = true; a.ctx.gateway.createGame = create; return create(...args); };
  const first = await a.engine.keepMyGame(conflict.id, mine, theirs, true, writer);
  assert.equal(typeof first, 'string', 'a lost response leaves the Conflict for a retry');
  const newIds = () => [...w.cloud.games.keys()].filter(id => id.startsWith('kept-'));
  assert.equal(newIds().length, 1, 'the cloud create may have committed, but only one new id exists');
  const list = a.ctx.gateway.listGames.bind(a.ctx.gateway);
  a.ctx.gateway.listGames = async id => (await list(id)).map(row => row.id === newIds()[0] ? { ...row, version: row.version - 1 } : row);
  const unverified = await a.engine.keepMyGame(conflict.id, mine, theirs, true, async () => assert.fail('An unverified upload cannot replace the game.'));
  assert.match(String(unverified), /could not be verified/);
  assert.equal(w.cloud.games.get('g-old-retry')!.discarded_at, null);
  assert.deepEqual(await a.ctx.store.getConflict(a.ctx.userId, conflict.id), conflict);
  a.ctx.gateway.listGames = list;
  const remove = a.local.removeLibraryGame!;
  a.local.removeLibraryGame = async () => { throw Error('Interrupted after opening the new game'); };
  const interrupted = await a.engine.keepMyGame(conflict.id, mine, theirs, true, writer);
  assert.ok(typeof interrupted !== 'string');
  assert.equal((await a.local.activeGame())?.config.id, newIds()[0]);
  assert.ok(await a.ctx.store.getConflict(a.ctx.userId, conflict.id));
  assert.equal(w.cloud.games.get('g-old-retry')!.discarded_at, null);
  a.local.removeLibraryGame = remove;
  const retry = await a.engine.keepMyGame(conflict.id, mine, theirs, false);
  assert.equal(typeof retry, 'object');
  assert.deepEqual(newIds(), [newIds()[0]], 'the retry reuses the deterministic id instead of creating an orphan');
  const newId = newIds()[0];
  assert.equal((await a.local.activeGame())?.config.id, newId);
  assert.equal(a.local.game('g-old-retry'), undefined);
  assert.equal(w.cloud.games.get('g-old-retry')!.version, before.version);
  assert.equal(w.cloud.games.get('g-old-retry')!.head_hash, before.head_hash);
});

test('v1.2.3 #89 Keep my game checks the downloaded cloud version against the live cloud head, not the last sync', async () => {
  const w = world(); const a = w.device(w.owner, 'keep-live-a'), a2 = w.device(w.owner, 'keep-live-a2');
  await a.engine.shareTeam(team('t-live'));
  const s = scoreMore(newGame('g-live'), 5); a.local.score(s); await a.engine.assign('g-live', 't-live'); await a.engine.syncNow();
  w.cloud.offline = true; a.local.score(scoreMore(s, 4)); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow();
  const took = await a2.engine.becomeScorer('g-live', 'take-over');
  assert.ok('state' in took);
  let t = scoreMore(took.state, 2); a2.local.score(t); await a2.engine.syncNow();
  await a.engine.syncNow();
  const conflict = status(a, 'g-live')!.conflict!;
  assert.ok(conflict, 'the offline plays became a Conflict');
  // The other device keeps scoring after this device's last sync, so the sync's cached row is behind the cloud.
  t = scoreMore(t, 2); a2.local.score(t); await a2.engine.syncNow();
  const mine = (await a.engine.conflictGameFile(conflict.id))!;
  const writer = async (state: GameState) => { a.local.score(state); return true; };
  const stale = (await a.engine.cloudGameFile('g-live'))!;
  t = scoreMore(t, 1); a2.local.score(t); await a2.engine.syncNow();
  w.cloud.offline = true;
  assert.match(String(await a.engine.keepMyGame(conflict.id, mine, stale, true, writer)), /cannot be reached, so nothing was changed/);
  w.cloud.offline = false;
  const moved = await a.engine.keepMyGame(conflict.id, mine, stale, true, writer);
  assert.match(String(moved), /cloud game changed/, 'a cloud download older than the live head is still refused');
  assert.ok(await a.ctx.store.getConflict(a.ctx.userId, conflict.id));
  const theirs = (await a.engine.cloudGameFile('g-live'))!;
  const kept = await a.engine.keepMyGame(conflict.id, mine, theirs, true, writer);
  assert.ok(typeof kept !== 'string', `a current cloud download is accepted: ${String(kept)}`);
  assert.deepEqual(cloudState(w, kept.state.config.id).events, importBackup(mine).ok ? (importBackup(mine) as { state: GameState }).state.events : []);
  assert.equal(await a.ctx.store.getConflict(a.ctx.userId, conflict.id), null);
  assert.ok(w.cloud.games.get('g-live')!.discarded_at, 'a Captain discards the earlier game at its live version');
  assert.equal(cloudIds(w, 'g-live').length, 10, 'the earlier cloud log is unchanged');
});

test('v0.9.5 JF-1 keeps a non-active library game with an uploadable binding', async () => {
  const w = world();
  const setup = w.device(w.owner, 'lib-setup');
  await setup.local.saveTeam(team('t-lib'));
  assert.equal(await setup.engine.shareTeam(team('t-lib')), null);
  const old = scoreMore(newGame('g-lib'), 2);
  setup.local.score(old);
  await setup.engine.assign('g-lib', 't-lib');
  await setup.engine.syncNow();

  const base = memoryLocal();
  await base.saveTeam(team('t-lib'));
  base.score(old);
  base.open(null); // the conflicting game is a library copy, not the active game
  let seenSource: unknown;
  const local = {
    ...base,
    async replaceGame(state: GameState, source: GameTeamBinding) { seenSource = source; await base.replaceGame(state, source); },
  };
  const ctx = { gateway: w.cloud.gateway(w.owner.id, 'lib-device'), store: new SyncStore(`eng-lib-${++n}`), userId: w.owner.id, now: () => NOW };
  const engine = new SyncEngine({ ctx, local, random: () => 0.5, now: () => 0 });
  await engine.assign('g-lib', 't-lib');
  await engine.syncNow();
  const conflict = await ctx.store.addConflict({ userId: ctx.userId, gameId: 'g-lib', teamId: 't-lib', case: 'C6', createdAt: NOW, detail: 'library test', json: backupJson(old) });
  const kept = await engine.keepMyGame(conflict.id, (await engine.conflictGameFile(conflict.id))!, (await engine.cloudGameFile('g-lib'))!, false);
  assert.equal(typeof kept, 'object');
  assert.deepEqual(seenSource, { userId: w.owner.id, teamId: 't-lib', upload: true }, 'the kept library copy is uploadable, not a read-only cloud copy');
  assert.ok([...w.cloud.games.keys()].some(id => id.startsWith('kept-')));
  assert.equal(base.game('g-lib'), undefined);
});

test('v0.9.5 scheduled plans and later plan-only edits reach a teammate through the sync engine', async () => {
  const w = world();
  const a = w.device(w.owner, 'plan-pull-a'), b = w.device(w.mate, 'plan-pull-b');
  const plan = { id: 'plan-pull', opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: ['p2'], notAttending: [], status: 'scheduled' as const };
  const t = { ...team('t-plan-pull'), scheduledGames: [plan] };
  await a.local.saveTeam(t);
  assert.equal(await a.engine.shareTeam(t), null);
  await invite(w, a, 't-plan-pull', w.mate, 'scorer');
  await b.engine.syncNow();
  assert.equal((await b.local.teams()).find(x => x.teamId === 't-plan-pull')?.scheduledGames?.[0]?.opponent, 'Owls', 'the plan arrives with the team');

  const current = (await a.local.teams()).find(x => x.teamId === 't-plan-pull')!;
  await a.local.saveTeam({ ...current, scheduledGames: [{ ...plan, time: '19:00' }], updatedAt: '2026-11-29T13:00:00.000Z' });
  await a.engine.syncNow();
  await b.engine.syncNow();
  const pulled = (await b.local.teams()).find(x => x.teamId === 't-plan-pull');
  assert.equal(pulled?.scheduledGames?.[0]?.time, '19:00', 'a later plan-only edit is not mistaken for no team change');
});

test('a final recorded offline carries the same due batter to another device after sync', async () => {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-roll'));
  await invite(w, a, 't-roll', w.mate, 'scorer');
  await b.engine.syncNow();
  let s = play(newGame('g-roll'), 'K');
  a.local.score(s);
  await a.engine.assign('g-roll', 't-roll');
  await a.engine.syncNow();
  w.cloud.offline = true;
  s = play(s, '1B');
  s = exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
  a.local.score(s);
  await a.engine.syncNow();
  w.cloud.offline = false;
  await a.engine.syncNow();
  await b.engine.syncNow();
  const received = b.local.game('g-roll');
  assert.ok(received);
  assert.deepEqual(rollPreviousLineup(received, ['p0', 'p1', 'p2']), ['p2', 'p0', 'p1']);
  assert.deepEqual(received.view.stats, s.view.stats);
});
// Sync details for troubleshooting: the read-only report explains, per game, why a device is or is not uploading.
const facts = async (d: { engine: InstanceType<typeof SyncEngine> }, id: string) => (await d.engine.diagnostics({ app: 'test', online: true })).games.find(g => g.gameId === id);
test('sync details: a game scored on another device is a downloaded copy that never uploads, and the report says the cloud has every play', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-dg')); await invite(w, a, 't-dg', w.mate, 'scorer');
  const s = scoreMore(newGame('g-dg'), 9); b.local.score(s); await b.engine.syncNow(); // b has the team; b scores
  await b.engine.assign('g-dg', 't-dg'); await b.engine.syncNow();
  await a.engine.syncNow();
  const onB = await facts(b, 'g-dg'), onA = await facts(a, 'g-dg');
  assert.equal(onB?.link, 'uploads'); assert.equal(onB?.unsynced, 0); assert.equal(onB?.cloud?.scorer, 'this-device');
  assert.match(explainGame(onB!, 'idle'), /^Cloud Saved: the cloud has all 9 plays/);
  assert.equal(onA?.link, 'downloaded', 'the Captain\'s device holds a downloaded copy');
  assert.equal(onA?.localPlays, 9); assert.equal(onA?.cloud?.version, 9); assert.equal(onA?.cloud?.scorer, 'other-device');
  assert.equal(onA?.cloud?.scorerAccount, 'another account');
  assert.match(explainGame(onA!, 'idle'), /never uploads it\. It has all 9 plays the cloud has/);
  const text = formatDiagnostics(await a.engine.diagnostics({ app: 'v-test', online: true, at: NOW }));
  assert.match(text, /Game id: g-dg/); assert.match(text, /Link: downloaded copy/); assert.doesNotMatch(text, /@example\.com/, 'no email address');
});
test('sync details: plays scored after another device took over are explained as paused by a C4 Conflict, and reading the details changes nothing', async () => {
  const w = world(); const a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-dc'));
  const s = scoreMore(newGame('g-dc'), 5); a.local.score(s); await a.engine.assign('g-dc', 't-dc'); await a.engine.syncNow();
  w.cloud.offline = true; a.local.score(scoreMore(s, 4)); await a.engine.syncNow(); w.cloud.offline = false;
  const waiting = await facts(a, 'g-dc');
  assert.equal(waiting?.unsynced, 4); assert.match(explainGame(waiting!, 'offline'), /4 plays waiting: the cloud cannot be reached/);
  await a2.engine.syncNow(); const took = await a2.engine.becomeScorer('g-dc', 'take-over'); assert.ok('state' in took);
  a2.local.score(scoreMore((took as { state: GameState }).state, 2)); await a2.engine.syncNow();
  await a.engine.syncNow();
  const before = { cloud: cloudIds(w, 'g-dc').length, acks: JSON.stringify(await a.ctx.store.listAcks(w.owner.id)), conflicts: (await a.ctx.store.listConflicts(w.owner.id)).length };
  const g = await facts(a, 'g-dc');
  assert.equal(g?.link, 'uploads'); assert.deepEqual(g?.conflicts.map(c => c.case), ['C4']);
  assert.equal(g?.cloud?.scorer, 'other-device'); assert.equal(g?.cloud?.scorerAccount, 'this account', 'the same account on another device');
  assert.equal(g?.localPlays, 9); assert.equal(g?.cloud?.version, 7);
  assert.match(explainGame(g!, 'idle'), /paused by a Conflict \(C4\)\. Nothing was lost/);
  assert.match(formatDiagnostics(await a.engine.diagnostics({ app: 't', online: true })), /Conflict: C4 \| /);
  assert.deepEqual({ cloud: cloudIds(w, 'g-dc').length, acks: JSON.stringify(await a.ctx.store.listAcks(w.owner.id)), conflicts: (await a.ctx.store.listConflicts(w.owner.id)).length }, before, 'diagnostics only read');
  const onA2 = await facts(a2, 'g-dc'); assert.equal(onA2?.cloud?.scorer, 'this-device'); assert.match(explainGame(onA2!, 'idle'), /^Cloud Saved/);
});
// #98 (WP-3a, NEW-5): a device following a game with it open receives the Final within one sync. The open copy is updated only
// when it has no plays the cloud lacks and no Conflict; a copy this device scores, or one with unsent plays, is never written.
const finish = (s: GameState) => exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Time' });
async function followerWorld(prefix: string) {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team(`t-${prefix}`)); await invite(w, a, `t-${prefix}`, w.mate, 'viewer');
  const s = scoreMore(newGame(`g-${prefix}`), 6); a.local.score(s); await a.engine.assign(`g-${prefix}`, `t-${prefix}`); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.equal(b.local.game(`g-${prefix}`)?.events.length, 6, 'the follower downloaded the live game');
  b.local.open(`g-${prefix}`);
  return { w, a, b, s, id: `g-${prefix}` };
}
test('#98: a follower with the game open receives the Final within one sync', async () => {
  const { a, b, s, id } = await followerWorld('f98');
  const done = finish(scoreMore(s, 2)); a.local.score(done); await a.engine.syncNow();
  assert.equal(done.view.status, 'complete');
  await b.engine.syncNow();
  const open = await b.local.activeGame();
  assert.equal(open?.config.id, id, 'the same game stays open');
  assert.equal(open?.view.status, 'complete', 'the open copy is Final');
  assert.deepEqual(open?.events.map(e => e.id), done.events.map(e => e.id), 'it is the team\'s accepted history');
  assert.ok(b.changes.includes('games'), 'the screens are told to re-read the game');
});
test('#98: a live update also reaches the open copy of a clean follower, and nothing is written while it is current', async () => {
  const { a, b, s, id } = await followerWorld('l98');
  const more = scoreMore(s, 3); a.local.score(more); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.equal((await b.local.activeGame())?.events.length, 9);
  let writes = 0; const follow = b.local.followOpenGame!.bind(b.local);
  b.local.followOpenGame = async (...args) => { writes++; return follow(...args); };
  await b.engine.syncNow();
  assert.equal(writes, 0, 'an open copy that already has every play is not written again');
  assert.equal((await b.local.activeGame())?.config.id, id);
});
test('#98: an open copy with plays the cloud lacks is never written underneath, even without a Conflict', async () => {
  const { a, b, s, id } = await followerWorld('t98');
  // The open copy holds a different 7th play (no acknowledgement, never uploads): putting the cloud copy in place would lose it.
  const mine = scoreMore(s, 1); const theirs = finish(scoreMore(s, 1));
  assert.notEqual(mine.events[6].id, theirs.events[6].id);
  b.local.score(mine);
  a.local.score(theirs); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.deepEqual((await b.local.activeGame())?.events.map(e => e.id), mine.events.map(e => e.id), 'the open copy keeps its own plays');
  assert.equal((await b.local.activeGame())?.config.id, id);
  assert.equal(b.engine.snapshot().index?.get(id)?.copy, 'needs-review');
  assert.equal(b.engine.snapshot().index?.get(id)?.unsent, 1);
});
test('#98: an open copy with an open Conflict is never written underneath', async () => {
  const { w, a, b, s, id } = await followerWorld('c98');
  await b.ctx.store.addConflict({ userId: w.mate.id, gameId: id, teamId: 't-c98', case: 'C4', createdAt: NOW, detail: 'test', json: backupJson(s) });
  a.local.score(finish(scoreMore(s, 2))); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.equal((await b.local.activeGame())?.events.length, 6, 'the open copy waits for the person\'s choice');
});
test('#98: the scorer\'s open game with unsent plays keeps them after a take-over elsewhere (protection unchanged)', async () => {
  const w = world(), a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2');
  await a.engine.shareTeam(team('t-u98'));
  let s = scoreMore(newGame('g-u98'), 5); a.local.score(s); await a.engine.assign('g-u98', 't-u98'); await a.engine.syncNow();
  w.cloud.offline = true; s = scoreMore(s, 1); a.local.score(s); await a.engine.syncNow(); w.cloud.offline = false;
  await a2.engine.syncNow();
  const took = await a2.engine.becomeScorer('g-u98', 'take-over'); assert.ok('state' in took);
  a2.local.score(finish(scoreMore(took.state, 3))); await a2.engine.syncNow();
  assert.equal(cloudIds(w, 'g-u98').length, 9);
  await a.engine.syncNow();
  assert.deepEqual((await a.local.activeGame())?.events.map(e => e.id), s.events.map(e => e.id), 'the old scorer keeps its 6 plays');
  assert.equal(status(a, 'g-u98')?.conflict?.case, 'C4', 'the unsent play is kept in a Conflict');
});
test('#98: after handing off with nothing unsent, the previous scorer\'s open copy follows the new scorer to the Final', async () => {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-h98')); await invite(w, a, 't-h98', w.mate, 'scorer');
  const s = scoreMore(newGame('g-h98'), 6); a.local.score(s); await a.engine.assign('g-h98', 't-h98'); await a.engine.syncNow();
  assert.equal(await a.engine.release('g-h98'), null);
  await b.engine.syncNow();
  const got = await b.engine.becomeScorer('g-h98', 'claim'); assert.ok('state' in got);
  const done = finish(scoreMore(got.state, 2)); b.local.score(done); await b.engine.syncNow();
  await a.engine.syncNow();
  const open = await a.local.activeGame();
  assert.equal(open?.config.id, 'g-h98'); assert.equal(open?.view.status, 'complete');
  assert.equal(status(a, 'g-h98')?.status, 'cloud-saved', 'nothing is waiting to upload');
  await a.engine.syncNow();
  assert.equal(status(a, 'g-h98')?.conflict, null, 'the next round raises no Conflict over the new scorer\'s plays');
  assert.equal((await a.ctx.store.listConflicts(a.ctx.userId)).length, 0);
  assert.equal(cloudIds(w, 'g-h98').length, done.events.length, 'the previous scorer sent nothing');
});
// #99 (WP-3a): every device of the team's members agrees on each team game's lifecycle after one sync.
test('#99: two accounts, one account on two browsers and a fresh profile get the same lifecycle for each team game after sync', async () => {
  const w = world(), a = w.device(w.owner, 'a'), a2 = w.device(w.owner, 'a2'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-i99')); await invite(w, a, 't-i99', w.mate, 'scorer');
  const final = finish(scoreMore(newGame('g-fin'), 6)); a.local.score(final); await a.engine.assign('g-fin', 't-i99');
  const live = scoreMore(newGame('g-live'), 4); a.local.score(live); await a.engine.assign('g-live', 't-i99');
  const gone = scoreMore(newGame('g-gone'), 3); a.local.score(gone); await a.engine.assign('g-gone', 't-i99');
  const empty = newGame('g-empty'); b.local.score(empty); await b.engine.syncNow(); await b.engine.assign('g-empty', 't-i99');
  await a.engine.syncNow(); await b.engine.syncNow();
  assert.equal(await a.engine.discardForTeam('g-gone'), null);
  const fresh = w.device(w.mate, 'b-fresh');
  for (const d of [a, a2, b, fresh]) await d.engine.syncNow();
  const lifecycles = (d: typeof a) => Object.fromEntries(['g-fin', 'g-live', 'g-gone', 'g-empty'].map(id => [id, d.engine.snapshot().index?.get(id)?.lifecycle]));
  const expected = { 'g-fin': 'final', 'g-live': 'live', 'g-gone': 'discarded', 'g-empty': 'live' };
  for (const d of [a, a2, b, fresh]) assert.deepEqual(lifecycles(d), expected);
  // Copy states differ by device, as they should.
  const copy = (d: typeof a, id: string) => d.engine.snapshot().index?.get(id)?.copy;
  assert.equal(copy(a, 'g-live'), 'scoring-here');
  assert.equal(copy(a2, 'g-live'), 'following', 'the same account on another browser follows');
  assert.equal(copy(fresh, 'g-fin'), 'following', 'a fresh profile downloaded the Final');
  assert.equal(copy(fresh, 'g-empty'), 'not-here', 'a game with no accepted plays is not downloaded (#93)');
  assert.equal(fresh.engine.snapshot().index?.get('g-empty')?.acceptedVersion, 0);
  assert.equal(copy(b, 'g-empty'), 'scoring-here');
  for (const d of [a, a2, b, fresh]) assert.equal(d.engine.snapshot().index?.get('g-fin')?.teamId, 't-i99');
});
test('#99: before the first pull, the index reads the cached team list (offline start)', async () => {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-o99')); await invite(w, a, 't-o99', w.mate, 'viewer');
  const done = finish(scoreMore(newGame('g-o99'), 6)); a.local.score(done); await a.engine.assign('g-o99', 't-o99'); await a.engine.syncNow();
  await b.engine.syncNow();
  const restarted = new SyncEngine({ ctx: b.ctx, local: b.local, random: () => 0.5, now: () => 0 });
  w.cloud.offline = true;
  await restarted.syncNow();
  assert.equal(restarted.snapshot().phase, 'offline');
  assert.equal(restarted.snapshot().index?.get('g-o99')?.lifecycle, 'final');
  assert.equal(restarted.snapshot().index?.get('g-o99')?.copy, 'following');
});


test('#99/#100: an interrupted play download keeps the complete team game list', async () => {
  const { w, a, b, s, id } = await followerWorld('partial');
  const later = 'g-z-later', teamId = 't-partial';
  const other = scoreMore(newGame(later), 4);
  a.local.score(other); await a.engine.assign(later, teamId); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.equal(await a.engine.discardForTeam(later), null);
  await b.engine.syncNow();
  assert.equal(b.engine.snapshot().index?.get(later)?.lifecycle, 'discarded');
  b.local.gameTeams = async () => new Map([id, later].map(key => [key, { kind: 'cloud', teamId }]));
  a.local.score(scoreMore(s, 1)); await a.engine.syncNow();
  const read = b.ctx.gateway.gameEvents.bind(b.ctx.gateway);
  b.ctx.gateway.gameEvents = async (gameId, after) => {
    if (gameId === id) throw new GatewayError('unreachable', 'Interrupted download');
    return read(gameId, after);
  };
  await b.engine.syncNow();
  assert.equal(b.engine.snapshot().phase, 'offline');
  const list = await b.ctx.store.getTeamCache(w.mate.id, teamId);
  assert.ok(list?.games.find(r => r.id === later)?.discarded_at);
  assert.equal(b.engine.snapshot().index?.get(later)?.lifecycle, 'discarded');
  assert.equal(showsAsStarted(b.engine.snapshot().index?.get(later)), false);
  b.ctx.gateway.gameEvents = read;
  assert.ok((await a.ctx.gateway.undiscardGame(later)).ok);
  await b.engine.syncNow();
  assert.equal(b.engine.snapshot().index?.get(later)?.lifecycle, 'live');
  assert.equal(showsAsStarted(b.engine.snapshot().index?.get(later)), true);
});

for (const path of ['receipt failure', 'closed library', 'explicit download'] as const) {
  test(`#98/#110: accepted events after handoff are not re-sent after ${path}`, async () => {
    const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
    const id = 'g-receipt', teamId = 't-receipt';
    await a.engine.shareTeam(team(teamId)); await invite(w, a, teamId, w.mate, 'scorer');
    a.local.score(scoreMore(newGame(id), 6)); await a.engine.assign(id, teamId); await a.engine.syncNow();
    assert.equal(await a.engine.release(id), null);
    await b.engine.syncNow();
    const claim = await b.engine.becomeScorer(id, 'claim'); assert.ok('state' in claim);
    const done = finish(scoreMore(claim.state, 2));
    b.local.score(done); await b.engine.syncNow();
    if (path === 'closed library') a.local.open(null);
    if (path === 'explicit download') {
      const opened = await a.engine.latest(id, { install: async (state) => { a.local.score(state); return true; } });
      assert.ok(opened.ok);
    } else {
      const advance = a.ctx.store.advanceAck.bind(a.ctx.store);
      if (path === 'receipt failure') a.ctx.store.advanceAck = async () => { throw new Error('Local receipt write failed'); };
      try { await a.engine.syncNow(); } finally { a.ctx.store.advanceAck = advance; }
    }
    assert.deepEqual(a.local.game(id)?.events, done.events);
    const append = a.ctx.gateway.appendEvents.bind(a.ctx.gateway);
    let attempts = 0;
    a.ctx.gateway.appendEvents = (...args) => { attempts++; return append(...args); };
    const restarted = new SyncEngine({ ctx: a.ctx, local: a.local, now: () => 0 });
    await restarted.syncNow();
    assert.equal(attempts, 0);
    assert.equal((await a.ctx.store.getAck(w.owner.id, id))?.ackVersion, done.events.length);
    assert.equal((await a.ctx.store.listConflicts(w.owner.id)).length, 0);
    assert.deepEqual(cloudIds(w, id), done.events.map(e => e.id));
  });
}
// v1.2.5 (WP-3b, D-77, #47): a team discard reaches every device. Clean copies leave, copies with plays the cloud lacks become a
// recoverable Conflict first, device-only games stay, and a restore brings the game back everywhere. Each failed before the change.
async function discardWorld(prefix: string) {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b'), v = w.device(w.viewer, 'v'), a2 = w.device(w.owner, 'a2');
  const teamId = `t-${prefix}`, id = `g-${prefix}`;
  await a.engine.shareTeam(team(teamId)); await invite(w, a, teamId, w.mate, 'co_captain'); await invite(w, a, teamId, w.viewer, 'viewer');
  const s = scoreMore(newGame(id), 6); a.local.score(s); a.local.bind(id, teamId); await a.engine.assign(id, teamId); await a.engine.syncNow();
  for (const d of [b, v, a2]) await d.engine.syncNow();
  for (const d of [b, v, a2]) assert.equal(d.local.game(id)?.events.length, 6, 'every member downloaded the game');
  return { w, a, b, v, a2, teamId, id, s };
}
test('#129: a team import sees a discard before this device updates its game index', async () => {
  const { w, a, a2, teamId, id } = await discardWorld('discarded-import');
  const fresh = `${id}-new`;
  assert.equal(await a2.engine.discardForTeam(id), null);
  assert.equal(a.engine.snapshot().index?.get(id)?.lifecycle, 'live', 'this device has not seen the discard yet');
  assert.deepEqual(await a.engine.discardedImportIds(teamId, [id]), new Set([id]));
  assert.deepEqual(await a.engine.discardedImportIds(teamId, [fresh, id]), new Set([id]));
  assert.equal(a.engine.snapshot().index?.get(id)?.lifecycle, 'live', 'checking an import does not run sync');

  w.cloud.offline = true;
  assert.deepEqual(await a.engine.discardedImportIds(teamId, [id]), new Set(), 'with no cloud answer, the app can use its last known state');
});
test('D-77: after a team discard and one sync, every member device deletes its clean copy; device-only games stay', async () => {
  const { w, a, b, v, a2, teamId, id } = await discardWorld('d77a');
  const own = scoreMore(newGame('g-d77a-own'), 3); v.local.put(own);                         // a device-only game of the Viewer
  const unbound = newGame('g-d77a-loose'); v.local.put(unbound);                              // unbound, never attributed to the team
  a.local.open(null);
  assert.equal(await a.engine.discardForTeam(id), null);
  await a.engine.removeDiscarded(id, async () => a.local.drop(id));
  for (const d of [b, v, a2]) {
    d.changes.length = 0;
    await d.engine.syncNow();
    assert.equal(d.local.game(id), undefined, 'the clean copy left this device');
    assert.ok(d.changes.includes('games'), 'the screens re-read the library');
    assert.equal(d.engine.snapshot().index?.get(id)?.lifecycle, 'discarded');
    assert.equal(d.engine.snapshot().index?.get(id)?.copy, 'not-here');
    assert.equal((await d.ctx.store.listConflicts(d.ctx.userId)).length, 0, 'nothing to recover: every play was accepted');
  }
  assert.equal(v.local.game('g-d77a-own')?.events.length, 3, 'a device-only game is untouched');
  assert.ok(v.local.game('g-d77a-loose'), 'an unbound copy is untouched');
  assert.equal(w.cloud.games.get(id)!.events.length, 6, 'the cloud keeps the discarded game');
  assert.ok(w.cloud.games.get(id)!.discarded_at);
  assert.equal(teamId, w.cloud.games.get(id)!.team_id);
});
test('D-77: a restore brings the game back once on every device at its next sync, including the one that discarded it', async () => {
  const { w, a, b, v, a2, teamId, id } = await discardWorld('d77b');
  // A game with no plays yet, started on a: the cloud lists it at version 0 (#93: nobody downloads it).
  const empty = `${id}-empty`; a.local.put(newGame(empty), teamId); await a.engine.assign(empty, teamId); await a.engine.syncNow();
  assert.equal(w.cloud.games.get(empty)?.version, 0);
  // a2 (the Owner's other browser) removed its copy from this device on purpose: that preference is kept apart from the team's.
  await a2.engine.removeHere(id, async () => a2.local.drop(id));
  // The Co-Captain discards both for the team from b.
  for (const d of [b, a2]) await d.engine.syncNow();
  assert.equal(await b.engine.discardForTeam(id), null);
  assert.equal(await b.engine.discardForTeam(empty), null);
  await b.engine.removeDiscarded(id, async () => b.local.drop(id));
  assert.deepEqual(await b.ctx.store.hiddenGames(b.ctx.userId), new Set(), 'a team discard writes no device-removal mark');
  for (const d of [a, v, a2]) await d.engine.syncNow();
  assert.equal(a.local.game(id), undefined, 'the scorer\'s clean copy left too');
  assert.equal(a.local.game(empty), undefined, 'so did the game with no plays');
  assert.equal(v.local.game(id), undefined);
  // The Captain restores from the browser that had removed its copy on purpose (the app's restore, not the gateway).
  assert.equal(await a2.engine.restoreGame(id), null);
  assert.equal(await a2.engine.restoreGame(empty), null);
  for (const d of [a, b, v, a2]) await d.engine.syncNow();
  for (const d of [a, b, v]) assert.equal(d.local.game(id)?.events.length, 6, 'the game is back');
  assert.equal(a2.local.game(id), undefined, 'a copy removed from this device on purpose stays removed, even for the Captain who restored it');
  assert.ok((await a2.ctx.store.hiddenGames(a2.ctx.userId)).has(id));
  assert.equal(a.local.game(empty)?.events.length, 0, 'the game with no plays is back on the device that held it');
  assert.equal(v.local.game(empty), undefined, 'and is still not downloaded where it never was (#93)');
  assert.equal(a.engine.snapshot().index?.get(id)?.copy, 'scoring-here', 'the scorer\'s copy comes back as its own');
  assert.equal(a.engine.snapshot().games.find(g => g.gameId === id)?.status, 'cloud-saved', 'nothing to upload again');
  for (const d of [a, b, v]) assert.equal(d.engine.snapshot().index?.get(id)?.lifecycle, 'live');
  await a.engine.syncNow();
  assert.equal(w.cloud.games.get(id)!.events.length, 6, 'no play was sent twice');
});
test('D-77: the scorer\'s plays the cloud lacks become a C7 Conflict before its copy is closed; Keep my game recovers them', async () => {
  const { w, a, a2, id, s } = await discardWorld('d77c');
  w.cloud.offline = true;
  const more = scoreMore(s, 3); a.local.score(more);                      // scored offline, not uploaded
  await a.engine.syncNow();
  w.cloud.offline = false;
  assert.equal(await a2.engine.discardForTeam(id), null, 'the Owner discards from another browser');
  await a.engine.syncNow();
  const conflicts = (await a.ctx.store.listConflicts(a.ctx.userId)).filter(c => c.gameId === id);
  assert.equal(conflicts.length, 1, 'one Conflict holds the plays');
  assert.equal(conflicts[0].case, 'C7');
  assert.deepEqual(importBackup(conflicts[0].json).ok && (importBackup(conflicts[0].json) as { state: GameState }).state.events.map(e => e.id), more.events.map(e => e.id));
  assert.deepEqual(a.local.closes.closed, [{ id, kept: true }], 'the open game closed through the app, with its plays kept');
  assert.equal(a.local.game(id), undefined, 'scoring it stops on this device');
  assert.equal(w.cloud.games.get(id)!.events.length, 6, 'nothing was sent to the discarded game');
  assert.match(await a.engine.useCloudCopy(conflicts[0].id, (await a.engine.conflictGameFile(conflicts[0].id))!, false) as string, /discarded for the team/);
  const mine = (await a.engine.conflictGameFile(conflicts[0].id))!, cloud = (await a.engine.cloudGameFile(id))!;
  const kept = await a.engine.keepMyGame(conflicts[0].id, mine, cloud, false);
  assert.ok(typeof kept !== 'string', `Keep my game: ${kept}`);
  assert.match(kept.message, /already discarded/);
  assert.deepEqual(cloudState(w, kept.state.config.id).events.map(e => e.id), more.events.map(e => e.id), 'every play is in the new cloud game');
  assert.equal((await a.ctx.store.listConflicts(a.ctx.userId)).length, 0);
});
test('D-77: a followed copy holding plays the cloud lacks is kept as a C7 Conflict first, then removed', async () => {
  const { a, v, teamId, id } = await discardWorld('d77d');
  const longer = scoreMore(v.local.game(id)!, 2); v.local.put(longer, teamId);   // e.g. a former scorer's copy that is not uploading
  assert.equal(await a.engine.discardForTeam(id), null);
  await v.engine.syncNow();
  const kept = (await v.ctx.store.listConflicts(v.ctx.userId)).filter(c => c.gameId === id);
  assert.equal(kept.length, 1); assert.equal(kept[0].case, 'C7');
  assert.equal((importBackup(kept[0].json) as { state: GameState }).state.events.length, 8, 'the Conflict holds every play of the copy');
  assert.equal(v.local.game(id), undefined, 'then the copy leaves the library');
  await v.engine.syncNow();
  assert.equal((await v.ctx.store.listConflicts(v.ctx.userId)).length, 1, 'a second sync adds nothing');
});
test('D-77: an open followed copy closes only through the app; while the app declines, it stays and the next sync tries again', async () => {
  const { a, b, id } = await discardWorld('d77e');
  b.local.open(id);
  assert.equal(await a.engine.discardForTeam(id), null);
  b.local.closes.refuse = true;                                                 // e.g. a save in progress
  await b.engine.syncNow();
  assert.equal((await b.local.activeGame())?.config.id, id, 'the open game is never closed underneath');
  assert.deepEqual(b.local.closes.closed, []);
  b.local.closes.refuse = false;
  await b.engine.syncNow();
  assert.deepEqual(b.local.closes.closed, [{ id, kept: false }], 'a clean followed copy closes with an explanation');
  assert.equal(await b.local.activeGame(), null);
  assert.equal((await b.ctx.store.listConflicts(b.ctx.userId)).length, 0);
});
test('D-77: nothing is deleted without proof; a copy behind the cloud is clean once its history is verified', async () => {
  const { w, a, v, id, s } = await discardWorld('d77f');
  const behind = v.local.game(id)!;
  a.local.score(scoreMore(s, 2)); await a.engine.syncNow();                       // the follower has not seen these plays yet
  assert.equal(await a.engine.discardForTeam(id), null);
  await v.ctx.store.clearCache(v.ctx.userId);                                     // no cached chain: proof needs a download
  const read = v.ctx.gateway.gameEvents.bind(v.ctx.gateway);
  v.ctx.gateway.gameEvents = async (gameId, after) => { if (gameId === id) throw new Error('Unreadable answer'); return read(gameId, after); };
  await v.engine.syncNow();
  assert.equal(v.local.game(id)?.events.length, behind.events.length, 'an unverified copy stays');
  v.ctx.gateway.gameEvents = read;
  await v.engine.syncNow();
  assert.equal(v.local.game(id), undefined, 'a verified prefix of the accepted history is clean');
  assert.equal((await v.ctx.store.listConflicts(v.ctx.userId)).length, 0);
  assert.equal(w.cloud.games.get(id)!.events.length, 8);
});
test('D-77 review: a lost upload answer before a team discard leaves no false Conflict and nothing to keep twice', async () => {
  const { w, a, a2, id, s } = await discardWorld('d77g');
  const more = scoreMore(s, 1); a.local.score(more);
  const append = a.ctx.gateway.appendEvents.bind(a.ctx.gateway);
  a.ctx.gateway.appendEvents = async (...args) => { await append(...args); throw new GatewayError('unreachable', 'The answer was lost'); };
  await a.engine.syncNow();
  assert.equal(w.cloud.games.get(id)!.events.length, 7, 'the server accepted the play; this device did not hear back');
  a.ctx.gateway.appendEvents = append;
  await a2.engine.syncNow();
  assert.equal(await a2.engine.discardForTeam(id), null);
  await a.engine.syncNow();
  assert.deepEqual(await a.ctx.store.listConflicts(a.ctx.userId), [], 'every play is in the cloud, so there is nothing to recover');
  assert.deepEqual(a.local.closes.closed, [{ id, kept: false }], 'the copy closed as a clean one');
  assert.deepEqual([...w.cloud.games.keys()], [id], 'no second game was published');
});
// #93: the Scorer starts a team game online and loses signal before the first play reaches the cloud (version 0, held by the Scorer's
// device). The Captain's device must list it as scoring on another device and be able to take it over, without downloading it beforehand.
test('#93: a started game with no accepted plays, held by another device, can be taken over by the Captain', async () => {
  const w = world(), a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.engine.shareTeam(team('t-93')); await invite(w, a, 't-93', w.mate, 'scorer');
  await b.engine.syncNow();
  const empty = newGame('g-93'); b.local.score(empty); await b.engine.assign('g-93', 't-93'); await b.engine.syncNow();
  assert.equal(w.cloud.games.get('g-93')?.version, 0, 'the cloud has the game but no plays');
  // The Scorer's first play stays on that device (offline).
  b.local.score(scoreMore(empty, 1));
  await a.engine.syncNow();
  assert.equal(a.local.game('g-93'), undefined, 'a game with no accepted plays is still not downloaded (#93 keeps WP-3a)');
  const listed = a.engine.snapshot().games.find(g => g.gameId === 'g-93');
  assert.ok(listed, 'the Captain sees the game in progress elsewhere');
  assert.equal(listed.scorer, 'other-device');
  const r = await a.engine.becomeScorer('g-93', 'take-over');
  assert.ok('state' in r, `take-over succeeds: ${'reason' in r ? r.reason : ''}`);
  assert.equal(r.state.events.length, 0);
  assert.equal(w.cloud.games.get('g-93')?.scorer_user_id, w.owner.id, 'the Captain now holds scoring');
});

test('WP-6: peekGame reads a listed team game without writing the cache or the library', async () => {
  const w = world();
  const a = w.device(w.owner, 'a'), b = w.device(w.owner, 'b');
  await a.engine.shareTeam(team('t-peek'));
  let s = scoreMore(newGame('g-peek'), 6);
  a.local.score(s); await a.engine.assign('g-peek', 't-peek'); await a.engine.syncNow();
  await b.engine.syncNow();
  const before = b.local.game('g-peek');
  let writes = 0;
  const put = b.ctx.store.putGameCache.bind(b.ctx.store);
  b.ctx.store.putGameCache = async (...args: Parameters<typeof put>) => { writes++; return put(...args); };
  const read = await b.engine.peekGame('g-peek');
  assert.ok(read.ok, read.ok ? '' : read.reason);
  assert.deepEqual(read.ok ? read.state.events.map(e => e.id) : [], s.events.map(e => e.id));
  assert.equal(writes, 0, 'no game cache write');
  assert.deepEqual(b.local.game('g-peek'), before, 'no library or active-slot write');
});

test('WP-6: peekGame refuses a discarded game unless a Captain previews it, and reports offline', async () => {
  const w = world();
  const a = w.device(w.owner, 'a'), b = w.device(w.owner, 'b');
  await a.engine.shareTeam(team('t-peek-d'));
  const s = scoreMore(newGame('g-peek-d'), 4);
  a.local.score(s); await a.engine.assign('g-peek-d', 't-peek-d'); await a.engine.syncNow();
  await b.engine.syncNow();
  assert.equal(await a.engine.discardForTeam('g-peek-d'), null);
  await b.engine.syncNow();
  assert.deepEqual(await b.engine.peekGame('g-peek-d'), { ok: false, reason: 'discarded' });
  const preview = await b.engine.peekGame('g-peek-d', { allowDiscarded: true });
  assert.ok(preview.ok, preview.ok ? '' : preview.reason);
  w.cloud.offline = true;
  assert.deepEqual(await b.engine.peekGame('g-peek-d', { allowDiscarded: true }), { ok: false, reason: 'offline' });
});

test('WP-6: peekGame is unavailable for an account without the team', async () => {
  const w = world();
  const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.engine.shareTeam(team('t-peek-v'));
  const s = scoreMore(newGame('g-peek-v'), 2);
  a.local.score(s); await a.engine.assign('g-peek-v', 't-peek-v'); await a.engine.syncNow();
  await v.engine.syncNow();
  assert.deepEqual(await v.engine.peekGame('g-peek-v'), { ok: false, reason: 'unavailable' });
});
test('WP-4 (D-87, #122): a teammate counts the team’s accepted Final game, never a same-name device game; teamFetchedAt is the last read', async () => {
  const { teamSeasonGames } = await import('../../src/sync/teamSeason.ts');
  const w = world(); const a = w.device(w.owner, 'a'), b = w.device(w.mate, 'b');
  await a.local.saveTeam(team('t-season'));
  assert.equal(await a.engine.shareTeam(team('t-season')), null);
  await a.engine.syncNow();
  await invite(w, a, 't-season', w.mate, 'viewer');
  assert.equal(await b.engine.teamFetchedAt('t-season'), null, 'not read yet on this device');
  const final = exec(scoreMore(newGame('g-season'), 6), { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
  assert.equal(final.view.status, 'complete');
  a.local.score(final); await a.engine.assign('g-season', 't-season');
  await a.engine.syncNow(); await b.engine.syncNow();
  // A same-name game on the teammate's device that belongs to no team.
  const named = createGame({ ...makeConfig(), id: 'g-dummy', teamName: 'Mavericks' });
  assert.ok(named.ok);
  b.local.score(exec(scoreMore(named.state, 4), { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' }));
  await b.engine.syncNow();
  const dateOf = (id: string) => (id === 'g-season' ? final : null)?.config.date ?? b.local.game(id)?.config.date ?? null;
  const year = final.config.date.slice(0, 4);
  for (const d of [a, b]) assert.deepEqual(teamSeasonGames(d.engine.snapshot().index, 't-season', year, dateOf).counted, ['g-season']);
  assert.equal(await b.engine.teamFetchedAt('t-season'), NOW, 'the time of the last team read (the offline label)');
});
test('D-105: a Final team game removed from this device is fetched into the sync cache for the season, stays out of the library and replays offline', async () => {
  const { teamSeasonGames } = await import('../../src/sync/teamSeason.ts');
  const w = world(); const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.engine.shareTeam(team('t-105')); await invite(w, a, 't-105', w.viewer, 'viewer');
  const final = exec(scoreMore(newGame('g-105'), 5), { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
  a.local.score(final); await a.engine.assign('g-105', 't-105'); await a.engine.syncNow();
  await v.engine.syncNow(); assert.ok(v.local.game('g-105'));
  // The viewer removes it from this device (the old "Discard from this device"), and the cache is cleared to prove the fetch.
  await v.engine.forget('g-105'); v.local.drop('g-105');
  await v.ctx.store.putGameCache(v.ctx.userId, { ...(await v.ctx.store.getGameCache(v.ctx.userId, 'g-105'))!, events: [], hashes: [] });
  await v.engine.syncNow();
  assert.equal(v.local.game('g-105'), undefined, 'the library copy stays removed (D-105 (3): removal only frees storage)');
  const year = final.config.date.slice(0, 4), dateOf = () => final.config.date;
  const season = teamSeasonGames(v.engine.snapshot().index, 't-105', year, dateOf);
  assert.deepEqual(season.counted, ['g-105'], 'the team record still counts it');
  assert.deepEqual(season.fetch, [{ gameId: 'g-105', version: final.events.length }]);
  w.cloud.offline = true;
  const copies = await v.engine.seasonStates(season.fetch);
  assert.deepEqual(copies.get('g-105')?.events.map(e => e.id), final.events.map(e => e.id), 'the accepted plays, read from the cache offline');
  assert.equal(copies.get('g-105')?.view.status, 'complete');
  // A copy the cache does not hold at that version is not returned (never a partial game).
  assert.equal((await v.engine.seasonStates([{ gameId: 'g-105', version: final.events.length + 1 }])).size, 0);
  w.cloud.offline = false;
});
test('#68 review: a Final copy with as many plays as the team accepted but another history is kept here, and the accepted log is cached for the season', async () => {
  const { seasonGameIds, teamSeasonGames } = await import('../../src/sync/teamSeason.ts');
  const w = world(); const a = w.device(w.owner, 'a'), v = w.device(w.viewer, 'v');
  await a.engine.shareTeam(team('t-same')); await invite(w, a, 't-same', w.viewer, 'viewer');
  const end = (s: GameState) => exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
  const final = end(scoreMore(newGame('g-same'), 5));
  a.local.score(final); await a.engine.assign('g-same', 't-same'); await a.engine.syncNow();
  await v.engine.syncNow(); assert.ok(v.local.game('g-same'));
  // This device's copy becomes another history of the same length (other plays under the same game ID), and the cache is cleared.
  const other = end(scoreMore(newGame('g-same'), 5));
  assert.equal(other.events.length, final.events.length);
  v.local.put(other, 't-same');
  await v.ctx.store.putGameCache(v.ctx.userId, { ...(await v.ctx.store.getGameCache(v.ctx.userId, 'g-same'))!, events: [], hashes: [] });
  await v.engine.syncNow();
  assert.deepEqual(v.local.game('g-same')?.events.map(e => e.id), other.events.map(e => e.id), 'this device keeps its own copy as it is');
  const season = teamSeasonGames(v.engine.snapshot().index, 't-same', final.config.date.slice(0, 4), () => final.config.date);
  assert.deepEqual(season.fetch, [{ gameId: 'g-same', version: final.events.length }], 'the copy is not the accepted log');
  assert.deepEqual(seasonGameIds(season, new Map()), [], 'this device\'s copy never stands in for the team\'s log');
  const copies = await v.engine.seasonStates(season.fetch);
  assert.deepEqual(copies.get('g-same')?.events.map(e => e.id), final.events.map(e => e.id), 'the accepted plays, cached during the sync');
  assert.deepEqual(seasonGameIds(season, copies), ['g-same']);
});
test('v1.3.3 audit B1: canCreateTeamsNow asks the Server when the answer has not loaded, and has no answer offline', async () => {
  const w = world();
  const plain = w.cloud.addUser(`b1-plain-${Date.now()}@example.com`, { teamAdmin: false });
  assert.equal(await w.device(w.owner, 'b1-admin').engine.canCreateTeamsNow(), true, 'a League Admin, before any sync');
  assert.equal(await w.device(plain, 'b1-plain').engine.canCreateTeamsNow(), false, 'a Standard User, before any sync');
  const offline = w.device(plain, 'b1-offline');
  w.cloud.offline = true;
  assert.equal(await offline.engine.canCreateTeamsNow(), null, 'offline with no answer yet');
  w.cloud.offline = false;
  assert.equal(await offline.engine.canCreateTeamsNow(), false, 'asked again once the cloud answers');
});
test('v1.3.3 review: a capability request that does not answer has no answer after a short wait, and its late answer is kept', async () => {
  const w = world();
  const plain = w.cloud.addUser(`b1-stalled-${Date.now()}@example.com`, { teamAdmin: false }), d = w.device(plain, 'b1-stalled');
  const gateway = d.ctx.gateway, real = gateway.accountStatus.bind(gateway);
  let answer = () => {};
  gateway.accountStatus = () => new Promise(resolve => { answer = () => resolve(real()); });
  const stalled = new Promise(resolve => setTimeout(() => resolve('still waiting'), 1000));
  assert.equal(await Promise.race([d.engine.canCreateTeamsNow(20), stalled]), null, 'Create team is not held by the request');
  answer();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(d.engine.snapshot().canCreateTeams, false, 'the answer that arrives later still counts');
});
test('v1.3.4 (#125, Requirement 36): the engine removes and repoints a started scheduled game, and says when the cloud is needed', async () => {
  const w = world();
  const a = w.device(w.owner, 'ms-a'), b = w.device(w.mate, 'ms-b'), v = w.device(w.viewer, 'ms-v');
  await a.engine.shareTeam(team('t-ms'));
  await invite(w, a, 't-ms', w.mate, 'co_captain');
  await invite(w, a, 't-ms', w.viewer, 'viewer');
  await b.engine.syncNow(); await v.engine.syncNow();
  const plan = { opponent: 'Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms', 'plan-ms', 0, plan)).ok);
  const oldConfig = { ...newGame('g-ms-old').config, id: 'g-ms-old', opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
  const started = await a.ctx.gateway.startScheduledGame('t-ms', 'plan-ms', 'dev-a', oldConfig);
  assert.ok(started.ok);
  const target = { ...newGame('g-ms-target').config, id: 'g-ms-target' };
  assert.ok((await a.ctx.gateway.createGame('t-ms', target)).ok);
  const oldBefore = w.cloud.games.get('g-ms-old');
  const targetBefore = w.cloud.games.get('g-ms-target');

  const repointed = await b.engine.manageStartedScheduledGame('t-ms', 'plan-ms', 2, 'repoint', 'g-ms-target', '12500000-0000-4000-8000-0000000000e1');
  assert.ok(repointed.ok, repointed.ok ? undefined : repointed.reason);
  assert.equal(repointed.ok && repointed.startedGameId, 'g-ms-target');
  assert.equal(repointed.ok && repointed.rowVersion, 3);
  assert.deepEqual(w.cloud.scheduled.get('t-ms')?.get('plan-ms')?.started_game_id, 'g-ms-target');
  assert.deepEqual(w.cloud.games.get('g-ms-old'), oldBefore, 'the old game row is untouched');
  assert.deepEqual(w.cloud.games.get('g-ms-target'), targetBefore, 'the target game row is untouched');
  const retry = await b.engine.manageStartedScheduledGame('t-ms', 'plan-ms', 2, 'repoint', 'g-ms-target', '12500000-0000-4000-8000-0000000000e1');
  assert.deepEqual(retry, repointed, 'the retry returns the first result');
  assert.equal(w.cloud.scheduled.get('t-ms')?.get('plan-ms')?.row_version, 3, 'the retry made no second write');

  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms', 'plan-ms-offline', 0, { ...plan })).ok);
  const offlineGame = { ...newGame('g-ms-offline').config, id: 'g-ms-offline', opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
  assert.ok((await a.ctx.gateway.startScheduledGame('t-ms', 'plan-ms-offline', 'dev-a', offlineGame)).ok);
  await b.engine.syncNow();
  w.cloud.offline = true;
  const offline = await b.engine.manageStartedScheduledGame('t-ms', 'plan-ms-offline', 2, 'remove', null, '12500000-0000-4000-8000-0000000000e2');
  assert.equal(offline.ok, false);
  assert.match(offline.ok ? '' : offline.reason, /cloud cannot be reached/i, 'offline says why the audited action is unavailable');
  assert.equal(w.cloud.scheduled.get('t-ms')?.get('plan-ms-offline')?.deleted_at, null, 'offline wrote nothing');
  w.cloud.offline = false;
  const online = await b.engine.manageStartedScheduledGame('t-ms', 'plan-ms-offline', 2, 'remove', null, '12500000-0000-4000-8000-0000000000e2');
  assert.ok(online.ok, online.ok ? undefined : online.reason);
  assert.ok(w.cloud.scheduled.get('t-ms')?.get('plan-ms-offline')?.deleted_at, 'the same mutation succeeds once online');

  const denied = await v.engine.manageStartedScheduledGame('t-ms', 'plan-ms', 3, 'remove', null);
  assert.equal(denied.ok, false);
  assert.match(denied.ok ? '' : denied.reason, /role/i, 'the Server refusal is put in plain words');
  assert.equal(w.cloud.scheduled.get('t-ms')?.get('plan-ms')?.started_game_id, 'g-ms-target', 'a refused role changed nothing');
});

test('v1.3.4 review: overlapping Started removals with one mutation ID share one Server call', async () => {
  const w = world();
  const a = w.device(w.owner, 'ms-overlap-a'), b = w.device(w.mate, 'ms-overlap-b');
  await a.engine.shareTeam(team('t-ms-overlap'));
  await invite(w, a, 't-ms-overlap', w.mate, 'co_captain');
  const plan = { opponent: 'Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms-overlap', 'plan-ms-overlap', 0, plan)).ok);
  const config = { ...newGame('g-ms-overlap').config, id: 'g-ms-overlap', opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
  assert.ok((await a.ctx.gateway.startScheduledGame('t-ms-overlap', 'plan-ms-overlap', 'dev-a', config)).ok);
  await b.engine.syncNow();

  const gateway = b.ctx.gateway, real = gateway.manageStartedScheduledGame.bind(gateway);
  let calls = 0;
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let entered = () => {};
  const firstCall = new Promise<void>(resolve => { entered = resolve; });
  gateway.manageStartedScheduledGame = async (teamId, planId, expectedRowVersion, operation, newGameId, mutation) => {
    calls++;
    if (calls === 1) entered();
    await gate;
    return real(teamId, planId, expectedRowVersion, operation, newGameId, mutation);
  };
  const mutationId = '12500000-0000-4000-8000-0000000000f1';
  const first = b.engine.manageStartedScheduledGame('t-ms-overlap', 'plan-ms-overlap', 2, 'remove', null, mutationId);
  await firstCall;
  const second = b.engine.manageStartedScheduledGame('t-ms-overlap', 'plan-ms-overlap', 2, 'remove', null, mutationId);
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(calls, 1, 'the overlapping submission shares the in-flight Server call');
  assert.deepEqual(two, one, 'both callers see the same confirmed result');
  assert.ok(one.ok, one.ok ? undefined : one.reason);
});

test('v1.3.4 (#125): the Started-card convenience action uses the synced scheduled-game row version', async () => {
  const w = world();
  const a = w.device(w.owner, 'ms-ui-a'), b = w.device(w.mate, 'ms-ui-b');
  await a.engine.shareTeam(team('t-ms-ui'));
  await invite(w, a, 't-ms-ui', w.mate, 'co_captain');
  const plan = { opponent: 'Menu Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms-ui', 'plan-ui', 0, plan)).ok);
  const config = { ...newGame('g-ms-ui').config, id: 'g-ms-ui', opponent: 'Menu Owls', date: '2026-06-01', side: 'away' as const };
  assert.ok((await a.ctx.gateway.startScheduledGame('t-ms-ui', 'plan-ui', 'dev-a', config)).ok);
  await b.engine.syncNow();
  assert.equal((await b.ctx.store.getRecords(b.ctx.userId, 't-ms-ui')).get('plan:plan-ui')?.rowVersion, 2, 'the started row version is confirmed by sync');

  const missing = await b.engine.manageStartedSchedule('t-ms-ui', 'plan-not-synced', 'remove');
  assert.deepEqual(missing, { ok: false, reason: 'Sync first: this scheduled game is not available yet.' });
  assert.equal(w.cloud.scheduled.get('t-ms-ui')?.get('plan-not-synced'), undefined, 'the missing local row never reaches the Server');

  const removed = await b.engine.manageStartedSchedule('t-ms-ui', 'plan-ui', 'remove', null, '12500000-0000-4000-8000-0000000000e3');
  assert.ok(removed.ok, removed.ok ? undefined : removed.reason);
  assert.equal(removed.ok && removed.rowVersion, 3);
  assert.ok(w.cloud.scheduled.get('t-ms-ui')?.get('plan-ui')?.deleted_at, 'the convenience action delegates the audited remove');
});

test('#125: the Started-card convenience path reuses one mutation ID after a lost response', async () => {
  const w = world();
  const a = w.device(w.owner, 'ms-retry-a'), b = w.device(w.mate, 'ms-retry-b');
  await a.engine.shareTeam(team('t-ms-retry'));
  await invite(w, a, 't-ms-retry', w.mate, 'co_captain');
  const plan = { opponent: 'Retry Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms-retry', 'plan-retry', 0, plan)).ok);
  const config = { ...newGame('g-ms-retry').config, id: 'g-ms-retry', opponent: 'Retry Owls', date: '2026-06-01', side: 'away' as const };
  assert.ok((await a.ctx.gateway.startScheduledGame('t-ms-retry', 'plan-retry', 'dev-a', config)).ok);
  await b.engine.syncNow();

  const mutationIds: (string | undefined)[] = [];
  const manage = b.ctx.gateway.manageStartedScheduledGame.bind(b.ctx.gateway);
  b.ctx.gateway.manageStartedScheduledGame = async (...args) => { mutationIds.push(args[5]); return manage(...args); };
  w.cloud.loseNextResponse = true;
  const first = await b.engine.manageStartedSchedule('t-ms-retry', 'plan-retry', 'remove');
  assert.equal(first.ok, false, 'the response is lost after the Server committed');
  assert.equal(w.cloud.scheduled.get('t-ms-retry')?.get('plan-retry')?.row_version, 3);
  assert.equal((await b.ctx.store.getRecords(b.ctx.userId, 't-ms-retry')).get('plan:plan-retry')?.rowVersion, 2, 'the lost response leaves the old local row version');

  const retry = await b.engine.manageStartedSchedule('t-ms-retry', 'plan-retry', 'remove');
  assert.ok(retry.ok, retry.ok ? undefined : retry.reason);
  assert.equal(retry.planId, 'plan-retry');
  assert.equal(retry.rowVersion, 3);
  assert.equal(retry.status, 'started');
  assert.equal(retry.startedGameId, 'g-ms-retry');
  assert.ok(retry.deletedAt, 'the repeated mutation returns the original result');
  assert.equal(w.cloud.scheduled.get('t-ms-retry')?.get('plan-retry')?.row_version, 3, 'the retry made no second write');
  assert.equal(mutationIds.length, 2);
  assert.match(mutationIds[0]!, /^[0-9a-f-]{36}$/u, 'the convenience path always sends a mutation ID');
  assert.equal(mutationIds[1], mutationIds[0], 'the retry reuses the same ID');
});

test('#125 review: a retained repoint ID cannot replay after sync advances to another game', async () => {
  const w = world();
  const a = w.device(w.owner, 'ms-life-a'), b = w.device(w.mate, 'ms-life-b');
  await a.engine.shareTeam(team('t-ms-life'));
  await invite(w, a, 't-ms-life', w.mate, 'co_captain');
  const plan = { opponent: 'Lifetime Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
  assert.ok((await a.ctx.gateway.saveScheduledGame('t-ms-life', 'plan-life', 0, plan)).ok);
  const oldConfig = { ...newGame('g-ms-life-old').config, id: 'g-ms-life-old', opponent: 'Lifetime Owls', date: '2026-06-01', side: 'away' as const };
  assert.ok((await a.ctx.gateway.startScheduledGame('t-ms-life', 'plan-life', 'dev-a', oldConfig)).ok);
  for (const target of ['a', 'b']) {
    const config = { ...newGame(`g-ms-life-${target}`).config, id: `g-ms-life-${target}` };
    assert.ok((await a.ctx.gateway.createGame('t-ms-life', config)).ok);
  }
  await b.engine.syncNow();
  const mutationIds: (string | undefined)[] = [];
  const manage = b.ctx.gateway.manageStartedScheduledGame.bind(b.ctx.gateway);
  b.ctx.gateway.manageStartedScheduledGame = async (...args) => { mutationIds.push(args[5]); return manage(...args); };
  const retained = '12500000-0000-4000-8000-0000000000f2';

  // The first repoint commits on the Server, but its response is lost. The App retains this ID for its immediate retry.
  w.cloud.loseNextResponse = true;
  const lost = await b.engine.manageStartedSchedule('t-ms-life', 'plan-life', 'repoint', 'g-ms-life-a', retained);
  assert.equal(lost.ok, false);
  assert.equal(w.cloud.scheduled.get('t-ms-life')?.get('plan-life')?.started_game_id, 'g-ms-life-a');
  await b.engine.syncNow();
  assert.equal((await b.ctx.store.getRecords(b.ctx.userId, 't-ms-life')).get('plan:plan-life')?.rowVersion, 3);

  // A later action advances the same row to B. The retained A ID belongs to the old row generation, not this new B-to-A action.
  const toB = await b.engine.manageStartedSchedule('t-ms-life', 'plan-life', 'repoint', 'g-ms-life-b', '12500000-0000-4000-8000-0000000000f3');
  assert.ok(toB.ok, toB.ok ? undefined : toB.reason);
  assert.equal(w.cloud.scheduled.get('t-ms-life')?.get('plan-life')?.row_version, 4);
  await b.engine.syncNow();
  assert.equal((await b.ctx.store.getRecords(b.ctx.userId, 't-ms-life')).get('plan:plan-life')?.rowVersion, 4);
  const toA = await b.engine.manageStartedSchedule('t-ms-life', 'plan-life', 'repoint', 'g-ms-life-a', retained);
  assert.ok(toA.ok, toA.ok ? undefined : toA.reason);
  assert.equal(toA.rowVersion, 5, 'the new B-to-A action writes a new row generation');
  assert.equal(w.cloud.scheduled.get('t-ms-life')?.get('plan-life')?.started_game_id, 'g-ms-life-a', 'the Server performs the requested B-to-A repoint');
  assert.equal(w.cloud.scheduled.get('t-ms-life')?.get('plan-life')?.row_version, 5);
  assert.notEqual(mutationIds[2], mutationIds[0], 'a new row generation never reuses the retained mutation ID');
});

// #149 (WP-10, D-111): Keep my game authority and automatic discard retry.
const KEEP_SCORER_MESSAGE = 'Only a Captain or Co-Captain can keep this version as a separate game. Your version stays on this device, and you can download it.';

/** A Scorer or Co-Captain loses a prepared-start race to the Captain's device, exactly as schedulingRace does for the Owner. */
async function keepConflictFor(role: 'scorer' | 'co_captain') {
  const w = world();
  const a = w.device(w.mate, `keep-${role}-a`), b = w.device(w.owner, `keep-${role}-b`);
  const teamId = `t-keep-${role}`, localId = `g-local-keep-${role}`, cloudId = `g-cloud-keep-${role}`;
  const plan = { id: `plan-keep-${role}`, opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: [], notAttending: [], status: 'scheduled' as const };
  const t = { ...team(teamId), scheduledGames: [plan] };
  await b.local.saveTeam(t);
  assert.equal(await b.engine.shareTeam(t), null);
  await invite(w, b, teamId, w.mate, role);
  await a.engine.syncNow();
  assert.equal(a.engine.role(teamId), role);

  const localBase = scoreMore(newGame(localId), 2);
  const local = { ...localBase, config: { ...localBase.config, opponent: 'Owls', date: '2026-06-01', side: 'away' as const } };
  a.local.score(local);
  await a.engine.assign(localId, teamId);
  w.cloud.offline = true;
  assert.deepEqual(await a.engine.startScheduledGame(teamId, plan.id, local.config), { kind: 'offline' });
  w.cloud.offline = false;

  const cloudBase = scoreMore(newGame(cloudId), 3);
  const cloud = { ...cloudBase, config: { ...cloudBase.config, opponent: 'Owls', date: '2026-06-01', side: 'away' as const } };
  b.local.score(cloud);
  assert.deepEqual(await b.engine.startScheduledGame(teamId, plan.id, cloud.config), { kind: 'cloud-saved' });
  await a.engine.syncNow();
  const conflict = a.engine.snapshot().conflicts.find(c => c.case === 'C6');
  assert.ok(conflict, 'the losing device keeps a Conflict');
  assert.equal(conflict.gameId, cloudId);
  assert.equal(conflictLocalGameId(conflict), localId);
  return { w, a, b, teamId, localId, cloudId, conflict, local };
}

test('#149: engine.keepMyGame refuses a Scorer with no upload, Conflict change or discard', async () => {
  const { w, a, localId, cloudId, conflict, local } = await keepConflictFor('scorer');
  const mine = await a.engine.conflictGameFile(conflict.id);
  const theirs = await a.engine.cloudGameFile(cloudId);
  assert.ok(mine && theirs);
  const gameIds = [...w.cloud.games.keys()].sort();
  const calls = w.cloud.calls;
  const refused = await a.engine.keepMyGame(conflict.id, mine, theirs, false);
  assert.equal(refused, KEEP_SCORER_MESSAGE);
  assert.equal(w.cloud.calls, calls, 'the refusal makes no cloud call');
  assert.deepEqual([...w.cloud.games.keys()].sort(), gameIds, 'no new game was uploaded');
  assert.deepEqual(await a.ctx.store.getConflict(a.ctx.userId, conflict.id), conflict, 'the Conflict is untouched');
  assert.equal(w.cloud.games.get(cloudId)!.discarded_at, null, 'the original is not discarded');
  assert.equal(a.local.game(localId)?.events.length, local.events.length, 'the local game is untouched');
});

test('#149: a Co-Captain may keep the game and discard the original through the app rule', async () => {
  const { w, a, cloudId, conflict, local } = await keepConflictFor('co_captain');
  const mine = await a.engine.conflictGameFile(conflict.id);
  const theirs = await a.engine.cloudGameFile(cloudId);
  assert.ok(mine && theirs);
  const before = w.cloud.games.get(cloudId)!;
  const kept = await a.engine.keepMyGame(conflict.id, mine, theirs, false, async state => { a.local.score(state); return true; });
  if (typeof kept === 'string') assert.fail(kept);
  assert.match(kept.state.config.id, /^kept-/);
  assert.deepEqual(cloudState(w, kept.state.config.id).events.map(e => e.id), local.events.map(e => e.id));
  assert.equal(w.cloud.games.get(cloudId)!.version, before.version, 'the original log is unchanged');
  assert.equal(w.cloud.games.get(cloudId)!.head_hash, before.head_hash);
  assert.ok(w.cloud.games.get(cloudId)!.discarded_at, 'the original is discarded for the team');
  assert.equal(await a.ctx.store.getConflict(a.ctx.userId, conflict.id), null);
  assert.equal(await a.ctx.store.getKeepGameRetry(a.ctx.userId), null, 'a successful discard needs no retry');
});

test('#149: a failed Keep my game discard writes an account retry that the next sync completes without user action', async () => {
  const { w, a } = await schedulingRace();
  const selected = a.engine.snapshot().conflicts.find(c => c.case === 'C6')!;
  const mine = await a.engine.conflictGameFile(selected.id);
  const theirs = await a.engine.cloudGameFile('g-other-race');
  assert.ok(mine && theirs);
  const discard = a.ctx.gateway.discardGame.bind(a.ctx.gateway);
  let fail = true;
  a.ctx.gateway.discardGame = async (...args) => {
    if (fail) { fail = false; throw new GatewayError('unreachable', 'The cloud cannot be reached.'); }
    return discard(...args);
  };
  const kept = await a.engine.keepMyGame(selected.id, mine, theirs, false, async state => { a.local.score(state); return true; });
  if (typeof kept === 'string') assert.fail(kept);
  assert.match(kept.message, /retry/i, 'the message says the app will retry');
  assert.equal(w.cloud.games.get('g-other-race')!.discarded_at, null);
  const retry = await a.ctx.store.getKeepGameRetry(a.ctx.userId);
  assert.ok(retry);
  assert.deepEqual(
    { conflictId: retry.conflictId, gameId: retry.gameId, teamId: retry.teamId },
    { conflictId: selected.id, gameId: 'g-other-race', teamId: 't-race' },
  );
  assert.equal(typeof retry.createdAt, 'string');

  a.ctx.gateway.discardGame = discard;
  await a.engine.syncNow();
  assert.ok(w.cloud.games.get('g-other-race')!.discarded_at, 'the next sync discards the original');
  assert.equal(await a.ctx.store.getKeepGameRetry(a.ctx.userId), null, 'success clears the retry record');
  assert.equal(a.engine.snapshot().index?.get('g-other-race')?.lifecycle, 'discarded', 'the in-memory row reflects the discard now');
});

test('#149: resolving one conflict does not clear another conflict\'s pending retry', async () => {
  const { w, a } = await schedulingRace();
  const pending = { conflictId: 'conflict-a', gameId: 'g-original-a', teamId: 't-race', createdAt: NOW };
  await a.ctx.store.setKeepGameRetry(a.ctx.userId, pending);
  const selected = a.engine.snapshot().conflicts.find(c => c.case === 'C6')!;
  const mine = await a.engine.conflictGameFile(selected.id);
  const theirs = await a.engine.cloudGameFile('g-other-race');
  assert.ok(mine && theirs);
  const kept = await a.engine.keepMyGame(selected.id, mine, theirs, false, async state => { a.local.score(state); return true; });
  if (typeof kept === 'string') assert.fail(kept);
  assert.ok(w.cloud.games.get('g-other-race')!.discarded_at, 'the resolved conflict discards its own original');
  assert.equal(await a.ctx.store.getKeepGameRetry(a.ctx.userId, 'g-other-race'), null);
  assert.deepEqual(await a.ctx.store.getKeepGameRetry(a.ctx.userId, 'g-original-a'), pending, 'the other conflict keeps its retry');
});

test('#149: a failed discard for one conflict does not overwrite another conflict\'s retry', async () => {
  const { a } = await schedulingRace();
  const pending = { conflictId: 'conflict-a', gameId: 'g-original-a', teamId: 't-race', createdAt: NOW };
  await a.ctx.store.setKeepGameRetry(a.ctx.userId, pending);
  const selected = a.engine.snapshot().conflicts.find(c => c.case === 'C6')!;
  const mine = await a.engine.conflictGameFile(selected.id);
  const theirs = await a.engine.cloudGameFile('g-other-race');
  assert.ok(mine && theirs);
  const discard = a.ctx.gateway.discardGame.bind(a.ctx.gateway);
  a.ctx.gateway.discardGame = async (gameId, expectedVersion) => {
    if (gameId === 'g-other-race') throw new GatewayError('unreachable', 'The cloud cannot be reached.');
    return discard(gameId, expectedVersion);
  };
  const kept = await a.engine.keepMyGame(selected.id, mine, theirs, false, async state => { a.local.score(state); return true; });
  if (typeof kept === 'string') assert.fail(kept);
  assert.match(kept.message, /retry/i);
  const retries = await a.ctx.store.listKeepGameRetries(a.ctx.userId);
  assert.deepEqual(retries.map(r => r.gameId).sort(), ['g-original-a', 'g-other-race']);
  assert.deepEqual(retries.find(r => r.gameId === 'g-original-a'), pending, 'the first record is unchanged');
  assert.equal(retries.find(r => r.gameId === 'g-other-race')?.conflictId, selected.id);
});

test('#149: each sync retries every pending Keep my game discard', async () => {
  const w = world();
  const a = w.device(w.owner, 'keep-retry-all');
  await a.engine.shareTeam(team('t-keep-retry-all'));
  for (const id of ['g-retry-a', 'g-retry-b']) {
    const state = scoreMore(newGame(id), 2);
    a.local.score(state);
    await a.engine.assign(id, 't-keep-retry-all');
  }
  await a.engine.syncNow();
  for (const id of ['g-retry-a', 'g-retry-b']) {
    await a.ctx.store.setKeepGameRetry(a.ctx.userId, { conflictId: `conflict-${id}`, gameId: id, teamId: 't-keep-retry-all', createdAt: NOW });
  }
  await a.engine.syncNow();
  assert.ok(w.cloud.games.get('g-retry-a')!.discarded_at, 'the first pending original is discarded');
  assert.ok(w.cloud.games.get('g-retry-b')!.discarded_at, 'the second pending original is discarded');
  assert.deepEqual(await a.ctx.store.listKeepGameRetries(a.ctx.userId), [], 'both completed retries are cleared');
});

test('#149: no account reads or retries another account\'s Keep my game retry record', async () => {
  const w = world();
  const a = w.device(w.owner, 'keep-isolation-a');
  await a.engine.shareTeam(team('t-keep-isolation'));
  const s = scoreMore(newGame('g-keep-isolation'), 2);
  a.local.score(s);
  await a.engine.assign('g-keep-isolation', 't-keep-isolation');
  await a.engine.syncNow();
  const other = { conflictId: 'other-conflict', gameId: 'g-keep-isolation', teamId: 't-keep-isolation', createdAt: NOW };
  await a.ctx.store.setKeepGameRetry(w.mate.id, other);
  const discard = a.ctx.gateway.discardGame.bind(a.ctx.gateway);
  let calls = 0;
  a.ctx.gateway.discardGame = async (...args) => { calls++; return discard(...args); };
  await a.engine.syncNow();
  assert.equal(calls, 0, 'this engine never retries another account\'s record');
  assert.deepEqual(await a.ctx.store.getKeepGameRetry(w.mate.id), other, 'the other account\'s record is untouched');
  assert.equal(await a.ctx.store.getKeepGameRetry(a.ctx.userId), null);
  assert.equal(w.cloud.games.get('g-keep-isolation')!.discarded_at, null);
});

test('#149: a Keep my game retry clears when the original is already discarded', async () => {
  const w = world();
  const a = w.device(w.owner, 'keep-discarded-a');
  await a.engine.shareTeam(team('t-keep-discarded'));
  const s = scoreMore(newGame('g-keep-discarded'), 2);
  a.local.score(s);
  await a.engine.assign('g-keep-discarded', 't-keep-discarded');
  await a.engine.syncNow();
  const version = w.cloud.games.get('g-keep-discarded')!.version;
  assert.ok((await a.ctx.gateway.discardGame('g-keep-discarded', version)).ok);
  await a.ctx.store.setKeepGameRetry(a.ctx.userId, { conflictId: 'c-discarded', gameId: 'g-keep-discarded', teamId: 't-keep-discarded', createdAt: NOW });
  await a.engine.syncNow();
  assert.equal(await a.ctx.store.getKeepGameRetry(a.ctx.userId), null);
});

test('#149: a Keep my game retry clears when the role/capability is lost or the Server refuses FORBIDDEN', async () => {
  const scorer = await keepConflictFor('scorer');
  await scorer.a.ctx.store.setKeepGameRetry(scorer.a.ctx.userId, {
    conflictId: scorer.conflict.id, gameId: scorer.cloudId, teamId: scorer.teamId, createdAt: NOW,
  });
  const scorerDiscard = scorer.a.ctx.gateway.discardGame.bind(scorer.a.ctx.gateway);
  let scorerCalls = 0;
  scorer.a.ctx.gateway.discardGame = async (...args) => { scorerCalls++; return scorerDiscard(...args); };
  await scorer.a.engine.syncNow();
  assert.equal(scorerCalls, 0, 'a Scorer has no capability, so there is nothing to retry');
  assert.equal(await scorer.a.ctx.store.getKeepGameRetry(scorer.a.ctx.userId), null, 'the lost capability clears the record');

  const co = await keepConflictFor('co_captain');
  await co.a.ctx.store.setKeepGameRetry(co.a.ctx.userId, {
    conflictId: co.conflict.id, gameId: co.cloudId, teamId: co.teamId, createdAt: NOW,
  });
  co.a.ctx.gateway.discardGame = async () => { throw new GatewayError('forbidden', 'FORBIDDEN', 403); };
  await co.a.engine.syncNow();
  assert.equal(await co.a.ctx.store.getKeepGameRetry(co.a.ctx.userId), null, 'a Server FORBIDDEN clears the record');
  assert.equal(co.w.cloud.games.get(co.cloudId)!.discarded_at, null, 'the refused discard changed nothing');
});
