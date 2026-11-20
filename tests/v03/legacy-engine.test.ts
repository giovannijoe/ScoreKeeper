import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, currentCap, DEFAULT_POLICY, isOurHalf, latestActiveEvent, proposePlay, rates, replay, transition } from '../../src/frozen/v03/domain/legacy-engine.ts';
import { backupJson, csvCell, importBackup, inningsCsv, statsCsv } from '../../src/frozen/v03/domain/export.ts';
import type { Action, GameConfig, GameState, Outcome, PlayProposal } from '../../src/frozen/v03/domain/legacy-types.ts';

function config(overrides: Partial<GameConfig> = {}): GameConfig {
  return { id: 'game-1', teamName: 'Sluggers', opponent: 'Owls', date: '2026-11-15', side: 'away',
    roster: [{ id: 'm', name: 'Mike', number: '12' }, { id: 'g', name: 'Giovanni', number: '24' }, { id: 'c', name: 'Chris', number: '7' }, { id: 'a', name: 'Alex', number: '18' }],
    rules: { innings: 7, runCap: 5, openLastInning: false, outsPerHalf: 3 }, policy: DEFAULT_POLICY, ...overrides };
}
function setup(c = config()) {
  const result = createGame(c); assert.equal(result.ok, true); if (!result.ok) throw new Error((result as { error: { message: string } }).error.message); return result.state;
}
let sequence = 0;
const eventId = () => `e-${++sequence}`;
function execute(state: GameState, action: Action, id = eventId()): GameState {
  const result = transition(state, { ...action, eventId: id, expectedVersion: state.version, at: '2026-11-15T15:00:00.000Z' });
  assert.equal(result.ok, true, !result.ok ? result.error.message : '');
  if (!result.ok) throw new Error((result as { error: { message: string } }).error.message); return result.state;
}
function proposalAction(p: PlayProposal): Action {
  return { type: 'play', outcome: p.outcome, batterId: p.batterId, movements: p.movements, scoringOrder: p.scoringOrder };
}
function play(state: GameState, outcome: Outcome, rbi = false): GameState {
  const id = eventId(); const p = proposePlay(state, outcome, id);
  return execute(state, { type: 'play', outcome, batterId: p.batterId, movements: p.movements.map(m => ({ ...m, rbi: m.to === 'home' && rbi })), scoringOrder: p.scoringOrder }, id);
}
function reject(state: GameState, action: Action, match?: RegExp) {
  const candidateId = action.type === 'play' && action.movements[0]?.runnerId.endsWith(':b') ? action.movements[0].runnerId.slice(0, -2) : eventId();
  const result = transition(state, { ...action, eventId: candidateId, expectedVersion: state.version, at: '2026-11-15T15:00:00.000Z' });
  assert.equal(result.ok, false); if (result.ok) return;
  assert.equal(result.state, state); if (match) assert.match(result.error.message, match);
}
function finishOurHalf(s: GameState): GameState { for (let i = 0; i < 3; i++) s = play(s, 'groundout'); return execute(s, { type: 'endHalf', reason: 'three-outs' }); }
function finishQuick(s: GameState, runs = 0): GameState { s = execute(s, { type: 'quickScore', runs }); return execute(s, { type: 'endHalf', reason: 'quick-score-completed' }); }

test('frozen rules, required opponent and immutable log', () => {
  const c = config(); const s = setup(c); c.rules.runCap = 9; c.roster[0].name = 'Changed';
  assert.equal(s.config.rules.runCap, 5); assert.equal(s.config.roster[0].name, 'Mike');
  assert.ok(Object.isFrozen(s.config.rules)); assert.ok(Object.isFrozen(s.events));
  assert.equal(createGame(config({ opponent: '' })).ok, false);
  assert.equal(createGame(config({ date: '2026-02-30' })).ok, false);
  assert.equal(createGame(config({ rules: { innings: 7, runCap: 5, outsPerHalf: 3, openLastInning: false }, policy: { ...DEFAULT_POLICY, rbi: 'automatic' } as never })).ok, false);
});

test('proposals/cancellation change neither score, version nor stats; every occupied play confirms', () => {
  let s = setup(); const before = backupJson(s); const p = proposePlay(s, '1B', 'pending');
  assert.equal(p.requiresConfirmation, false); assert.equal(backupJson(s), before); assert.equal(s.view.stats.m.AB, 0);
  s = play(s, '1B'); const occupied = proposePlay(s, '1B', 'pending-2');
  assert.equal(occupied.requiresConfirmation, true); assert.equal(occupied.participants.length, 2); assert.equal(s.version, 1);
  assert.equal(proposePlay(setup(), 'HR', 'homer').requiresConfirmation, true);
});

