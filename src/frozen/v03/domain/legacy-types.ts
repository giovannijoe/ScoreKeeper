export type Side = 'home' | 'away';
export type Half = 'top' | 'bottom';
export type Base = 1 | 2 | 3;
export type Destination = Base | 'home' | 'out';
export type Outcome = '1B' | '2B' | '3B' | 'HR' | 'BB' | 'flyout' | 'groundout' | 'lineout' | 'FC' | 'ROE';
export type OutKind = 'force' | 'tag' | 'batter-before-first';
export interface Player { id: string; name: string; number: string }
export interface LeagueRules { innings: number; runCap: number; openLastInning: boolean; outsPerHalf: 3 }
export interface ScoringPolicy {
  rbi: 'explicit'; sacrifices: 'ordinary-at-bat'; courtesyRunners: 'deferred'; historicalCorrections: 'latest-event-undo';
}
export interface GameConfig {
  id: string; teamName: string; opponent: string; date: string; side: Side;
  roster: readonly Player[]; rules: LeagueRules; policy: ScoringPolicy;
}
export interface Runner { id: string; playerId: string }
export interface Movement { runnerId: string; to: Destination; outKind?: OutKind; rbi: boolean }
export interface ThirdOut {
  runnerId: string;
  // Timing plays list only crossings adjudicated to precede the third out.
  countedRunIds: readonly string[];
}
export type EndReason = 'three-outs' | 'run-cap' | 'walkoff' | 'quick-score-completed' | 'early';
export type Action =
  | { type: 'play'; outcome: Outcome; batterId: string; movements: readonly Movement[]; scoringOrder: readonly string[]; thirdOut?: ThirdOut }
  | { type: 'runnerOut'; runnerId: string }
  | { type: 'opponentMode'; mode: 'live' }
  | { type: 'opponentRun'; amount: number }
  | { type: 'opponentOut' }
  | { type: 'quickScore'; runs: number }
  | { type: 'endHalf'; reason: EndReason; note?: string }
  | { type: 'undo'; targetId: string };
export type Command = Action & { eventId: string; expectedVersion: number; at: string };
export interface GameEvent { id: string; at: string; action: Action }
export interface PlayerStats {
  PA: number; AB: number; H: number; BB: number; TB: number; R: number; RBI: number;
}
export interface InningScore { us: number | null; opponent: number | null; usEnded: boolean; opponentEnded: boolean }
export interface ViewState {
  inning: number; half: Half; status: 'active' | 'complete'; completionReason?: string;
  score: { us: number; opponent: number }; innings: readonly InningScore[];
  outs: number | null; bases: Readonly<Partial<Record<Base, Runner>>>; battingIndex: number;
  halfRuns: number; opponentMode: 'quick' | 'live'; quickScoreRecorded: boolean;
  stopReason?: Exclude<EndReason, 'early'>; stats: Readonly<Record<string, PlayerStats>>;
  creditedRuns: Readonly<Record<string, readonly string[]>>;
}
export interface GameState { config: GameConfig; events: readonly GameEvent[]; version: number; view: ViewState }
export interface EngineError { code: 'INVALID' | 'STALE' | 'DUPLICATE' | 'REPLAY_INVALID'; message: string }
export type ReplayResult = { ok: true; state: GameState } | { ok: false; error: EngineError };
export type TransitionResult = { ok: true; state: GameState } | { ok: false; state: GameState; error: EngineError };
export interface Participant { runner: Runner; from: 0 | Base; label: string }
export interface PlayProposal {
  outcome: Outcome; batterId: string; participants: readonly Participant[];
  movements: readonly Movement[]; scoringOrder: readonly string[]; requiresConfirmation: boolean;
}
