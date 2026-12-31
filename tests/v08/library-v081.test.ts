// v0.8.1: Discard deletes a game from this device (its library copy and, when it is in the active slot, the slot too), and an
// all-games backup file moves the whole library. Same deterministic IndexedDB protocol double as tests/v08/library-storage.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson } from '../../src/domain/export.ts';
import { game, play } from '../v05/helpers.ts';
import { createGame } from '../../src/domain/engine.ts';
import type { GameState } from '../../src/domain/types.ts';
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
import { importBackup } from '../../src/domain/export.ts';
import { importDecision, libraryExportJson, parseLibraryImport } from '../../src/domain/library.ts';

const db = new Db('diamond-ledger-v4'); db.version = 2;
for (const n of ['snapshots', 'profiles', 'archive', 'settings', 'teams']) db.createObjectStore(n);
dbs.set('diamond-ledger-v4', db);
const p = await import('../../src/storage/persistence.ts');
const other = (id: string): GameState => { const r = createGame({ ...game().config, id, opponent: `Opp ${id}` }); if (!r.ok) throw Error(r.error.message); return r.state; };
const keys = () => [...db.stores.get('snapshots')!.keys()].sort();
const NOW = '2026-11-28T12:00:00.000Z';

test('Discard the game in progress: the active slot and its library copy are deleted together; other games stay', async () => {
  const a = play(other('a'), '1B'), b = play(other('b'), 'K');
  let rev = await p.saveGame(a, 0);
  rev = await p.saveGame(b, rev);                       // a is kept in the library when b replaces it
  assert.deepEqual(keys(), ['active', 'game:a', 'game:b']);
  await assert.rejects(p.discardGame('b', rev - 1), p.StaleStorageError, 'a game another tab saved since is never deleted');
  assert.deepEqual(keys(), ['active', 'game:a', 'game:b']);
  assert.equal(await p.discardGame('b', rev), rev + 1, 'the emptied slot keeps a higher revision');
  assert.deepEqual(keys(), ['active', 'game:a']);
  assert.deepEqual(await p.loadGame(), { state: null, revision: rev + 1 });
  assert.deepEqual((await p.listLibrary()).map(r => r.gameId), ['a']);
  // Another tab still holding the discarded game (revision rev) can never write it back, however far the new game gets.
  await assert.rejects(p.saveGame(b, rev), p.StaleStorageError);
  // A new game continues from the slot's revision.
  assert.equal(await p.saveGame(other('c'), rev + 1), rev + 2);
  assert.deepEqual(keys(), ['active', 'game:a', 'game:c'], 'the emptied slot is not a game: nothing goes to the library for it');
});

test('Discard a past game: only its library copy goes; the active slot is untouched', async () => {
  const before = db.stores.get('snapshots')!.get('active');
  assert.equal(await p.discardGame('a', 999), null);
  assert.deepEqual(keys(), ['active', 'game:c']);
  assert.deepEqual(db.stores.get('snapshots')!.get('active'), before);
});

test('all-games backup: one file holds every library copy, and it reads back to the same games', async () => {
  await p.saveGame(play(other('d'), 'HRI'), 4);         // c goes to the library, d is now active
  const records = await p.listLibrary(), file = libraryExportJson(records, NOW);
  const parsed = parseLibraryImport(file, importBackup, NOW);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.games.map(g => g.state.config.id).sort(), records.map(r => r.gameId).sort());
  assert.deepEqual(parsed.games.map(g => g.json).sort(), records.map(r => r.json).sort());
});

