import assert from 'node:assert/strict';
import { createGame, DEFAULT_POLICY, ENGINE, proposePlay, transition } from '../../src/domain/engine.ts';
import { confirmationAction } from '../../src/domain/controller.ts';
import { acceptProposedCauses, createReview, reviewError } from '../../src/domain/review.ts';
import { GLOBAL_DEFAULTS, profileGameplayDefaults, resolveSnapshots } from '../../src/domain/profiles.ts';
// v0.8.1: these tests keep the built-in profiles they were written for (frozen v0.8.0 copy).
import { V080_SEED_PROFILES as SEED_PROFILES } from '../fixtures/seed-profiles-v0.8.0.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';
import type { Action, GameConfig, GameplayRules, GameState, Outcome, Player, PlayAction } from '../../src/domain/types.ts';

let sequence = 0;
export const nextId = (prefix = 'e') => `${prefix}-${++sequence}`;
export const AT = '2026-11-18T23:00:00.000Z';
export const seed = (id: string): LeagueProfile => SEED_PROFILES.find(p => p.profileId === id)!;
export interface Build { coed?: boolean; profile?: string; gameplay?: (g: GameplayRules) => GameplayRules; extra?: 'inherit' | 'on' | 'off'; side?: 'home' | 'away'; players?: number; categories?: ('M' | 'F' | undefined)[]; bench?: number; innings?: number; runCap?: number; openLast?: boolean }
export function makeConfig(b: Build = {}): GameConfig {
  const profile = seed(b.profile ?? 'seed-generic');
  let gameplay = profileGameplayDefaults(profile, { innings: b.innings ?? 7, runCap: b.runCap ?? 99, openLastInning: b.openLast ?? false });
  if (b.coed) gameplay = { ...gameplay, coed: { ...gameplay.coed, enabled: true } };
  if (b.gameplay) gameplay = b.gameplay(structuredClone(gameplay));
  const resolved = resolveSnapshots({ profile, gameplay, extraErrorRbiSelection: b.extra ?? 'inherit', globals: GLOBAL_DEFAULTS });
  assert.deepEqual(resolved.problems, []);
  const n = b.players ?? 10, bench = b.bench ?? 2;
  const roster: Player[] = Array.from({ length: n + bench }, (_, i) => ({ id: `p${i}`, name: `P${i}`, number: `${i}`, ...(b.categories?.[i] ? { category: b.categories[i] } : gameplay.coed.enabled ? { category: 'M' as const } : {}) }));
  return { schema: 4, engine: ENGINE, id: 'g', teamName: 'Us', opponent: 'Them', date: '2026-11-18', side: b.side ?? 'away', roster,
    lineup: roster.slice(0, n).map((p, i) => ({ slotId: `s${i}`, playerId: p.id })),
    rules: { innings: gameplay.innings, runCap: gameplay.runCap, openLastInning: gameplay.openLastInning, outsPerHalf: 3 }, policy: DEFAULT_POLICY, league: resolved.league, stat: resolved.stat };
}
export function game(b: Build = {}): GameState { const r = createGame(makeConfig(b)); if (!r.ok) throw Error(r.error.message); return r.state; }
export function exec(s: GameState, action: Action, eventId = nextId()): GameState {
  const r = transition(s, { ...action, eventId, expectedVersion: s.version, at: AT });
  if (!r.ok) throw Error(`${action.type}: ${(r as { error: { message: string } }).error.message}`);
  return r.state;
}
export function rejects(s: GameState, action: Action, pattern?: RegExp, eventId = nextId()): string {
  const r = transition(s, { ...action, eventId, expectedVersion: s.version, at: AT });
  assert.equal(r.ok, false, 'expected rejection'); const message = (r as { error: { message: string } }).error.message;
  if (pattern) assert.match(message, pattern); return message;
}
/** Propose, confirm the visible proposed causes (one explicit tap) and save. */
export function play(s: GameState, outcome: Outcome, tweak?: (a: PlayAction, p: ReturnType<typeof proposePlay>) => PlayAction, options: Parameters<typeof proposePlay>[3] = {}): GameState {
  /* v0.5: createReview starts with proposed causes confirmed; acceptProposedCauses is then a no-op. */
  const eventId = nextId(), p = proposePlay(s, outcome, eventId, options);
  let action = acceptProposedCauses(s, p, createReview(s, p)).action;
  if (tweak) action = tweak(action, p);
  return exec(s, action, eventId);
}
export function draftFor(s: GameState, outcome: Outcome, options: Parameters<typeof proposePlay>[3] = {}) {
  const eventId = nextId(), p = proposePlay(s, outcome, eventId, options); const d = createReview(s, p); return { eventId, p, d, error: reviewError(s, p, d) };
}
export { confirmationAction };
/** Put runners on the bases selected by mask (bit0=1B, bit1=2B, bit2=3B) using hits that keep earlier runners in place. */
export function withBases(s: GameState, mask: number): GameState {
  for (const base of [3, 2, 1] as const) if (mask & (1 << (base - 1))) {
    s = play(s, `${base}B` as Outcome, (a, p) => ({ ...a, movements: a.movements.map(m => { const actor = p.participants.find(x => x.runner.id === m.runnerId)!; return actor.from ? { runnerId: m.runnerId, to: actor.from, rbi: false } : m; }), scoringOrder: [] }));
  }
  return s;
}
export function outs(s: GameState, n: number): GameState { for (let i = 0; i < n; i++) s = play(s, 'K'); return s; }
export function endHalf(s: GameState): GameState { return exec(s, { type: 'endHalf', reason: s.view.stopReason ?? 'early', ...(s.view.stopReason ? {} : { note: 'test' }) }); }
/** Complete the current (our) half with three strikeouts and confirm it. */
export function finishOurHalf(s: GameState): GameState { while ((s.view.outs ?? 0) < 3 && !s.view.stopReason) s = play(s, 'K'); return endHalf(s); }
/** v0.5: opponent halves start in live mode; quick() switches to Quick Score first (allowed only at the start of the half). */
export function quick(s: GameState, runs: number, fenceHR: number | null = 0): GameState { if (s.view.opponentMode === 'live') s = exec(s, { type: 'opponentMode', mode: 'quick' }); return endHalf(exec(s, { type: 'quickScore', runs, fenceHR })); }
/** Opponent live half: three outs, then confirm. */
export function opponentOuts(s: GameState): GameState { while ((s.view.outs ?? 0) < 3 && !s.view.stopReason) s = exec(s, { type: 'opponentOut' }); return endHalf(s); }
/** Find the participant runner id currently on a base (for review edits). */
export function runnerOn(p: ReturnType<typeof proposePlay>, base: 0 | 1 | 2 | 3): string { return p.participants.find(x => x.from === base)!.runner.id; }