test('base identity follows the confirmed edits, not the advancement proposal', () => {
  let s = play(setup(), '1B'); const mikeRunner = s.view.bases[1]!.id; const id = eventId(); const p = proposePlay(s, '1B', id);
  s = execute(s, { type: 'play', outcome: '1B', batterId: p.batterId, movements: p.movements.map(m => ({ ...m, to: m.runnerId === mikeRunner ? 3 : 1 })), scoringOrder: [] }, id);
  assert.equal(s.view.bases[3]!.id, mikeRunner); assert.equal(s.view.bases[3]!.playerId, 'm'); assert.equal(s.view.bases[1]!.playerId, 'g'); assert.equal(s.view.battingIndex, 2);
});

test('missing, duplicate, unknown and backward participants or bases are rejected atomically', () => {
  let s = play(setup(), '1B'); const id = eventId(), p = proposePlay(s, '1B', id); const action = proposalAction(p);
  assert.equal(action.type, 'play'); if (action.type !== 'play') return;
  reject(s, { ...action, movements: [p.movements[0]] }, /EVERY/);
  reject(s, { ...action, movements: [p.movements[0], p.movements[0]] }, /duplicate|same base/);
  reject(s, { ...action, movements: p.movements.map((m, i) => i ? { ...m, runnerId: 'ghost' } : m) }, /Unknown/);
  reject(s, { ...action, movements: p.movements.map(m => ({ ...m, to: 1 })) }, /same base/);
  reject(s, { ...action, movements: p.movements.map(m => ({ ...m, to: 'unknown' as never })) }, /Unknown/);
  s = play(s, '2B'); const secondId = eventId(), second = proposePlay(s, '1B', secondId);
  const backwards = second.movements.map(m => second.participants.find(p => p.runner.id === m.runnerId)!.from > 1 ? { ...m, to: 1 as const } : m);
  reject(s, { ...proposalAction(second), type: 'play', outcome: second.outcome, batterId: second.batterId, movements: backwards, scoringOrder: [] }, /backwards|same base/);
});

test('hard cap credits crossing identities and R/RBI only up to five, then requires End confirmation', () => {
  let s = setup(); for (let i = 0; i < 4; i++) s = play(s, 'HR', true);
  s = play(s, '1B'); s = play(s, '1B'); s = play(s, '1B');
  const oldR = Object.values(s.view.stats).reduce((n, p) => n + p.R, 0); const id = eventId(), p = proposePlay(s, 'HR', id);
  const order = [...p.scoringOrder]; s = execute(s, { ...proposalAction(p), type: 'play', outcome: 'HR', batterId: p.batterId, movements: p.movements.map(m => ({ ...m, rbi: true })), scoringOrder: order }, id);
  assert.equal(s.view.score.us, 5); assert.equal(s.view.half, 'top'); assert.equal(s.view.inning, 1); assert.equal(s.view.stopReason, 'run-cap');
  assert.deepEqual(s.view.creditedRuns[id], [order[0]]); assert.equal(Object.values(s.view.stats).reduce((n, p) => n + p.R, 0), oldR + 1);
  assert.equal(Object.values(s.view.stats).reduce((n, p) => n + p.RBI, 0), 5); assert.deepEqual(s.view.bases, {});
  reject(s, { type: 'runnerOut', runnerId: 'anything' }, /stopped/);
  s = execute(s, { type: 'endHalf', reason: 'run-cap' }); assert.equal(s.view.half, 'bottom'); assert.equal(s.view.outs, null);
});

test('BB has no AB, forces loaded bases, and explicit RBI starts false', () => {
  let s = setup(); s = play(s, 'BB'); s = play(s, 'BB'); s = play(s, 'BB');
  const id = eventId(), p = proposePlay(s, 'BB', id); assert.ok(p.movements.every(m => !m.rbi));
  const mikeRunner = s.view.bases[3]!.id; s = execute(s, proposalAction(p), id);
  assert.equal(s.view.score.us, 1); assert.equal(s.view.stats.m.R, 1); assert.equal(s.view.stats.a.RBI, 0);
  assert.equal(s.view.stats.a.AB, 0); assert.equal(s.view.stats.a.BB, 1); assert.deepEqual(s.view.creditedRuns[id], [mikeRunner]);
  assert.equal(s.view.bases[1]!.playerId, 'a'); assert.equal(s.view.bases[2]!.playerId, 'c'); assert.equal(s.view.bases[3]!.playerId, 'g');
});

