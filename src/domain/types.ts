// Schema 4 / diamond-v4 domain contracts (v0.5). Frozen contracts: schema 3 in src/frozen/v04, schema 1/2 in src/frozen/v03.
export type Side = 'home' | 'away';
export type Half = 'top' | 'bottom';
export type Base = 1 | 2 | 3;
export type Destination = Base | 'home' | 'out';
/** HR = fence HR, HR(F), dead-ball award. HRI = inside-the-park, live ball. XFR = excess-fence / umpire ruling.
 *  v0.5: 'airout' covers fly / line / pop outs; a sacrifice fly is DERIVED (never a button) and the line-drive DP is just a caught ball plus a runner out. */
export type Outcome = '1B' | '2B' | '3B' | 'HR' | 'HRI' | 'BB' | 'airout' | 'groundout' | 'K' | 'GIDP' | 'IFF' | 'FC' | 'ROE' | 'XFR';
export type CaughtKind = 'fly' | 'line' | 'pop';
export type CaughtBy = 'outfield' | 'infield';
/** Failure-to-retouch after a catch: doubled off (could not get back in time) or left early (out on appeal). Both are appeal outs at the source base. */
export type AppealKind = 'doubled-off' | 'left-early';
export type OutKind = 'force' | 'tag' | 'batter-before-first' | 'caught' | 'strikeout' | 'infield-fly' | 'appeal' | 'ruling';
export type AdvanceCause = 'batted-ball' | 'tag-up' | 'throw' | 'error' | 'award';
export type OutBase = Base | 'home';
export interface Eligibility<T> { value: T; enabled: boolean; reason: string }
export interface FielderChoiceAttempt { runnerId: string; explanation: string }
/** League batting-rule category entered by the scorer. Never inferred. Only used when a coed profile is enabled. */
export type RuleCategory = 'M' | 'F';
export interface Player { id: string; name: string; number: string; category?: RuleCategory }
export interface LineupSlot { slotId: string; playerId: string }
export interface LeagueRules { innings: number; runCap: number; openLastInning: boolean; outsPerHalf: 3 }

export type FieldStatus = 'confirmed' | 'proposed' | 'unconfirmed';
export type FenceMode = 'none' | 'unlimited' | 'fixed' | 'match' | 'unconfirmed';
export interface FenceRules {
  mode: FenceMode; total: number | null; initial: number | null; lead: number | null; label: string;
  scope: 'game' | 'half'; capException: boolean; walkoffException: boolean; penalty: 'unconfirmed' | 'dead-ball-out';
}
export interface AbsenceRules { policy: 'skip' | 'auto-out' | 'unresolved'; repeat: 'each-turn' | 'once'; stat: 'pending' | 'team-only' }
export interface CoedRules { enabled: boolean; trigger: 'male-before-female' | 'any-male'; femaleOptionOuts: number[] }
export interface TimeRules { minutes: number | null; expiry: 'finish-inning' | 'finish-pa' | 'hard-stop' }
export interface MercyRules { enabled: boolean; threshold: number | null; afterInning: number | null; homeLeadAfterTop: boolean; homeBattingEnds: boolean }
export interface GameplayRules {
  innings: number; runCap: number; openLastInning: boolean; fence: FenceRules; roeEnabled: boolean;
  absence: AbsenceRules; reentry: 'allowed' | 'not-allowed' | 'unconfirmed'; coed: CoedRules; time: TimeRules; mercy: MercyRules;
  calledScore: 'actual' | 'revert' | 'unconfirmed';
  /** v0.8.1: which catch can be a sacrifice fly. Absent on games started before v0.8.1, which keep the outfield-only rule they were scored with. */
  sacFly?: SacFlyRule;
  /** v0.9.3 (SK-11): courtesy runners. Absent on every profile and game before v0.9.3, and whenever the league does not allow them. */
  courtesy?: CourtesyRules;
}
/** v0.9.3 (SK-11): 'none' not allowed · 'unlimited' no limit · 'once' once per player per game · 'last-out' the player who made our last out.
 *  sameBatterOnce: the same courtesy runner may not run for the same player twice in a game. Limits are tracked and reported, never enforced. */
