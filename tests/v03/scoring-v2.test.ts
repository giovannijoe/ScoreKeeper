import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, createGame, DEFAULT_POLICY, latestActiveEvent, proposePlay, rates, replay, transition } from '../../src/frozen/v03/domain/engine.ts';
import { createGame as legacyCreate, DEFAULT_POLICY as LEGACY_POLICY, proposePlay as legacyPropose, transition as legacyTransition } from '../../src/frozen/v03/domain/legacy-engine.ts';
import { backupJson, importBackup, statsCsv } from '../../src/frozen/v03/domain/export.ts';
import { confirmationAction, confirmationError, editDestination, reconcileOrders } from '../../src/frozen/v03/domain/controller.ts';
import { destinationOptions, outKindOptions, PRIMARY_OUTCOMES, canReorderOut, hitCreditOptions, timingRunOptions } from '../../src/frozen/v03/domain/rules.ts';
import type { PlayAction } from '../../src/frozen/v03/domain/rules.ts';
import type { Action, GameConfig, GameState, Movement, Outcome } from '../../src/frozen/v03/domain/types.ts';

let sequence = 0;
const id = () => `v2-${++sequence}`;
const at = '2026-11-16T02:00:00Z';
function config(overrides: Partial<GameConfig> = {}): GameConfig {
  return { id: 'v2-game', teamName: 'Us', opponent: 'Them', date: '2026-11-16', side: 'away', roster: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, number: `${i}` })), rules: { innings: 7, runCap: 99, openLastInning: false, outsPerHalf: 3 }, policy: DEFAULT_POLICY, ...overrides };
}
function setup(c = config()): GameState { const result = createGame(c); if (!result.ok) throw Error((result as { error: { message: string } }).error.message); return result.state; }
function execute(s: GameState, action: Action, eventId = id()): GameState {
  const result = transition(s, { ...action, eventId, expectedVersion: s.version, at });
  assert.equal(result.ok, true, !result.ok ? result.error.message : ''); if (!result.ok) throw Error((result as { error: { message: string } }).error.message); return result.state;
}
function reject(s: GameState, action: Action, eventId: string, pattern?: RegExp) {
  const result = transition(s, { ...action, eventId, expectedVersion: s.version, at });
  assert.equal(result.ok, false); if (result.ok) throw Error('Expected rejection'); assert.equal(result.state, s); if (pattern) assert.match(result.error.message, pattern);
}
function play(s: GameState, outcome: Outcome): GameState { const eventId = id(); return execute(s, confirmationAction(proposePlay(s, outcome, eventId)), eventId); }
function bases(mask: number, outs = 0): GameState {
  let s = setup();
  for (const base of [3, 2, 1] as const) if (mask & (1 << (base - 1))) {
    const eventId = id(), p = proposePlay(s, `${base}B` as Outcome, eventId);
    const a = confirmationAction(p);
    a.movements = a.movements.map(m => { const actor = p.participants.find(p => p.runner.id === m.runnerId)!; return actor.from ? { runnerId: m.runnerId, to: actor.from, rbi: false } : m; });
    a.scoringOrder = []; s = execute(s, a, eventId);
  }
  for (let n = 0; n < outs; n++) s = play(s, 'K');
  return s;
}
function move(a: PlayAction, runnerId: string, changes: Partial<Movement>): PlayAction { return { ...a, movements: a.movements.map(m => m.runnerId === runnerId ? { ...m, ...changes } : m) }; }

