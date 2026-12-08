import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createTeam, newRosterPlayer } from '../../src/domain/teams.ts';
import { rosterDraftStore, sameSavedTeam } from '../../src/storage/rosterDrafts.ts';

const storage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; }, key: i => [...data.keys()][i] ?? null, clear: () => data.clear(),
    getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); },
  };
};
const at = '2026-12-08T00:00:00.000Z';
const saved = { ...createTeam('Owls', 'owl-team', at), players: [{ ...newRosterPlayer('one'), name: 'Ann' }, { ...newRosterPlayer('two'), name: 'Bo' }] };

test('partial drafts keep original IDs, order and raw entries and are scoped by account and team', () => {
  const disk = storage(), a = rosterDraftStore(disk, 'account-a'), b = rosterDraftStore(disk, 'account-b');
  const players = Array.from({ length: 15 }, (_, i) => ({ ...newRosterPlayer(`p-${i}`), name: i === 0 ? ' ' : ` Player ${i} `, number: ` ${i}` })).reverse();
  const draft = { baseline: saved, team: { ...saved, name: '', players } };
  a.write(draft, null);
  assert.deepEqual(rosterDraftStore(disk, 'account-a').read(saved.teamId)?.draft, draft);
  assert.equal(a.read('other-team'), null);
  assert.deepEqual(b.list(), []);
  assert.deepEqual(rosterDraftStore(disk, null).list(), []);
  b.write({ baseline: saved, team: { ...saved, name: 'Different account' } }, null);
  assert.equal(a.list().length, 1);
  assert.equal(b.list()[0].draft.team.name, 'Different account');
});

test('an older editor cannot replace or discard a newer device draft', () => {
  const a = rosterDraftStore(storage(), null);
  const first = a.write({ baseline: saved, team: { ...saved, name: 'first' } }, null);
  const newer = a.write({ baseline: saved, team: { ...saved, name: 'newer' } }, first.token);
  assert.throws(() => a.discard(saved.teamId, first.token), /another tab/);
  assert.throws(() => a.write(first.draft, first.token), /another tab/);
  assert.equal(a.read(saved.teamId)?.draft.team.name, 'newer');
  a.discard(saved.teamId, newer.token);
  assert.equal(a.read(saved.teamId), null);
});

test('baseline checking notices concurrent committed edits even at the same timestamp', () => {
  assert.ok(sameSavedTeam(saved, structuredClone(saved)));
  assert.ok(!sameSavedTeam(saved, { ...saved, name: 'newer' }));
  assert.ok(!sameSavedTeam(saved, { ...saved, players: [...saved.players].reverse() }));
  assert.ok(!sameSavedTeam(saved, null));
  assert.ok(!sameSavedTeam(null, saved));
});
