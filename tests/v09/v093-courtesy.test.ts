// v0.9.3 (SK-11): courtesy runners. Physical facts are enforced; league limits are tracked and noted, never blocked. A courtesy runner
// is not a substitution: the base keeps the player who reached (same runner id), the run is credited to the player who reached (the courtesy runner is tracked as CR).
import test from 'node:test';
import assert from 'node:assert/strict';
import { replay } from '../../src/domain/engine.ts';
import { courtesyCandidates, courtesyChecks, lastOutBy } from '../../src/domain/courtesy.ts';
import { fingerprint, gameplayProblems } from '../../src/domain/profiles.ts';
import { activityCsv, playByPlayCsv } from '../../src/domain/export.ts';
import { seasonKey, summarize } from '../../src/domain/library.ts';
import { nameSeason } from './seasonScope.ts';
import type { LibraryGame } from '../../src/domain/library.ts';
import type { Base, CourtesyPolicy, GameState, GameplayRules } from '../../src/domain/types.ts';
import { exec, finishOurHalf, game, play, quick, rejects } from '../v05/helpers.ts';
import type { Build } from '../v05/helpers.ts';

const allow = (policy: CourtesyPolicy, sameBatterOnce = false, more: Build = {}) => game({ ...more, gameplay: g => ({ ...g, courtesy: { policy, sameBatterOnce } }) });
const at = (s: GameState, base: Base) => s.view.bases[base]!;
const cr = (s: GameState, base: Base, playerId: string, eventId?: string) => exec(s, { type: 'courtesyRunner', runnerId: at(s, base).id, playerId }, eventId);
const last = (s: GameState) => s.units[s.events.at(-1)!.id];
const pick = (s: GameState, base: Base, playerId: string) => courtesyCandidates(s.config, s.view, at(s, base).id).find(x => x.playerId === playerId);

test('not allowed unless the league says so: a game without the rule refuses a courtesy runner, and its rules carry no new field', () => {
  let s = game(); s = play(s, '1B');
  assert.equal('courtesy' in s.config.league.gameplay, false);
  rejects(s, { type: 'courtesyRunner', runnerId: at(s, 1).id, playerId: 'p10' }, /not allowed by this game’s league rules/);
  let none = allow('none'); none = play(none, '1B');
  rejects(none, { type: 'courtesyRunner', runnerId: at(none, 1).id, playerId: 'p10' }, /not allowed/);
});

test('allowed, no limit: one entry, no checks; the base keeps who reached; the run is credited to the player who reached, not the courtesy runner, and the batter’s RBI is unchanged', () => {
  let s = allow('unlimited'); s = play(s, '1B');
  const before = at(s, 1);
  assert.ok(courtesyCandidates(s.config, s.view, before.id).every(x => x.checks.length === 0), 'no friction: nothing to check');
  s = cr(s, 1, 'p10');
  assert.deepEqual({ ...at(s, 1) }, { id: before.id, playerId: 'p0', runBy: 'p10' });
  assert.match(last(s).text, /^Courtesy runner: P10 runs for P0 at 1B\. Not a substitution/);
  assert.deepEqual(last(s).labels, ['courtesy runner']);
  assert.equal(s.view.membership.s0, 'p0', 'P0 keeps the batting slot');
  s = play(s, 'HR');
  assert.equal(s.view.stats.p0.R, 1); assert.equal(s.view.stats.p10.R, 0); assert.equal(s.view.stats.p10.PA, 0);
  assert.equal(s.view.stats.p1.RBI, 2); assert.equal(s.view.stats.p1.R, 1);
  assert.match(last(s).text, /P10 \(CR for P0\)/);
});

test('physical facts are enforced: not in the game, already on base, batting now, the player on that base, the opponent’s half', () => {
  let s = allow('unlimited'); s = play(s, '1B'); s = play(s, '1B'); // P0 on 2B, P1 on 1B, P2 batting
  const runner = at(s, 2).id;
  rejects(s, { type: 'courtesyRunner', runnerId: runner, playerId: 'nobody' }, /not in this game/);
  rejects(s, { type: 'courtesyRunner', runnerId: runner, playerId: 'p1' }, /P1 is already on 1B/);
  rejects(s, { type: 'courtesyRunner', runnerId: runner, playerId: 'p2' }, /P2 is batting now/);
  rejects(s, { type: 'courtesyRunner', runnerId: runner, playerId: 'p0' }, /P0 is the player on 2B/);
  rejects(s, { type: 'courtesyRunner', runnerId: 'not-on-base', playerId: 'p10' }, /not currently on base/);
  assert.deepEqual(courtesyCandidates(s.config, s.view, runner).map(x => x.playerId), ['p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11']);
  s = cr(s, 2, 'p10');
  rejects(s, { type: 'courtesyRunner', runnerId: at(s, 1).id, playerId: 'p10' }, /P10 is already on 2B/);
  s = play(s, 'K'); s = play(s, 'K'); s = play(s, 'K');
  s = exec(s, { type: 'endHalf', reason: 'three-outs' });
  rejects(s, { type: 'courtesyRunner', runnerId: runner, playerId: 'p11' }, /our team only/);
});