test('exhaustive 8 occupancies × 3 out counts × 13 outcomes: eligibility and all available proposed confirmations', () => {
  let checked = 0, enabled = 0;
  for (let mask = 0; mask < 8; mask++) for (let outs = 0; outs < 3; outs++) {
    const s = bases(mask, outs);
    for (const outcome of [...PRIMARY_OUTCOMES, 'IFF' as const]) {
      const option = availableActions(s).find(a => a.value === outcome)!;
      const expected = outcome === 'SF' ? mask !== 0 && outs < 2 : outcome === 'GIDP' ? !!(mask & 1) && outs < 2 : outcome === 'FC' ? mask !== 0 : outcome === 'IFF' ? (mask & 3) === 3 && outs < 2 : true;
      assert.equal(option.enabled, expected, `${mask}/${outs}/${outcome}`); checked++;
      const eventId = id();
      if (!expected) { assert.ok(option.reason); assert.throws(() => proposePlay(s, outcome, eventId)); reject(s, { type: 'play', outcome, batterId: s.config.roster[s.view.battingIndex].id, movements: [], scoringOrder: [], outOrder: [] }, eventId); continue; }
      const p = proposePlay(s, outcome, eventId), action = confirmationAction(p);
      if (action.fcAttempt) { assert.equal(confirmationError(s, p, action), null); action.fcAttempt.explanation = 'Scorer confirms defense attempted to retire selected runner rather than batter.'; }
      assert.equal(confirmationError(s, p, action), null, `${mask}/${outs}/${outcome}`);
      const next = execute(s, action, eventId); assert.equal(next.version, s.version + 1); enabled++;
    }
  }
  assert.equal(checked, 312); assert.equal(enabled, 263);
});

test('user triple with runner first: FORCE invalid, initial home TAG disallows triple credit; downgrade supports legal play', () => {
  const s = bases(1), eventId = id(), p = proposePlay(s, '3B', eventId), runner = s.view.bases[1]!.id;
  let a = confirmationAction(p);
  a = move(a, runner, { to: 'out', outKind: 'force', outAt: 'home', rbi: false }); a.scoringOrder = []; a.outOrder = [runner];
  assert.equal(outKindOptions(p, p.participants[1], a.movements, a.outOrder).find(o => o.value === 'force')!.enabled, false);
  reject(s, a, eventId, /classification|out location/);
  a = move(a, runner, { outKind: 'tag' }); reject(s, a, eventId, /triple credit|out location/); assert.equal(hitCreditOptions(p, a).find(o => o.value === '3B')!.enabled, false);
  a = { ...a, outcome: '2B' }; a = move(a, `${eventId}:b`, { advanceCause: 'throw' });
  const next = execute(s, a, eventId); assert.equal(next.view.stats.p1.TB, 2); assert.equal(next.view.bases[3]!.playerId, 'p1');
});

test('lead-off double allows non-force FC tag at third and failed-attempt FC; empty FC is grayed and rejected', () => {
  const s = bases(2), eventId = id(), p = proposePlay(s, 'FC', eventId), runner = s.view.bases[2]!.id;
  let a = confirmationAction(p); a.fcAttempt!.explanation = 'Defense tried to tag lead runner at third instead of throwing to first.';
  assert.equal(a.movements.find(m => m.runnerId === runner)!.outKind, 'tag'); const emptyExplanation = { ...a, fcAttempt: { ...a.fcAttempt!, explanation: '' } }; reject(s, emptyExplanation, eventId, /explanation/);
  let next = execute(s, a, eventId); assert.equal(next.view.outs, 1); assert.equal(next.view.stats.p1.H, 0);
  a = move(a, runner, { outKind: 'force' }); reject(s, a, eventId, /classification/);
  a = move(confirmationAction(p), runner, { to: 3, outKind: undefined, outAt: undefined }); a.outOrder = []; a.fcAttempt!.explanation = 'Defense tried for runner at third; throw late, everyone safe.';
  next = execute(s, a, eventId); assert.equal(next.view.outs, 0); assert.equal(next.view.bases[3]!.playerId, 'p0');
  const empty = setup(); assert.equal(availableActions(empty).find(a => a.value === 'FC')!.enabled, false);
  reject(empty, { type: 'play', outcome: 'FC', batterId: 'p0', movements: [{ runnerId: 'bypass:b', to: 1, rbi: false }], scoringOrder: [], outOrder: [] }, 'bypass', /FC needs/);
});

