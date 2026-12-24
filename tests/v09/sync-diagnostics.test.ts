// Sync details for troubleshooting (src/sync/diagnostics.ts): the plain-words reason per game and the copied report.
// Engine-level scenarios (downloaded copy, C4 Conflict, offline, read-only) are in sync-engine.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { explainGame, formatDiagnostics, shortId } from '../../src/sync/diagnostics.ts';
import type { GameFacts, SyncDiagnostics } from '../../src/sync/diagnostics.ts';
const cloud = (o: Partial<NonNullable<GameFacts['cloud']>> = {}): NonNullable<GameFacts['cloud']> =>
  ({ version: 40, final: false, epoch: 2, scorer: 'this-device', scorerAccount: 'this account', scorerDevice: 'dev-aaaa', discarded: false, ...o });
const game = (o: Partial<GameFacts> = {}): GameFacts => ({
  gameId: 'g-1', label: 'Mavericks vs Hawks · 2026-05-01', teamId: 't-1', open: false, link: 'uploads', localPlays: 40, localFinal: false, unsynced: 0,
  ack: { version: 40, epoch: 2 }, cloud: cloud(), role: 'scorer', conflicts: [], problem: null, hidden: false, uploading: false, ...o });
test('each reason a game is not uploading is named in plain words, in the engine\'s order', () => {
  assert.match(explainGame(game({ link: 'device-only', ack: null, cloud: null }), 'idle'), /Saved on this device only; it never uploads/);
  assert.match(explainGame(game({ cloud: cloud({ discarded: true }), conflicts: [{ case: 'C4', detail: 'x', createdAt: 'now' }] }), 'idle'), /^Discarded in the cloud/, 'discarded wins over a Conflict');
  assert.match(explainGame(game({ hidden: true }), 'idle'), /^Removed from this device/);
  assert.match(explainGame(game({ link: 'cloud-only', localPlays: null, ack: null, cloud: cloud({ scorer: 'nobody', scorerAccount: null, scorerDevice: null, version: 6 }) }), 'idle'), /Nobody is scoring it \(handed off\)\. The cloud has 6 plays/);
  assert.match(explainGame(game({ link: 'cloud-only', localPlays: null, ack: null, cloud: cloud({ scorer: 'other-device', scorerAccount: 'another account', scorerDevice: 'dev-bbbb' }) }), 'idle'), /another device \(another account, device dev-bbbb\)/);
  assert.match(explainGame(game({ unsynced: 3, conflicts: [{ case: 'C6', detail: 'DIVERGED', createdAt: 'now' }] }), 'offline'), /paused by a Conflict \(C6\)/, 'a Conflict is named even while offline');
  assert.match(explainGame(game({ link: 'downloaded', ack: null, localPlays: 30 }), 'idle'), /The cloud has 10 plays more; they download on the next sync/);
  assert.match(explainGame(game({ link: 'downloaded', ack: null, localPlays: 30, open: true }), 'idle'), /use Load it while the game is open/);
  assert.match(explainGame(game({ link: 'downloaded', ack: null, localPlays: 41 }), 'idle'), /This copy has 1 play the cloud does not have\. They will not upload from here/);
  assert.match(explainGame(game({ role: 'viewer', unsynced: 2 }), 'idle'), /Viewer on the team, so it cannot upload games/);
  assert.match(explainGame(game({ role: null }), 'idle'), /role on the team is not confirmed yet/);
  assert.match(explainGame(game({ ack: { version: 40, epoch: 2, review: 'C10' } }), 'idle'), /restored to an earlier point/);
  assert.match(explainGame(game({ unsynced: 2, problem: 'This game is Final.' }), 'idle'), /The cloud refused the last upload: This game is Final\./);
  assert.match(explainGame(game({ unsynced: 2, cloud: cloud({ scorer: 'other-device', scorerAccount: 'another account', scorerDevice: 'dev-bbbb' }) }), 'idle'), /The cloud says another device \(another account, device dev-bbbb\) is the scorer, so the 2 plays scored here will not be accepted/);
  assert.match(explainGame(game({ unsynced: 2, cloud: cloud({ scorer: 'nobody', scorerAccount: null, scorerDevice: null }) }), 'idle'), /nobody \(it was handed off\) is the scorer/);
  assert.match(explainGame(game({ cloud: cloud({ scorer: 'other-device', scorerAccount: 'another account', scorerDevice: 'dev-bbbb' }) }), 'idle'), /^Cloud Saved\. Another device .* is scoring now; this device follows/);
  assert.match(explainGame(game(), 'idle'), /^Cloud Saved: the cloud has all 40 plays/);
  assert.match(explainGame(game({ unsynced: 1, uploading: true }), 'idle'), /^Uploading 1 play now/);
  assert.match(explainGame(game({ unsynced: 5 }), 'offline'), /^5 plays waiting: the cloud cannot be reached/);
  assert.match(explainGame(game({ unsynced: 5 }), 'signed-out'), /signed out/);
  assert.match(explainGame(game({ ack: null, unsynced: 40, cloud: null }), 'idle'), /^Not uploaded yet/);
  assert.match(explainGame(game({ unsynced: 5 }), 'idle'), /^5 plays waiting to upload on the next sync round/);
});
test('the copied report holds game ids in full and device and account ids shortened, one block per game', () => {
  const d: SyncDiagnostics = { at: '2026-05-01T20:00:00.000Z', app: 'v1.0.0', online: false, device: shortId('0123456789abcdef'), account: shortId('fedcba98-7654-3210'),
    phase: 'offline', message: 'The cloud cannot be reached.', lastSyncAt: null, nextRetryAt: '2026-05-01T20:00:02.000Z',
    teams: [{ teamId: 't-123456789', name: 'Mavericks', role: 'owner', status: 'offline', problem: null }],
    games: [game({ open: true, unsynced: 3, localPlays: 43, conflicts: [{ case: 'C4', detail: 'TAKE_OVER with 43 local plays @43', createdAt: '2026-05-01T19:59:00.000Z' }] })], omitted: 2 };
  const text = formatDiagnostics(d);
  assert.match(text, /Device: 01234567 \| Account: fedcba98 \| Sync: offline/); assert.doesNotMatch(text, /0123456789abcdef/);
  assert.match(text, /Online: no/); assert.match(text, /- Mavericks \(t-123456\) \| Captain \| offline/);
  assert.match(text, /1\. Mavericks vs Hawks · 2026-05-01 \[open on this device\]/);
  assert.match(text, /Game id: g-1 \| Team: t-1 \| Link: scored by this account \(uploads\)/);
  assert.match(text, /This device: 43 plays \| 3 not in the cloud/);
  assert.match(text, /Cloud: 40 plays \| epoch 2 \| scorer: this device/);
  assert.match(text, /Conflict: C4 \| TAKE_OVER with 43 local plays @43/);
  assert.match(text, /Why: Uploads for this game are paused by a Conflict \(C4\)/);
  assert.match(text, /\(2 older games on this device not shown\)/);
  assert.equal(shortId(null), '-');
});