test('HR, hit bases, BB, FC, ROE and ordinary outs produce reconciled AVG OBP SLG OPS', () => {
  const stats = { PA: 0, AB: 0, H: 0, BB: 0, TB: 0, R: 0, RBI: 0 }; let creditedScore = 0;
  // Aggregate Mike's independent, physically valid plate appearances. FC has a preceding runner to retire.
  for (const outcome of ['1B', '2B', '3B', 'HR', 'BB', 'FC', 'ROE', 'flyout'] as const) {
    let s = setup(outcome === 'FC' ? config({ roster: [config().roster[1], config().roster[0], config().roster[2], config().roster[3]] }) : config());
    if (outcome === 'FC') s = play(s, '1B');
    s = play(s, outcome);
    for (const key of Object.keys(stats) as (keyof typeof stats)[]) stats[key] += s.view.stats.m[key];
    creditedScore += s.view.score.us;
  }
  assert.equal(stats.PA, 8); assert.equal(stats.AB, 7); assert.equal(stats.H, 4); assert.equal(stats.BB, 1); assert.equal(stats.TB, 10);
  const r = rates(stats); assert.equal(r.AVG, 4 / 7); assert.equal(r.OBP, 5 / 8); assert.equal(r.SLG, 10 / 7); assert.equal(r.OPS, 5 / 8 + 10 / 7);
  assert.equal(stats.RBI, 0); assert.equal(stats.R, creditedScore);
});

test('force or batter-before-first third out suppresses all runs; missing timing safely blocks', () => {
  let s = play(setup(), '3B'); s = play(s, 'groundout'); s = play(s, 'groundout');
  const id = eventId(), p = proposePlay(s, 'groundout', id); const runner = p.participants.find(p => p.from === 3)!;
  const movements = p.movements.map(m => m.runnerId === runner.runner.id ? { ...m, to: 'home' as const, rbi: true } : m);
  reject(s, { type: 'play', outcome: 'groundout', batterId: p.batterId, movements, scoringOrder: [runner.runner.id] }, /Adjudicate/);
  const before = s;
  s = execute(s, { type: 'play', outcome: 'groundout', batterId: p.batterId, movements, scoringOrder: [runner.runner.id], thirdOut: { runnerId: `${id}:b`, countedRunIds: [] } }, id);
  assert.equal(s.view.score.us, 0); assert.equal(s.view.stats.m.R, 0); assert.equal(s.view.stats.a.RBI, 0); assert.equal(s.view.outs, 3); assert.equal(s.view.half, 'top');
  reject(before, { type: 'play', outcome: 'groundout', batterId: p.batterId, movements, scoringOrder: [runner.runner.id], thirdOut: { runnerId: `${id}:b`, countedRunIds: [runner.runner.id] } }, /No runs/);
  // Five distinct batters avoid cycling an already-active runner back to the plate.
  let f = play(setup(config({ roster: [...config().roster, { id: 't', name: 'Taylor', number: '31' }] })), '1B'); f = play(f, '1B'); f = play(f, 'groundout'); f = play(f, 'groundout');
  const fid = eventId(), fp = proposePlay(f, 'FC', fid); const existing = fp.participants.filter(p => p.from > 0);
  const forced = existing[0].runner.id, crossing = existing[1].runner.id;
  f = execute(f, { type: 'play', outcome: 'FC', batterId: fp.batterId, movements: fp.movements.map(m => m.runnerId === forced ? { runnerId: forced, to: 'out', outKind: 'force', rbi: false } : m.runnerId === crossing ? { runnerId: crossing, to: 'home', rbi: true } : m), scoringOrder: [crossing], thirdOut: { runnerId: forced, countedRunIds: [] } }, fid);
  assert.equal(f.view.score.us, 0); assert.equal(f.view.outs, 3);
});