test('routine third-base SF uses button + controller confirmation, no extra RBI toggle; SF also legal from second / first and qualifying line catch', () => {
  for (const mask of [4, 2, 1]) {
    const s = bases(mask), eventId = id(), p = proposePlay(s, 'SF', eventId), a = confirmationAction(p);
    assert.equal(p.requiresConfirmation, true); assert.equal(confirmationError(s, p, a), null); assert.ok(a.movements.find(m => m.to === 'home')!.rbi);
    const next = execute(s, a, eventId), stats = next.view.stats.p1;
    assert.equal(stats.SF, 1); assert.equal(stats.AB, 0); assert.equal(stats.RBI, 1); assert.equal(next.view.score.us, 1);
    assert.equal(rates({ ...stats, H: 1, AB: 1, BB: 1 }).OBP, 2 / 3);
    const line = execute(s, { ...a, caughtKind: 'line' }, eventId); assert.equal(line.view.stats.p1.SF, 1);
  }
  for (const s of [bases(0), bases(4, 2)]) assert.equal(availableActions(s).find(a => a.value === 'SF')!.enabled, false);
  const s = bases(4), eventId = id(), p = proposePlay(s, 'SF', eventId), a = confirmationAction(p);
  const held = reconcileOrders(s, p, move(a, s.view.bases[3]!.id, { to: 3, advanceCause: undefined, rbi: false }));
  assert.match(confirmationError(s, p, held) ?? '', /actual credited run/); reject(s, held, eventId, /actual credited run/);
});

test('GIDP dedicated 0/1-out first-base shortcut, exactly two outs, AB no hit no RBI; reverse order removes force', () => {
  for (const startOuts of [0, 1]) {
    const s = bases(1, startOuts), eventId = id(), p = proposePlay(s, 'GIDP', eventId), a = confirmationAction(p);
    const next = execute(s, a, eventId); assert.equal(next.view.outs, startOuts + 2); assert.equal(next.view.stats[`p${1 + startOuts}`].GIDP, 1);
    const reverse = reconcileOrders(s, p, { ...a, outOrder: [...a.outOrder!].reverse() });
    reject(s, reverse, eventId, /classification/);
    const tagged = move(reverse, s.view.bases[1]!.id, { outKind: 'tag' });
    assert.equal(confirmationError(s, p, tagged), null); execute(s, tagged, eventId);
  }
  const s = bases(5), eventId = id(), p = proposePlay(s, 'GIDP', eventId);
  let a = move(confirmationAction(p), s.view.bases[3]!.id, { to: 'home', rbi: true }); a.scoringOrder = [s.view.bases[3]!.id];
  reject(s, a, eventId, /No RBI/);
  a = move(a, s.view.bases[3]!.id, { rbi: false }); const next = execute(s, a, eventId); assert.equal(next.view.score.us, 1); assert.equal(next.view.stats.p2.RBI, 0);
});

test('generic FC double force outs preserve legal DP when batter stays safe; no RBI bypass', () => {
  const s = bases(7), eventId = id(), p = proposePlay(s, 'FC', eventId), r1 = s.view.bases[1]!.id, r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
  let a = confirmationAction(p); a.fcAttempt!.explanation = 'Defense retired lead two force runners; batter safe.';
  a = move(a, r2, { to: 'out', outKind: 'force', outAt: 3 }); a = move(a, r3, { to: 'home', rbi: false }); a.outOrder = [r2, r1]; a.scoringOrder = [r3];
  const next = execute(s, a, eventId); assert.equal(next.view.outs, 2); assert.equal(next.view.stats.p3.GIDP, 1);
  reject(s, move(a, r3, { rbi: true }), eventId, /No RBI/);
  reject(s, { ...a, outOrder: [r1, r2] }, eventId, /classification/);
});

test('ground tag double play without runner first is legal OTHER DP, not GIDP', () => {
  const s = bases(2), eventId = id(), p = proposePlay(s, 'groundout', eventId), runner = s.view.bases[2]!.id;
  let a = move(confirmationAction(p), runner, { to: 'out', outKind: 'tag', outAt: 3 }); a = reconcileOrders(s, p, a);
  const next = execute(s, a, eventId); assert.equal(next.view.outs, 2); assert.equal(next.view.stats.p1.GIDP, 0);
});

