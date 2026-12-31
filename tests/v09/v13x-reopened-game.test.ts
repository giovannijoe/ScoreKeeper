// v1.3.1 (#82, D-104): a reopened team game follows the cloud until it is Final again.
// Reopen sets the cloud row to active while the plays still end with the game's ending. Every list and the Game page badge read
// one shown lifecycle, so the game appears in one place only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameIndex, reopenedCopy, showsAsStarted, shownLifecycle, shownSummary } from '../../src/sync/gameIndex.ts';
import type { GameIndexInput, LocalCopy } from '../../src/sync/gameIndex.ts';
import { homeSections } from '../../src/domain/teamActions.ts';
import type { LibrarySummary } from '../../src/domain/library.ts';
import { CLOUD, row } from './gameParityFixtures.ts';
const ME = { userId: 'u-me', deviceId: 'd-me' };
const copy = (gameId: string, over: Partial<LocalCopy> = {}): LocalCopy => ({ gameId, plays: 30, final: true, open: false, unsent: 0, ...over });
const index = (over: Partial<GameIndexInput>) => gameIndex({ rows: [], local: [], conflicts: new Set(), plans: [], device: ME, ...over });
const summary = (gameId: string, over: Partial<LibrarySummary> = {}): LibrarySummary => ({
  gameId, teamName: 'Owls', opponent: 'Hawks', date: '2026-12-29', side: 'home', status: 'complete', us: 5, them: 3, result: 'W', detail: '7 inn', statLabel: 'strict', ...over,
});

test('D-104: a reopened game whose plays the cloud holds is live everywhere, on the scorer and on a follower', () => {
  const ix = index({
    rows: [
      row('g-held', CLOUD, { status: 'active', scorer_user_id: 'u-me', scorer_device_id: 'd-me' }),
      row('g-follow', CLOUD, { status: 'active', scorer_user_id: 'u-mate', scorer_device_id: 'd-mate' }),
    ],
    local: [copy('g-held', { team: { teamId: CLOUD, uploads: true } }), copy('g-follow')],
  });
  for (const id of ['g-held', 'g-follow']) {
    const entry = ix.get(id)!;
    assert.equal(shownLifecycle(entry, true), 'live', id);
    assert.equal(showsAsStarted({ lifecycle: shownLifecycle(entry, true) }), true, id);
    assert.equal(reopenedCopy(entry, true), true, id);
    const shown = shownSummary(summary(id), entry);
    assert.equal(shown.status, 'active', id);
    assert.equal(shown.result, 'live', id);
    // Home lists it under In progress only.
    const sections = homeSections({ games: [shown] });
    assert.deepEqual(sections.unfinished.map(g => ('summary' in g ? g.summary : g).gameId), [id]);
    assert.equal(sections.recent.length, 0, id);
  }
});

test('D-104: plays this device has not uploaded keep its own copy in charge', () => {
  // The scorer ended the game offline: the cloud row is still active, and the device's copy is Final and ahead.
  const ix = index({
    rows: [row('g-ahead', CLOUD, { status: 'active', scorer_user_id: 'u-me', scorer_device_id: 'd-me' })],
    local: [copy('g-ahead', { team: { teamId: CLOUD, uploads: true }, unsent: 2 })],
  });
  const entry = ix.get('g-ahead')!;
  assert.equal(shownLifecycle(entry, true), 'final');
  assert.equal(reopenedCopy(entry, true), false);
  assert.deepEqual(shownSummary(summary('g-ahead'), entry), summary('g-ahead'));
});

test('D-104: a Final row, a live game, a discarded game and a game with no row keep what they show today', () => {
  const ix = index({
    rows: [
      row('g-final', CLOUD, { scorer_user_id: 'u-mate', scorer_device_id: 'd-mate' }),
      row('g-live', CLOUD, { status: 'active', scorer_user_id: 'u-mate', scorer_device_id: 'd-mate' }),
      row('g-gone', CLOUD, { discarded_at: '2026-12-30T00:00:00Z' }),
    ],
    local: [copy('g-final'), copy('g-live', { final: false }), copy('g-gone'), copy('g-device', { deviceTeamId: 'dev-1' })],
  });
  assert.equal(shownLifecycle(ix.get('g-final'), true), 'final');
  assert.equal(shownLifecycle(ix.get('g-live'), false), 'live');
  assert.equal(shownLifecycle(ix.get('g-gone'), true), 'discarded');
  assert.equal(shownLifecycle(ix.get('g-device'), true), 'final');
  assert.equal(shownLifecycle(null, false), 'live');
  for (const id of ['g-final', 'g-gone', 'g-device']) {
    assert.deepEqual(shownSummary(summary(id), ix.get(id)), summary(id), id);
    assert.equal(reopenedCopy(ix.get(id), true), false, id);
  }
  const live = summary('g-live', { status: 'active', result: 'live' });
  assert.deepEqual(shownSummary(live, ix.get('g-live')), live);
  assert.deepEqual(shownSummary(summary('g-none'), null), summary('g-none'));
});