export type CourtesyPolicy = 'none' | 'unlimited' | 'once' | 'last-out';
export interface CourtesyRules { policy: CourtesyPolicy; sameBatterOnce: boolean }
/** 'outfield': an outfielder's catch only (official scoring 9.08(d)). 'any-fielder': any fielder's catch (SPN, USSSA). */
export type SacFlyRule = 'outfield' | 'any-fielder';
export type RuleField = 'innings' | 'runCap' | 'openLastInning' | 'fence' | 'fenceCount' | 'fencePenalty' | 'roe' | 'extraErrorRbi' | 'absence' | 'reentry' | 'coed' | 'time' | 'mercy' | 'calledScore' | 'sacFly';
export type ValueOrigin = 'profile' | 'global' | 'override';
export interface RuleSnapshot {
  profileId: string; profileVersion: number; profileName: string; provenance: string;
  fieldStatus: Record<RuleField, FieldStatus>; valueOrigins: Record<RuleField, ValueOrigin>;
  gameplay: GameplayRules; hash: string;
}
export interface StatSnapshot {
  label: 'strict' | 'custom'; extraErrorRbi: boolean; extraErrorRbiSelection: 'inherit' | 'on' | 'off'; roeRbi: 'none'; hash: string;
}
export interface ScoringPolicy { rbi: 'explicit'; sacrifices: 'derived-sf'; courtesyRunners: 'deferred'; historicalCorrections: 'lifo-unit-undo' }
export interface GameConfig {
  schema: 4; engine: 'diamond-v4';
  id: string; teamName: string; opponent: string; date: string; side: Side;
  roster: readonly Player[]; lineup: readonly LineupSlot[];
  rules: LeagueRules; policy: ScoringPolicy; league: RuleSnapshot; stat: StatSnapshot;
}

/** playerId: the player who reached base (shown on the diamond, keeps the batting slot). v0.9.3 (SK-11) runBy: the courtesy runner actually
 *  running for them (tracked as CR; the run is credited to playerId). Absent for every runner before v0.9.3 and whenever no courtesy runner was used. */
export interface Runner { id: string; playerId: string; runBy?: string }
export interface Movement { runnerId: string; to: Destination; outKind?: OutKind; outAt?: OutBase; wouldBeOutAt?: OutBase; forceBaseReached?: boolean; advanceCause?: AdvanceCause; appealKind?: AppealKind; rbi: boolean }
export interface ThirdOut { runnerId: string; countedRunIds: readonly string[] }
export type EndReason = 'three-outs' | 'run-cap' | 'walkoff' | 'quick-score-completed' | 'early';
export type CountEffect = 'none' | 'allowance' | 'contact' | 'unresolved';
export interface FenceRuling { note: string; countEffect: CountEffect }
export type GameEndReason = 'regulation' | 'called-last-inning' | 'time' | 'mercy' | 'umpire' | 'forfeit';
export type CreditField = 'PA' | 'AB' | 'H' | 'TB' | 'RBI';
export type PlayAction = {
  type: 'play'; outcome: Outcome; batterId: string; movements: readonly Movement[]; scoringOrder: readonly string[]; outOrder?: readonly string[];
  thirdOut?: ThirdOut; fcAttempt?: FielderChoiceAttempt; caughtKind?: CaughtKind; caughtBy?: CaughtBy; note?: string; observedBeforeThirdOutIds?: readonly string[];
  /** BB only: dead-ball award size derived from the rule snapshot (2 = coed BB2). */
  award?: 1 | 2;
  /** BB only: the following female-rule batter accepted an authorized walk (consumes the entitlement). */
  elected?: true;
  /** HR(F) only: an umpire confirmed a legal fence HR when the automated budget could not adjudicate it. */
  umpireOverride?: string;
  /** XFR only: observed umpire ruling for an over-limit / uncertain fence ball. */
  ruling?: FenceRuling;
};
export type ControlAction =
  | { type: 'runnerOut'; runnerId: string }
  | { type: 'opponentMode'; mode: 'live' | 'quick' }
  | { type: 'opponentRun'; amount: number }
  | { type: 'opponentOut'; reason?: 'over-limit-hr' }
  /** v0.5: one opponent fence HR with the runs it scored (1 = solo … 4 = grand slam); the fence limit is enforced for the opponent too. */
  | { type: 'opponentFence'; runs: number; umpireOverride?: string }
  | { type: 'quickScore'; runs: number; fenceHR: number | null }
  | { type: 'fenceReconcile'; side: 'us' | 'opponent'; inning: number; half: Half; count: number; note: string }
  /** v1.1 (B-227, D-72): the correct total of the opponent's runs in one completed half, with the reason. Appended after the fact;
   *  the original entries stay in the log. Our own runs are corrected only through the plays. */
  | { type: 'opponentRunsCorrection'; inning: number; runs: number; note: string }
  | { type: 'endHalf'; reason: EndReason; note?: string }
  | { type: 'substitute'; slotId: string; playerId: string; note?: string }
  /** B-221 (#45): move an unplayed slot down the in-game batting order (position is 1-based). */
  | { type: 'lineupMove'; slotId: string; position: number }
  /** B-221 (#45): a bench player joins as a new slot at the bottom before the lineup turns over. */
  | { type: 'lineupAdd'; slotId: string; playerId: string; note?: string }
  /** v0.9.3 (SK-11): playerId runs for the runner on base (not a substitution). Only when the game's league rules allow courtesy runners. */
  | { type: 'courtesyRunner'; runnerId: string; playerId: string; note?: string }
  | { type: 'availability'; slotId: string; available: boolean; reason?: string }
  | { type: 'slotSkip'; slotId: string; note?: string }
  | { type: 'absentOut'; slotId: string; note?: string }
  | { type: 'coedChoice'; choice: 'bat' }
  | { type: 'declareFinal'; inning: number; scope: 'current' | 'next'; open: boolean; reason?: string }
  | { type: 'timer'; op: 'start' | 'pause' | 'resume' | 'adjust'; minutes?: number; reason?: string }
  | { type: 'statResolve'; targetId: string; playerId: string; values: Partial<Record<CreditField, number>>; basis: string }
  | { type: 'endGame'; reason: GameEndReason; treatment: 'actual' | 'revert'; note?: string };