test('slowpitch dead-ball BB: every occupancy exact force award, no outs, no extra advance, RBI only forced home', () => {
  for (let mask = 0; mask < 8; mask++) {
    const s = bases(mask), eventId = id(), p = proposePlay(s, 'BB', eventId), a = confirmationAction(p); execute(s, a, eventId);
    for (const actor of p.participants.filter(p => p.from > 0)) {
      let wrong = move(a, actor.runner.id, { to: 'out', outKind: 'force', outAt: actor.from === 3 ? 'home' : actor.from + 1 as 2 | 3 }); wrong.outOrder = [actor.runner.id]; wrong.scoringOrder = wrong.scoringOrder.filter(id => id !== actor.runner.id); reject(s, wrong, eventId);
      if (actor.from < 3) { wrong = move(a, actor.runner.id, { to: 'home', rbi: true }); wrong.scoringOrder = [actor.runner.id, ...a.scoringOrder.filter(id => id !== actor.runner.id)]; reject(s, wrong, eventId); }
    }
  }
  const s = bases(7), eventId = id(), p = proposePlay(s, 'BB', eventId), a = confirmationAction(p), r3 = s.view.bases[3]!.id;
  const next = execute(s, move(a, r3, { rbi: true }), eventId); assert.equal(next.view.stats.p3.RBI, 1); assert.equal(next.view.stats.p3.AB, 0);
});

test('hit credit vs safe extra advance and tag attempts: double out trying third is double, not triple; overslide unsupported', () => {
  const s = setup(), eventId = id(), p = proposePlay(s, '2B', eventId), initial = confirmationAction(p);
  const attempted = editDestination(s, p, initial, `${eventId}:b`, 'out');
  assert.equal(attempted.movements[0].outAt, 3); assert.equal(attempted.movements[0].advanceCause, 'batted-ball');
  const next = execute(s, attempted, eventId); assert.equal(next.view.stats.p0.TB, 2); assert.equal(next.view.outs, 1);
  reject(s, move(attempted, `${eventId}:b`, { outAt: 2 }), eventId, /out location/);
  let advanced = editDestination(s, p, initial, `${eventId}:b`, 3); reject(s, advanced, eventId, /explicit throw or error/);
  advanced = move(advanced, `${eventId}:b`, { advanceCause: 'throw' }); assert.equal(execute(s, advanced, eventId).view.bases[3]!.playerId, 'p0');
});

test('double credit denied for runner from first put out / saved by error at third; triple denied for any preceding home putout', () => {
  const s = bases(1), eventId = id(), p = proposePlay(s, '2B', eventId), r = s.view.bases[1]!.id;
  let a = move(confirmationAction(p), r, { to: 'out', outKind: 'tag', outAt: 3 }); a.outOrder = [r];
  reject(s, a, eventId, /No double credit|out location/);
  a = move(confirmationAction(p), r, { to: 'home', advanceCause: 'error', wouldBeOutAt: 3 }); a.scoringOrder = [r]; reject(s, a, eventId, /No double credit|out location/);
  const third = proposePlay(s, '3B', eventId); a = move(confirmationAction(third), r, { to: 'home', advanceCause: 'error', wouldBeOutAt: 'home' }); reject(s, a, eventId, /No triple credit/);
});