test('tag timing third out credits only explicitly adjudicated crossings and enforces crossing identity', () => {
  let s = play(setup(config({ roster: [...config().roster, { id: 't', name: 'Taylor', number: '31' }] })), '1B'); s = play(s, '1B'); s = play(s, 'groundout'); s = play(s, 'groundout');
  const id = eventId(), p = proposePlay(s, '1B', id); const existing = p.participants.filter(p => p.from > 0);
  const tagId = existing[0].runner.id, homeId = existing[1].runner.id;
  const movements = p.movements.map(m => m.runnerId === tagId ? { runnerId: tagId, to: 'out' as const, outKind: 'tag' as const, rbi: false } : m.runnerId === homeId ? { runnerId: homeId, to: 'home' as const, rbi: true } : m);
  const action: Action = { type: 'play', outcome: '1B', batterId: p.batterId, movements, scoringOrder: [homeId], thirdOut: { runnerId: tagId, countedRunIds: [homeId] } };
  s = execute(s, action, id); assert.equal(s.view.score.us, 1); assert.equal(s.view.stats.m.R + s.view.stats.g.R, 1); assert.equal(s.view.outs, 3);
  assert.deepEqual(s.view.creditedRuns[id], [homeId]);
});

test('runner tag out between plays keeps batting index and base identities of remaining runners', () => {
  let s = play(setup(), '1B'); s = play(s, '1B'); const index = s.view.battingIndex; const id = s.view.bases[1]!.id;
  s = execute(s, { type: 'runnerOut', runnerId: id }); assert.equal(s.view.battingIndex, index); assert.equal(s.view.outs, 1); assert.equal(s.view.bases[1], undefined); assert.equal(s.view.bases[2]!.playerId, 'm');
});

test('QuickScore records final runs with UNTRACKED outs and never auto-advances', () => {
  let s = setup(config({ side: 'home' })); assert.equal(s.view.outs, null);
  reject(s, { type: 'quickScore', runs: -1 }); reject(s, { type: 'quickScore', runs: 6 }, /cap/);
  reject(s, { type: 'endHalf', reason: 'early', note: 'time' }, /QuickScore/);
  s = execute(s, { type: 'quickScore', runs: 2 }); assert.equal(s.view.outs, null); assert.equal(s.view.half, 'top'); assert.equal(s.view.score.opponent, 2);
  reject(s, { type: 'quickScore', runs: 2 }, /stopped/); reject(s, { type: 'endHalf', reason: 'three-outs' }, /quick-score/);
  s = execute(s, { type: 'endHalf', reason: 'quick-score-completed' }); assert.equal(s.view.half, 'bottom'); assert.equal(s.view.outs, 0);
});

test('Live opponent rejects negatives, a fourth out and scoring after cap/outs; early end requires reason', () => {
  let s = execute(setup(config({ side: 'home' })), { type: 'opponentMode', mode: 'live' });
  assert.equal(s.view.outs, 0); reject(s, { type: 'opponentRun', amount: -1 }); reject(s, { type: 'opponentRun', amount: 0 });
  reject(s, { type: 'endHalf', reason: 'three-outs' }, /early/); reject(s, { type: 'endHalf', reason: 'early', note: ' ' });
  const early = execute(s, { type: 'endHalf', reason: 'early', note: 'Umpire ended half on time' }); assert.equal(early.view.half, 'bottom');
  s = execute(s, { type: 'opponentOut' }); s = execute(s, { type: 'opponentOut' }); s = execute(s, { type: 'opponentOut' });
  assert.equal(s.view.half, 'top'); assert.equal(s.view.outs, 3); reject(s, { type: 'opponentOut' }, /stopped/); reject(s, { type: 'opponentRun', amount: 1 }, /stopped/);
  let cap = execute(setup(config({ side: 'home' })), { type: 'opponentMode', mode: 'live' }); cap = execute(cap, { type: 'opponentRun', amount: 5 }); assert.equal(cap.view.stopReason, 'run-cap'); reject(cap, { type: 'opponentRun', amount: 1 }, /stopped/);
});

test('full seven innings away and home, ties complete with no automatic extra inning', () => {
  for (const side of ['away', 'home'] as const) {
    let s = setup(config({ side }));
    for (let half = 0; half < 14; half++) s = isOurHalf(s.config, s.view) ? finishOurHalf(s) : finishQuick(s);
    assert.equal(s.view.status, 'complete'); assert.equal(s.view.inning, 7); assert.match(s.view.completionReason!, /tie/);
    assert.ok(s.view.innings.every(i => i.usEnded && i.opponentEnded));
    reject(s, { type: 'endHalf', reason: 'three-outs' }, /already ended/);
  }
});

