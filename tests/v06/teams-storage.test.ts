// v0.6 Task 1: saved teams in the existing IndexedDB, and the v1 -> v2 upgrade over real v0.5 data.
// Deterministic IndexedDB protocol double (same approach as tests/v05/storage-v4.test.ts; not durability evidence, the Playwright suite uses real IndexedDB).
import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson } from '../../src/domain/export.ts';
import { GLOBAL_DEFAULTS } from '../../src/domain/profiles.ts';
// v0.8.1: these tests keep the built-in profiles they were written for (frozen v0.8.0 copy).
import { V080_SEED_PROFILES as SEED_PROFILES } from '../fixtures/seed-profiles-v0.8.0.ts';
import { game, play } from '../v05/helpers.ts';
import type { Team } from '../../src/domain/teams.ts';
class Req { result: unknown; error: Error | null = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null; onblocked: (() => void) | null = null; }
class Db {
  stores = new Map<string, Map<string, unknown>>(); version = 0; queue: Tx[] = []; running = false; onversionchange: (() => void) | null = null; name: string;
  constructor(name: string) { this.name = name; }
  get objectStoreNames() { return { contains: (n: string) => this.stores.has(n) }; }
  createObjectStore(n: string) { this.stores.set(n, new Map()); }
  close() {}
  transaction(_names: string | string[], mode: string) { const tx = new Tx(this, mode); this.queue.push(tx); queueMicrotask(() => this.next()); return tx; }
  next() { if (this.running || !this.queue.length) return; this.running = true; this.queue.shift()!.start(); }
  finish() { this.running = false; queueMicrotask(() => this.next()); }
}
class Tx {
  aborted = false; staged = new Map<string, Map<string, unknown>>(); ops: (() => void)[] = []; error: Error | null = null;
  oncomplete: (() => void) | null = null; onabort: (() => void) | null = null; onerror: (() => void) | null = null;
  db: Db; mode: string; constructor(db: Db, mode: string) { this.db = db; this.mode = mode; }
  start() { this.staged = new Map([...this.db.stores].map(([k, v]) => [k, new Map(v)])); this.step(); }
  objectStore(name: string) {
    const op = <T>(fn: (store: Map<string, unknown>, r: Req) => T) => { const r = new Req(); this.ops.push(() => { fn(this.staged.get(name)!, r); }); return r; };
    return {
      get: (key: string) => op((s, r) => { r.result = structuredClone(s.get(key)); r.onsuccess?.(); }),
      getAll: () => op((s, r) => { r.result = structuredClone([...s.values()]); r.onsuccess?.(); }),
      put: (value: unknown, key: string) => op((s, r) => { s.set(key, structuredClone(value)); r.onsuccess?.(); }),
      add: (value: unknown, key: string) => op((s, r) => { if (s.has(key)) { this.error = new Error('ConstraintError'); this.abort(); return; } s.set(key, structuredClone(value)); r.onsuccess?.(); }),
      delete: (key: string) => op((s, r) => { s.delete(key); r.onsuccess?.(); }),
    };
  }
  step() { if (this.aborted) return; const op = this.ops.shift(); if (op) { op(); queueMicrotask(() => this.step()); } else { if (this.mode === 'readwrite') this.db.stores = this.staged; this.oncomplete?.(); this.db.finish(); } }
  abort() { if (this.aborted) return; this.aborted = true; queueMicrotask(() => { this.onabort?.(); this.db.finish(); }); }
}
const dbs = new Map<string, Db>();
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: (name: string, version: number) => {
  const r = new Req();
  queueMicrotask(() => {
    let db = dbs.get(name); if (!db) { db = new Db(name); dbs.set(name, db); }
    if (db.version < version) { r.result = db; r.onupgradeneeded?.(); db.version = version; } else if (db.version > version) { r.error = new Error('VersionError'); r.onerror?.(); return; }
    r.result = db; r.onsuccess?.();
  });
  return r;
} } });
const at = (d: string) => `${d}T10:00:00.000Z`;
// A genuine v0.5.1 database: version 1, the four original stores, real records in each.
const s0 = play(game(), '1B'), seed = SEED_PROFILES[1];
const v05 = new Db('diamond-ledger-v4'); v05.version = 1;
for (const n of ['snapshots', 'profiles', 'archive', 'settings']) v05.createObjectStore(n);
const activeRecord = { revision: 5, json: backupJson(s0) }, profileRecord = { ...seed, version: 2, savedAt: at('2026-10-01') };
const archiveRecord = { checksum: 'c-1', schema: 3, capturedAt: at('2026-10-02'), json: '{"schemaVersion":3}', source: 'v0.4 database' };
v05.stores.get('snapshots')!.set('active', activeRecord); v05.stores.get('profiles')!.set(`${seed.profileId}@2`, profileRecord);
v05.stores.get('archive')!.set('c-1', archiveRecord); v05.stores.get('settings')!.set('globals', { ...GLOBAL_DEFAULTS, extraErrorRbi: !GLOBAL_DEFAULTS.extraErrorRbi });
dbs.set('diamond-ledger-v4', v05);
const p = await import('../../src/storage/persistence.ts');
const team = (id: string, name: string, updatedAt = at('2026-11-01')): Team => ({ teamId: id, name, createdAt: at('2026-11-01'), updatedAt, players: [{ id: `${id}-1`, name: 'Ann', number: '7', category: 'F', active: true }, { id: `${id}-2`, name: 'Bo', number: '12', active: false }] });

