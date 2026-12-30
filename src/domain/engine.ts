import type {
  Action, Activity, Base, Command, ControlAction, CourtesyUse, CreditField, EndReason, GameConfig, GameEvent, GameState, GroupChild, Half, InningScore,
  CaughtKind, ClutchCreditField, LineupSlot, Movement, Outcome, Participant, PendingCredit, PlateAppearanceRecord, PlayAction, PlayerStats, PlayProposal, ReplayResult, Runner, TransitionResult, UnitSummary, ViewState,
} from './types.ts';
import { awardDestinations, availableActions, capFor, defaultRbi, groundForceDP, HIT_BASES, isCaught, isOurHalf, requiredBatterKind, sacFlyEligible, sacFlyRuleOf, TIMING_KINDS, validatePlayRules } from './rules.ts';
import { bbAward, entitlementAfterBB2 } from './coed.ts';
import { absenceTreatment, allUnavailable, canAddLateArrival, canMoveDown, currentBatterId, dueSlot, entitlementStillDue, isAvailable, lineupTurnedOver, playerName } from './lineup.ts';
import { allowanceCount as allowanceCountFor, fenceGate, fenceHalf, fenceHeadroom } from './fence.ts';
import { gameplayProblems, verifySnapshotHashes } from './profiles.ts';
import { courtesyBlock, courtesyChecks, courtesyRulesOf, runnerLabel, runnerPerson } from './courtesy.ts';
export { availableActions, capFor, isOurHalf } from './rules.ts';

const BASES: readonly Base[] = [1, 2, 3];
export const DEFAULT_POLICY = Object.freeze({ rbi: 'explicit', sacrifices: 'derived-sf', courtesyRunners: 'deferred', historicalCorrections: 'lifo-unit-undo' } as const);
export const ENGINE = 'diamond-v4' as const;

class Invalid extends Error {}
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Invalid(message); }
function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  assert(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max, `${label} must be a whole number from ${min} to ${max}.`);
}
function text(value: unknown, label: string, max = 100): asserts value is string {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `${label} is required (maximum ${max} characters).`);
}
function optionalText(value: unknown, label: string, max = 300) { assert(value === undefined || (typeof value === 'string' && value.length <= max), `${label} must be text of at most ${max} characters.`); }
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
  return value;
}
const clone = <T>(value: T): T => structuredClone(value);
function validateConfig(config: GameConfig) {
  assert(config && typeof config === 'object', 'Missing game configuration.');
  assert(config.schema === 4 && config.engine === ENGINE, 'Unsupported schema: v0.5 games use schema 4 / diamond-v4.');
  text(config.id, 'Game ID'); text(config.teamName, 'Team name'); text(config.opponent, 'Opponent');
  assert(typeof config.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.date) && !Number.isNaN(Date.parse(config.date)) && new Date(config.date).toISOString().slice(0, 10) === config.date, 'Use a real YYYY-MM-DD game date.');
  assert(config.side === 'home' || config.side === 'away', 'Choose home or away.');
  assert(Array.isArray(config.roster) && config.roster.length >= 1 && config.roster.length <= 40, 'Use a roster of 1–40 players.');
  const ids = new Set<string>();
  for (const player of config.roster) {
    assert(player && typeof player === 'object', 'Invalid roster player.'); text(player.id, 'Player ID'); text(player.name, 'Player name');
    assert(typeof player.number === 'string' && player.number.length <= 12, 'Jersey numbers must be short text.');
    assert(player.category === undefined || player.category === 'M' || player.category === 'F', 'Rule category must be M-rule, F-rule or not entered.');
    assert(!ids.has(player.id), 'Roster player IDs must be unique.'); ids.add(player.id);
  }
  assert(Array.isArray(config.lineup) && config.lineup.length >= 1 && config.lineup.length <= 30, 'Use a batting order of 1–30 slots.');
  // v0.5: a coed game needs M or F on every player so the walk rule is applied, never guessed.
  assert(!config.league?.gameplay?.coed?.enabled || config.roster.every(p => p.category === 'M' || p.category === 'F'), 'Coed game: mark every player M or F on the lineup card.');
  const slots = new Set<string>(), occupants = new Set<string>();
  for (const slot of config.lineup) {
    text(slot?.slotId, 'Slot ID'); assert(!slots.has(slot.slotId), 'Slot IDs must be unique.'); slots.add(slot.slotId);
    assert(ids.has(slot.playerId) && !occupants.has(slot.playerId), 'Each lineup slot needs a distinct roster player.'); occupants.add(slot.playerId);
  }
  assert(config.league && typeof config.league === 'object' && config.league.gameplay && config.stat, 'Missing frozen rule / stat snapshots.');
  const problems = gameplayProblems(config.league.gameplay); assert(!problems.length, problems[0]);
  assert(verifySnapshotHashes(config.league, config.stat), 'Rule or stat snapshot fingerprint mismatch: the frozen snapshot was altered.');
  const g = config.league.gameplay;
  assert(config.rules && config.rules.innings === g.innings && config.rules.runCap === g.runCap && config.rules.openLastInning === g.openLastInning && config.rules.outsPerHalf === 3, 'Basic play rules must mirror the frozen snapshot.');
  assert(config.policy && Object.entries(DEFAULT_POLICY).every(([key, value]) => config.policy[key as keyof typeof DEFAULT_POLICY] === value), 'Unsupported scoring policy.');
  assert((config.stat.label === 'custom') === config.stat.extraErrorRbi && config.stat.roeRbi === 'none', 'Stat policy label must match its resolved choices.');
}
export function zeroStats(): PlayerStats { return { PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, BB: 0, TB: 0, R: 0, RBI: 0, SF: 0, GIDP: 0, HR_F: 0, HR_I: 0, BB2: 0 }; }
const zeroActivity = (): Activity => ({ BB2: 0, electedBB: 0, skips: 0, autoOuts: 0, subsIn: 0 });
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type MutableView = Omit<Mutable<ViewState>, 'bases' | 'innings' | 'stats' | 'activity' | 'creditedRuns' | 'order' | 'membership' | 'availability' | 'autoOuts' | 'everInLineup' | 'departed' | 'pending' | 'fence' | 'statsAtInning' | 'customLabels' | 'courtesy' | 'outsBy' | 'plateAppearances'> & {
  bases: Partial<Record<Base, Runner>>; innings: InningScore[]; stats: Record<string, PlayerStats>; activity: Record<string, Activity>;
  order: LineupSlot[];
  creditedRuns: Record<string, readonly string[]>; membership: Record<string, string>; availability: Record<string, { available: boolean; reason: string }>;
  autoOuts: Record<string, number>; everInLineup: string[]; departed: string[]; pending: PendingCredit[]; fence: Mutable<ViewState['fence'][number]>[];
  statsAtInning: Record<number, Record<string, PlayerStats>>; customLabels: string[];
  courtesy: CourtesyUse[]; outsBy: string[];
  plateAppearances: Mutable<PlateAppearanceRecord>[];
};
/** B-212: credit fields carried by a plate appearance record. */
const CLUTCH_FIELDS: readonly ClutchCreditField[] = ['PA', 'AB', 'H', '2B', '3B', 'HR_F', 'HR_I', 'TB', 'BB', 'SF', 'RBI', 'GIDP'];
const clutchCredit = (after: PlayerStats, before?: PlayerStats): Record<ClutchCreditField, number> =>
  Object.fromEntries(CLUTCH_FIELDS.map(f => [f, after[f] - (before ? before[f] : after[f])])) as Record<ClutchCreditField, number>;
const basesSnapshot = (bases: Partial<Record<Base, Runner>>): PlateAppearanceRecord['basesBefore'] =>
  Object.fromEntries(BASES.flatMap(b => bases[b] ? [[b, { runnerId: bases[b]!.id, playerId: bases[b]!.playerId }]] : []));
