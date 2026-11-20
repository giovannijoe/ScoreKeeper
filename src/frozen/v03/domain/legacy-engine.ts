import type {
  Action, Base, Command, EndReason, GameConfig, GameEvent, GameState, InningScore,
  Movement, Outcome, Participant, PlayerStats, PlayProposal, ReplayResult, Runner, TransitionResult, ViewState,
} from './legacy-types.ts';

const OUTCOMES: readonly Outcome[] = ['1B', '2B', '3B', 'HR', 'BB', 'flyout', 'groundout', 'lineout', 'FC', 'ROE'];
const NORMAL_OUTS: readonly Outcome[] = ['flyout', 'groundout', 'lineout'];
const BASES: readonly Base[] = [1, 2, 3];
const HIT_BASES: Partial<Record<Outcome, number>> = { '1B': 1, '2B': 2, '3B': 3, HR: 4 };
export const DEFAULT_POLICY = Object.freeze({
  rbi: 'explicit', sacrifices: 'ordinary-at-bat', courtesyRunners: 'deferred', historicalCorrections: 'latest-event-undo',
} as const);

class Invalid extends Error {}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Invalid(message);
}
function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  assert(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    `${label} must be an integer from ${min} to ${max}.`);
}
function text(value: unknown, label: string, max = 100): asserts value is string {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `${label} is required (maximum ${max} characters).`);
}
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}
function clone<T>(value: T): T { return structuredClone(value); }
function validateConfig(config: GameConfig) {
  assert(config && typeof config === 'object', 'Missing game configuration.');
  text(config.id, 'Game ID'); text(config.teamName, 'Team name'); text(config.opponent, 'Opponent');
  assert(typeof config.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.date)
    && !Number.isNaN(Date.parse(config.date)) && new Date(config.date).toISOString().slice(0, 10) === config.date, 'Use a real YYYY-MM-DD game date.');
  assert(config.side === 'home' || config.side === 'away', 'Choose home or away.');
  assert(Array.isArray(config.roster) && config.roster.length >= 1 && config.roster.length <= 30, 'Use a roster of 1–30 players.');
  const ids = new Set<string>();
  for (const player of config.roster) {
    assert(player && typeof player === 'object', 'Invalid roster player.');
    text(player.id, 'Player ID'); text(player.name, 'Player name');
    assert(typeof player.number === 'string' && player.number.length <= 12, 'Jersey numbers must be short text.');
    assert(!ids.has(player.id), 'Roster player IDs must be unique.'); ids.add(player.id);
  }
  assert(config.rules && typeof config.rules === 'object', 'Missing frozen league rules.');
  integer(config.rules.innings, 1, 12, 'Innings'); integer(config.rules.runCap, 1, 99, 'Run cap');
  assert(config.rules.outsPerHalf === 3 && typeof config.rules.openLastInning === 'boolean', 'This prototype requires three outs per half and an explicit open-last setting.');
  assert(config.policy && Object.entries(DEFAULT_POLICY).every(([key, value]) => config.policy[key as keyof typeof DEFAULT_POLICY] === value), 'Unsupported scoring policy.');
}
export function isOurHalf(config: GameConfig, view: Pick<ViewState, 'half'>): boolean {
  return (config.side === 'away' && view.half === 'top') || (config.side === 'home' && view.half === 'bottom');
}
export function currentCap(config: GameConfig, view: Pick<ViewState, 'inning'>): number | null {
  return config.rules.openLastInning && view.inning === config.rules.innings ? null : config.rules.runCap;
}
function zeroStats(): PlayerStats { return { PA: 0, AB: 0, H: 0, BB: 0, TB: 0, R: 0, RBI: 0 }; }
type MutableView = Omit<ViewState, 'bases' | 'innings' | 'stats' | 'creditedRuns'> & {
  bases: Partial<Record<Base, Runner>>; innings: InningScore[]; stats: Record<string, PlayerStats>; creditedRuns: Record<string, readonly string[]>;
};
function initialView(config: GameConfig): MutableView {
  const view: MutableView = {
    inning: 1, half: 'top', status: 'active', score: { us: 0, opponent: 0 },
    innings: Array.from({ length: config.rules.innings }, () => ({ us: null, opponent: null, usEnded: false, opponentEnded: false })),
    outs: config.side === 'away' ? 0 : null, bases: {}, battingIndex: 0, halfRuns: 0,
    opponentMode: 'quick', quickScoreRecorded: false, stats: Object.create(null) as Record<string, PlayerStats>, creditedRuns: Object.create(null) as Record<string, readonly string[]>,
  };
  for (const player of config.roster) view.stats[player.id] = zeroStats();
  beginHalf(config, view);
  return view;
}
function beginHalf(config: GameConfig, view: MutableView) {
  const ours = isOurHalf(config, view);
  view.outs = ours ? 0 : null; view.bases = {}; view.halfRuns = 0;
  view.opponentMode = 'quick'; view.quickScoreRecorded = false; delete view.stopReason;
  view.innings[view.inning - 1][ours ? 'us' : 'opponent'] = 0;
}
function playable(view: MutableView) {
  assert(view.status === 'active', 'The game is complete. Undo the latest event to correct it.');
  assert(!view.stopReason, 'This half-inning is stopped. Confirm End Half-Inning or undo; no more scoring is allowed.');
}
function updateStop(config: GameConfig, view: MutableView) {
  const cap = currentCap(config, view);
  const homeScore = config.side === 'home' ? view.score.us : view.score.opponent;
  const awayScore = config.side === 'away' ? view.score.us : view.score.opponent;
  if (view.half === 'bottom' && view.inning === config.rules.innings && homeScore > awayScore) view.stopReason = 'walkoff';
  else if (view.outs === 3) view.stopReason = 'three-outs';
  else if (cap !== null && view.halfRuns >= cap) view.stopReason = 'run-cap';
}
function addRuns(config: GameConfig, view: MutableView, runs: number) {
  const key = isOurHalf(config, view) ? 'us' : 'opponent';
  view.halfRuns += runs; view.score[key] += runs;
  view.innings[view.inning - 1][key] = view.halfRuns;
}
function validateBases(config: GameConfig, view: Pick<ViewState, 'bases'>) {
  const players = new Set<string>(); const runnerIds = new Set<string>();
  for (const base of BASES) {
    const runner = view.bases[base]; if (!runner) continue;
    assert(config.roster.some(p => p.id === runner.playerId), 'An active runner has an unknown player identity.');
    assert(!players.has(runner.playerId), 'A player cannot occupy multiple bases.');
    assert(!runnerIds.has(runner.id), 'A runner cannot occupy multiple bases.');
    players.add(runner.playerId); runnerIds.add(runner.id);
  }
}
function participants(config: GameConfig, view: Pick<ViewState, 'battingIndex' | 'bases'>, eventId: string): Participant[] {
  validateBases(config, view);
  const batter = config.roster[view.battingIndex];
  assert(!Object.values(view.bases).some(runner => runner?.playerId === batter.id), 'The current batter is already an active runner on base. Clear that runner legitimately; lineup skips/substitutions are not supported.');
  const result: Participant[] = [{ runner: { id: `${eventId}:b`, playerId: batter.id }, from: 0, label: `${batter.name} #${batter.number} · batter` }];
  for (const base of BASES) {
    const runner = view.bases[base];
    if (runner) {
      const player = config.roster.find(p => p.id === runner.playerId)!;
      result.push({ runner, from: base, label: `${player.name} #${player.number} · on ${base}B` });
    }
  }
  return result;
}
export function proposePlay(state: GameState, outcome: Outcome, eventId: string): PlayProposal {
  assert(OUTCOMES.includes(outcome), 'Unknown play.'); text(eventId, 'Event ID');
  assert(state.view.status === 'active' && !state.view.stopReason && isOurHalf(state.config, state.view), 'It is not an open team batting half.');
  const list = participants(state.config, state.view, eventId);
  const occupied = new Set(list.map(p => p.from));
  const movements: Movement[] = list.map(p => {
    let to: Movement['to'];
    if (outcome === 'HR') to = 'home';
    else if (NORMAL_OUTS.includes(outcome)) to = p.from === 0 ? 'out' : p.from as Base;
    else if (outcome === 'BB') {
      const forced = p.from === 0 || (p.from === 1) || (p.from === 2 && occupied.has(1)) || (p.from === 3 && occupied.has(1) && occupied.has(2));
      const destination = p.from + (forced ? 1 : 0);
      to = destination === 4 ? 'home' : destination as Base;
    } else if (outcome === 'FC') to = p.from === 0 ? 1 : p.from === 1 ? 'out' : p.from as Base;
    else {
      const destination = p.from + (HIT_BASES[outcome] ?? 1);
      to = destination >= 4 ? 'home' : destination as Base;
    }
    return { runnerId: p.runner.id, to, rbi: false, ...(to === 'out' ? { outKind: p.from === 0 ? 'batter-before-first' as const : 'force' as const } : {}) };
  });
  return freeze({ outcome, batterId: state.config.roster[state.view.battingIndex].id, participants: list, movements,
    scoringOrder: list.filter(p => movements.find(m => m.runnerId === p.runner.id)?.to === 'home').sort((a, b) => b.from - a.from).map(p => p.runner.id), requiresConfirmation: outcome === 'HR' || list.length > 1 || outcome === 'FC' });
}
function applyPlay(config: GameConfig, view: MutableView, event: GameEvent, action: Extract<Action, { type: 'play' }>) {
  playable(view); assert(isOurHalf(config, view), 'Record the opponent using QuickScore or Live mode.');
  assert(OUTCOMES.includes(action.outcome), 'Unknown batting outcome.');
  const batter = config.roster[view.battingIndex]; assert(action.batterId === batter.id, 'The batter no longer matches the lineup.');
  const list = participants(config, view, event.id);
  assert(Array.isArray(action.movements) && action.movements.length === list.length, 'Confirm a destination for the batter and EVERY existing runner.');
  assert(Array.isArray(action.scoringOrder), 'Supply crossing order, even when empty.');
  const seen = new Set<string>(); const newBases: Partial<Record<Base, Runner>> = {}; const outs: Movement[] = []; const crossings: Movement[] = [];
  for (const movement of action.movements) {
    assert(movement && typeof movement === 'object', 'Invalid runner movement.');
    const actor = list.find(p => p.runner.id === movement.runnerId);
    assert(actor && !seen.has(movement.runnerId), 'Unknown or duplicate runner.'); seen.add(movement.runnerId);
    assert(movement.to === 1 || movement.to === 2 || movement.to === 3 || movement.to === 'home' || movement.to === 'out', 'Unknown destinations are not permitted.');
    assert(typeof movement.rbi === 'boolean', 'Explicitly mark RBI yes or no for every participant.');
    if (typeof movement.to === 'number') {
      assert(movement.to >= actor.from, 'Runners cannot move backwards.');
      assert(!newBases[movement.to as 1 | 2 | 3], 'Two runners cannot finish on the same base.');
      newBases[movement.to as 1 | 2 | 3] = actor.runner;
    }
    if (movement.to === 'out') {
      assert(movement.outKind === 'force' || movement.outKind === 'tag' || movement.outKind === 'batter-before-first', 'Every out needs an out classification.');
      assert(actor.from === 0 || movement.outKind !== 'batter-before-first', 'Only the batter can be out before first base.');
      assert(actor.from !== 0 || movement.outKind !== 'force', 'Classify the batter before first or tagged after reaching safely.');
      outs.push(movement);
    } else assert(movement.outKind === undefined, 'Out classifications belong only on outs.');
    assert(movement.to === 'home' || movement.rbi === false, 'RBI can only apply to a home crossing.');
    if (movement.to === 'home') crossings.push(movement);
    if (actor.from === 0) {
      if (NORMAL_OUTS.includes(action.outcome)) assert(movement.to === 'out' && movement.outKind === 'batter-before-first', 'A normal batting out must retire the batter before first.');
      if (action.outcome === 'BB') assert(movement.to === 1, 'A walk puts the batter on first base.');
      if (HIT_BASES[action.outcome] && action.outcome !== 'HR') {
        assert(movement.to !== 'out' || movement.outKind === 'tag', 'A recorded hit cannot be a batter-before-first out.');
        assert(typeof movement.to !== 'number' || movement.to >= HIT_BASES[action.outcome]!, 'The batter must reach the base credited by the hit.');
      }
      if (action.outcome === 'ROE') assert(movement.to !== 'out' || movement.outKind === 'tag', 'ROE means the batter reached safely before any subsequent tag out.');
    }
    if (action.outcome === 'HR') assert(movement.to === 'home', 'A home run sends every participant home.');
  }
  // The forced chain on a walk cannot be held. Other existing runners may be explicitly advanced or tagged out.
  if (action.outcome === 'BB') {
    const occupied = new Set(list.map(p => p.from));
    for (const actor of list.filter(p => p.from > 0)) {
      const forced = actor.from === 1 || (actor.from === 2 && occupied.has(1)) || (actor.from === 3 && occupied.has(1) && occupied.has(2));
      const m = action.movements.find(item => item.runnerId === actor.runner.id)!;
      if (forced) assert(m.to === 'out' || m.to === 'home' || (typeof m.to === 'number' && m.to > actor.from), 'A forced walk runner must advance or be explicitly out.');
    }
  }
  const outCount = (view.outs ?? 0) + outs.length;
  assert(outCount <= 3, 'A play cannot record a fourth out.');
  const homeIds = crossings.map(m => m.runnerId);
  assert(action.scoringOrder.length === homeIds.length && new Set(action.scoringOrder).size === homeIds.length
    && action.scoringOrder.every(id => homeIds.includes(id)), 'Crossing order must contain every home crossing exactly once.');
  let countable = [...action.scoringOrder];
  if (outCount === 3 && outs.length > 0) {
    if (crossings.length > 0 || outs.length > 1) assert(action.thirdOut, 'Adjudicate the third out and timing before confirming this play.');
    const third = action.thirdOut ? outs.find(m => m.runnerId === action.thirdOut!.runnerId) : outs[0];
    assert(third, 'Select a participant actually out as the third out.');
    if (action.thirdOut) {
      assert(Array.isArray(action.thirdOut.countedRunIds) && new Set(action.thirdOut.countedRunIds).size === action.thirdOut.countedRunIds.length
        && action.thirdOut.countedRunIds.every(id => homeIds.includes(id)), 'Timing adjudication may only reference unique home crossings.');
    }
    if (third.outKind === 'force' || third.outKind === 'batter-before-first') {
      assert(!action.thirdOut || action.thirdOut.countedRunIds.length === 0, 'No runs count on a forced third out or batter-before-first third out.');
      countable = [];
    } else {
      const allowed = action.thirdOut?.countedRunIds ?? [];
      countable = countable.filter(id => allowed.includes(id));
    }
  } else assert(action.thirdOut === undefined, 'Third-out adjudication is only valid on a third-out play.');
  const cap = currentCap(config, view);
  const credited = countable.slice(0, cap === null ? countable.length : Math.max(0, cap - view.halfRuns));
  const batterStats = view.stats[batter.id]; batterStats.PA += 1;
  if (action.outcome === 'BB') batterStats.BB += 1;
  else batterStats.AB += 1;
  if (HIT_BASES[action.outcome]) { batterStats.H += 1; batterStats.TB += HIT_BASES[action.outcome]!; }
  for (const id of credited) {
    const actor = list.find(p => p.runner.id === id)!;
    view.stats[actor.runner.playerId].R += 1;
    if (action.movements.find(m => m.runnerId === id)!.rbi) batterStats.RBI += 1;
  }
  view.creditedRuns[event.id] = credited;
  view.bases = newBases; validateBases(config, view); view.outs = outCount; view.battingIndex = (view.battingIndex + 1) % config.roster.length;
  addRuns(config, view, credited.length); updateStop(config, view);
}
function endHalf(config: GameConfig, view: MutableView, action: Extract<Action, { type: 'endHalf' }>) {
  assert(view.status === 'active', 'This game has already ended.');
  const ours = isOurHalf(config, view);
  if (view.stopReason) assert(action.reason === view.stopReason, `End this half with reason: ${view.stopReason}.`);
  else {
    assert(action.reason === 'early', 'Ending a live half before three outs or the cap requires an explicit early-ending reason.');
    text(action.note, 'Early-ending explanation', 300);
    assert(ours || view.opponentMode === 'live', 'QuickScore must first record final half-inning runs.');
  }
  const row = view.innings[view.inning - 1]; row[ours ? 'usEnded' : 'opponentEnded'] = true;
  const homeScore = config.side === 'home' ? view.score.us : view.score.opponent;
  const awayScore = config.side === 'away' ? view.score.us : view.score.opponent;
  if (view.inning === config.rules.innings && view.half === 'top' && homeScore > awayScore) {
    view.status = 'complete'; view.completionReason = 'Home already ahead; final bottom not needed';
  } else if (view.inning === config.rules.innings && view.half === 'bottom') {
    view.status = 'complete'; view.completionReason = homeScore === awayScore ? 'Regulation tie — ties allowed' : action.reason === 'walkoff' ? 'Walk-off confirmed' : 'Regulation completed';
  } else {
    if (view.half === 'bottom') { view.inning += 1; view.half = 'top'; }
    else view.half = 'bottom';
    beginHalf(config, view);
  }
}
function apply(config: GameConfig, view: MutableView, event: GameEvent) {
  const action = event.action;
  assert(action && typeof action === 'object' && typeof action.type === 'string', 'Missing event action.');
  if (action.type === 'play') return applyPlay(config, view, event, action);
  if (action.type === 'endHalf') return endHalf(config, view, action);
  playable(view);
  switch (action.type) {
    case 'runnerOut': {
      assert(isOurHalf(config, view), 'Runner outs are only tracked for our team.');
      const base = BASES.find(b => view.bases[b]?.id === action.runnerId);
      assert(base, 'That runner is not currently on base.');
      delete view.bases[base]; view.outs = (view.outs ?? 0) + 1; updateStop(config, view); break;
    }
    case 'opponentMode':
      assert(!isOurHalf(config, view) && view.opponentMode === 'quick' && !view.quickScoreRecorded && view.halfRuns === 0 && action.mode === 'live', 'Live mode is selected only at the start of an opponent half.');
      view.opponentMode = 'live'; view.outs = 0; break;
    case 'opponentRun': {
      assert(!isOurHalf(config, view) && view.opponentMode === 'live', 'Opponent +Run requires Live mode.');
      integer(action.amount, 1, 99, 'Added runs'); const cap = currentCap(config, view);
      assert(cap === null || view.halfRuns + action.amount <= cap, 'Opponent runs cannot exceed the hard cap.');
      addRuns(config, view, action.amount); updateStop(config, view); break;
    }
    case 'opponentOut':
      assert(!isOurHalf(config, view) && view.opponentMode === 'live', 'Opponent +Out requires Live mode.');
      view.outs = (view.outs ?? 0) + 1; assert(view.outs <= 3, 'A fourth out is not allowed.'); updateStop(config, view); break;
    case 'quickScore': {
      assert(!isOurHalf(config, view) && view.opponentMode === 'quick' && !view.quickScoreRecorded, 'QuickScore is available once per opponent half.');
      integer(action.runs, 0, 999, 'Final opponent runs'); const cap = currentCap(config, view);
      assert(cap === null || action.runs <= cap, 'QuickScore cannot exceed the hard cap.');
      addRuns(config, view, action.runs); view.outs = null; view.quickScoreRecorded = true;
      view.stopReason = 'quick-score-completed'; break;
    }
    default: throw new Invalid(`Unsupported event action: ${String(action.type)}.`);
  }
}
function activeEvents(events: readonly GameEvent[]): GameEvent[] {
  assert(Array.isArray(events), 'The event log must be an array.');
  const ids = new Set<string>(); const active: GameEvent[] = [];
  for (const event of events) {
    assert(event && typeof event === 'object', 'Invalid event.'); text(event.id, 'Event ID');
    assert(!ids.has(event.id), 'Duplicate event ID in history.'); ids.add(event.id);
    assert(typeof event.at === 'string' && !Number.isNaN(Date.parse(event.at)), 'Events need a valid timestamp.');
    assert(event.action && typeof event.action === 'object', 'Invalid event action.');
    if (event.action.type === 'undo') {
      assert(active.length > 0 && active[active.length - 1].id === event.action.targetId, 'Undo can only target the latest active event.');
      active.pop();
    } else active.push(event);
  }
  return active;
}
export function latestActiveEvent(state: GameState): GameEvent | undefined { return activeEvents(state.events).at(-1); }
export function replay(config: GameConfig, events: readonly GameEvent[]): ReplayResult {
  try {
    const frozenConfig = clone(config); validateConfig(frozenConfig);
    const copiedEvents = clone(events); activeEvents(copiedEvents);
    let view = initialView(frozenConfig);
    // Apply even later-undone originals; undo restores the validated remaining prefix.
    const prefix: GameEvent[] = [];
    for (const event of copiedEvents) {
      if (event.action.type === 'undo') {
        prefix.pop(); view = initialView(frozenConfig);
        for (const prior of prefix) apply(frozenConfig, view, prior);
      } else { apply(frozenConfig, view, event); prefix.push(event); }
    }
    return { ok: true, state: freeze({ config: frozenConfig, events: copiedEvents, version: copiedEvents.length, view }) };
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
  if (state.events.some(event => event.id === command.eventId)) return fail('DUPLICATE', 'That event ID has already been used, including undone events.');
  try {
    text(command.eventId, 'Event ID');
    const { eventId, expectedVersion: _version, at, ...action } = command;
    const candidate = replay(original.state.config, [...original.state.events, { id: eventId, at, action }]);
    if (!candidate.ok) return fail('INVALID', candidate.error.message);
    return candidate;
  } catch (error) { return fail('INVALID', error instanceof Error ? error.message : 'Invalid command.'); }
}
export function rates(stats: PlayerStats): { AVG: number; OBP: number; SLG: number; OPS: number } {
  const AVG = stats.AB ? stats.H / stats.AB : 0;
  const OBP = stats.AB + stats.BB ? (stats.H + stats.BB) / (stats.AB + stats.BB) : 0;
  const SLG = stats.AB ? stats.TB / stats.AB : 0;
  return { AVG, OBP, SLG, OPS: OBP + SLG };
}
export function suggestedEndReason(state: GameState): EndReason { return state.view.stopReason ?? 'early'; }