test('importing: new games are added, newer copies replace older ones, a copy that would drop plays is kept, the active game is never written', async () => {
  const e1 = play(other('e'), '1B'), e2 = play(e1, 'K');
  const f1 = play(other('f'), '1B');
  const cNew = play(other('c'), '1B');                   // the device has c with no plays: the file continues it → updated
  const dOld = other('d');                               // the device has d with a play: the file would drop it → kept
  await p.saveGame(e2, 5); await p.saveGame(play(other('g'), 'BB'), 6); // e (2 plays) now in the library; g active
  const gFile = other('g');
  const file = libraryExportJson([e1, f1, cNew, dOld, gFile].map(s => ({ gameId: s.config.id, savedAt: NOW, json: backupJson(s) })), NOW);
  const parsed = parseLibraryImport(file, importBackup, NOW); assert.ok(parsed.ok);
  const activeBefore = db.stores.get('snapshots')!.get('active');
  const result = await p.importLibrary(parsed.games);
  assert.deepEqual(result, { added: 1, updated: 1, unchanged: 0, kept: 2, skippedActive: 1 });
  const byId = new Map((await p.listLibrary()).map(r => [r.gameId, r]));
  assert.equal(JSON.parse(byId.get('e')!.json).events.length, e2.events.length, 'the device copy of e has more plays: kept');
  assert.equal(JSON.parse(byId.get('d')!.json).events.length, 1, 'd keeps its play');
  assert.equal(byId.get('c')!.json, backupJson(cNew), 'c is newer in the file: updated');
  assert.equal(byId.get('f')!.json, backupJson(f1), 'f is new: added');
  assert.deepEqual(db.stores.get('snapshots')!.get('active'), activeBefore, 'the active slot is never written by an import');
  const same = await p.importLibrary([{ state: f1, json: backupJson(f1), savedAt: NOW }]);
  assert.equal(same.unchanged, 1);
  const again = await p.importLibrary([{ state: gFile, json: backupJson(gFile), savedAt: NOW }]);
  assert.equal(again.skippedActive, 1);
});