function initialView(config: GameConfig): MutableView {
  const g = config.league.gameplay;
  const view: MutableView = {
    inning: 1, half: 'top', status: 'active', score: { us: 0, opponent: 0 },
    innings: Array.from({ length: g.innings }, () => ({ us: null, opponent: null, usEnded: false, opponentEnded: false })),
    outs: null, bases: {}, order: config.lineup.map(s => ({ ...s })), cursor: 0, membership: Object.fromEntries(config.lineup.map(s => [s.slotId, s.playerId])), availability: {}, autoOuts: {},
    everInLineup: config.lineup.map(s => s.playerId), departed: [], halfRuns: 0, halfUnits: 0, opponentMode: 'live', quickScoreRecorded: false,
    stats: Object.create(null) as Record<string, PlayerStats>, activity: Object.create(null) as Record<string, Activity>, creditedRuns: Object.create(null) as Record<string, readonly string[]>,
    pending: [], fence: [], control: { scheduledFinal: g.innings, finalInning: g.innings, finalOpen: g.openLastInning, timer: { startedAt: null, pausedAt: null, pausedMs: 0, adjustMs: 0, minutes: g.time.minutes } },
    statsAtInning: {}, customLabels: [], courtesy: [], outsBy: [], plateAppearances: [],
  };
  for (const player of config.roster) { view.stats[player.id] = zeroStats(); view.activity[player.id] = zeroActivity(); }
  beginHalf(config, view);
  return view;
}
function beginHalf(config: GameConfig, view: MutableView) {
  const ours = isOurHalf(config, view);
  // v0.5: the opponent half defaults to live tracking (+Run / +Out / Fence HR); Quick Score stays one tap away at the start of the half.
  view.outs = 0; view.bases = {}; view.halfRuns = 0; view.halfUnits = 0;
  view.opponentMode = 'live'; view.quickScoreRecorded = false; delete view.stopReason;
  while (view.innings.length < view.inning) view.innings.push({ us: null, opponent: null, usEnded: false, opponentEnded: false });
  view.innings[view.inning - 1][ours ? 'us' : 'opponent'] = 0;
  if (config.league.gameplay.fence.mode !== 'none') view.fence.push({ inning: view.inning, half: view.half, side: ours ? 'us' : 'opponent', credited: 0, allowance: 0, contacts: 0 });
}
function playable(view: MutableView) {
  assert(view.status === 'active', 'The game is complete. Reopen it (undo End Game) to correct it.');
  assert(!view.stopReason, 'This half-inning is stopped. Confirm End Half-Inning or undo; no more scoring is allowed.');
}
const homeAway = (config: GameConfig, view: Pick<ViewState, 'score'>) => ({ home: config.side === 'home' ? view.score.us : view.score.opponent, away: config.side === 'away' ? view.score.us : view.score.opponent });
function updateStop(config: GameConfig, view: MutableView) {
  const cap = capFor(config, view), { home, away } = homeAway(config, view);
  if (view.half === 'bottom' && view.inning >= view.control.finalInning && home > away) view.stopReason = 'walkoff';
  else if (view.outs === 3) view.stopReason = 'three-outs';
  else if (cap !== null && view.halfRuns >= cap) view.stopReason = 'run-cap';
}
function addRuns(config: GameConfig, view: MutableView, runs: number) {
  const key = isOurHalf(config, view) ? 'us' : 'opponent';
  view.halfRuns += runs; view.score[key] += runs; view.innings[view.inning - 1][key] = view.halfRuns;
}
function validateBases(config: GameConfig, view: Pick<ViewState, 'bases'>) {
  const players = new Set<string>(), runnerIds = new Set<string>();
  for (const base of BASES) {
    const runner = view.bases[base]; if (!runner) continue;
    assert(config.roster.some(p => p.id === runner.playerId), 'An active runner has an unknown player identity.');
    assert(!players.has(runner.playerId) && !runnerIds.has(runner.id), 'A runner cannot occupy multiple bases.');
    players.add(runner.playerId); runnerIds.add(runner.id);
    // v0.9.3 (SK-11): the courtesy runner is a person on base too.
    if (runner.runBy !== undefined) {
      assert(config.roster.some(p => p.id === runner.runBy), 'A courtesy runner has an unknown player identity.');
      assert(!players.has(runner.runBy), 'A runner cannot occupy multiple bases.'); players.add(runner.runBy);
    }
  }
}
function participants(config: GameConfig, view: ViewState | MutableView, eventId: string): Participant[] {
  validateBases(config, view);
  const batterId = currentBatterId(config, view), batter = config.roster.find(p => p.id === batterId)!;
  assert(!Object.values(view.bases).some(runner => runner?.playerId === batterId), 'The current batter is already an active runner on base. Replace the slot occupant or resolve the lineup.');
  const running = BASES.find(base => view.bases[base]?.runBy === batterId);
  assert(running === undefined, `${playerName(config, batterId)} is running as a courtesy runner on ${running}B. Record another courtesy runner for that base, or resolve the lineup.`);
  const result: Participant[] = [{ runner: { id: `${eventId}:b`, playerId: batterId }, from: 0, label: `${batter.name} #${batter.number} · batter` }];
  for (const base of BASES) {
    const runner = view.bases[base];
    if (runner) {
      const player = config.roster.find(p => p.id === runner.playerId)!, by = runner.runBy ? config.roster.find(p => p.id === runner.runBy) : undefined;
      result.push({ runner, from: base, label: by ? `${by.name} #${by.number} (CR for ${player.name}) · on ${base}B` : `${player.name} #${player.number} · on ${base}B` });
    }
  }
  return result;
}
export interface ProposeOptions { umpireOverride?: boolean; elected?: boolean; caught?: CaughtKind }
/** v0.5 confirm-screen audit: a play opens Review only when the scorer must supply a fact the app cannot infer.
 *  Dead-ball plays (K, BB, HR(F)) and HR(I) (everyone scores by definition) never need it; outs with nobody on or with two out never need it. */
