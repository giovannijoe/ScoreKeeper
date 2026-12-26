// v0.6 Task 4: quick game setup. Remembered selections (stored in the 'settings' store under QUICK_PREFS_KEY) and ONE builder for the
// effective game configuration, used by both the quick Start and Confirm Game so the two paths can never produce different snapshots.
import { DEFAULT_POLICY, ENGINE } from './engine.ts';
import { defaultProfile, profileGameplayDefaults, resolveSnapshots, roePreload, unresolvedRules } from './profiles.ts';
import type { GlobalDefaults, LeagueProfile } from './profiles.ts';
import type { UnresolvedRule } from './profiles.ts';
import { resolveLineup } from './teams.ts';
import type { Team } from './teams.ts';
import type { GameConfig, GameplayRules, Player, RuleSnapshot, StatSnapshot } from './types.ts';

export const QUICK_PREFS_KEY = 'quickSetup';
/** Last-used selections. Never game data: losing this record only means the next setup starts from the normal defaults. */
export interface QuickPrefs { teamId: string; lineupChoice: string; profileKey: string; side: 'home' | 'away'; innings: number; runCap: number; openLastInning: boolean; coed: boolean }
/** Game-specific setup values (the Setup screen's form). */
export interface GameBasics { teamName: string; opponent: string; date: string; side: 'home' | 'away'; innings: number; runCap: number; openLastInning: boolean; coed: boolean; lineup: Player[]; bench: Player[] }
/** Setup values handed to Confirm Game. savedTeamId / lineupChoice / profileKey (v0.6) are selections, remembered after Start; they
 *  never enter the game record. scheduledPlanId (v0.9.5, SK-10) is set when Setup was opened from a prepared game: the start links
 *  the plan to the new game. v1.2.2 (#60): also the shape of a Setup draft (src/storage/setupDrafts.ts). */
export interface SetupBasics extends GameBasics { coedOverride?: boolean; savedTeamId?: string; lineupChoice?: string; profileKey?: string; scheduledPlanId?: string }