test('catch removes force, tag-up appeal timing permits earlier preceding score but nullifies following score', () => {
  const s = bases(6, 1), eventId = id(), p = proposePlay(s, 'airout', eventId), r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
  let a = confirmationAction(p); a = move(a, r3, { to: 'home', advanceCause: 'tag-up', rbi: true }); a = move(a, r2, { to: 'out', outKind: 'appeal', outAt: 2 }); a.outOrder = [`${eventId}:b`, r2]; a.scoringOrder = [r3]; a.thirdOut = { runnerId: r2, countedRunIds: [r3] };
  assert.equal(execute(s, a, eventId).view.score.us, 1);
  reject(s, move(a, r2, { outKind: 'force', outAt: 3 }), eventId, /classification/);
  let b = confirmationAction(p); b = move(b, r2, { to: 'home', advanceCause: 'tag-up', rbi: true }); b = move(b, r3, { to: 'out', outKind: 'appeal', outAt: 3 }); b.outOrder = [`${eventId}:b`, r3]; b.scoringOrder = [r2]; b.thirdOut = { runnerId: r3, countedRunIds: [r2] };
  assert.equal(timingRunOptions(p, b).find(o => o.value === 1)!.enabled, false); assert.equal(canReorderOut(p, b, 0, 1), false); reject(s, b, eventId, /preceding runner/); b.thirdOut = { runnerId: r3, countedRunIds: [] }; assert.equal(execute(s, b, eventId).view.score.us, 0);
});

test('catch third out counts no run; qualifying SF with catch second / tag third credits actual earlier run only', () => {
  const s = bases(5, 1), eventId = id(), p = proposePlay(s, 'SF', eventId), r1 = s.view.bases[1]!.id, r3 = s.view.bases[3]!.id;
  let a = move(confirmationAction(p), r1, { to: 'out', outKind: 'tag', outAt: 2 }); a = reconcileOrders(s, p, a); a.thirdOut = { runnerId: r1, countedRunIds: [r3] };
  assert.equal(execute(s, a, eventId).view.stats.p3.SF, 1);
  a.thirdOut = { runnerId: r1, countedRunIds: [] }; reject(s, a, eventId, /actual credited run/);
  const two = bases(4, 2), eid = id(), caught = proposePlay(two, 'airout', eid); let b = move(confirmationAction(caught), two.view.bases[3]!.id, { to: 'home', advanceCause: 'tag-up', rbi: true }); b.scoringOrder = [two.view.bases[3]!.id]; b.thirdOut = { runnerId: `${eid}:b`, countedRunIds: [two.view.bases[3]!.id] }; reject(two, b, eid, /Impossible destination/); assert.equal(caught.requiresConfirmation, false); assert.equal(destinationOptions(two, caught, caught.participants[1]).filter(o => o.enabled).length, 1); assert.equal(execute(two, confirmationAction(caught), eid).view.outs, 3);
});

test('preceding runners: impossible final positions, overtaking by crossings, and fourth out reject; mutable edits are not dead-ended', () => {
  const s = bases(1), eventId = id(), p = proposePlay(s, '3B', eventId), r1 = s.view.bases[1]!.id;
  assert.equal(destinationOptions(s, p, p.participants[1]).find(o => o.value === 1)!.enabled, false);
  const a = move(confirmationAction(p), r1, { to: 1 }); a.scoringOrder = []; reject(s, a, eventId, /Impossible destination/);
  const mutable = proposePlay(bases(3), '1B', id()); assert.equal(destinationOptions(bases(3), mutable, mutable.participants[2]).find(o => o.value === 3)!.enabled, true);
  const loaded = bases(7), eid = id(), hr = proposePlay(loaded, 'HR', eid), h = confirmationAction(hr); reject(loaded, { ...h, scoringOrder: [...h.scoringOrder].reverse() }, eid, /trailing runner/);
  const occupied = bases(3, 2), oid = id(), gp = proposePlay(occupied, 'groundout', oid); let wrong = move(confirmationAction(gp), occupied.view.bases[1]!.id, { to: 'out', outKind: 'tag', outAt: 2 }); wrong = reconcileOrders(occupied, gp, wrong); reject(occupied, wrong, oid, /fourth out/);
});