export function needsConfirmation(state: GameState, outcome: Outcome, options: ProposeOptions = {}): boolean {
  const v = state.view, runners = Object.keys(v.bases).length, outs = v.outs ?? 0;
  if (options.umpireOverride || ['FC', 'ROE', 'IFF', 'XFR'].includes(outcome)) return true;
  if (['K', 'BB', 'HR', 'HRI'].includes(outcome)) return false;
  if (outcome === 'airout' || outcome === 'groundout') return runners > 0 && outs < 2;
  if (outcome === 'GIDP') return !!(v.bases[2] || v.bases[3]);
  return runners > 0; // 1B / 2B / 3B: runner advancement is a live-ball observation
}
export function proposePlay(state: GameState, outcome: Outcome, eventId: string, options: ProposeOptions = {}): PlayProposal {
  const eligibility = availableActions(state, { umpireOverride: options.umpireOverride }).find(a => a.value === outcome);
  assert(eligibility?.enabled, eligibility?.reason ?? 'Unknown play.'); text(eventId, 'Event ID');
  const list = participants(state.config, state.view, eventId);
  const lead = [...list].filter(p => p.from > 0).sort((a, b) => b.from - a.from)[0];
  const target = list.find(p => p.from === 1) ?? lead;
  const award = outcome === 'BB' ? (options.elected ? 1 : bbAward(state.config, state.view).award) : undefined;
  const awards = award ? awardDestinations(list, award) : undefined;
  const outs = state.view.outs ?? 0;
  const forced = (from: number) => from > 0 && Array.from({ length: from }, (_, i) => i).every(base => list.some(p => p.from === base));
  const movements: Movement[] = list.map(p => {
    const required = p.from === 0 ? requiredBatterKind(outcome) : undefined;
    if (required) return { runnerId: p.runner.id, to: 'out', outKind: required, outAt: 1, rbi: false };
    if (outcome === 'XFR') return p.from === 0 ? { runnerId: p.runner.id, to: 'out', outKind: 'ruling', outAt: 1, rbi: false } : { runnerId: p.runner.id, to: p.from as Base, rbi: false };
    if (outcome === 'GIDP' && p.from === 1) return { runnerId: p.runner.id, to: 'out', outKind: 'force', outAt: 2, rbi: false };
    if (outcome === 'HR') return { runnerId: p.runner.id, to: 'home', rbi: true };
    if (outcome === 'HRI') return { runnerId: p.runner.id, to: 'home', ...(p.from > 0 ? { advanceCause: 'batted-ball' as const } : {}), rbi: true };
    if (awards) { const to = awards.get(p.runner.id)!; return { runnerId: p.runner.id, to, rbi: to === 'home' }; }
    // Productive ground out: forced runners move up one base (with fewer than two out); everyone else holds.
    if (outcome === 'groundout' && outs < 2 && forced(p.from)) { const to = p.from === 3 ? 'home' as const : (p.from + 1) as Base; return { runnerId: p.runner.id, to, rbi: to === 'home' }; }
    if (['airout', 'K', 'IFF', 'groundout', 'GIDP'].includes(outcome)) return { runnerId: p.runner.id, to: p.from as Base, rbi: false };
    if (outcome === 'FC') {
      if (p === target) return { runnerId: p.runner.id, to: 'out', outKind: p.from === 1 ? 'force' : 'tag', outAt: p.from === 3 ? 'home' : (p.from + 1) as Base, rbi: false };
      return { runnerId: p.runner.id, to: p.from === 0 ? 1 : p.from as Base, rbi: false };
    }
    const destination = p.from + (HIT_BASES[outcome] ?? 1);
    const to = destination >= 4 ? 'home' : destination as Base;
    // v0.5: a runner moving on a clean hit is pre-marked “on the hit” (visible and editable to throw / error in Review).
    return { runnerId: p.runner.id, to, ...(p.from > 0 && HIT_BASES[outcome] ? { advanceCause: 'batted-ball' as const } : {}), rbi: outcome !== 'ROE' && to === 'home' };
  });
  const outOrder = movements.filter(m => m.to === 'out').map(m => m.runnerId);
  if (outcome === 'GIDP') outOrder.reverse();
  const scoringOrder = list.filter(p => movements.find(m => m.runnerId === p.runner.id)?.to === 'home').sort((a, b) => b.from - a.from).map(p => p.runner.id);
  const caught = isCaught(outcome) ? (options.caught ?? 'fly') : undefined;
  return freeze({ outcome, batterId: currentBatterId(state.config, state.view), participants: list, movements, outOrder, scoringOrder,
    ...(outOrder.length && outs + outOrder.length === 3 ? { thirdOut: { runnerId: outOrder.at(-1)!, countedRunIds: [] } } : {}),
    ...(outcome === 'FC' ? { fcAttempt: { runnerId: target.runner.id, explanation: 'Defense chose this preceding runner instead of retiring the batter; scorer confirms FC, not a hit.' } } : {}),
    ...(caught ? { caughtKind: caught, caughtBy: caught === 'pop' ? 'infield' as const : 'outfield' as const } : {}),
    ...(award ? { award } : {}), ...(options.elected ? { elected: true as const } : {}), ...(options.umpireOverride ? { umpireOverride: '' } : {}),
    requiresConfirmation: needsConfirmation(state, outcome, options) });
}
// ---------- narrative ----------
const OUTCOME_TEXT: Record<Outcome, string> = { '1B': 'single', '2B': 'double', '3B': 'triple', HR: 'fence HR', HRI: 'inside-the-park HR', BB: 'walk', airout: 'caught out', groundout: 'ground out', K: 'strikeout', GIDP: 'ground force DP', IFF: 'infield fly', FC: 'fielder’s choice', ROE: 'reached on error', XFR: 'umpire fence ruling' };
// The existing default 'fly' code also represents unclassified catches from the Caught button.
const CAUGHT_TEXT = { fly: 'caught out', line: 'line out', pop: 'pop out' } as const;
const KIND_TEXT: Record<string, string> = { force: 'force', tag: 'tag', appeal: 'appeal', ruling: 'umpire ruling', caught: 'caught', strikeout: 'strikeout', 'infield-fly': 'infield fly', 'batter-before-first': 'out at 1B' };
const CAUSE_TEXT: Record<string, string> = { 'batted-ball': 'on the hit', 'tag-up': 'on tag-up', throw: 'on throw', error: 'on error', award: 'on umpire award' };
const destText = (to: Movement['to'] | Movement['outAt']) => to === 'home' ? 'home' : `${to}B`;
const outsText = (outs: number | null) => outs === null ? 'outs untracked' : `${outs} out${outs === 1 ? '' : 's'}`;
const runsText = (runs: number) => `${runs} run${runs === 1 ? '' : 's'} this half`;
/** Plain baseball/softball wording for a runner retired on the play (v0.5). */
function runnerOutText(who: string, m: Movement, caught: boolean): string {
  if (m.outKind === 'appeal') return m.appealKind === 'doubled-off' ? `${who} doubled off at ${destText(m.outAt)}` : m.appealKind === 'left-early' ? `${who} left early — out on appeal at ${destText(m.outAt)}` : `${who} out on appeal at ${destText(m.outAt)} (failed to retouch)`;
  if (m.outKind === 'tag' && caught) return `${who} thrown out advancing to ${destText(m.outAt)}`;
  if (m.outKind === 'force') return `${who} forced out at ${destText(m.outAt)}`;
  return `${who} out at ${destText(m.outAt)} (${KIND_TEXT[m.outKind ?? 'tag']})`;
}
function summary(config: GameConfig, view: MutableView, id: string, kind: string, text: string, extras: Partial<UnitSummary> = {}): UnitSummary {
  return { id, kind, inning: view.inning, half: view.half, side: isOurHalf(config, view) ? 'us' : 'opponent', text, detail: '', outsAfter: view.outs, halfRunsAfter: view.halfRuns, scoreAfter: { ...view.score }, credited: 0, rbi: 0, labels: [], playerIds: [], ...extras };
}
// ---------- plays ----------
function stateOf(config: GameConfig, view: MutableView): GameState { return { config, events: [], version: 0, view: view as unknown as ViewState, units: {} }; }
function expireEntitlement(view: MutableView, detail: string) {
  if (view.entitlement?.status === 'pending') { view.lastEntitlement = { ...view.entitlement, status: 'expired', detail }; delete view.entitlement; }
}
function applyPlay(config: GameConfig, view: MutableView, id: string, action: PlayAction): UnitSummary {
  playable(view); assert(isOurHalf(config, view), 'Record the opponent using Quick Score or Live mode.');
  const batterId = currentBatterId(config, view); assert(action.batterId === batterId, 'The batter no longer matches the lineup.');
  const list = participants(config, view, id);
  const proposal: PlayProposal = { ...action, participants: list, requiresConfirmation: true };
  const error = validatePlayRules(stateOf(config, view), proposal, action); assert(!error, error ?? 'Invalid play.');
  const g = config.league.gameplay, outs = action.movements.filter(m => m.to === 'out');
  const outsBefore = view.outs ?? 0, outCount = outsBefore + outs.length;
  let countable = [...action.scoringOrder];
  if (outCount === 3) {
    const third = action.movements.find(m => m.runnerId === action.thirdOut!.runnerId)!;
    countable = TIMING_KINDS.includes(third.outKind!) ? [...action.thirdOut!.countedRunIds] : [];
  }
  const fenceExempt = action.outcome === 'HR';
  const cap = fenceExempt && g.fence.capException ? null : capFor(config, view);
  let limit = cap === null ? countable.length : Math.max(0, cap - view.halfRuns);
  const walkoff = config.side === 'home' && view.half === 'bottom' && view.inning >= view.control.finalInning;
  const clampWinner = walkoff && !(fenceExempt && g.fence.walkoffException);
  if (clampWinner) limit = Math.min(limit, Math.max(0, view.score.opponent - view.score.us + 1));
  const credited = countable.slice(0, limit);
  // v0.5: a sacrifice fly is derived, never chosen: < 2 out before the play, outfield catch, and a run actually counts (another runner retired on the play does not remove it).
  const sacFly = sacFlyEligible(outsBefore, action, sacFlyRuleOf(config)) && credited.length > 0;
  let hit = HIT_BASES[action.outcome] ?? 0;
  if (clampWinner && hit && credited.length > view.score.opponent - view.score.us) {
    const winning = list.find(p => p.runner.id === credited.at(-1))!;
    hit = Math.min(hit, 4 - winning.from);
  }
  // Coed entitlement: consumed by an authorized walk, otherwise the entitled batter's turn has started.
  if (view.entitlement?.status === 'pending' && view.entitlement.playerId === batterId) {
    if (action.elected) { view.lastEntitlement = { ...view.entitlement, status: 'consumed', detail: 'accepted the authorized walk' }; delete view.entitlement; }
    else expireEntitlement(view, 'turn started without an authorized walk');
  } else if (view.entitlement?.status === 'pending') expireEntitlement(view, 'an intervening turn was recorded');
  const s = view.stats[batterId], labels: string[] = [];
  const basesBefore = basesSnapshot(view.bases), prior = { ...s }; // B-212: situation before the play
  s.PA += 1;
  const pending: CreditField[] = [];
  if (action.outcome === 'BB') {
    s.BB += 1;
    if (action.award === 2) { s.BB2 += 1; view.activity[batterId].BB2 += 1; labels.push('BB2'); }
    if (action.elected) { view.activity[batterId].electedBB += 1; labels.push('authorized walk'); }
  } else if (sacFly) { s.SF += 1; labels.push('sacrifice fly'); }
  else if (action.outcome === 'XFR') {
    const batterOut = action.movements.find(m => m.runnerId === list[0].runner.id)?.to === 'out';
    if (g.fence.penalty === 'dead-ball-out' && batterOut) { s.AB += 1; labels.push('profile penalty: dead-ball out'); }
    else pending.push('AB', 'H', 'TB');
  } else s.AB += 1;
  if (hit) {
    s.H += 1; s.TB += hit;
    if (hit === 2) s['2B'] += 1;
    if (hit === 3) s['3B'] += 1;
    if (action.outcome === 'HR' && hit === 4) s.HR_F += 1;
    if (action.outcome === 'HRI' && hit === 4) s.HR_I += 1;
  }
  const dp = groundForceDP(proposal, action);
  if (dp) s.GIDP += 1;
  let rbi = 0;
  for (const runnerId of credited) {
    const actor = list.find(p => p.runner.id === runnerId)!, m = action.movements.find(m => m.runnerId === runnerId)!;
    view.stats[actor.runner.playerId].R += 1; // v0.9.3 (SK-11): in slowpitch the run belongs to the player who reached, never to a courtesy runner (tracked as CR)
    if (action.outcome !== 'XFR' && m.rbi) {
      rbi += 1;
      if ((m.advanceCause === 'throw' || m.advanceCause === 'error') && config.stat.extraErrorRbi) labels.push('custom extra throw/error RBI');
    }
  }
  if (action.outcome === 'XFR' && credited.length) pending.push('RBI');
  s.RBI += rbi;
  view.plateAppearances.push({ unitId: id, kind: 'play', outcome: action.outcome, batterId, inning: view.inning, half: view.half, outsBefore, basesBefore,
    batterOut: action.movements.find(m => m.runnerId === list[0].runner.id)?.to === 'out', countedRunIds: credited, credit: clutchCredit(s, prior), pending: [...pending] });
  if (pending.length) view.pending.push({ unitId: id, playerId: batterId, fields: pending, reason: 'Umpire fence ruling: league statistical treatment not confirmed.', maxRbi: credited.length, inning: view.inning, half: view.half });
  if (labels.includes('custom extra throw/error RBI') && !view.customLabels.includes('custom extra throw/error RBI')) view.customLabels.push('custom extra throw/error RBI');
  view.creditedRuns[id] = credited;
  const fence = fenceHalf(view, view.inning, view.half) as MutableView['fence'][number] | undefined;
  if (fence && action.outcome === 'HR') { fence.credited = (fence.credited ?? 0) + 1; if (fence.allowance !== null) fence.allowance += 1; if (action.umpireOverride) labels.push('umpire-confirmed fence HR'); }
  if (fence && action.outcome === 'XFR' && action.ruling) {
    const effect = action.ruling.countEffect;
    if (effect !== 'none') fence.contacts += 1;
    if (effect === 'allowance' && fence.allowance !== null) fence.allowance += 1;
    if (effect === 'unresolved') fence.allowance = null;
  }
  const before = { bases: view.bases };
  view.bases = {};
  for (const m of action.movements) if (typeof m.to === 'number') view.bases[m.to] = list.find(p => p.runner.id === m.runnerId)!.runner;
  validateBases(config, view); view.outs = outCount; view.cursor = (view.cursor + 1) % view.order.length; view.halfUnits += 1;
  for (const runnerId of action.outOrder ?? outs.map(m => m.runnerId)) { const actor = list.find(p => p.runner.id === runnerId); if (actor && outs.some(m => m.runnerId === runnerId)) view.outsBy.push(runnerPerson(actor.runner)); }
  addRuns(config, view, credited.length); updateStop(config, view);
  if (action.outcome === 'BB' && action.award === 2 && !action.elected) {
    const entitlement = entitlementAfterBB2(config, view, id);
    if (entitlement) { view.entitlement = entitlement; labels.push('coed option pending'); }
  }
  void before;
  // narrative
  const name = (pid: string) => playerName(config, pid);
  const batterMove = action.movements.find(m => m.runnerId === list[0].runner.id)!;
  let head = `${name(batterId)} — ${action.outcome === 'BB' ? action.elected ? 'coed walk (chose first base)' : action.award === 2 ? 'two-base walk (coed BB2)' : 'walk' : action.outcome === 'airout' ? CAUGHT_TEXT[action.caughtKind ?? 'fly'] : OUTCOME_TEXT[action.outcome]}`;
  if (sacFly) head += ' — sacrifice fly';
  else if (action.outcome === 'airout' && action.caughtBy === 'infield' && sacFlyRuleOf(config) === 'outfield' && credited.length && outsBefore < 2) head += ' (infield catch: not a sacrifice fly)';
  if (action.outcome === 'HR' && action.umpireOverride) head += ' (umpire-confirmed)';
  if (HIT_BASES[action.outcome] && hit && hit < HIT_BASES[action.outcome]!) head += ` (credited as ${['', 'single', 'double', 'triple'][hit]} — winning-run limit)`;
  const parts: string[] = [];
  if (HIT_BASES[action.outcome] && batterMove.to !== 'out' && batterMove.to !== 'home' && batterMove.advanceCause) parts.push(`${name(batterId)} to ${destText(batterMove.to)} ${CAUSE_TEXT[batterMove.advanceCause]}`);
  if (batterMove.to === 'out' && !requiredBatterKind(action.outcome)) parts.push(`${name(batterId)} out at ${destText(batterMove.outAt)} (${KIND_TEXT[batterMove.outKind ?? 'tag']})`);
  for (const p of [...list].filter(p => p.from > 0).sort((a, b) => b.from - a.from)) {
    const m = action.movements.find(m => m.runnerId === p.runner.id)!;
    const who = runnerLabel(config, p.runner);
    if (m.to === 'out') parts.push(runnerOutText(who, m, isCaught(action.outcome)));
    else if (m.to === 'home') parts.push(credited.includes(p.runner.id) ? `${who} scores${m.advanceCause && !['batted-ball'].includes(m.advanceCause) && !['HR', 'BB'].includes(action.outcome) ? ` ${CAUSE_TEXT[m.advanceCause]}` : ''}` : `${who} crosses — not counted`);
    else if (m.to !== p.from) parts.push(`${who} to ${destText(m.to)}${m.advanceCause ? ` ${CAUSE_TEXT[m.advanceCause]}` : ''}`);
  }
  if (batterMove.to === 'home' && !['HR', 'HRI'].includes(action.outcome)) parts.push(credited.includes(list[0].runner.id) ? `${name(batterId)} scores` : `${name(batterId)} crosses — not counted`);
  const crossed = action.scoringOrder.length;
  const detail = [crossed > credited.length ? `${crossed - credited.length} crossing${crossed - credited.length === 1 ? '' : 's'} not counted (third-out timing, appeal, cap or winning-run rule).` : '',
    action.ruling ? `Umpire: ${action.ruling.note} · fence count effect: ${action.ruling.countEffect}.` : '', action.umpireOverride ? `Umpire: ${action.umpireOverride}` : '',
    action.fcAttempt ? action.fcAttempt.explanation : '', action.note ?? '', pending.length ? `Pending credit: ${pending.join(', ')}.` : ''].filter(Boolean).join(' ');
  return summary(config, view, id, 'play', `${head}.${parts.length ? ` ${parts.join('; ')}.` : ''} ${outsText(view.outs)}, ${runsText(view.halfRuns)}.`, { detail, credited: credited.length, rbi, labels, playerIds: [batterId, ...list.slice(1).flatMap(p => p.runner.runBy ? [p.runner.playerId, p.runner.runBy] : [p.runner.playerId])] });
}
// ---------- half / game control ----------
function inningComplete(view: MutableView, inning: number): boolean { const r = view.innings[inning - 1]; return !!r && r.usEnded && r.opponentEnded; }
function lastCompleteInning(view: MutableView): number { let i = 0; while (i < view.innings.length && inningComplete(view, i + 1)) i++; return i; }
function finishGame(config: GameConfig, view: MutableView, reason: NonNullable<ViewState['control']['ended']>['reason'], treatment: 'actual' | 'revert', text: string, note?: string) {
  view.status = 'complete'; view.completionReason = text; expireEntitlement(view, 'game ended');
  const cutoff = lastCompleteInning(view);
  const official = treatment === 'actual' ? { ...view.score } : view.innings.slice(0, cutoff).reduce((t, r) => ({ us: t.us + (r.us ?? 0), opponent: t.opponent + (r.opponent ?? 0) }), { us: 0, opponent: 0 });
  view.control = { ...view.control, ended: { reason, treatment, official, officialCutoff: treatment === 'actual' ? view.inning : cutoff, ...(note ? { note } : {}) } };
  if (treatment === 'revert') {
    // Never fabricate zero statistics: a completed inning always has its end-of-inning snapshot.
    assert(cutoff === 0 || view.statsAtInning[cutoff], `Missing official statistics snapshot for inning ${cutoff}.`);
    view.officialStats = clone(cutoff === 0 ? Object.fromEntries(config.roster.map(p => [p.id, zeroStats()])) : view.statsAtInning[cutoff]);
  }
  else delete view.officialStats;
}
function endHalf(config: GameConfig, view: MutableView, id: string, action: Extract<ControlAction, { type: 'endHalf' }>): UnitSummary {
  assert(view.status === 'active', 'This game has already ended.');
  const ours = isOurHalf(config, view);
  if (view.stopReason) assert(action.reason === view.stopReason, `End this half with reason: ${view.stopReason}.`);
  else {
    assert(action.reason === 'early', 'Ending a live half before three outs or the cap requires an explicit early-ending reason.');
    text(action.note, 'Early-ending explanation', 300);
    assert(ours || view.opponentMode === 'live', 'Quick Score must first record final half-inning runs.');
  }
  const fence = fenceHalf(view, view.inning, view.half);
  if (!ours && fence && fence.credited !== null) assert(fence.credited <= view.halfRuns, `Opponent fence HRs (${fence.credited}) exceed their runs this half (${view.halfRuns}). A credited fence HR scores at least the batter: undo/correct the observations before ending the half.`);
  const label = `End of ${view.half} ${view.inning} confirmed (${action.reason === 'quick-score-completed' ? 'opponent total confirmed, outs untracked' : action.reason === 'early' ? `early: ${action.note}` : action.reason.replace('-', ' ')}).`;
  const unit = summary(config, view, id, 'endHalf', label);
  const row = view.innings[view.inning - 1]; row[ours ? 'usEnded' : 'opponentEnded'] = true;
  expireEntitlement(view, 'half ended');
  const { home, away } = homeAway(config, view), final = view.control.finalInning, declared = !!view.control.declared;
  if (view.half === 'bottom') view.statsAtInning[view.inning] = clone(view.stats);
  if (view.inning >= final && view.half === 'top' && home > away) {
    finishGame(config, view, declared ? 'called-last-inning' : 'regulation', 'actual', 'Home already ahead; final bottom not needed');
  } else if (view.inning >= final && view.half === 'bottom') {
    finishGame(config, view, declared ? 'called-last-inning' : 'regulation', 'actual', home === away ? `${declared ? 'Called last inning' : 'Regulation'} tie — ties allowed (no extras engine)` : action.reason === 'walkoff' ? 'Walk-off confirmed' : declared ? 'Called last inning completed' : 'Regulation completed');
  } else {
    if (view.half === 'bottom') { view.inning += 1; view.half = 'top'; } else view.half = 'bottom';
    beginHalf(config, view);
  }
  return { ...unit, text: (view.status as string) === 'complete' ? `${label} Game over: ${view.completionReason}.` : label };
}
function applyControl(config: GameConfig, view: MutableView, id: string, at: string, action: ControlAction): UnitSummary {
  const ours = isOurHalf(config, view), name = (pid: string) => playerName(config, pid), g = config.league.gameplay;
  const unit = (kind: string, textValue: string, extras: Partial<UnitSummary> = {}) => summary(config, view, id, kind, textValue, extras);
  switch (action.type) {
    case 'endHalf': return endHalf(config, view, id, action);
    case 'runnerOut': {
      playable(view); assert(ours, 'Runner outs are only tracked for our team.');
      const base = BASES.find(b => view.bases[b]?.id === action.runnerId); assert(base, 'That runner is not currently on base.');
      const runner = view.bases[base]!; delete view.bases[base]; view.outs = (view.outs ?? 0) + 1; view.halfUnits += 1; view.outsBy.push(runnerPerson(runner)); updateStop(config, view);
      return unit('runnerOut', `${runnerLabel(config, runner)} tagged out between plays at ${base}B. ${outsText(view.outs)}, ${runsText(view.halfRuns)}.`, { playerIds: runner.runBy ? [runner.playerId, runner.runBy] : [runner.playerId] });
    }
    case 'opponentMode':
      playable(view);
      assert(!ours && (action.mode === 'live' || action.mode === 'quick') && action.mode !== view.opponentMode && !view.quickScoreRecorded && view.halfRuns === 0 && view.halfUnits === 0, 'Switch between live tracking and Quick Score only at the start of an opponent half.');
      view.opponentMode = action.mode; view.outs = action.mode === 'live' ? 0 : null;
      return unit('opponentMode', action.mode === 'live' ? 'Opponent half tracked live (+Run / +Out / Fence HR).' : 'Opponent half: Quick Score (final runs only; outs untracked).');
    case 'opponentRun': {
      playable(view); assert(!ours && view.opponentMode === 'live', 'Opponent +Run requires Live mode.');
      integer(action.amount, 1, 99, 'Added runs'); const cap = capFor(config, view);
      assert(cap === null || view.halfRuns + action.amount <= cap, 'Opponent runs cannot exceed the hard cap.');
      // v0.5: the same winning-run rule as our plays — in their walk-off half only the runs needed to win count.
      const margin = opponentWalkoffMargin(config, view), runs = margin === null ? action.amount : Math.min(action.amount, margin);
      addRuns(config, view, runs); view.halfUnits += 1; updateStop(config, view);
      return unit('opponentRun', `Opponent +${runs} run${runs === 1 ? '' : 's'}${runs < action.amount ? ` (${action.amount - runs} not counted: winning-run rule)` : ''}. ${runsText(view.halfRuns)}.`, { credited: runs });
    }
    case 'opponentOut': {
      playable(view); assert(!ours && view.opponentMode === 'live', 'Opponent +Out requires Live mode.');
      assert(action.reason === undefined || action.reason === 'over-limit-hr', 'Unknown out reason.');
      if (action.reason === 'over-limit-hr') {
        assert(g.fence.mode !== 'none' && !fenceGate(config, view, 'opponent').enabled, 'Their next fence HR is within the limit: record it as a fence HR, not an over-limit out.');
        const fence = fenceHalf(view, view.inning, view.half) as MutableView['fence'][number] | undefined; if (fence) fence.contacts += 1;
      }
      view.outs = (view.outs ?? 0) + 1; assert(view.outs <= 3, 'A fourth out is not allowed.'); view.halfUnits += 1; updateStop(config, view);
      return unit('opponentOut', action.reason === 'over-limit-hr' ? `Opponent over-limit fence ball — batter out (dead ball, runners return; no run, not a fence HR). ${outsText(view.outs)}.` : `Opponent +1 out. ${outsText(view.outs)}.`, action.reason ? { labels: ['over-limit fence ball'] } : {});
    }
    case 'opponentFence': {
      playable(view); assert(!ours && view.opponentMode === 'live', 'Opponent fence HR requires Live mode.'); assert(g.fence.mode !== 'none', 'No fence in this league.');
      integer(action.runs, 1, 4, 'Runs on the fence HR (1 = solo … 4 = grand slam)');
      const gate = fenceGate(config, view, 'opponent');
      if (action.umpireOverride !== undefined) { text(action.umpireOverride, 'Umpire’s decision', 300); assert(!gate.enabled, 'This fence HR is within the limit; no umpire override is needed.'); }
      else assert(gate.enabled, gate.reason);
      const fence = fenceHalf(view, view.inning, view.half) as MutableView['fence'][number];
      fence.credited = (fence.credited ?? 0) + 1; if (fence.allowance !== null) fence.allowance += 1;
      // Same run-credit rules as our HR(F): the half cap (unless the profile exempts fence HRs) and the walk-off winning-run limit (unless exempt).
      const cap = g.fence.capException ? null : capFor(config, view);
      let runs = cap === null ? action.runs : Math.min(action.runs, Math.max(0, cap - view.halfRuns));
      const margin = opponentWalkoffMargin(config, view);
      if (margin !== null && !g.fence.walkoffException) runs = Math.min(runs, margin);
      addRuns(config, view, runs); view.halfUnits += 1; updateStop(config, view);
      const kind = ['solo', '2-run', '3-run', 'grand slam'][action.runs - 1], total = allowanceCountFor(config, view, 'opponent');
      return unit('opponentFence', `Opponent ${kind} fence HR${action.umpireOverride ? ' (umpire allowed over the limit)' : ''} — ${runs} run${runs === 1 ? '' : 's'}${runs < action.runs ? ` (${action.runs - runs} not counted: cap / winning-run rule)` : ''}. Fence HRs: ${config.opponent} ${total ?? '?'}. ${runsText(view.halfRuns)}.`, { credited: runs, labels: action.umpireOverride ? ['umpire-allowed fence HR'] : [], ...(action.umpireOverride ? { detail: `Umpire: ${action.umpireOverride}` } : {}) });
    }
    case 'quickScore': {
      playable(view); assert(!ours && view.opponentMode === 'quick' && !view.quickScoreRecorded, 'Quick Score is available once per opponent half.');
      integer(action.runs, 0, 999, 'Final opponent runs'); const cap = capFor(config, view);
      assert(cap === null || action.runs <= cap, 'Quick Score cannot exceed the hard cap.');
      const fence = fenceHalf(view, view.inning, view.half) as MutableView['fence'][number] | undefined;
      if (g.fence.mode === 'none') assert(action.fenceHR === null, 'No fence in this league: there is no opponent fence count.');
      else {
        assert(action.fenceHR === null || (Number.isSafeInteger(action.fenceHR) && action.fenceHR >= 0 && action.fenceHR <= action.runs), 'Opponent fence-HR count must be a known whole number no greater than their runs, or explicitly not recorded (unknown).');
        const headroom = fenceHeadroom(config, view, 'opponent');
        assert(action.fenceHR === null || headroom === null || action.fenceHR <= headroom, `Over the fence-HR limit: ${config.opponent} could hit at most ${headroom} more this half. An over-limit ball is an out, not a home run.`);
        fence!.credited = action.fenceHR; fence!.allowance = action.fenceHR;
      }
      addRuns(config, view, action.runs); view.outs = null; view.quickScoreRecorded = true; view.halfUnits += 1; view.stopReason = 'quick-score-completed';
      return unit('quickScore', `Opponent final half: ${action.runs} run${action.runs === 1 ? '' : 's'}${g.fence.mode === 'none' ? '' : action.fenceHR === null ? ' · fence HR count NOT RECORDED (unknown)' : ` · fence HR ${action.fenceHR}`} · outs UNTRACKED.`, { credited: action.runs });
    }
    case 'fenceReconcile': {
      assert(g.fence.mode !== 'none', 'No fence in this league.'); text(action.note, 'Reconciliation source / reason', 300);
      const fence = fenceHalf(view, action.inning, action.half) as MutableView['fence'][number] | undefined;
      assert(fence && fence.side === action.side && fence.allowance === null, 'Only an unknown fence count for that half can be reconciled; corrections of known counts use LIFO undo.');
      const runs = view.innings[action.inning - 1]?.[action.side === 'us' ? 'us' : 'opponent'] ?? 0;
      integer(action.count, 0, action.side === 'opponent' ? runs : 99, 'Reconciled fence count');
      fence.allowance = action.count; if (action.side === 'opponent') fence.credited = action.count;
      return unit('fenceReconcile', `Fence count reconciled: ${action.side === 'us' ? config.teamName : config.opponent} ${action.half} ${action.inning} = ${action.count}. Source: ${action.note}`);
    }
    case 'opponentRunsCorrection': {
      // B-227 (D-72): allowed in an active or Final game, for an opponent half that is already complete.
      const target = correctableOpponentHalves(config, view as unknown as ViewState).find(h => h.inning === action.inning);
      assert(target, 'Only a completed opponent half can be corrected. During their half, use +Run, +Out and Undo last.');
      text(action.note, 'Correction reason', 300);
      integer(action.runs, target.min, target.max, `Corrected ${config.opponent} runs for ${target.half} ${target.inning}`);
      assert(action.runs !== target.runs, `${target.half === 'top' ? 'Top' : 'Bottom'} ${target.inning} already shows ${target.runs} run${target.runs === 1 ? '' : 's'}.`);
      const before = resultOf(view), delta = action.runs - target.runs, prior = { ...(view.control.ended?.official ?? view.score) };
      view.innings[action.inning - 1].opponent = action.runs; view.score.opponent += delta;
      if (view.inning === action.inning && view.half === target.half) view.halfRuns = action.runs;
      const ended = view.control.ended;
      // The official score follows the correction for every inning it counts (all of them, or up to the cutoff of a reverted ending).
      if (ended && action.inning <= ended.officialCutoff) view.control = { ...view.control, ended: { ...ended, official: { ...ended.official, opponent: ended.official.opponent + delta } } };
      const after = resultOf(view), changed = view.status === 'complete' && before !== after;
      // Regulation texts name the result ("tie", "walk-off"); a correction that changes the result replaces them.
      if (changed && ended && (ended.reason === 'regulation' || ended.reason === 'called-last-inning')) view.completionReason = `${ended.reason === 'regulation' ? 'Regulation' : 'Called last inning'} · opponent runs corrected`;
      const shown = view.control.ended?.official ?? view.score;
      return unit('opponentRunsCorrection', `${config.opponent} runs corrected: ${target.half} ${target.inning} ${target.runs} → ${action.runs}. Score ${prior.us}–${prior.opponent} → ${shown.us}–${shown.opponent}${changed ? ` · result ${before} → ${after}` : ''}. Reason: ${action.note}`, { labels: ['opponent runs corrected'] });
    }
    case 'lineupMove': {
      assert(view.status === 'active', 'The game is complete.');
      assert(!lineupTurnedOver(view), 'The lineup has turned over; the batting order cannot change this game.');
      const index = view.order.findIndex(s => s.slotId === action.slotId);
      assert(index >= 0, 'Unknown lineup slot.');
      assert(Number.isSafeInteger(action.position), 'Choose where the slot moves: one place down or to the bottom.');
      assert(canMoveDown(config, view, action.slotId, action.position), 'Only a slot that has not had a turn can move, one place down or to the bottom.');
      const [slot] = view.order.splice(index, 1);
      view.order.splice(action.position - 1, 0, slot);
      if (!entitlementStillDue(config, view)) expireEntitlement(view, 'batting order changed');
      return unit('lineupMove', `Lineup: ${name(view.membership[action.slotId])} moves to slot ${action.position} in the batting order. No plate appearance or out.`, { playerIds: [view.membership[action.slotId]] });
    }
    case 'lineupAdd': {
      assert(view.status === 'active', 'The game is complete.');
      assert(!lineupTurnedOver(view), 'The lineup has turned over; no player can be added to the batting order this game.');
      assert(view.order.length < 30, 'The batting order holds at most 30 slots.');
      assert(typeof action.slotId === 'string' && action.slotId.trim() !== '' && action.slotId.length <= 100, 'A new lineup slot needs an id.');
      assert(!view.order.some(s => s.slotId === action.slotId) && view.membership[action.slotId] === undefined, 'That lineup slot already exists.');
      assert(canAddLateArrival(config, view, action.playerId), 'That player cannot join the batting order now.');
      if (view.departed.includes(action.playerId) && g.reentry === 'unconfirmed') text(action.note, 'Re-entry legality is unconfirmed: record the umpire check', 300);
      optionalText(action.note, 'Late-arrival note');
      view.order.push({ slotId: action.slotId, playerId: action.playerId });
      view.membership[action.slotId] = action.playerId;
      if (!view.everInLineup.includes(action.playerId)) view.everInLineup.push(action.playerId);
      if (!entitlementStillDue(config, view)) expireEntitlement(view, 'batting order changed');
      return unit('lineupAdd', `Lineup: ${name(action.playerId)} joins at the bottom of the batting order (slot ${view.order.length}). No plate appearance or out.${action.note ? ` Note: ${action.note}` : ''}`, { playerIds: [action.playerId] });
    }
    case 'substitute': {
      assert(view.status === 'active', 'The game is complete.');
      const slot = view.order.find(s => s.slotId === action.slotId); assert(slot, 'Unknown lineup slot.');
      assert(config.roster.some(p => p.id === action.playerId), 'Unknown player.'); optionalText(action.note, 'Substitution note');
      const old = view.membership[slot.slotId];
      assert(old !== action.playerId, 'That player already occupies this slot.');
      assert(!Object.values(view.membership).includes(action.playerId), 'That player already occupies another batting slot. No duplicate active identity.');
      assert(!Object.values(view.bases).some(r => r?.playerId === action.playerId || r?.runBy === action.playerId), 'That player is currently a runner on base; a slot replacement cannot create a duplicate active identity.');
      if (view.departed.includes(action.playerId)) {
        assert(g.reentry !== 'not-allowed', 'Re-entry is not allowed by this game’s rules.');
        if (g.reentry === 'unconfirmed') text(action.note, 'Re-entry legality is unconfirmed: record the umpire check', 300);
      }
      if (!view.departed.includes(old)) view.departed.push(old);
      view.membership[slot.slotId] = action.playerId;
      if (!view.everInLineup.includes(action.playerId)) view.everInLineup.push(action.playerId);
      view.activity[action.playerId].subsIn += 1;
      if (view.entitlement?.slotId === slot.slotId) expireEntitlement(view, 'slot occupant changed (no implicit transfer)');
      const order = view.order.indexOf(slot) + 1;
      return unit('substitute', `Lineup: ${name(action.playerId)} replaces ${name(old)} in slot ${order} (future turns). Runners and earlier statistics unchanged.${action.note ? ` Note: ${action.note}` : ''}`, { playerIds: [action.playerId, old] });
    }
    case 'courtesyRunner': {
      // v0.9.3 (SK-11). Physical facts are enforced; league limits are checked and recorded with the play, never blocked ("just track").
      playable(view); assert(ours, 'Courtesy runners are recorded for our team only.');
      assert(courtesyRulesOf(config).policy !== 'none', 'Courtesy runners are not allowed by this game’s league rules.');
      const base = BASES.find(b => view.bases[b]?.id === action.runnerId); assert(base, 'That runner is not currently on base.');
      text(action.playerId, 'Courtesy runner'); optionalText(action.note, 'Courtesy-runner note');
      const runner = view.bases[base]!;
      assert(action.playerId !== runner.playerId, `${name(runner.playerId)} is the player on ${base}B.`);
      assert(action.playerId !== runner.runBy, `${name(action.playerId)} is already running for ${name(runner.playerId)}.`);
      const blocked = courtesyBlock(config, view, action.playerId); assert(!blocked, blocked ?? '');
      const checks = courtesyChecks(config, view, runner, action.playerId), replaced = runner.runBy;
      view.bases[base] = { ...runner, runBy: action.playerId };
      validateBases(config, view);
      view.courtesy.push({ unitId: id, runnerId: runner.id, forPlayerId: runner.playerId, byPlayerId: action.playerId, base, inning: view.inning, half: view.half, checks });
      return unit('courtesyRunner', `Courtesy runner: ${name(action.playerId)} runs for ${name(runner.playerId)} at ${base}B${replaced ? ` (replacing ${name(replaced)})` : ''}. Not a substitution: ${name(runner.playerId)} keeps the batting slot.${action.note ? ` Note: ${action.note}` : ''}`,
        { playerIds: [action.playerId, runner.playerId], labels: ['courtesy runner', ...(checks.length ? ['rule check'] : [])], ...(checks.length ? { detail: `Rule check: ${checks.join(' ')} Recorded as entered.` } : {}) });
    }
    case 'availability': {
      assert(view.status === 'active', 'The game is complete.');
      const slot = view.order.find(s => s.slotId === action.slotId); assert(slot, 'Unknown lineup slot.');
      assert(typeof action.available === 'boolean' && isAvailable(view, slot.slotId) !== action.available, action.available ? 'That slot is already available.' : 'That slot is already unavailable.');
      optionalText(action.reason, 'Availability reason', 100);
      view.availability[slot.slotId] = { available: action.available, reason: action.reason ?? '' };
      if (view.entitlement?.slotId === slot.slotId) expireEntitlement(view, 'slot availability changed');
      const player = view.membership[slot.slotId];
      return unit('availability', `Lineup: ${name(player)} (slot ${view.order.indexOf(slot) + 1}) marked ${action.available ? 'available' : `unavailable${action.reason ? ` — ${action.reason}` : ''}`}. No plate appearance or out.`, { playerIds: [player] });
    }
    case 'slotSkip': case 'absentOut': {
      playable(view); assert(ours, 'Lineup turns are tracked only for our team.');
      const slot = dueSlot(config, view); assert(slot.slotId === action.slotId, 'Only the due slot can be skipped or ruled out.');
      assert(!isAvailable(view, slot.slotId), 'That slot is available: record a plate appearance instead.');
      assert(!allUnavailable(config, view), 'Every lineup slot is unavailable. Resolve the lineup (mark a slot available or substitute), or record an umpire end of half/game; no synthetic outs.');
      optionalText(action.note, 'Umpire note');
      const treatment = absenceTreatment(config, view, slot.slotId), player = view.membership[slot.slotId], order = view.cursor + 1;
      if (treatment === 'umpire') text(action.note, 'Absence policy is unresolved: record the umpire’s ruling', 300);
      // Skip-mode absent slots are looked through by the coed rule (design §8.1); any other absent turn is intervening.
      if (view.entitlement?.status === 'pending' && !(action.type === 'slotSkip' && treatment === 'skip')) expireEntitlement(view, 'intervening absent-slot turn');
      if (action.type === 'slotSkip') {
        assert(treatment !== 'auto-out', 'This game’s absence policy is auto-out for this slot; confirm the auto-out instead of skipping.');
        view.cursor = (view.cursor + 1) % view.order.length; view.activity[player].skips += 1; view.halfUnits += 1;
        return unit('slotSkip', `Slot ${order} ${name(player)} skipped (absent) — no PA, no AB, no out.${action.note ? ` Umpire: ${action.note}` : ''}`, { playerIds: [player] });
      }
      assert(treatment !== 'skip', g.absence.policy === 'skip' ? 'This game skips absent slots; no out is added.' : 'One-time auto-out already applied for this slot; later turns are skipped.');
      view.plateAppearances.push({ unitId: id, kind: 'absent-out', batterId: player, inning: view.inning, half: view.half, outsBefore: view.outs ?? 0, basesBefore: basesSnapshot(view.bases),
        batterOut: true, countedRunIds: [], credit: clutchCredit(view.stats[player]), pending: g.absence.stat === 'pending' ? ['PA', 'AB'] : [] }); // B-212
      view.outs = (view.outs ?? 0) + 1; view.autoOuts[slot.slotId] = (view.autoOuts[slot.slotId] ?? 0) + 1;
      view.cursor = (view.cursor + 1) % view.order.length; view.activity[player].autoOuts += 1; view.halfUnits += 1;
      const pendingAttribution = g.absence.stat === 'pending';
      if (pendingAttribution) view.pending.push({ unitId: id, playerId: player, fields: ['PA', 'AB'], reason: 'Absent-slot auto-out: league AB/PA attribution not confirmed.', maxRbi: 0, inning: view.inning, half: view.half });
      updateStop(config, view);
      return unit('absentOut', `Slot ${order} ${name(player)} absent — auto-out (${pendingAttribution ? 'player PA/AB pending' : 'team-only: player PA 0 / AB 0 by profile'}). ${outsText(view.outs)}, ${runsText(view.halfRuns)}.${action.note ? ` Umpire: ${action.note}` : ''}`, { playerIds: [player], labels: pendingAttribution ? ['pending attribution'] : [] });
    }
    case 'coedChoice': {
      playable(view); assert(action.choice === 'bat', 'Unknown coed choice.');
      const e = view.entitlement; assert(e?.status === 'pending' && e.playerId === currentBatterId(config, view), 'No pending coed option for the due batter.');
      view.lastEntitlement = { ...e, status: 'consumed', detail: 'chose to bat' }; delete view.entitlement; view.halfUnits += 1;
      return unit('coedChoice', `${name(e.playerId)} chose to bat (coed option recorded; no plate appearance yet).`, { playerIds: [e.playerId] });
    }
    case 'declareFinal': {
      assert(view.status === 'active', 'The game is complete.'); optionalText(action.reason, 'Declaration reason', 300);
      assert(typeof action.open === 'boolean' && ['current', 'next'].includes(action.scope), 'Choose current or next whole inning and whether it is open.');
      integer(action.inning, 1, 20, 'Final inning');
      assert(action.inning === view.inning + (action.scope === 'next' ? 1 : 0), action.scope === 'current' ? 'Current whole inning means this inning.' : 'Next whole inning means the inning after this one.');
      view.control = { ...view.control, finalInning: action.inning, finalOpen: action.open, declared: { inning: action.inning, scope: action.scope, open: action.open, reason: action.reason?.trim() ?? '', declaredIn: { inning: view.inning, half: view.half } } };
      while (view.innings.length < action.inning) view.innings.push({ us: null, opponent: null, usEnded: false, opponentEnded: false });
      if (view.innings.length > action.inning && view.inning <= action.inning) view.innings = view.innings.slice(0, Math.max(action.inning, view.inning));
      if (!view.stopReason) updateStop(config, view);
      const late = action.scope === 'current' && view.half === 'bottom';
      return unit('declareFinal', `Last inning called: inning ${action.inning} is the last${action.open ? ' — open (no run cap; outs still apply)' : ''}.${action.reason?.trim() ? ` Reason: ${action.reason.trim()}.` : ''}${late ? ' Top already completed under its previous cap; not retroactively changed.' : ''}`);
    }
    case 'timer': {
      assert(view.status === 'active', 'The game is complete.'); const t = { ...view.control.timer };
      const now = Date.parse(at);
      if (action.op === 'start') { assert(t.minutes !== null, 'Time limit is unconfigured for this game; no period is guessed.'); assert(!t.startedAt, 'Timer already started.'); t.startedAt = at; }
      else if (action.op === 'pause') { assert(t.startedAt && !t.pausedAt, 'Timer is not running.'); t.pausedAt = at; }
      else if (action.op === 'resume') { assert(t.startedAt && t.pausedAt, 'Timer is not paused.'); t.pausedMs += Math.max(0, now - Date.parse(t.pausedAt)); t.pausedAt = null; }
      else { assert(t.startedAt, 'Start the timer first.'); integer(action.minutes, -120, 120, 'Adjustment minutes'); assert(action.minutes !== 0, 'Adjustment must change the time.'); text(action.reason, 'Adjustment reason', 300); t.adjustMs += action.minutes * 60000; }
      view.control = { ...view.control, timer: t };
      return unit('timer', action.op === 'start' ? `Timer started (${t.minutes} min).` : action.op === 'adjust' ? `Timer adjusted ${action.minutes! > 0 ? '+' : ''}${action.minutes} min — ${action.reason}.` : `Timer ${action.op}d.`);
    }
    case 'statResolve': {
      const index = view.pending.findIndex(p => p.unitId === action.targetId && p.playerId === action.playerId);
      assert(index >= 0, 'No pending statistical credit for that unit and player.'); text(action.basis, 'Decision basis', 300);
      const entry = view.pending[index], keys = Object.keys(action.values ?? {}).sort();
      assert(keys.length === entry.fields.length && [...entry.fields].sort().every((f, i) => f === keys[i]), `Resolve exactly the pending fields: ${entry.fields.join(', ')}.`);
      const v = action.values as Record<CreditField, number>;
      for (const f of entry.fields) integer(v[f], 0, f === 'TB' ? 4 : f === 'RBI' ? entry.maxRbi : 1, f);
      if ('PA' in v && 'AB' in v) assert(v.AB <= v.PA, 'AB cannot exceed PA.');
      if ('H' in v) assert(v.H <= (('AB' in v) ? v.AB : 1), 'A hit requires an at-bat.');
      if ('TB' in v && 'H' in v) assert(v.H === 0 ? v.TB === 0 : v.TB >= 1, 'TB must be 0 without a hit and 1–4 with one.');
      const s = view.stats[entry.playerId];
      for (const f of entry.fields) s[f] += v[f];
      // Keep inning snapshots and any reverted official projection consistent with the resolved credit.
      for (const [inning, snapshot] of Object.entries(view.statsAtInning)) if (Number(inning) >= entry.inning) for (const f of entry.fields) snapshot[entry.playerId][f] += v[f];
      const ended = view.control.ended;
      if (view.officialStats && ended && entry.inning <= ended.officialCutoff) { const official = view.officialStats as Record<string, PlayerStats>; for (const f of entry.fields) official[entry.playerId][f] += v[f]; }
      view.pending.splice(index, 1);
      const record = view.plateAppearances.find(r => r.unitId === action.targetId && r.batterId === entry.playerId); // B-212
      if (record) { const credit = { ...record.credit }; for (const f of entry.fields) credit[f] += v[f]; record.credit = credit; record.pending = record.pending.filter(f => !entry.fields.includes(f)); }
      return unit('statResolve', `Statistical credit resolved for ${name(entry.playerId)}: ${entry.fields.map(f => `${f} ${v[f]}`).join(', ')}. Basis: ${action.basis}. (Credit only — bases, outs, score and fence counts unchanged.)`, { playerIds: [entry.playerId] });
    }
    case 'endGame': {
      assert(view.status === 'active', 'The game has already ended.');
      assert(['time', 'mercy', 'umpire', 'forfeit'].includes(action.reason), 'Regulation and called-last-inning games end when the final half is confirmed.');
      assert(['actual', 'revert'].includes(action.treatment), 'Choose the official score treatment.');
      if (action.reason !== 'mercy') text(action.note, 'End Game reason / umpire decision', 300); else optionalText(action.note, 'Note');
      if (action.reason === 'mercy') assert(mercyOffer(config, view as unknown as ViewState), 'Mercy End Game is offered only when the configured run-ahead condition is met after a completed play or half.');
      const ours2 = isOurHalf(config, view), key = ours2 ? 'us' : 'opponent';
      // Only a half that actually reached its stopping fact counts as complete; an in-progress half stays unfinished.
      if (view.stopReason) {
        view.innings[view.inning - 1][ours2 ? 'usEnded' : 'opponentEnded'] = true;
        if (view.half === 'bottom') view.statsAtInning[view.inning] = clone(view.stats);
      } else if (view.halfUnits === 0) view.innings[view.inning - 1][key] = null;
      finishGame(config, view, action.reason, action.treatment, ({ time: 'Time ruling', mercy: 'Mercy / run-ahead', umpire: 'Umpire decision', forfeit: 'Forfeit / administrative result (no runs generated)' } as Record<string, string>)[action.reason], action.note);
      const off = view.control.ended!.official;
      return unit('endGame', `Game ended — ${view.completionReason}. Official score ${off.us}–${off.opponent}${action.treatment === 'revert' ? ` (reverted to last completed inning ${view.control.ended!.officialCutoff})` : ''}.${action.note ? ` ${action.note}` : ''}`);
    }
  }
}
/** Opponent (home) batting in the bottom of the final inning: the most runs that can count (the winning run ends the game). null = no limit. */
/** B-227 (D-72): W, L or T from the official score once the game has ended, else from the running score. */
function resultOf(view: Pick<ViewState, 'score' | 'control'>): 'W' | 'L' | 'T' {
  const s = view.control.ended ? view.control.ended.official : view.score;
  return s.us > s.opponent ? 'W' : s.us < s.opponent ? 'L' : 'T';
}
/** B-227 (D-72): one completed opponent half and the totals a correction may set. */
export interface CorrectableHalf { inning: number; half: Half; runs: number; min: number; max: number }
/** Completed opponent halves with the totals a correction may set: at least their credited fence HRs; at most the half's run cap
 *  (none in an open final inning, or when the half had a fence HR the league exempts from the cap) and, in their final-inning
 *  home half, the winning run (unless the half had a fence HR the league exempts from it). The half in progress is not listed: +Run and Undo last cover it. */