export const profileKey = (p: Pick<LeagueProfile, 'profileId' | 'version'>): string => `${p.profileId}@${p.version}`;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
/** Strict read of the stored record; anything unexpected is ignored (returns null) rather than trusted. */
export function readQuickPrefs(raw: unknown): QuickPrefs | null {
  if (!isObject(raw)) return null;
  const { teamId, lineupChoice, profileKey: key, side, innings, runCap, openLastInning, coed } = raw;
  if (typeof teamId !== 'string' || teamId.length > 100 || typeof lineupChoice !== 'string' || lineupChoice.length > 100 || typeof key !== 'string' || key.length > 200) return null;
  if ((side !== 'home' && side !== 'away') || !int(innings, 1, 12) || !int(runCap, 1, 99) || typeof openLastInning !== 'boolean' || typeof coed !== 'boolean') return null;
  return { teamId, lineupChoice, profileKey: key, side, innings, runCap, openLastInning, coed };
}
/** v0.8.1 replaced two built-in profiles with new ids. A remembered choice of the old one (never saved under its own name) moves to its replacement. */
const RETIRED_BUILT_INS: Readonly<Record<string, string>> = { 'seed-mls': 'seed-mls-coed', 'seed-snl': 'seed-snl-spn' };
/** The remembered profile: the newest saved version of the same profile id (so a later "Save as vN+1" is picked up), else the normal default. */
export function pickProfile(profiles: readonly LeagueProfile[], key?: string): LeagueProfile {
  let id = key?.slice(0, key.lastIndexOf('@'));
  if (id && !profiles.some(p => p.profileId === id) && RETIRED_BUILT_INS[id]) id = RETIRED_BUILT_INS[id];
  if (id?.startsWith('seed-') && profiles.some(p => p.profileId === `template-${id}`)) id = `template-${id}`;
  const same = id ? profiles.filter(p => p.profileId === id).sort((a, b) => b.version - a.version) : [];
  return same[0] ?? defaultProfile(profiles);
}
/** Starting point for a returning user: the remembered team with its remembered lineup (a deleted preset falls back to the default lineup). */
export function quickStartLineup(team: Team, prefs: QuickPrefs): { lineupChoice: string; lineup: Player[]; bench: Player[] } {
  const preset = team.presets?.find(x => x.id === prefs.lineupChoice);
  const lineupChoice = preset ? preset.id : 'default';
  return { lineupChoice, ...resolveLineup(team, preset ?? team.defaultLineup) };
}
export function lineupLabel(team: Team | undefined, choice: string): string {
  if (!team) return 'Entered for this game';
  const preset = team.presets?.find(x => x.id === choice);
  return preset ? preset.name : team.defaultLineup ? 'Default lineup' : 'All active players';
}
/** Gameplay a game starts with before any per-game edit: the profile's values, the setup values where the profile leaves them blank, and the coed switch. */
export function initialGameplay(profile: LeagueProfile, basics: Pick<GameBasics, 'innings' | 'runCap' | 'openLastInning' | 'coed'>): GameplayRules {
  const g = profileGameplayDefaults(profile, basics);
  return { ...g, coed: { ...g.coed, enabled: basics.coed } };
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Game-specific problems, checked the same way as the Setup screen (plus the fields HTML `required` covers there). */
export function basicsProblems(b: GameBasics): string[] {
  const p: string[] = [], all = [...b.lineup, ...b.bench];
  if (!b.teamName.trim()) p.push('Enter our team name.');
  if (!b.opponent.trim()) p.push('Enter the opponent.');
  if (!ISO_DATE.test(b.date) || Number.isNaN(Date.parse(b.date))) p.push('Choose the game date.');
  if (!b.lineup.length) p.push('Add at least one batter.');
  if (all.some(x => !x.name.trim())) p.push('Every player needs a name.');
  if (new Set(all.map(x => x.id)).size !== all.length) p.push('A player is listed twice.');
  const unmarked = all.filter(x => !x.category);
  if (b.coed && unmarked.length) p.push(`Coed game: tap M or F for ${unmarked.map(x => x.name.trim() || 'a player').join(', ')}.`);
  return p;
}
/** The one place a GameConfig is assembled from setup values and resolved snapshots. Slot ids derive from the player id, so they are stable. */
export function configFrom(b: GameBasics, gameplay: GameplayRules, league: RuleSnapshot, stat: StatSnapshot, id: string): GameConfig {
  const clean = (p: Player): Player => ({ ...p, name: p.name.trim(), number: p.number.trim() });
  const lineup = b.lineup.map(clean), bench = b.bench.map(clean);
  return { schema: 4, engine: ENGINE, id, teamName: b.teamName.trim(), opponent: b.opponent.trim(), date: b.date, side: b.side, roster: [...lineup, ...bench],
    lineup: lineup.map(p => ({ slotId: `slot-${p.id}`, playerId: p.id })),
    rules: { innings: gameplay.innings, runCap: gameplay.runCap, openLastInning: gameplay.openLastInning, outsPerHalf: 3 }, policy: DEFAULT_POLICY, league, stat };
}
export interface QuickPlan { gameplay: GameplayRules; roe: boolean | null; unresolved: UnresolvedRule[]; problems: string[]; config: GameConfig | null }
/** Validate the complete effective configuration for a quick Start: setup values, profile values, ROE (only a saved explicit choice counts) and M/F. */
export function quickPlan(b: GameBasics, profile: LeagueProfile, globals: GlobalDefaults, id: string, teamRoe?: boolean): QuickPlan {
  const roe = teamRoe ?? roePreload(profile), base = initialGameplay(profile, b);
  const gameplay: GameplayRules = { ...base, roeEnabled: roe ?? base.roeEnabled };
  const resolved = resolveSnapshots({ profile, gameplay, extraErrorRbiSelection: profile.extraErrorRbi, globals });
  const problems = [...basicsProblems(b), ...resolved.problems, ...(roe === null ? [`Choose whether to track ROE on the rules screen (Review rules).`] : [])];
  return { gameplay, roe, unresolved: unresolvedRules(gameplay), problems, config: problems.length ? null : configFrom(b, gameplay, resolved.league, resolved.stat, id) };
}