test('home ahead after top seventh needs no final bottom', () => {
  let s = setup(config({ side: 'home' }));
  for (let i = 0; i < 6; i++) { s = finishQuick(s); if (i === 0) s = play(s, 'HR'); s = finishOurHalf(s); }
  s = finishQuick(s); assert.equal(s.view.status, 'complete'); assert.match(s.view.completionReason!, /not needed/); assert.equal(s.view.innings[6].us, null);
});

test('home and opponent-home walkoffs stop new scoring until explicit end', () => {
  let s = setup(config({ side: 'home', rules: { innings: 1, runCap: 5, openLastInning: false, outsPerHalf: 3 } }));
  s = finishQuick(s); s = play(s, 'HR'); assert.equal(s.view.stopReason, 'walkoff'); assert.equal(s.view.status, 'active');
  s = execute(s, { type: 'endHalf', reason: 'walkoff' }); assert.equal(s.view.status, 'complete');
  let opp = finishOurHalf(setup(config({ rules: { innings: 1, runCap: 5, openLastInning: false, outsPerHalf: 3 } })));
  opp = execute(opp, { type: 'opponentMode', mode: 'live' }); opp = execute(opp, { type: 'opponentRun', amount: 1 });
  assert.equal(opp.view.stopReason, 'walkoff'); assert.equal(opp.view.status, 'active'); opp = execute(opp, { type: 'endHalf', reason: 'walkoff' }); assert.equal(opp.view.status, 'complete');
});

test('open last bypasses cap, never outs; QuickScore and Live honor open snapshot', () => {
  const rules = { innings: 1, runCap: 5, openLastInning: true, outsPerHalf: 3 } as const;
  let s = setup(config({ rules })); assert.equal(currentCap(s.config, s.view), null);
  for (let i = 0; i < 6; i++) s = play(s, 'HR'); assert.equal(s.view.score.us, 6); assert.equal(s.view.stopReason, undefined);
  s = finishOurHalf(s); s = execute(s, { type: 'quickScore', runs: 6 }); assert.equal(s.view.score.opponent, 6); assert.equal(s.view.outs, null);
  let live = execute(setup(config({ side: 'home', rules })), { type: 'opponentMode', mode: 'live' });
  live = execute(live, { type: 'opponentRun', amount: 6 }); assert.equal(live.view.stopReason, undefined);
  for (let i = 0; i < 3; i++) live = execute(live, { type: 'opponentOut' }); assert.equal(live.view.stopReason, 'three-outs');
});

test('undo restores bases/batter/stats but IDs and versions never rewind; stale and duplicate rejected', () => {
  const first = play(setup(), '1B'); const second = play(first, '2B'); const latest = latestActiveEvent(second)!;
  const undo = execute(second, { type: 'undo', targetId: latest.id }); assert.deepEqual(undo.view, first.view);
  assert.equal(undo.version, 3); assert.equal(undo.events.length, 3); assert.equal(undo.events[1].id, latest.id);
  const p = proposePlay(undo, '1B', latest.id);
  let result = transition(undo, { ...proposalAction(p), eventId: latest.id, expectedVersion: undo.version, at: '2026-11-15T15:00:00Z' });
  assert.equal(result.ok, false); if (!result.ok) assert.equal(result.error.code, 'DUPLICATE');
  result = transition(undo, { ...proposalAction(p), eventId: 'new', expectedVersion: first.version, at: '2026-11-15T15:00:00Z' });
  assert.equal(result.ok, false); if (!result.ok) assert.equal(result.error.code, 'STALE');
  reject(undo, { type: 'undo', targetId: latest.id }, /latest/);
  const again = execute(undo, { type: 'undo', targetId: first.events[0].id }); assert.equal(again.view.battingIndex, 0); assert.equal(again.version, 4);
});

test('end-half undo restores previous half; quick-score undo restores UNTRACKED zero-run half', () => {
  let s = setup(config({ side: 'home' })); s = execute(s, { type: 'quickScore', runs: 2 }); const recorded = s;
  s = execute(s, { type: 'endHalf', reason: 'quick-score-completed' });
  s = execute(s, { type: 'undo', targetId: latestActiveEvent(s)!.id }); assert.deepEqual(s.view, recorded.view);
  s = execute(s, { type: 'undo', targetId: latestActiveEvent(s)!.id }); assert.equal(s.view.outs, null); assert.equal(s.view.score.opponent, 0); assert.equal(s.view.stopReason, undefined);
});

