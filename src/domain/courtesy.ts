// v0.9.3 (SK-11) courtesy runners. Pure rules; no storage or UI.
// A courtesy runner runs for a player already on base (often the pitcher or catcher). It is NOT a substitution: the player who reached keeps
// their batting slot and their place on the diamond, and the runner on base keeps its identity (undo, pending credits and the diamond are
// unchanged). The runner gains `runBy`: the person actually running. The run is credited to the player who reached (slowpitch rule);
// the courtesy runner is tracked as a CR, not credited with the run.
// The league decides how often a courtesy runner may be used. Physical facts are enforced (the courtesy runner is in today's game, is not on
// base and is not batting). League limits are TRACKED, never enforced: a choice that breaks one is recorded with a rule-check note.
import { currentBatterId, playerById, playerName } from './lineup.ts';
import type { Base, CourtesyPolicy, CourtesyRules, CourtesyUse, GameConfig, Runner, ViewState } from './types.ts';

export const COURTESY_POLICIES: readonly CourtesyPolicy[] = ['none', 'unlimited', 'once', 'last-out'];
export const COURTESY_POLICY_LABEL: Record<CourtesyPolicy, string> = {
  none: 'Not allowed', unlimited: 'Allowed, no limit', once: 'Once per player per game', 'last-out': 'Must be the player who made the last out',
};
const NONE: CourtesyRules = Object.freeze({ policy: 'none', sameBatterOnce: false });
/** The game's courtesy-runner rule. Absent (every game and profile before v0.9.3) means not allowed. */
export const courtesyRulesOf = (config: Pick<GameConfig, 'league'>): CourtesyRules => config.league.gameplay.courtesy ?? NONE;
export const courtesyAllowed = (config: Pick<GameConfig, 'league'>): boolean => courtesyRulesOf(config).policy !== 'none';
/** Limited rules are the ones with something to track. "Allowed, no limit" alone has no checks and no explanations (no friction). */
export const courtesyLimited = (rules: CourtesyRules): boolean => rules.policy === 'once' || rules.policy === 'last-out' || rules.sameBatterOnce;
/** Plain-language summary for rule lists and Game info. */
export function courtesyText(rules: CourtesyRules | undefined): string {
  const r = rules ?? NONE;
  return r.policy === 'none' ? COURTESY_POLICY_LABEL.none : `${COURTESY_POLICY_LABEL[r.policy]}${r.sameBatterOnce ? '; never twice for the same player' : ''}`;
}
/** Problems with a stored courtesy rule (blocks Start Game, like any other invalid rule). Absent is valid. */
export function courtesyProblem(rules: unknown): string | null {
  if (rules === undefined) return null;
  const r = rules as Partial<CourtesyRules> | null;
  return r && typeof r === 'object' && COURTESY_POLICIES.includes(r.policy as CourtesyPolicy) && typeof r.sameBatterOnce === 'boolean' ? null : 'Courtesy-runner rule is invalid.';
}
type CourtesyView = Pick<ViewState, 'bases' | 'cursor' | 'membership' | 'availability' | 'autoOuts' | 'courtesy' | 'outsBy'> & Partial<Pick<ViewState, 'order'>>;
/** The person on a base: the courtesy runner when there is one, else the player who reached. */
export const runnerPerson = (r: Runner): string => r.runBy ?? r.playerId;
/** "Chris (CR for Mike)" for a courtesy runner, else the player's name. */
export const runnerLabel = (config: GameConfig, r: Runner): string => r.runBy ? `${playerName(config, r.runBy)} (CR for ${playerName(config, r.playerId)})` : playerName(config, r.playerId);
/** Why this person cannot run at all (a physical fact, enforced), or null. */
export function courtesyBlock(config: GameConfig, view: CourtesyView, playerId: string): string | null {
  const p = playerById(config, playerId); if (!p) return 'That player is not in this game.';
  for (const base of [1, 2, 3] as Base[]) {
    const r = view.bases[base];
    if (r && (r.playerId === playerId || r.runBy === playerId)) return `${p.name} is already on ${base}B.`;
  }
  if (currentBatterId(config, view) === playerId) return `${p.name} is batting now.`;
  return null;
}
/** The person who made our team's most recent out in this game (coed: the most recent out of that M / F category), or null. */
export function lastOutBy(config: GameConfig, view: Pick<ViewState, 'outsBy'>, category?: 'M' | 'F'): string | null {
  const outs = view.outsBy ?? [];
  for (let i = outs.length - 1; i >= 0; i--) if (!category || playerById(config, outs[i])?.category === category) return outs[i];
  return null;
}
/** League-limit checks for one choice. Empty when the choice is within the rules, and always empty for "Allowed, no limit" alone. */
export function courtesyChecks(config: GameConfig, view: CourtesyView, runner: Runner, playerId: string): string[] {
  const rules = courtesyRulesOf(config); if (!courtesyLimited(rules)) return [];
  const uses: readonly CourtesyUse[] = view.courtesy ?? [], by = playerName(config, playerId), forName = playerName(config, runner.playerId), checks: string[] = [];
  const coed = config.league.gameplay.coed.enabled, catFor = playerById(config, runner.playerId)?.category, catBy = playerById(config, playerId)?.category;
  if (rules.policy === 'once' && uses.some(u => u.byPlayerId === playerId)) checks.push(`${by} has already been a courtesy runner in this game (once per player).`);
  if (rules.policy === 'last-out') {
    const last = lastOutBy(config, view, coed ? catFor : undefined);
    if (!last) checks.push(`Nobody${coed && catFor ? ` of category ${catFor}` : ''} on our team has made an out yet (last-out rule).`);
    else if (last !== playerId) checks.push(`The last out${coed && catFor ? ` by a player of category ${catFor}` : ''} was made by ${playerName(config, last)}, not ${by} (last-out rule).`);
  }
  if (rules.sameBatterOnce && uses.some(u => u.byPlayerId === playerId && u.forPlayerId === runner.playerId)) checks.push(`${by} has already run for ${forName} in this game.`);
  if (coed && catFor && catBy && catFor !== catBy) checks.push(`Coed: ${forName} is ${catFor} and ${by} is ${catBy}.`);
  return checks;
}
export interface CourtesyCandidate { playerId: string; name: string; number: string; category?: 'M' | 'F'; where: 'batting' | 'bench'; checks: string[] }
/** Everyone who may physically run for this runner: today's batting order (in order) and then the bench, without anyone on base or batting.
 *  Each carries the league-limit checks a choice would record (none under "Allowed, no limit"). */
export function courtesyCandidates(config: GameConfig, view: CourtesyView, runnerId: string): CourtesyCandidate[] {
  const runner = Object.values(view.bases).find(r => r?.id === runnerId); if (!runner) return [];
  const batting = (view.order ?? config.lineup).map(s => view.membership[s.slotId]), inOrder = new Set(batting);
  const order = [...batting, ...config.roster.map(p => p.id).filter(id => !inOrder.has(id))];
  return order.filter(id => id !== runner.playerId && id !== runner.runBy && !courtesyBlock(config, view, id)).map(id => {
    const p = playerById(config, id)!;
    return { playerId: id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}), where: inOrder.has(id) ? 'batting' as const : 'bench' as const, checks: courtesyChecks(config, view, runner, id) };
  });
}