test('hard cap clamps credited R/RBI in preceding order; non-HR walkoff winning run only and hit value cap, HR exception', () => {
  const capConfig = config({ rules: { innings: 7, runCap: 1, openLastInning: false, outsPerHalf: 3 } });
  let capped = setup(capConfig);
  for (let n = 0; n < 3; n++) capped = play(capped, 'BB'); const cid = id(), cp = proposePlay(capped, 'HR', cid); capped = execute(capped, confirmationAction(cp), cid);
  assert.equal(capped.view.score.us, 1); assert.deepEqual(capped.view.creditedRuns[cid], [cp.scoringOrder[0]]); assert.equal(Object.values(capped.view.stats).reduce((n, p) => n + p.RBI, 0), 1);
  let s = setup(config({ side: 'home', rules: { innings: 1, runCap: 99, openLastInning: true, outsPerHalf: 3 } })); s = execute(s, { type: 'quickScore', runs: 0 }); s = execute(s, { type: 'endHalf', reason: 'quick-score-completed' }); for (let n = 0; n < 3; n++) s = play(s, 'BB');
  const eventId = id(), p = proposePlay(s, '2B', eventId), a = confirmationAction(p); a.movements = a.movements.map(m => ({ ...m, rbi: m.to === 'home' }));
  const next = execute(s, a, eventId); assert.equal(next.view.score.us, 1); assert.equal(next.view.stats.p3.TB, 1); assert.equal(next.view.stats.p3.RBI, 1); assert.equal(next.view.stopReason, 'walkoff');
  const hrId = id(), hr = proposePlay(s, 'HR', hrId); assert.equal(execute(s, confirmationAction(hr), hrId).view.score.us, 4);
});

test('IFF declaration uses its own batter retirement and removes forces even if uncaught', () => {
  const s = bases(3), eventId = id(), p = proposePlay(s, 'IFF', eventId), a = confirmationAction(p);
  assert.equal(a.movements[0].outKind, 'infield-fly'); assert.equal(execute(s, a, eventId).view.outs, 1);
  const r1 = s.view.bases[1]!.id; let wrong = move(a, r1, { to: 'out', outKind: 'force', outAt: 2 }); wrong = reconcileOrders(s, p, wrong); reject(s, wrong, eventId, /classification/);
});

test('legacy schema1 loads unchanged/read-only and exports byte-identical data without SF; schema2 strict rejects policy downgrade', () => {
  const created = legacyCreate({ ...config(), policy: LEGACY_POLICY }); if (!created.ok) throw Error(created.error.message);
  const p = legacyPropose(created.state, 'flyout', 'legacy-out'); const result = legacyTransition(created.state, { type: 'play', outcome: 'flyout', batterId: p.batterId, movements: p.movements, scoringOrder: [], eventId: 'legacy-out', expectedVersion: 0, at }); if (!result.ok) throw Error(result.error.message);
  const json = JSON.stringify({ schemaVersion: 1, config: result.state.config, events: result.state.events }, null, 2), imported = importBackup(json);
  assert.equal(imported.ok, true); if (!imported.ok) throw Error((imported as { error: { message: string } }).error.message);
  assert.deepEqual(imported.state, result.state); assert.equal(backupJson(imported.state), json); assert.equal(imported.state.view.stats.p0.AB, 1); assert.equal((imported.state.view.stats.p0 as { SF?: number }).SF, undefined); assert.ok(!statsCsv(imported.state).split('\r\n')[0].includes('SF'));
  reject(imported.state, { type: 'opponentOut' }, 'new-legacy', /read-only/); assert.equal(createGame(imported.state.config).ok, false);
  const strict = setup(), data = JSON.parse(backupJson(strict)); assert.equal(data.schemaVersion, 2); data.config.policy.sacrifices = 'ordinary-at-bat'; assert.equal(importBackup(JSON.stringify(data)).ok, false);
  data.config.policy.sacrifices = 'unknown'; assert.equal(importBackup(JSON.stringify(data)).ok, false);
  assert.equal(importBackup(backupJson(strict)).ok, true);
});

