// #116 (WP-5a review): the join message is judged from this account's local copies of the joined team, not from the sync phase.
// Before the fix a round that finished idle after one game's download failed reported "Its roster and games are on this device now."
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinMessage, joinOutcome } from '../../src/sync/invitations.ts';
import type { GameIndexEntry } from '../../src/sync/gameIndex.ts';

const entry = (gameId: string, over: Partial<GameIndexEntry> = {}): GameIndexEntry => ({
  gameId, teamId: 'team-a', lifecycle: 'final', copy: 'following', acceptedVersion: 12, localPlays: 12, unsent: 0,
  holder: 'nobody', planId: null, open: false, ...over,
});
const snap = (phase: 'idle' | 'offline' | 'syncing' | 'signed-out', entries: GameIndexEntry[]) =>
  ({ phase, index: new Map(entries.map(e => [e.gameId, e])) });

test('#116: an idle round with a game of the joined team not on this device is not reported as downloaded', () => {
  const outcome = joinOutcome(snap('idle', [entry('g1'), entry('g2', { copy: 'not-here', localPlays: null })]), 'team-a', true);
  assert.deepEqual(outcome, { kind: 'games-missing', missing: 1 });
  assert.equal(joinMessage('Owls', 'Scorer', outcome), 'You joined Owls as Scorer. Its roster is on this device. 1 game has not downloaded yet; it is tried again at the next sync.');
});
test('#116: every played game of the joined team on this device reads as downloaded', () => {
  const outcome = joinOutcome(snap('idle', [entry('g1'), entry('g2', { copy: 'scoring-here' })]), 'team-a', true);
  assert.deepEqual(outcome, { kind: 'downloaded' });
  assert.equal(joinMessage('Owls', 'Scorer', outcome), 'You joined Owls as Scorer. Its roster and games are on this device now.');
});
test('#116: games that are never downloaded (no plays, discarded) and other teams\' games do not count as missing', () => {
  const outcome = joinOutcome(snap('idle', [
    entry('empty', { copy: 'not-here', acceptedVersion: 0, localPlays: null }),
    entry('gone', { copy: 'not-here', lifecycle: 'discarded', localPlays: null }),
    entry('other', { copy: 'not-here', teamId: 'team-b', localPlays: null }),
  ]), 'team-a', true);
  assert.deepEqual(outcome, { kind: 'downloaded' });
});
test('#116: a team record that has not reached this device is reported as not downloaded, whatever the phase', () => {
  for (const phase of ['idle', 'offline'] as const) {
    const outcome = joinOutcome(snap(phase, []), 'team-a', false);
    assert.deepEqual(outcome, { kind: 'not-downloaded' });
    assert.equal(joinMessage('Owls', 'Viewer', outcome), 'You joined Owls as Viewer. Its roster and games have not downloaded yet. Try again when the connection is back.');
  }
});
test('#116: a round that did not finish (offline, no snapshot) cannot count games, and says some may be missing', () => {
  for (const s of [snap('offline', [entry('g1')]), null]) {
    const outcome = joinOutcome(s, 'team-a', true);
    assert.deepEqual(outcome, { kind: 'games-missing', missing: null });
    assert.equal(joinMessage('Owls', 'Scorer', outcome), 'You joined Owls as Scorer. Its roster is on this device. Some games have not downloaded yet; they are tried again at the next sync.');
  }
  assert.equal(joinMessage('Owls', 'Scorer', { kind: 'games-missing', missing: 3 }).includes('3 games have not downloaded yet'), true);
});
