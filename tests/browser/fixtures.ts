// Deterministic game fixtures for the browser suites. Every game is built by the real engine with fixed ids and timestamps,
// then loaded into the app through the real "Restore / open JSON backup" control (no app code is bypassed or mocked).
import { createGame } from '../../src/domain/engine.ts';
import { backupJson } from '../../src/domain/export.ts';
import type { GameState, Outcome } from '../../src/domain/types.ts';
import { reviewRuling } from '../../src/domain/review.ts';
import { draftFor, exec as execAction, makeConfig, play as playOutcome, withBases } from '../v05/helpers.ts';
import type { Build } from '../v05/helpers.ts';

import { endHalf, exec, finishOurHalf, play, quick } from '../v05/helpers.ts';
export { endHalf, exec, finishOurHalf, play, quick };
export const NAMES = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey', 'Pat', 'Lee'];

/** A fresh game at the top of the 1st. Player ids stay p0..p11; only names, numbers and team names are replaced so screens read like a real lineup. */
export function fixture(build: Build = {}): GameState {
  const base = makeConfig(build);
  const config = { ...base, id: 'fixture-game', teamName: 'Sunday Sluggers', opponent: 'Northside Owls',
    roster: base.roster.map((p, i) => ({ ...p, name: NAMES[i], number: String(i + 10) })) };
  const created = createGame(config);
  if (!created.ok) throw new Error(created.error.message);
  return created.state;
}
export const backup = (state: GameState): string => backupJson(state);

/** MLS profile (12-run mercy after the 5th): we lead 13–1 after the bottom of the 5th is recorded but not yet confirmed. */
export function mercyGame(): GameState {
  let s = fixture({ profile: 'seed-mls', innings: 7, runCap: 99 });
  for (let inning = 1; inning <= 4; inning++) s = quick(finishOurHalf(s), 0, 0);
  for (let i = 0; i < 13; i++) s = play(s, 'HRI');
  return quick2(finishOurHalf(s));
}
function quick2(s: GameState): GameState { // record the opponent's 1 run without confirming the half
  s = exec(s, { type: 'opponentMode', mode: 'quick' });
  return exec(s, { type: 'quickScore', runs: 1, fenceHR: 0 });
}

/** MLS profile, two fence HRs credited, then an over-limit ruling: the batter is out and AB/H/TB stay PENDING until resolved in the Scorebook. */
export function pendingGame(): GameState {
  let s = withBases(fixture({ profile: 'seed-mls' }), 0b001);
  s = playOutcome(s, 'HR'); s = playOutcome(s, 'HR');
  const d = draftFor(s, 'XFR');
  const ruled = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  return execAction(s, ruled.action, d.eventId);
}

/** B-212: like pendingGame, but the over-limit ruling comes with a runner on second, so that batter's (Taylor's) RISP line is PENDING. */
export function pendingRispGame(): GameState {
  let s = withBases(fixture({ profile: 'seed-mls' }), 0b001);
  s = playOutcome(s, 'HR'); s = playOutcome(s, 'HR'); s = withBases(s, 0b010);
  const d = draftFor(s, 'XFR');
  const ruled = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  return execAction(s, ruled.action, d.eventId);
}
/** v0.8.0 game library: a finished game with fixed id, opponent, date and side. Each inning: our listed plays then strikeouts to three outs; the opponent's runs by Quick Score. */
export interface SeasonGameSpec { id: string; opponent: string; date: string; side: 'home' | 'away'; ours: Outcome[][]; theirs: number[]; build?: Build }
export function seasonGame(spec: SeasonGameSpec): GameState {
  const base = fixture({ innings: spec.ours.length, ...spec.build });
  const created = createGame({ ...base.config, id: spec.id, opponent: spec.opponent, date: spec.date, side: spec.side });
  if (!created.ok) throw new Error(created.error.message);
  let s = created.state;
  const ourHalf = (i: number) => { for (const o of spec.ours[i]) { if (s.view.stopReason || (s.view.outs ?? 0) >= 3) break; s = play(s, o); } s = finishOurHalf(s); };
  for (let i = 0; i < spec.ours.length && s.view.status === 'active'; i++) {
    if (spec.side === 'away') { ourHalf(i); if (s.view.status === 'active') s = quick(s, spec.theirs[i], 0); }
    else { s = quick(s, spec.theirs[i], 0); if (s.view.status === 'active') ourHalf(i); }
  }
  return s;
}
/** Three finished games (2 wins, 1 loss) for the Season and Games views, oldest first. */
export const SEASON_GAMES: SeasonGameSpec[] = [
  { id: 'season-1', opponent: 'Riverside Rally', date: '2026-11-04', side: 'home', ours: [['1B', '2B', 'HRI'], ['HRI', 'BB', '1B', '1B'], ['1B', 'groundout']], theirs: [1, 0, 1] },
  { id: 'season-2', opponent: 'Lakeview Lumber', date: '2026-11-08', side: 'away', ours: [['1B', '1B', '3B', 'HRI'], ['BB', '2B'], ['1B']], theirs: [1, 0, 2] },
  { id: 'season-3', opponent: 'Harbour Hawks', date: '2026-11-12', side: 'home', ours: [['2B', '1B', '1B'], ['K', 'HRI'], ['BB', 'BB', '1B']], theirs: [3, 2, 1] },
];
