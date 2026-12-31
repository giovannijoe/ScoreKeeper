// #99 and #100 (WP-3a): the game index selector (src/sync/gameIndex.ts). The WP-3a parity report was removed in WP-4 (#124).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameIndex, showsAsStarted } from '../../src/sync/gameIndex.ts';
import type { GameIndexInput, LocalCopy } from '../../src/sync/gameIndex.ts';
import { CLOUD, DEVICE, INDEX_COPY_IDS, INDEX_ROWS, row } from './gameIndexFixtures.ts';

const ME = { userId: 'u-me', deviceId: 'd-me' };
const copy = (gameId: string, over: Partial<LocalCopy> = {}): LocalCopy => ({ gameId, plays: 30, final: true, open: false, unsent: 0, ...over });
const index = (over: Partial<GameIndexInput>) => gameIndex({ rows: [], local: [], conflicts: new Set(), plans: [], device: ME, ...over });

test('#99: every copy state', () => {
  const ix = index({
    rows: [
      row('g-here', CLOUD, { status: 'active', scorer_user_id: 'u-me', scorer_device_id: 'd-me' }),
      row('g-follow', CLOUD, { status: 'active', scorer_user_id: 'u-mate', scorer_device_id: 'd-mate' }),
      row('g-final', CLOUD, { scorer_user_id: 'u-mate', scorer_device_id: 'd-mate' }),
      row('g-away', CLOUD),
      row('g-review', CLOUD, { status: 'active', scorer_user_id: 'u-me', scorer_device_id: 'd-other' }),
      row('g-tail', CLOUD, { status: 'active', scorer_user_id: 'u-me', scorer_device_id: 'd-other' }),
    ],
    local: [
      copy('g-here', { final: false, team: { teamId: CLOUD, uploads: true }, open: true }),
      copy('g-follow', { final: false, plays: 12 }),
      copy('g-final', { team: { teamId: CLOUD, uploads: false } }),
      copy('g-review', { final: false, team: { teamId: CLOUD, uploads: true } }),
      copy('g-tail', { final: false, team: { teamId: CLOUD, uploads: true }, unsent: 2 }),
      copy('g-device', { final: false, deviceTeamId: DEVICE }),
      copy('g-new', { final: false, plays: 3, team: { teamId: CLOUD, uploads: true }, unsent: 3 }),
    ],
    conflicts: new Set(['g-review']),
  });
  const of = (id: string) => ix.get(id)!;
  assert.equal(of('g-here').copy, 'scoring-here'); assert.equal(of('g-here').holder, 'this-device'); assert.equal(of('g-here').open, true);
  assert.equal(of('g-follow').copy, 'following'); assert.equal(of('g-follow').holder, 'other-device'); assert.equal(of('g-follow').localPlays, 12);
  assert.equal(of('g-final').copy, 'following', 'a downloaded Final'); assert.equal(of('g-final').lifecycle, 'final');
  assert.equal(of('g-away').copy, 'not-here'); assert.equal(of('g-away').localPlays, null); assert.equal(of('g-away').holder, 'nobody');
  assert.equal(of('g-review').copy, 'needs-review', 'an open Conflict');
  assert.equal(of('g-tail').copy, 'needs-review', 'plays the team lacks while another device holds scoring');
  assert.equal(of('g-device').copy, 'device-only'); assert.equal(of('g-device').teamId, DEVICE); assert.equal(of('g-device').acceptedVersion, null);
  assert.equal(of('g-new').copy, 'scoring-here', 'started here for the team, not uploaded yet'); assert.equal(of('g-new').teamId, CLOUD);
  assert.equal(of('g-new').unsent, 3);
});
test('#99: lifecycle comes from the team record; a device-only game from its own copy', () => {
  const ix = index({
    rows: [
      row('g-dis', CLOUD, { discarded_at: '2026-06-15T10:00:00Z' }),
      row('g-reopened', CLOUD, { status: 'active', result: null }),
      row('g-empty', CLOUD, { status: 'active', version: 0, result: null }),
    ],
    local: [copy('g-reopened', { final: true }), copy('g-dev-live', { final: false }), copy('g-dev-final')],
  });
  assert.equal(ix.get('g-dis')?.lifecycle, 'discarded');
  assert.equal(ix.get('g-reopened')?.lifecycle, 'live', 'the server reopened it; the device\'s older Final copy does not decide');
  assert.equal(ix.get('g-empty')?.lifecycle, 'live', 'a started game with no accepted plays (#93) is live');
  assert.equal(ix.get('g-empty')?.acceptedVersion, 0);
  assert.equal(ix.get('g-dev-live')?.lifecycle, 'live'); assert.equal(ix.get('g-dev-final')?.lifecycle, 'final');
});
test('#99: a namesake device team keeps its own team ID; names never bind a game', () => {
  const ix = index({ rows: [row('g-cloud', CLOUD)], local: [copy('g-cloud'), copy('g-namesake', { deviceTeamId: DEVICE }), copy('g-unbound')] });
  assert.equal(ix.get('g-cloud')?.teamId, CLOUD);
  assert.equal(ix.get('g-namesake')?.teamId, DEVICE);
  assert.equal(ix.get('g-unbound')?.teamId, null);
  assert.equal(ix.get('g-unbound')?.copy, 'device-only');
});
test('#99: plan links come from started plans and pending starts', () => {
  const ix = index({ rows: [row('g-a', CLOUD)], local: [copy('g-b', { team: { teamId: CLOUD, uploads: true } })],
    plans: [{ teamId: CLOUD, planId: 'plan-a', gameId: 'g-a' }, { teamId: CLOUD, planId: 'plan-b', gameId: 'g-b' }] });
  assert.equal(ix.get('g-a')?.planId, 'plan-a'); assert.equal(ix.get('g-b')?.planId, 'plan-b');
});
test('#99: the index is one entry per game ID, and the same input gives the same index', () => {
  const input: GameIndexInput = { rows: INDEX_ROWS, local: INDEX_COPY_IDS.map(id => copy(id)), conflicts: new Set(), plans: [], device: ME };
  const ids = new Set([...INDEX_ROWS.map(r => r.id), ...INDEX_COPY_IDS]);
  assert.equal(gameIndex(input).size, ids.size);
  assert.deepEqual([...gameIndex(input)], [...gameIndex(input)]);
});
test('#100: a started plan follows its game: live stays, Final and discarded leave, a restore brings it back, unknown stays', () => {
  assert.equal(showsAsStarted(null), true, 'no state known yet: unchanged');
  assert.equal(showsAsStarted({ lifecycle: 'live' }), true);
  assert.equal(showsAsStarted({ lifecycle: 'final' }), false);
  assert.equal(showsAsStarted({ lifecycle: 'discarded' }), false);
  const discarded = index({ rows: [row('g-p', CLOUD, { status: 'active', discarded_at: '2026-06-15T10:00:00Z' })] }).get('g-p');
  const restored = index({ rows: [row('g-p', CLOUD, { status: 'active', discarded_at: null })] }).get('g-p');
  assert.equal(showsAsStarted(discarded), false); assert.equal(showsAsStarted(restored), true);
});