test('a courtesy runner due to bat must be replaced first; another courtesy runner can take over the base', () => {
  let s = allow('unlimited', false, { players: 3, bench: 1 }); // P0, P1, P2 bat; P3 on the bench
  s = play(s, '1B'); s = cr(s, 1, 'p2'); s = play(s, 'K'); // P2 is due while running for P0
  assert.throws(() => play(s, 'K'), /P2 is running as a courtesy runner on 1B\. Record another courtesy runner for that base/);
  s = cr(s, 1, 'p3');
  assert.match(last(s).text, /P3 runs for P0 at 1B \(replacing P2\)/);
  s = play(s, 'K');
  assert.equal(s.view.outs, 2); assert.equal(at(s, 1).runBy, 'p3');
});

test('once per player: a second time is recorded with a rule-check note, never blocked', () => {
  let s = allow('once'); s = play(s, '1B'); s = cr(s, 1, 'p10'); s = play(s, 'HR'); s = play(s, '1B'); // P2 on 1B
  assert.deepEqual(pick(s, 1, 'p10')?.checks, ['P10 has already been a courtesy runner in this game (once per player).']);
  assert.deepEqual(pick(s, 1, 'p11')?.checks, []);
  s = cr(s, 1, 'p10');
  assert.deepEqual(last(s).labels, ['courtesy runner', 'rule check']);
  assert.match(last(s).detail, /^Rule check: P10 has already been a courtesy runner in this game \(once per player\)\. Recorded as entered\.$/);
  assert.equal(s.view.courtesy?.length, 2);
});

test('last out: the player who made our most recent out; in a coed game, the most recent out of the same M / F category', () => {
  let s = allow('last-out'); s = play(s, '1B');
  assert.deepEqual(pick(s, 1, 'p10')?.checks, ['Nobody on our team has made an out yet (last-out rule).']);
  s = play(s, 'K'); // P1 out
  assert.equal(lastOutBy(s.config, s.view), 'p1');
  assert.deepEqual(pick(s, 1, 'p1')?.checks, []);
  assert.deepEqual(pick(s, 1, 'p10')?.checks, ['The last out was made by P1, not P10 (last-out rule).']);
  const categories = ['F', 'M', 'F', 'M', 'M', 'M', 'M', 'M', 'M', 'M', 'F', 'M'] as const;
  let c = allow('last-out', false, { coed: true, categories: [...categories] }); c = play(c, '1B'); c = play(c, 'K'); c = play(c, 'K'); // P0 (F) on 1B; P1 (M), then P2 (F) out
  assert.equal(lastOutBy(c.config, c.view, 'F'), 'p2'); assert.equal(lastOutBy(c.config, c.view, 'M'), 'p1');
  assert.deepEqual(pick(c, 1, 'p2')?.checks, []);
  assert.deepEqual(pick(c, 1, 'p1')?.checks, ['The last out by a player of category F was made by P2, not P1 (last-out rule).', 'Coed: P0 is F and P1 is M.']);
});

test('never twice for the same player: the same courtesy runner for the same player again is noted', () => {
  let s = allow('unlimited', true, { players: 2, bench: 1 }); // P0, P1 bat; P2 on the bench
  s = play(s, '1B'); s = cr(s, 1, 'p2'); s = play(s, 'HR'); s = play(s, '1B'); // P0 on 1B again
  assert.deepEqual(pick(s, 1, 'p2')?.checks, ['P2 has already run for P0 in this game.']);
  assert.equal(pick(s, 1, 'p1'), undefined, 'P1 is batting now');
});

test('undo removes the courtesy runner: the run then counts for the player who reached', () => {
  let s = allow('unlimited'); s = play(s, '1B'); s = cr(s, 1, 'p10', 'cr-1');
  s = exec(s, { type: 'undo', targetId: 'cr-1' });
  assert.equal(at(s, 1).runBy, undefined); assert.equal(s.view.courtesy?.length, 0);
  s = play(s, 'HR');
  assert.equal(s.view.stats.p0.R, 1); assert.equal(s.view.stats.p10.R, 0);
});

test('a courtesy runner tagged out between plays: the log names both, and the out is the courtesy runner’s', () => {
  let s = allow('last-out'); s = play(s, '1B'); s = cr(s, 1, 'p10');
  assert.deepEqual(last(s).labels, ['courtesy runner', 'rule check'], 'nobody was out yet: recorded with a note');
  s = exec(s, { type: 'runnerOut', runnerId: at(s, 1).id });
  assert.match(last(s).text, /^P10 \(CR for P0\) tagged out between plays at 1B/);
  assert.equal(lastOutBy(s.config, s.view), 'p10');
  assert.equal(courtesyChecks(s.config, s.view, { id: 'x', playerId: 'p0' }, 'p10').length, 0);
});

