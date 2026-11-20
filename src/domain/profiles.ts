import type { CoedRules, FieldStatus, GameplayRules, RuleField, RuleSnapshot, StatSnapshot, ValueOrigin } from './types.ts';

/** Profile gameplay may leave basic play values to the setup form (null = review the scorer's setup values). */
export type ProfileGameplay = Omit<GameplayRules, 'innings' | 'runCap' | 'openLastInning'> & { innings: number | null; runCap: number | null; openLastInning: boolean | null };
export interface LeagueProfile {
  profileId: string; version: number; name: string; provenance: string; status: 'draft' | 'partly-confirmed';
  gameplay: ProfileGameplay; extraErrorRbi: 'inherit' | 'on' | 'off';
  fieldStatus: Record<RuleField, FieldStatus>; notes: Partial<Record<RuleField, string>>; savedAt?: string;
}
export interface GlobalDefaults { extraErrorRbi: boolean }
export const GLOBAL_DEFAULTS: GlobalDefaults = Object.freeze({ extraErrorRbi: true });
export const RULE_FIELDS: readonly RuleField[] = ['innings', 'runCap', 'openLastInning', 'fence', 'fenceCount', 'fencePenalty', 'roe', 'extraErrorRbi', 'absence', 'reentry', 'coed', 'time', 'mercy', 'calledScore'];
export const FIELD_LABELS: Record<RuleField, string> = {
  innings: 'Scheduled innings', runCap: 'Ordinary half run cap', openLastInning: 'Scheduled final inning open', fence: 'Fence HR limit mode',
  fenceCount: 'Fence count basis / scope', fencePenalty: 'Excess fence penalty', roe: 'ROE availability', extraErrorRbi: 'Extra throw/error RBI after a hit',
  absence: 'Absent batter policy', reentry: 'Substitution re-entry', coed: 'Coed game (M/F walk rule)', time: 'Time limit', mercy: 'Mercy / run-ahead', calledScore: 'Called / unfinished game score',
};
const allStatus = (status: FieldStatus): Record<RuleField, FieldStatus> => Object.fromEntries(RULE_FIELDS.map(f => [f, status])) as Record<RuleField, FieldStatus>;
const baseGameplay = (): ProfileGameplay => ({
  innings: null, runCap: null, openLastInning: null,
  fence: { mode: 'unlimited', total: null, initial: null, lead: null, label: '', scope: 'game', capException: false, walkoffException: true, penalty: 'unconfirmed' },
  roeEnabled: false, absence: { policy: 'unresolved', repeat: 'each-turn', stat: 'pending' }, reentry: 'unconfirmed',
  coed: { enabled: false, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] }, time: { minutes: null, expiry: 'finish-inning' },
  mercy: { enabled: false, threshold: null, afterInning: null, homeLeadAfterTop: false, homeBattingEnds: false }, calledScore: 'unconfirmed',
});
/** Draft seeds. Names and supplied facts come from Giovanni's feedback; nothing here is a verified league rulebook. */
export const SEED_PROFILES: readonly LeagueProfile[] = Object.freeze([
  {
    profileId: 'seed-snl', version: 1, name: 'Sunday Nigh Lights (SNL)', provenance: 'User-supplied draft seed (v0.4 design plan §3.3). No fence; fence limits N/A.', status: 'draft',
    gameplay: { ...baseGameplay(), fence: { ...baseGameplay().fence, mode: 'none' } }, extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), fence: 'confirmed', fenceCount: 'confirmed', fencePenalty: 'confirmed', roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: { fence: 'No fence: HR(F) is not applicable. HR(I) remains a live-ball option.', innings: 'Review the setup values; no SNL innings/cap was supplied.' },
  },
  {
    profileId: 'seed-mls', version: 1, name: 'MLS Scarb Sat', provenance: 'User-supplied draft seed (v0.4 design plan §3.3). Fence matching 2+1; mercy 12 runs after 5.', status: 'partly-confirmed',
    gameplay: { ...baseGameplay(), fence: { ...baseGameplay().fence, mode: 'match', initial: 2, lead: 1 }, mercy: { enabled: true, threshold: 12, afterInning: 5, homeLeadAfterTop: false, homeBattingEnds: false } },
    extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), fence: 'confirmed', fenceCount: 'proposed', mercy: 'confirmed', roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: { fence: 'Each team may hit two credited fence HRs; a team at two waits until both have two; then a team may lead by at most one.', fenceCount: 'Game-cumulative scope and credited-HR count basis are proposed, not confirmed.', fencePenalty: 'Excess-ball penalty not supplied: use the manual umpire ruling.', mercy: '12-run lead after 5 supplied. Home-turn details unconfirmed: the home team keeps its turn by default.' },
  },
  {
    profileId: 'seed-generic', version: 1, name: 'Generic baseline (v0.3-compatible)', provenance: 'Clone of the v0.3 manual setup. Not a named league rulebook.', status: 'draft',
    gameplay: baseGameplay(), extraErrorRbi: 'inherit', fieldStatus: { ...allStatus('proposed'), absence: 'unconfirmed', reentry: 'unconfirmed', fencePenalty: 'unconfirmed', calledScore: 'unconfirmed' },
    notes: { fence: 'Select no-fence / unlimited / fixed / matching explicitly; the template name certifies nothing.' },
  },
  {
    profileId: 'seed-match-equal', version: 1, name: 'Other league “match-and (=)”', provenance: 'Only the user label “match-and (=)” is known.', status: 'draft',
    gameplay: { ...baseGameplay(), fence: { ...baseGameplay().fence, mode: 'unconfirmed', label: 'match-and (=)' } }, extraErrorRbi: 'inherit',
    fieldStatus: allStatus('unconfirmed'),
    notes: { fence: "'=' is not translated into zero lead, fixed two, or any formula. Confirm answers at 0/0, 1/0, N/(N−1), N/N and (N+1)/N, then select fixed or matching." },
  },
] satisfies LeagueProfile[]);