test('D-67: a signed-in import into a team links new games and this account’s unlinked copies, never another team’s or account’s', async () => {
  const scope = { userId: 'u1', legacyKnown: new Set(['t-foreign']), canReadTeam: (t: string) => t === 'iht' };
  const binding = { userId: 'u1', teamId: 'iht' };
  const fresh = play(other('t-new'), '1B');        // not on this device yet
  const earlier = play(other('t-earlier'), 'K');   // imported earlier without a team (the reported case)
  const elsewhere = play(other('t-other'), 'BB');  // already linked to another team
  const foreign = play(other('t-foreign'), '1B');  // another account's copy on this device
  const row = (s: GameState, b?: typeof binding) => ({ state: s, json: backupJson(s), savedAt: NOW, ...(b ? { binding: b } : {}) });
  await p.importLibrary([row(earlier), row(foreign)]);
  await p.importLibrary([row(elsewhere, { userId: 'u1', teamId: 'xyz' })]);
  const file = [fresh, earlier, elsewhere, foreign].map(s => row(s, binding));
  const strict = await p.importLibrary([row(earlier, binding)], scope);
  assert.equal(strict.kept, 1, 'without linkReadable an unlinked copy never acquires a team (cloud downloads keep this rule)');
  assert.equal(strict.linked, undefined);
  assert.equal((await p.gameTeamAssignments('u1')).has('t-earlier'), false);
  const r = await p.importLibrary(file, scope, () => true, { linkReadable: true });
  assert.equal(r.linked, 2, 'the new game and the earlier unlinked copy join the team');
  const links = await p.gameTeamAssignments('u1');
  assert.equal(links.get('t-new'), 'iht');
  assert.equal(links.get('t-earlier'), 'iht');
  assert.equal(links.get('t-other'), 'xyz', 'a game in another team is never moved');
  assert.equal(links.has('t-foreign'), false, "another account's copy is never claimed");
  const byId = new Map((await p.listLibrary()).map(x => [x.gameId, x]));
  assert.equal(byId.get('t-earlier')!.json, backupJson(earlier), 'linking does not rewrite the play log');
  const again = await p.importLibrary(file, scope, () => true, { linkReadable: true });
  assert.equal(again.linked, 2, 'importing the same file again reports the same games in the team and changes nothing');
  assert.deepEqual(await p.gameTeamAssignments('u1'), links);
  const late = play(other('t-late'), 'K');
  const refused = await p.importLibrary([row(late, binding)], scope, () => false, { linkReadable: true }).then(() => 'resolved', () => 'rejected');
  assert.equal(refused, 'rejected', 'an import that loses its account mid-way writes nothing');
  assert.equal((await p.gameTeamAssignments('u1')).has('t-late'), false);
});
test('importDecision and parseLibraryImport guard the library', () => {
  const ev = (...ids: string[]) => ids.map(id => ({ id }));
  assert.equal(importDecision(null, ev('1')), 'add');
  assert.equal(importDecision(ev('1'), ev('1')), 'unchanged');
  assert.equal(importDecision(ev('1'), ev('1', '2')), 'update');
  assert.equal(importDecision(ev('1', '2'), ev('1')), 'kept');
  assert.equal(importDecision(ev('1'), ev('9')), 'kept');
  const bad = parseLibraryImport('{', importBackup, NOW); assert.equal(bad.ok, false);
  const broken = parseLibraryImport(JSON.stringify({ kind: 'diamond-ledger-games-1', games: [{ json: '{}' }] }), importBackup, NOW);
  assert.ok(!broken.ok && /not a game or games backup/.test(broken.error));
  const brokenTwo = parseLibraryImport(JSON.stringify({ kind: 'diamond-ledger-games-1', games: [{ json: backupJson(other('ok')) }, { json: '{}' }] }), importBackup, NOW);
  assert.ok(!brokenTwo.ok && /Game 2 in this backup does not replay/.test(brokenTwo.error));
  const twice = parseLibraryImport(libraryExportJson([{ gameId: 'x', savedAt: NOW, json: backupJson(other('x')) }, { gameId: 'y', savedAt: NOW, json: backupJson(other('x')) }], NOW), importBackup, NOW);
  assert.ok(!twice.ok && /same game twice/.test(twice.error));
  const single = parseLibraryImport(backupJson(other('z')), importBackup, NOW);
  assert.ok(single.ok && single.games.length === 1, 'a single game backup is accepted too');
});
test('D-100 (#69): Add this game to <team> links one unlinked game this account can read, the open game too, and nothing else', async () => {
  const scope = { userId: 'u1', legacyKnown: new Set(['add-foreign']), canReadTeam: (t: string) => t === 'iht' };
  const binding = { userId: 'u1', teamId: 'iht' };
  const library = play(other('add-library'), '1B'), open = play(other('add-open'), 'K');
  const foreign = play(other('add-foreign'), 'BB'), elsewhere = play(other('add-elsewhere'), '1B');
  await p.importLibrary([library, foreign].map(s => ({ state: s, json: backupJson(s), savedAt: NOW })));
  await p.importLibrary([{ state: elsewhere, json: backupJson(elsewhere), savedAt: NOW, binding: { userId: 'u1', teamId: 'xyz' } }]);
  await p.saveGame(open, (await p.loadGame()).revision);
  const before = new Map((await p.listLibrary()).map(r => [r.gameId, r.json]));
  const slotBefore = structuredClone(db.stores.get('snapshots')!.get('active'));
  assert.equal(await p.linkGameToTeam('add-library', binding, scope), true);
  assert.equal(await p.linkGameToTeam('add-open', binding, scope), true, 'the open game is linked without writing its slot');
  assert.equal(await p.linkGameToTeam('add-library', binding, scope), false, 'already in this team: nothing to do');
  const links = await p.gameTeamAssignments('u1');
  assert.equal(links.get('add-library'), 'iht'); assert.equal(links.get('add-open'), 'iht');
  await assert.rejects(p.linkGameToTeam('add-elsewhere', binding, scope), /already linked to another account or team/u);
  await assert.rejects(p.linkGameToTeam('add-foreign', binding, scope), /cannot add this game/u, "another account's copy is never claimed");
  await assert.rejects(p.linkGameToTeam('add-missing', binding, scope), /not on this device/u);
  const late = play(other('add-late'), 'K');
  await p.importLibrary([{ state: late, json: backupJson(late), savedAt: NOW }]);
  await assert.rejects(p.linkGameToTeam('add-late', binding, scope, () => false), /access changed/u);
  assert.equal(links.has('add-foreign') || (await p.gameTeamAssignments('u1')).has('add-late'), false);
  assert.equal((await p.gameTeamAssignments('u1')).get('add-elsewhere'), 'xyz', 'a game in another team is never moved');
  // The plays and the slot are untouched: the game uploads at the next sync.
  for (const [id, json] of before) assert.equal((await p.listLibrary()).find(r => r.gameId === id)?.json, json, id);
  assert.deepEqual(db.stores.get('snapshots')!.get('active'), slotBefore);
});
