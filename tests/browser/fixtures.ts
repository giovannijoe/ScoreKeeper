// Deterministic game fixtures for the browser suites. Every game is built by the real engine with fixed ids and timestamps,
// then loaded into the app through the real "Restore / open JSON backup" control (no app code is bypassed or mocked).
import { createGame } from '../../src/domain/engine.ts';
import { backupJson } from '../../src/domain/export.ts';
import type { GameState } from '../../src/domain/types.ts';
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