/** v0.5 coed presets. Rulebooks differ on the woman who follows a walked man (research 2026-11-20); in all of them the man takes two bases and other runners move only if forced. */
export type CoedPreset = 'choose' | 'two-outs' | 'must-bat';
export const COED_PRESETS: Record<CoedPreset, { label: string; source: string; outs: number[] }> = {
  choose: { label: 'She chooses: take first base or bat', source: 'NSA Rule 7 (coed) · USSSA Rule 14 Sec. 4', outs: [0, 1, 2] },
  'two-outs': { label: 'She bats — except with two out she may choose', source: 'USA Softball Rule 8 Sec. 1 (coed)', outs: [2] },
  'must-bat': { label: 'She must bat', source: 'SPN Rule 10 Sec. 3', outs: [] },
};
export function coedPreset(c: CoedRules): CoedPreset | 'custom' {
  const key = (Object.keys(COED_PRESETS) as CoedPreset[]).find(k => stableJson(COED_PRESETS[k].outs) === stableJson([...c.femaleOptionOuts].sort()));
  return key && c.trigger === 'male-before-female' ? key : 'custom';
}
export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value as object).sort().filter(k => (value as Record<string, unknown>)[k] !== undefined).map(k => `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
}
/** FNV-1a 32-bit; an integrity fingerprint, not a security hash. */
export function fingerprint(value: unknown): string {
  let hash = 0x811c9dc5; const text = stableJson(value);
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash.toString(16).padStart(8, '0');
}
const intIn = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
/** Problems that block Start Game: unknown fields needed by an ENABLED feature, or invalid values. */
export function gameplayProblems(g: GameplayRules): string[] {
  const p: string[] = [];
  if (!intIn(g.innings, 1, 12)) p.push('Scheduled innings must be 1–12.');
  if (!intIn(g.runCap, 1, 99)) p.push('Ordinary half run cap must be 1–99.');
  const f = g.fence;
  if (!['none', 'unlimited', 'fixed', 'match', 'unconfirmed'].includes(f.mode)) p.push('Choose a fence mode.');
  if (f.mode === 'fixed' && !intIn(f.total, 0, 99)) p.push('Fixed fence limit needs a whole-number total C (0–99).');
  if (f.mode === 'match' && (!intIn(f.initial, 1, 99) || !intIn(f.lead, 1, 99))) p.push('Matching mode needs positive whole numbers N (initial per team) and K (lead). K = 0 is not accepted as a reading of “=”.');
  if (f.mode === 'unconfirmed' && !f.label.trim()) p.push('An unconfirmed fence mode needs the league’s own label.');
  if (!['game', 'half'].includes(f.scope)) p.push('Fence count scope must be game or half.');
  if (!['skip', 'auto-out', 'unresolved'].includes(g.absence.policy) || !['each-turn', 'once'].includes(g.absence.repeat) || !['pending', 'team-only'].includes(g.absence.stat)) p.push('Absence policy is invalid.');
  if (!['allowed', 'not-allowed', 'unconfirmed'].includes(g.reentry)) p.push('Re-entry policy is invalid.');
  if (g.coed.enabled && (!['male-before-female', 'any-male'].includes(g.coed.trigger) || !Array.isArray(g.coed.femaleOptionOuts) || g.coed.femaleOptionOuts.some(o => !intIn(o, 0, 2)))) p.push('Coed rule needs a trigger and the outs at which the female-rule option applies.');
  if (g.time.minutes !== null && !intIn(g.time.minutes, 1, 300)) p.push('Time limit must be 1–300 minutes or left unconfigured.');
  if (!['finish-inning', 'finish-pa', 'hard-stop'].includes(g.time.expiry)) p.push('Time expiry effect is invalid.');
  if (g.mercy.enabled && (!intIn(g.mercy.threshold, 1, 99) || !intIn(g.mercy.afterInning, 1, 12))) p.push('Mercy needs a run threshold and the inning after which it applies.');
  if (!['actual', 'revert', 'unconfirmed'].includes(g.calledScore)) p.push('Called-score treatment is invalid.');
  if (typeof g.roeEnabled !== 'boolean') p.push('Choose whether ROE is enabled for this game.');
  return p;
}
export interface ResolveInput { profile: LeagueProfile; gameplay: GameplayRules; extraErrorRbiSelection: 'inherit' | 'on' | 'off'; globals: GlobalDefaults }
/** Resolve every inherited field to a concrete value and record its origin. Later profile/global edits never touch the result. */
export function resolveSnapshots({ profile, gameplay, extraErrorRbiSelection, globals }: ResolveInput): { league: RuleSnapshot; stat: StatSnapshot; problems: string[] } {
  const g: GameplayRules = structuredClone(gameplay);
  const pg = profile.gameplay;
  const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);
  const origin = (field: RuleField, a: unknown, b: unknown): ValueOrigin => same(a, b) ? 'profile' : 'override';
  const valueOrigins: Record<RuleField, ValueOrigin> = {
    innings: origin('innings', g.innings, pg.innings), runCap: origin('runCap', g.runCap, pg.runCap), openLastInning: origin('openLastInning', g.openLastInning, pg.openLastInning),
    fence: origin('fence', [g.fence.mode, g.fence.total, g.fence.initial, g.fence.lead, g.fence.label], [pg.fence.mode, pg.fence.total, pg.fence.initial, pg.fence.lead, pg.fence.label]),
    fenceCount: origin('fenceCount', [g.fence.scope, g.fence.capException, g.fence.walkoffException], [pg.fence.scope, pg.fence.capException, pg.fence.walkoffException]),
    fencePenalty: origin('fencePenalty', g.fence.penalty, pg.fence.penalty), roe: origin('roe', g.roeEnabled, pg.roeEnabled),
    extraErrorRbi: extraErrorRbiSelection === 'inherit' ? 'global' : extraErrorRbiSelection === profile.extraErrorRbi ? 'profile' : 'override',
    absence: origin('absence', g.absence, pg.absence), reentry: origin('reentry', g.reentry, pg.reentry), coed: origin('coed', g.coed, pg.coed),
    time: origin('time', g.time, pg.time), mercy: origin('mercy', g.mercy, pg.mercy), calledScore: origin('calledScore', g.calledScore, pg.calledScore),
  };
  const league0 = { profileId: profile.profileId, profileVersion: profile.version, profileName: profile.name, provenance: profile.provenance, fieldStatus: { ...profile.fieldStatus }, valueOrigins, gameplay: g };
  const league: RuleSnapshot = { ...league0, hash: fingerprint(league0) };
  const extra = extraErrorRbiSelection === 'inherit' ? globals.extraErrorRbi : extraErrorRbiSelection === 'on';
  const stat0 = { label: extra ? 'custom' as const : 'strict' as const, extraErrorRbi: extra, extraErrorRbiSelection, roeRbi: 'none' as const };
  return { league, stat: { ...stat0, hash: fingerprint(stat0) }, problems: gameplayProblems(g) };
}
export function profileGameplayDefaults(profile: LeagueProfile, setup: { innings: number; runCap: number; openLastInning: boolean }): GameplayRules {
  const g = structuredClone(profile.gameplay);
  return { ...g, innings: g.innings ?? setup.innings, runCap: g.runCap ?? setup.runCap, openLastInning: g.openLastInning ?? setup.openLastInning };
}
export function verifySnapshotHashes(league: RuleSnapshot, stat: StatSnapshot): boolean {
  const { hash: lh, ...l } = league; const { hash: sh, ...s } = stat;
  return fingerprint(l) === lh && fingerprint(s) === sh;
}
/** Plain-language preview of the fence rule used at Confirm Game and in Why panels. */
export function fencePreview(g: GameplayRules): string {
  const f = g.fence; const scope = f.scope === 'game' ? 'across the game' : 'within each half';
  switch (f.mode) {
    case 'none': return 'No fence: a fence HR is not applicable (not “0 allowed”). Inside-the-park HR remains available.';
    case 'unlimited': return 'Fence HRs are unlimited; outcome and award validation still apply.';
    case 'fixed': return `Each team may hit ${f.total} credited fence HR${f.total === 1 ? '' : 's'} ${scope}. The next one is legal while own + 1 ≤ ${f.total}.`;
    case 'match': return `Each team may hit ${f.initial} credited fence HR${f.initial === 1 ? '' : 's'}. A team at ${f.initial} waits until both teams have ${f.initial}. Thereafter a team’s next fence HR is legal only if its new total is at most ${f.lead} above the other team’s confirmed total. Counts apply ${scope}.`;
    case 'unconfirmed': return `“${f.label}” is recorded as the league label only. It is not translated into a formula; use an umpire ruling for each fence ball until the definition is confirmed.`;
  }
}