test('a scored game with courtesy runners replays identically; games and profiles without the rule fingerprint as before', () => {
  let s = allow('once'); s = play(s, '1B'); s = cr(s, 1, 'p10'); s = play(s, '2B'); s = play(s, 'K');
  const again = replay(s.config, s.events); assert.ok(again.ok);
  assert.deepEqual(again.state.view, s.view);
  const g = game().config.league.gameplay as GameplayRules;
  assert.equal(fingerprint(g), fingerprint({ ...g, courtesy: undefined }), 'absent and undefined fingerprint the same');
  assert.deepEqual(gameplayProblems({ ...g, courtesy: { policy: 'sometimes', sameBatterOnce: false } } as unknown as GameplayRules), ['Courtesy-runner rule is invalid.']);
  assert.deepEqual(gameplayProblems({ ...g, courtesy: { policy: 'once' } } as unknown as GameplayRules), ['Courtesy-runner rule is invalid.']);
  assert.deepEqual(gameplayProblems({ ...g, courtesy: { policy: 'last-out', sameBatterOnce: true } }), []);
});

test('exports: the activity file gains a CR column only when the rules allow courtesy runners; the play-by-play names them', () => {
  const plain = activityCsv(play(game(), '1B'));
  assert.doesNotMatch(plain, /Courtesy/);
  let s = allow('unlimited'); s = play(s, '1B'); s = cr(s, 1, 'p10'); s = play(s, 'HR');
  const activity = activityCsv(s).split(/\r?\n/);
  assert.match(activity[1], /,"Courtesy runner \(CR\) times"$/);
  assert.match(activity.find(l => l.startsWith('"P10",'))!, /,"1"$/);
  assert.match(activity.filter(Boolean).at(-1)!, /^"Courtesy runners","","Allowed, no limit"/);
  assert.match(playByPlayCsv(s), /Courtesy runner: P10 runs for P0 at 1B/);
});

test('season stats (found in the independent review): the run is in the line of the player who reached, a bench player who only ran as a courtesy runner gets no run, and the lines add up to the team', () => {
  let s = game({ innings: 1, gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) });
  s = play(s, '1B'); s = exec(s, { type: 'courtesyRunner', runnerId: s.view.bases[1]!.id, playerId: 'p10' }); s = play(s, 'HR');
  s = quick(finishOurHalf(s), 0, 0);
  const g: LibraryGame = { summary: summarize(s), state: s, current: false, savedAt: '2026-11-18T23:00:00.000Z' };
  const view = nameSeason([g], seasonKey(s.config.teamName, s.config.date));
  assert.ok(view, 'season found');
  const p0 = view.players.find(l => l.name === 'P0');
  assert.equal(p0?.stats.R, 1); assert.equal(p0?.stats.PA, 1);
  // v0.9.4 (B-103): the courtesy runner now has a season line for the CR count, with no run and no plate appearance (was: no line).
  const p10 = view.players.find(l => l.name === 'P10');
  assert.deepEqual([p10?.CR, p10?.stats.R, p10?.stats.PA], [1, 0, 0], 'a courtesy runner\'s line holds only the CR count: no run, no plate appearance');
  assert.equal(view.players.reduce((n, l) => n + l.stats.R, 0), 2);
});

// v0.9.4 (B-103): CR across the season and as a leader measure, only for seasons whose games allow courtesy runners.
test('season CR: a courtesy runner counts once per run in the season line and as a leader measure; a season without the rule is unchanged', async () => {
  const { leaderMetrics, leaders: top } = await import('../../src/domain/library.ts');
  const lib = (s: GameState): LibraryGame => ({ summary: summarize(s), state: s, current: false, savedAt: '2026-06-01T20:00:00.000Z' });
  let a = allow('unlimited'); a = play(a, '1B'); a = cr(a, 1, 'p10'); a = play(a, '1B'); a = cr(a, 1, 'p9');
  let b = allow('unlimited', false, { id: 'g-cr-2' } as Build); b = play(b, '1B'); b = cr(b, 1, 'p10');
  const v = nameSeason([lib(a), lib(b)], seasonKey(a.config.teamName, a.config.date))!;
  assert.equal(v.hasCourtesy, true);
  const p10 = v.players.find(l => l.name === 'P10');
  assert.ok(p10, 'a player who only ran as a courtesy runner is in the season line'); assert.equal(p10.CR, 2); assert.equal(p10.stats.PA, 0);
  assert.equal(v.players.find(l => l.name === 'P9')?.CR, 1);
  assert.deepEqual(leaderMetrics(v), ['OBP', 'OPS', 'AVG', 'H', 'R', 'RBI', 'HR', 'CR']);
  assert.deepEqual(top(v.players, 'CR').map(x => [x.line.name, x.value]), [['P10', 2], ['P9', 1]]);
  const plain = play(game(), '1B'), pv = nameSeason([lib(plain)], seasonKey(plain.config.teamName, plain.config.date))!;
  assert.equal(pv.hasCourtesy, false); assert.deepEqual(leaderMetrics(pv), ['OBP', 'OPS', 'AVG', 'H', 'R', 'RBI', 'HR']);
});