export interface GroupChild { id: string; action: PlayAction | Extract<ControlAction, { type: 'coedChoice' }> }
export type Action = PlayAction | ControlAction | { type: 'group'; label: string; children: readonly GroupChild[] } | { type: 'undo'; targetId: string };
export type Command = Action & { eventId: string; expectedVersion: number; at: string };
export interface GameEvent { id: string; at: string; action: Action }

export interface PlayerStats {
  PA: number; AB: number; H: number; '2B': number; '3B': number; BB: number; TB: number; R: number; RBI: number; SF: number; GIDP: number;
  HR_F: number; HR_I: number; BB2: number;
}
export interface Activity { BB2: number; electedBB: number; skips: number; autoOuts: number; subsIn: number }
/** v0.9.3 (SK-11): one courtesy runner, as recorded; checks are the league-limit notes recorded with it (empty when within the rules). */
export interface CourtesyUse { unitId: string; runnerId: string; forPlayerId: string; byPlayerId: string; base: Base; inning: number; half: Half; checks: readonly string[] }
export interface PendingCredit { unitId: string; playerId: string; fields: readonly CreditField[]; reason: string; maxRbi: number; inning: number; half: Half }
export interface InningScore { us: number | null; opponent: number | null; usEnded: boolean; opponentEnded: boolean }
export interface FenceHalf { inning: number; half: Half; side: 'us' | 'opponent'; credited: number | null; allowance: number | null; contacts: number }
export interface CoedEntitlement { originId: string; slotId: string; playerId: string; outs: number; status: 'pending' | 'consumed' | 'expired'; detail: string }
export interface TimerState { startedAt: string | null; pausedAt: string | null; pausedMs: number; adjustMs: number; minutes: number | null }
export interface ControlState {
  scheduledFinal: number; finalInning: number; finalOpen: boolean;
  declared?: { inning: number; scope: 'current' | 'next'; open: boolean; reason: string; declaredIn: { inning: number; half: Half } };
  timer: TimerState;
  ended?: { reason: GameEndReason; treatment: 'actual' | 'revert'; note?: string; official: { us: number; opponent: number }; officialCutoff: number };
}
export interface UnitSummary {
  id: string; kind: string; inning: number; half: Half; side: 'us' | 'opponent';
  text: string; detail: string; outsAfter: number | null; halfRunsAfter: number; scoreAfter: { us: number; opponent: number };
  credited: number; rbi: number; labels: readonly string[]; playerIds: readonly string[];
}
export interface ViewState {
  inning: number; half: Half; status: 'active' | 'complete'; completionReason?: string;
  score: { us: number; opponent: number }; innings: readonly InningScore[];
  outs: number | null; bases: Readonly<Partial<Record<Base, Runner>>>;
  /** B-221 (#45): the in-game batting order (slots may move or be added); config.lineup stays the frozen starting order. */
  order: readonly LineupSlot[];
  cursor: number; membership: Readonly<Record<string, string>>; availability: Readonly<Record<string, { available: boolean; reason: string }>>;
  autoOuts: Readonly<Record<string, number>>; everInLineup: readonly string[]; departed: readonly string[];
  halfRuns: number; halfUnits: number; opponentMode: 'quick' | 'live'; quickScoreRecorded: boolean;
  stopReason?: Exclude<EndReason, 'early'>; stats: Readonly<Record<string, PlayerStats>>; activity: Readonly<Record<string, Activity>>;
  creditedRuns: Readonly<Record<string, readonly string[]>>; pending: readonly PendingCredit[];
  fence: readonly FenceHalf[]; entitlement?: CoedEntitlement; lastEntitlement?: CoedEntitlement;
  control: ControlState; officialStats?: Readonly<Record<string, PlayerStats>>;
  statsAtInning: Readonly<Record<number, Readonly<Record<string, PlayerStats>>>>;
  customLabels: readonly string[];
  /** v0.9.3 (SK-11): courtesy runners used in this game, and who made each of our team's outs (in order), for the league's limits. */
  courtesy?: readonly CourtesyUse[]; outsBy?: readonly string[];
  /** B-212: our team's plate appearances as replay saw them (derived from active events, never persisted). */
  plateAppearances?: readonly PlateAppearanceRecord[];
}
/** B-212: the credit fields a plate appearance record carries. R and BB2 are excluded: runs belong to the runner who reached, BB2 is a subset of BB. */
export type ClutchCreditField = 'PA' | 'AB' | 'H' | '2B' | '3B' | 'HR_F' | 'HR_I' | 'TB' | 'BB' | 'SF' | 'RBI' | 'GIDP';
/** B-212: one plate appearance of our team, as replay saw it. Derived, never persisted. */
export interface PlateAppearanceRecord {
  unitId: string;                 // the play's event id (group child id for grouped plays)
  kind: 'play' | 'absent-out';
  outcome?: Outcome;              // kind 'play' only
  batterId: string; inning: number; half: Half;
  outsBefore: number;
  basesBefore: Readonly<Partial<Record<Base, { runnerId: string; playerId: string }>>>;
  batterOut: boolean;
  countedRunIds: readonly string[];
  credit: Readonly<Record<ClutchCreditField, number>>;
  pending: readonly CreditField[];
}
export interface GameState { config: GameConfig; events: readonly GameEvent[]; version: number; view: ViewState; units: Readonly<Record<string, UnitSummary>> }
export interface EngineError { code: 'INVALID' | 'STALE' | 'DUPLICATE' | 'REPLAY_INVALID'; message: string }
export type ReplayResult = { ok: true; state: GameState } | { ok: false; error: EngineError };
export type TransitionResult = { ok: true; state: GameState } | { ok: false; state: GameState; error: EngineError };
export interface Participant { runner: Runner; from: 0 | Base; label: string }
export interface PlayProposal {
  outcome: Outcome; batterId: string; participants: readonly Participant[];
  movements: readonly Movement[]; scoringOrder: readonly string[]; outOrder?: readonly string[]; thirdOut?: ThirdOut; fcAttempt?: FielderChoiceAttempt;
  caughtKind?: CaughtKind; caughtBy?: CaughtBy; award?: 1 | 2; elected?: true; umpireOverride?: string; ruling?: FenceRuling; requiresConfirmation: boolean;
}