export function correctableOpponentHalves(config: GameConfig, view: ViewState): CorrectableHalf[] {
  const half: Half = config.side === 'home' ? 'top' : 'bottom', fence = config.league.gameplay.fence;
  return view.innings.flatMap((row, i) => {
    if (!row.opponentEnded || row.opponent === null) return [];
    const inning = i + 1, count = view.fence.find(f => f.inning === inning && f.half === half && f.side === 'opponent')?.credited, credited = count ?? 0;
    // The league's fence-HR exemptions matter only when the half had (or may have had) a fence HR.
    const homer = fence.mode !== 'none' && (count === null || credited > 0);
    const cap = homer && fence.capException ? null : capFor(config, { inning, control: view.control });
    let max = cap ?? 999;
    if (half === 'bottom' && inning >= view.control.finalInning && !(homer && fence.walkoffException)) max = Math.min(max, Math.max(0, view.score.us - (view.score.opponent - row.opponent) + 1));
    return [{ inning, half, runs: row.opponent, min: credited, max: Math.max(max, credited) }];
  });
}
export function opponentWalkoffMargin(config: GameConfig, view: Pick<ViewState, 'half' | 'inning' | 'control' | 'score'>): number | null {
  return config.side === 'away' && view.half === 'bottom' && view.inning >= view.control.finalInning ? Math.max(0, view.score.us - view.score.opponent + 1) : null;
}
/** Mercy offer (design §10.3): only after a completed play/half, with the configured home-turn entitlement. */
export function mercyOffer(config: GameConfig, view: ViewState): string | null {
  const m = config.league.gameplay.mercy;
  if (!m.enabled || view.status !== 'active' || m.threshold === null || m.afterInning === null) return null;
  const { home, away } = homeAway(config, view), lead = Math.abs(home - away);
  if (lead < m.threshold) return null;
  const fresh = view.halfUnits === 0 && !view.stopReason;
  const prior = view.half === 'top' ? view.inning - 1 : view.inning;
  if (fresh && view.half === 'top' && prior >= m.afterInning) return `Mercy: ${lead}-run lead after ${prior} complete innings.`;
  if (fresh && view.half === 'bottom' && view.inning >= m.afterInning && home > away && m.homeLeadAfterTop) return `Mercy: home leads by ${lead} after the top of ${view.inning} (configured home-lead exception).`;
  if (view.half === 'bottom' && view.inning >= m.afterInning && home > away && m.homeBattingEnds && view.halfUnits > 0) return `Mercy: home reached a ${lead}-run lead on a completed play in the bottom of ${view.inning} (configured).`;
  if (view.half === 'bottom' && view.stopReason && view.inning >= m.afterInning) return `Mercy: ${lead}-run lead with the bottom of ${view.inning} complete.`;
  return null;
}
function applyGroup(config: GameConfig, view: MutableView, event: GameEvent, children: readonly GroupChild[]): UnitSummary {
  assert(Array.isArray(children) && children.length >= 1 && children.length <= 4, 'An atomic group needs 1–4 children.');
  const parts: UnitSummary[] = [];
  for (const child of children) {
    text(child?.id, 'Child event ID'); assert(child.action && (child.action.type === 'play' || child.action.type === 'coedChoice'), 'Atomic groups contain plays and coed choices only.');
    parts.push(child.action.type === 'play' ? applyPlay(config, view, child.id, child.action) : applyControl(config, view, child.id, event.at, child.action));
  }
  const label = event.action.type === 'group' ? event.action.label : 'Group';
  return { ...parts.at(-1)!, id: event.id, kind: 'group', inning: parts[0].inning, half: parts[0].half, text: parts.map(p => p.text).join(' Then: '), detail: `${label}. ${parts.map(p => p.detail).filter(Boolean).join(' ')}`.trim(),
    credited: parts.reduce((t, p) => t + p.credited, 0), rbi: parts.reduce((t, p) => t + p.rbi, 0), labels: [...new Set(parts.flatMap(p => p.labels))], playerIds: [...new Set(parts.flatMap(p => p.playerIds))] };
}
function apply(config: GameConfig, view: MutableView, event: GameEvent): UnitSummary {
  const action = event.action;
  assert(action && typeof action === 'object' && typeof action.type === 'string', 'Missing event action.');
  if (action.type === 'play') return applyPlay(config, view, event.id, action);
  if (action.type === 'group') { if (action.label !== undefined) text(action.label, 'Group label', 100); return applyGroup(config, view, event, action.children); }
  if (action.type === 'undo') throw new Invalid('Undo is not a scoring unit.');
  const known = ['runnerOut', 'opponentMode', 'opponentRun', 'opponentOut', 'opponentFence', 'quickScore', 'fenceReconcile', 'opponentRunsCorrection', 'endHalf', 'substitute', 'lineupMove', 'lineupAdd', 'courtesyRunner', 'availability', 'slotSkip', 'absentOut', 'coedChoice', 'declareFinal', 'timer', 'statResolve', 'endGame'];
  assert(known.includes(action.type), `Unsupported event action: ${String(action.type)}.`);
  return applyControl(config, view, event.id, event.at, action as ControlAction);
}
export function eventIds(event: GameEvent): string[] { return event.action?.type === 'group' && Array.isArray(event.action.children) ? [event.id, ...event.action.children.map(c => c?.id)] : [event.id]; }
function activeEvents(events: readonly GameEvent[]): GameEvent[] {
  assert(Array.isArray(events), 'The event log must be an array.');
  const ids = new Set<string>(); const active: GameEvent[] = [];
  for (const event of events) {
    assert(event && typeof event === 'object', 'Invalid event.'); text(event.id, 'Event ID');
    for (const eid of eventIds(event)) { text(eid, 'Event ID'); assert(!ids.has(eid), 'Duplicate event ID in history.'); ids.add(eid); }
    assert(typeof event.at === 'string' && !Number.isNaN(Date.parse(event.at)), 'Events need a valid timestamp.');
    assert(event.action && typeof event.action === 'object', 'Invalid event action.');
    if (event.action.type === 'undo') {
      assert(active.length > 0 && active[active.length - 1].id === event.action.targetId, 'Undo can only target the latest active unit (reverse chronological order).');
      active.pop();
    } else active.push(event);
  }
  return active;
}
export function latestActiveEvent(state: Pick<GameState, 'events'>): GameEvent | undefined { return activeEvents(state.events).at(-1); }
export function undoneIds(state: Pick<GameState, 'events'>): Set<string> { return new Set(state.events.flatMap(e => e.action.type === 'undo' ? [e.action.targetId] : [])); }
export function replay(config: GameConfig, events: readonly GameEvent[]): ReplayResult {
  try {
    const frozenConfig = clone(config); validateConfig(frozenConfig);
    const copiedEvents = clone(events); activeEvents(copiedEvents);
    let view = initialView(frozenConfig);
    const units: Record<string, UnitSummary> = {};
    // Apply even later-undone originals (validates them); undo then rebuilds the remaining active prefix.
    const prefix: GameEvent[] = [];
    for (const event of copiedEvents) {
      if (event.action.type === 'undo') {
        prefix.pop(); view = initialView(frozenConfig);
        for (const prior of prefix) apply(frozenConfig, view, prior);
      } else { units[event.id] = apply(frozenConfig, view, event); prefix.push(event); }
    }
    return { ok: true, state: freeze({ config: frozenConfig, events: copiedEvents, version: copiedEvents.length, view: view as unknown as ViewState, units }) };
  } catch (error) {
    return { ok: false, error: { code: 'REPLAY_INVALID', message: error instanceof Error ? error.message : 'Invalid event history.' } };
  }
}
export function createGame(config: GameConfig): ReplayResult { return replay(config, []); }
export function transition(state: GameState, command: Command): TransitionResult {
  const fail = (code: 'INVALID' | 'STALE' | 'DUPLICATE' | 'REPLAY_INVALID', message: string): TransitionResult => ({ ok: false, state, error: { code, message } });
  const original = replay(state.config, state.events);
  if (!original.ok) return fail('REPLAY_INVALID', original.error.message);
  if (command.expectedVersion !== original.state.version) return fail('STALE', 'The game changed. Reload the latest local state before scoring.');
  const { eventId, expectedVersion: _version, at, ...action } = command;
  const used = new Set(state.events.flatMap(eventIds));
  if (used.has(eventId) || eventIds({ id: eventId, at, action: action as Action }).some(id => used.has(id))) return fail('DUPLICATE', 'That event ID has already been used, including undone events.');
  try {
    text(eventId, 'Event ID');
    const candidate = replay(original.state.config, [...original.state.events, { id: eventId, at, action: action as Action }]);
    if (!candidate.ok) return fail('INVALID', candidate.error.message);
    return candidate;
  } catch (error) { return fail('INVALID', error instanceof Error ? error.message : 'Invalid command.'); }
}
export type RateValue = number | null;
/** Rates only when every dependency is known for that player (design §11.3); null = waiting on pending credit. */
export function rates(stats: PlayerStats, pendingFields: ReadonlySet<CreditField> = new Set()): { AVG: RateValue; OBP: RateValue; SLG: RateValue; OPS: RateValue } {
  const p = (...fields: CreditField[]) => fields.some(f => pendingFields.has(f));
  const AVG = p('H', 'AB') ? null : stats.AB ? stats.H / stats.AB : 0;
  const den = stats.AB + stats.BB + stats.SF;
  const OBP = p('H', 'AB') ? null : den ? (stats.H + stats.BB) / den : 0;
  const SLG = p('TB', 'AB') ? null : stats.AB ? stats.TB / stats.AB : 0;
  return { AVG, OBP, SLG, OPS: OBP === null || SLG === null ? null : OBP + SLG };
}
export function pendingFieldsFor(view: Pick<ViewState, 'pending'>, playerId: string): Set<CreditField> { return new Set(view.pending.filter(p => p.playerId === playerId).flatMap(p => p.fields)); }
export function suggestedEndReason(state: GameState): EndReason { return state.view.stopReason ?? 'early'; }
export function currentBatter(state: GameState): string { return currentBatterId(state.config, state.view); }
export type { PlayAction, ViewState } from './types.ts';