test('strict undo restores prior view, retains IDs/version; undone malformed original is never hidden by replay/import', () => {
  let s = play(setup(), '3B'); const before = s; s = play(s, 'SF'); const target = latestActiveEvent(s)!; s = execute(s, { type: 'undo', targetId: target.id }); assert.deepEqual(s.view, before.view); assert.equal(s.version, 3);
  const malformed = [{ id: 'bad', at, action: { type: 'play', outcome: 'FC', batterId: 'p0', movements: [{ runnerId: 'bad:b', to: 1, rbi: false }], scoringOrder: [], outOrder: [] } }, { id: 'undo', at, action: { type: 'undo', targetId: 'bad' } }];
  assert.equal(replay(config(), malformed as never).ok, false); assert.equal(importBackup(JSON.stringify({ schemaVersion: 2, config: config(), events: malformed })).ok, false);
});

test('reverse ground force DP covers full original continuous force chain, not only first-base runner', () => {
  for (const forcedBase of [2, 3] as const) {
    const s = bases(7), eventId = id(), p = proposePlay(s, 'groundout', eventId), target = s.view.bases[forcedBase]!.id;
    let a = confirmationAction(p);
    for (const actor of p.participants.filter(p => p.from > 0 && p.from < forcedBase)) a = move(a, actor.runner.id, { to: (actor.from + 1) as 2 | 3 });
    a = move(a, target, { to: 'out', outKind: 'tag', outAt: forcedBase === 3 ? 'home' : 3 });
    if (forcedBase === 2) a = move(a, s.view.bases[3]!.id, { to: 'home', rbi: false });
    a = reconcileOrders(s, p, a);
    const next = execute(s, a, eventId); assert.equal(next.view.stats.p3.GIDP, 1); assert.equal(next.view.stats.p3.RBI, 0);
    if (forcedBase === 2) reject(s, move(a, s.view.bases[3]!.id, { rbi: true }), eventId, /No RBI/);
  }
  const s = bases(1), eventId = id(), p = proposePlay(s, 'groundout', eventId);
  let a = move(confirmationAction(p), s.view.bases[1]!.id, { to: 'out', outKind: 'tag', outAt: 3 }); a = reconcileOrders(s, p, a);
  assert.equal(execute(s, a, eventId).view.stats.p1.GIDP, 0);
});

test('controller clears/disables generic FC and Ground out force-DP RBI without disabling an ordinary non-force DP RBI', () => {
  for (const variant of ['FC', 'groundout', 'reverse'] as const) {
    const s = bases(7), eventId = id(), p = proposePlay(s, variant === 'FC' ? 'FC' : 'groundout', eventId);
    const r1 = s.view.bases[1]!.id, r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
    let a = move(confirmationAction(p), r3, { to: 'home', rbi: true });
    if (variant === 'FC') {
      a = move(a, r2, { to: 'out', outKind: 'force', outAt: 3 }); a.outOrder = [r2, r1];
    } else if (variant === 'reverse') {
      a = move(a, r1, { to: 2 }); a = move(a, r2, { to: 'out', outKind: 'tag', outAt: 3 }); a.outOrder = [`${eventId}:b`, r2];
    } else {
      a = move(a, r1, { to: 'out', outKind: 'force', outAt: 2 }); a.outOrder = [r1, `${eventId}:b`];
    }
    a = reconcileOrders(s, p, a); assert.ok(a.movements.every(m => !m.rbi));
    assert.equal(confirmationError(s, p, a), null); const next = execute(s, a, eventId); assert.equal(next.view.stats.p3.RBI, 0); assert.equal(next.view.stats.p3.GIDP, 1);
  }
  const s = bases(6), eventId = id(), p = proposePlay(s, 'groundout', eventId);
  let a = move(confirmationAction(p), s.view.bases[3]!.id, { to: 'home', rbi: true });
  a = move(a, s.view.bases[2]!.id, { to: 'out', outKind: 'tag', outAt: 3 }); a = reconcileOrders(s, p, a);
  assert.equal(a.movements.find(m => m.to === 'home')!.rbi, true);
  const next = execute(s, a, eventId); assert.equal(next.view.stats.p2.GIDP, 0); assert.equal(next.view.stats.p2.RBI, 1);
});