test('upgrade from a v0.5.1 database: version 2, teams store added, every existing record readable and unchanged', async () => {
  assert.deepEqual(await p.listTeams(), [], 'first open upgrades and finds no teams');
  assert.equal(v05.version, 2); assert.ok(v05.stores.has('teams'));
  const loaded = await p.loadGame(); assert.equal(loaded.revision, 5); assert.deepEqual(loaded.state!.view, s0.view);
  assert.deepEqual(await p.listProfiles(), [profileRecord]);
  assert.equal((await p.loadGlobals(GLOBAL_DEFAULTS)).extraErrorRbi, !GLOBAL_DEFAULTS.extraErrorRbi);
  assert.deepEqual(await p.listArchive(), [archiveRecord]);
  assert.deepEqual(v05.stores.get('snapshots')!.get('active'), activeRecord, 'raw active record untouched');
  assert.equal(await p.saveGame(play(s0, 'K'), 5), 6, 'scoring saves still work after the upgrade');
});
test('teams: save, list sorted by name, edit in place, delete; other stores never change', async () => {
  const before = structuredClone([...v05.stores.get('profiles')!.entries()]);
  await p.saveTeam(team('b', 'Owls')); await p.saveTeam(team('a', 'Hawks'));
  assert.deepEqual((await p.listTeams()).map(t => t.name), ['Hawks', 'Owls']);
  await p.saveTeam({ ...team('a', 'Hawks 2'), updatedAt: at('2026-11-05') });
  const listed = await p.listTeams(); assert.deepEqual(listed.map(t => t.name), ['Hawks 2', 'Owls']); assert.equal(listed.length, 2, 'same teamId overwrites');
  assert.deepEqual(listed[0].players, team('a', '').players, 'player ids, numbers, M/F and active flag persist');
  await p.deleteTeam('b'); assert.deepEqual((await p.listTeams()).map(t => t.teamId), ['a']);
  await p.deleteTeam('missing'); assert.equal((await p.listTeams()).length, 1, 'deleting an unknown team is harmless');
  assert.deepEqual([...v05.stores.get('profiles')!.entries()], before);
});
test('unreadable team records are skipped, not fatal', async () => {
  v05.stores.get('teams')!.set('junk', { teamId: 'junk', name: '', players: 'nope' });
  assert.deepEqual((await p.listTeams()).map(t => t.teamId), ['a']);
  v05.stores.get('teams')!.delete('junk');
});
test('saved default lineup and presets persist through the store and survive a re-read', async () => {
  const t = team('lu', 'Lineups'); t.players.push({ id: 'lu-3', name: 'Cy', number: '3', active: true });
  const withLineups: Team = { ...t, defaultLineup: { lineup: ['lu-3', 'lu-1'], bench: [] }, presets: [{ id: 'pr-1', name: 'Night', lineup: ['lu-1'], bench: ['lu-3'] }] };
  await p.saveTeam(withLineups);
  assert.deepEqual((await p.listTeams()).find(x => x.teamId === 'lu'), withLineups);
  await p.saveTeam({ ...withLineups, presets: undefined });
  assert.equal((await p.listTeams()).find(x => x.teamId === 'lu')!.presets, undefined);
  await p.deleteTeam('lu');
});
test('importTeams adds new, updates only newer, leaves existing teams alone, and is idempotent', async () => {
  const plan = await p.importTeams([team('a', 'OLDER', at('2026-11-02')), team('c', 'Cubs'), team('d', 'Doves')]);
  assert.deepEqual([plan.added, plan.updated, plan.unchanged], [2, 0, 1]);
  assert.deepEqual((await p.listTeams()).map(t => t.name), ['Cubs', 'Doves', 'Hawks 2']);
  const newer = await p.importTeams([team('c', 'Cubs v2', at('2026-12-01'))]); assert.equal(newer.updated, 1);
  assert.equal((await p.listTeams()).find(t => t.teamId === 'c')!.name, 'Cubs v2');
  assert.deepEqual((await p.importTeams([team('c', 'Cubs v2', at('2026-12-01'))])).write, []);
});
test('v0.6 profile flag: roeConfigured is stored with a saved profile version; a v0.5-shaped profile (no flag) reads back unchanged', async () => {
  const seed = SEED_PROFILES[2];
  const v05Shaped = { ...seed, version: 2, name: 'Old saved', profileId: 'local-old', savedAt: at('2026-10-05') };
  v05.stores.get('profiles')!.set('local-old@2', v05Shaped);
  const saved = await p.saveProfileVersion({ ...seed, profileId: 'local-new', version: 1, name: 'Explicit', roeConfigured: true, gameplay: { ...seed.gameplay, roeEnabled: false } });
  const all = await p.listProfiles();
  assert.equal(all.find(x => x.profileId === 'local-new')!.roeConfigured, true); assert.equal(saved.roeConfigured, true);
  assert.equal(all.find(x => x.profileId === 'local-new')!.gameplay.roeEnabled, false, 'an explicit OFF is stored as OFF + configured');
  assert.deepEqual(all.find(x => x.profileId === 'local-old'), v05Shaped); assert.equal('roeConfigured' in all.find(x => x.profileId === 'local-old')!, false);
  const v2 = await p.saveProfileVersion({ ...saved, name: 'Explicit' });
  assert.equal(v2.version, 2); assert.equal(v2.roeConfigured, true, 'a new version keeps the flag');
});
test('quick setup selections: stored in settings next to the global defaults, read back strictly, never touching other records', async () => {
  const globalsBefore = structuredClone(v05.stores.get('settings')!.get('globals'));
  assert.equal(await p.loadQuickPrefs(), null, 'nothing remembered yet');
  const prefs = { teamId: 'a', lineupChoice: 'default', profileKey: 'local-new@2', side: 'home' as const, innings: 6, runCap: 4, openLastInning: false, coed: true };
  await p.saveQuickPrefs(prefs);
  assert.deepEqual(await p.loadQuickPrefs(), prefs);
  await p.saveQuickPrefs({ ...prefs, side: 'away' });
  assert.equal((await p.loadQuickPrefs())!.side, 'away', 'last write wins');
  assert.deepEqual(v05.stores.get('settings')!.get('globals'), globalsBefore);
  assert.equal((await p.loadGlobals(GLOBAL_DEFAULTS)).extraErrorRbi, !GLOBAL_DEFAULTS.extraErrorRbi, 'global defaults unaffected');
  v05.stores.get('settings')!.set('quickSetup', { teamId: 'a', side: 'sideways' });
  assert.equal(await p.loadQuickPrefs(), null, 'a damaged record is ignored, not trusted');
});
test('roster draft commit performs an atomic read and compare before writing', async () => {
  const original = team('draft-cas', 'Draft CAS');
  const allow = () => true;
  const create = { kind: 'create', userId: null, allow } as const;
  const edit = { kind: 'edit', userId: null, allow, expected: original } as const;
  assert.equal(await p.writeScopedTeam(original, create), true);
  const first = { ...original, name: 'First save' }, second = { ...original, name: 'Stale save' };
  assert.deepEqual(await Promise.all([p.writeScopedTeam(first, edit), p.writeScopedTeam(second, edit)]), [true, false]);
  assert.equal(await p.writeScopedTeam(second, create), false);
  assert.equal((await p.listTeams()).find(x => x.teamId === original.teamId)?.name, 'First save');
  await p.deleteTeam(original.teamId);
  assert.equal(await p.writeScopedTeam(second, edit), false);
});