test('invalid replay rolls back; even undone malformed originals cannot hide', () => {
  const s = play(setup(), '1B'); const malformed = [{ id: 'bad', at: '2026-11-15', action: { type: 'quickScore', runs: -1 } }, { id: 'undo-bad', at: '2026-11-15', action: { type: 'undo', targetId: 'bad' } }];
  assert.equal(replay(s.config, malformed as never).ok, false);
  const corrupt = { ...s, events: malformed as never }; const result = transition(corrupt, { type: 'opponentOut', eventId: 'next', expectedVersion: 2, at: '2026-11-15' });
  assert.equal(result.ok, false); if (!result.ok) { assert.equal(result.state, corrupt); assert.equal(result.error.code, 'REPLAY_INVALID'); }
  const restored = importBackup('{"schemaVersion":1,"config":{},"events":[]}'); assert.equal(restored.ok, false);
});

test('deterministic replay and CSV / JSON reconcile with credited scores, safe quotes and formulas', () => {
  let s = setup(config({ roster: [{ id: 'm', name: '=HYPERLINK("evil")', number: '+12' }, { id: 'g', name: 'Giovanni, "G"', number: '24' }] }));
  s = play(s, '1B'); s = play(s, 'HR', true); s = play(s, 'ROE');
  const restored = importBackup(backupJson(s)); assert.equal(restored.ok, true); if (restored.ok) assert.deepEqual(restored.state, s);
  const csv = statsCsv(s); assert.ok(csv.includes('"\'=HYPERLINK(""evil"")"')); assert.ok(csv.includes('"\'+12"')); assert.ok(csv.includes('"Giovanni, ""G"""'));
  assert.ok(csv.includes('"TEAM TOTAL"')); assert.equal(Object.values(s.view.stats).reduce((n, p) => n + p.R, 0), s.view.score.us);
  assert.ok(inningsCsv(s).includes(`"TOTAL","${s.view.score.us}","${s.view.score.opponent}"`));
  assert.equal(csvCell('\t=1+1'), '"\'\t=1+1"'); assert.equal(csvCell('a\nb'), '"a\nb"');
});

test('a batter already on base is blocked in proposal, transition, replay and backup import', () => {
  let s = setup(); s = play(s, 'BB'); s = play(s, 'BB'); s = play(s, 'BB'); s = play(s, 'flyout');
  assert.equal(s.view.battingIndex, 0); assert.equal(s.view.bases[3]!.playerId, 'm');
  assert.throws(() => proposePlay(s, 'BB', 'invalid-pa'), /already an active runner/);
  const action: Action = { type: 'play', outcome: 'BB', batterId: 'm', movements: [
    { runnerId: 'invalid-pa:b', to: 1, rbi: false },
    ...Object.entries(s.view.bases).map(([base, runner]) => ({ runnerId: runner.id, to: Number(base) === 3 ? 'home' as const : (Number(base) + 1) as 2 | 3, rbi: false })),
  ], scoringOrder: [s.view.bases[3]!.id] };
  const result = transition(s, { ...action, eventId: 'invalid-pa', expectedVersion: s.version, at: '2026-11-15T15:00:00Z' });
  assert.equal(result.ok, false); if (!result.ok) { assert.equal(result.state, s); assert.match(result.error.message, /already an active runner/); }
  const badHistory = [...s.events, { id: 'invalid-pa', at: '2026-11-15T15:00:00Z', action }];
  assert.equal(replay(s.config, badHistory).ok, false);
  assert.equal(importBackup(JSON.stringify({ schemaVersion: 1, config: s.config, events: badHistory })).ok, false);
  assert.equal(s.view.score.us, 0); assert.equal(s.view.stats.m.PA, 1); assert.equal(s.view.stats.m.R, 0);
});

test('duplicate player occupancy is rejected by base validation instead of producing another identity', () => {
  let s = play(setup(), '1B'); s = play(s, '1B');
  const duplicateView = { ...s, view: { ...s.view, bases: { 1: s.view.bases[1], 2: { id: 'different-runner', playerId: s.view.bases[1]!.playerId } } } };
  assert.throws(() => proposePlay(duplicateView, '1B', 'new-pa'), /multiple bases/);
});

test('prototype-like IDs remain ordinary player identities without prototype mutation', () => {
  let s = setup(config({ roster: [{ id: '__proto__', name: 'Mike', number: '12' }] })); s = play(s, 'HR', true);
  assert.equal(s.view.stats['__proto__'].H, 1); assert.equal(s.view.stats['__proto__'].R, 1); assert.ok(Object.isFrozen(s.view.stats['__proto__']));
});
