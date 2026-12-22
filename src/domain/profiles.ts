import { courtesyProblem } from './courtesy.ts';
import type { CoedRules, FieldStatus, GameplayRules, RuleField, RuleSnapshot, SacFlyRule, StatSnapshot, ValueOrigin } from './types.ts';

/** Profile gameplay may leave basic play values to the setup form (null = review the scorer's setup values). */
export type ProfileGameplay = Omit<GameplayRules, 'innings' | 'runCap' | 'openLastInning'> & { innings: number | null; runCap: number | null; openLastInning: boolean | null };
/** v0.8.1: the softball association a league's rules are modelled on. */
export type Association = 'NSA' | 'SPN' | 'USSSA';
export interface LeagueProfile {
  profileId: string; version: number; name: string; provenance: string; status: 'draft' | 'partly-confirmed';
  /** v0.8.1: the association this league is based on. Absent on profiles saved before v0.8.1 ("not set"). */
  basedOn?: Association;
  gameplay: ProfileGameplay; extraErrorRbi: 'inherit' | 'on' | 'off';
  fieldStatus: Record<RuleField, FieldStatus>; notes: Partial<Record<RuleField, string>>; savedAt?: string;
  /** v0.6: true only when the scorer explicitly chose ROE ON/OFF before saving this version. Absent on seeds and on versions saved before v0.6. */
  roeConfigured?: boolean;
}
export interface GlobalDefaults { extraErrorRbi: boolean }
export const GLOBAL_DEFAULTS: GlobalDefaults = Object.freeze({ extraErrorRbi: true });
export const RULE_FIELDS: readonly RuleField[] = ['innings', 'runCap', 'openLastInning', 'fence', 'fenceCount', 'fencePenalty', 'roe', 'extraErrorRbi', 'absence', 'reentry', 'coed', 'time', 'mercy', 'calledScore', 'sacFly'];
export const FIELD_LABELS: Record<RuleField, string> = {
  innings: 'Scheduled innings', runCap: 'Ordinary half run cap', openLastInning: 'Scheduled final inning open', fence: 'Fence HR limit mode',
  fenceCount: 'Fence count basis / scope', fencePenalty: 'Excess fence penalty', roe: 'ROE availability', extraErrorRbi: 'Extra throw/error RBI after a hit',
  absence: 'Absent batter policy', reentry: 'Substitution re-entry', coed: 'Coed game (M/F walk rule)', time: 'Time limit', mercy: 'Mercy / run-ahead', calledScore: 'Called / unfinished game score',
  sacFly: 'Sacrifice fly',
};
/** Rule-confidence status of one field. Profiles saved and games started before v0.8.1 have no sacrifice-fly status: it reads as unconfirmed. */
export const statusOf = (fieldStatus: Partial<Record<RuleField, FieldStatus>>, field: RuleField): FieldStatus => fieldStatus[field] ?? 'unconfirmed';
/** Every field present (a profile saved before v0.8.1 gains an unconfirmed sacrifice-fly status). Values are never changed. */
export const withAllStatus = (fieldStatus: Partial<Record<RuleField, FieldStatus>>): Record<RuleField, FieldStatus> => Object.fromEntries(RULE_FIELDS.map(f => [f, statusOf(fieldStatus, f)])) as Record<RuleField, FieldStatus>;
const allStatus = (status: FieldStatus): Record<RuleField, FieldStatus> => Object.fromEntries(RULE_FIELDS.map(f => [f, status])) as Record<RuleField, FieldStatus>;
const baseGameplay = (): ProfileGameplay => ({
  innings: null, runCap: null, openLastInning: null,
  fence: { mode: 'unlimited', total: null, initial: null, lead: null, label: '', scope: 'game', capException: false, walkoffException: true, penalty: 'unconfirmed' },
  roeEnabled: false, absence: { policy: 'unresolved', repeat: 'each-turn', stat: 'pending' }, reentry: 'unconfirmed',
  coed: { enabled: false, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] }, time: { minutes: null, expiry: 'finish-inning' },
  mercy: { enabled: false, threshold: null, afterInning: null, homeLeadAfterTop: false, homeBattingEnds: false }, calledScore: 'unconfirmed',
});
/** v0.5 coed presets. Rulebooks differ on the woman who follows a walked man (research 2026-11-20); in all of them the man takes two bases and other runners move only if forced. */
export type CoedPreset = 'choose' | 'two-outs' | 'must-bat';
export const COED_PRESETS: Record<CoedPreset, { label: string; source: string; outs: number[] }> = {
  choose: { label: 'She chooses: take first base or bat', source: 'NSA Rule 7 (coed) · USSSA Rule 14 Sec. 4', outs: [0, 1, 2] },
  'two-outs': { label: 'She bats — except with two out she may choose', source: 'USA Softball Rule 8 Sec. 1 (coed)', outs: [2] },
  'must-bat': { label: 'She must bat', source: 'SPN Rule 10 Sec. 3', outs: [] },
};
/** v0.8.1: the walk options offered when editing rules (USA Softball's two-out option stays readable for games that used it). */
export const COED_CHOICES: readonly CoedPreset[] = ['choose', 'must-bat'];
/** v0.8.1 association templates. Each supplies the rules a league inherits unless it overrides them. Sources: research 2026-11-20 and
 *  Giovanni's league notes. The NSA sacrifice-fly rule has not been checked against the NSA rulebook, so it stays outfield-only and unconfirmed. */
export const ASSOCIATIONS: Record<Association, { name: string; coed: 'choose' | 'must-bat'; sacFly: SacFlyRule; sacFlyKnown: boolean; summary: string }> = {
  NSA: { name: 'NSA', coed: 'choose', sacFly: 'outfield', sacFlyKnown: false, summary: 'Coed: she chooses to walk or bat. Over-limit fence HR: batter out. Sacrifice fly: outfield catch (not yet checked).' },
  SPN: { name: 'SPN', coed: 'must-bat', sacFly: 'any-fielder', sacFlyKnown: true, summary: 'Coed: she must bat. Over-limit fence HR: batter out. Sacrifice fly: any fielder’s catch.' },
  USSSA: { name: 'USSSA', coed: 'choose', sacFly: 'any-fielder', sacFlyKnown: true, summary: 'Coed: she chooses to walk or bat. Over-limit fence HR: batter out. Sacrifice fly: any fielder’s catch.' },
};
export const ASSOCIATION_KEYS = Object.keys(ASSOCIATIONS) as Association[];
/** v0.9.5 (B-110): one Captain confirmation of a team's copy. Every rule starts proposed, including association-supplied
 *  values, because the team is confirming its own copy rather than inheriting the template's confidence markers. ROE is off. */
export function teamCopyFromTemplate(template: LeagueProfile, ids: { profileId: string; name: string; version?: number }): LeagueProfile {
  const copy = structuredClone(template);
  copy.profileId = ids.profileId;
  copy.name = ids.name;
  copy.version = ids.version ?? 1;
  copy.status = 'draft';
  copy.provenance = `Team copy of ${template.name} v${template.version}. Every rule starts proposed; the team's Captain confirms.`;
  copy.fieldStatus = allStatus('proposed');
  copy.gameplay = { ...copy.gameplay, roeEnabled: false };
  copy.roeConfigured = false;
  delete copy.savedAt;
  return copy;
}
/** Mark every field, or only the selected fields, confirmed. Existing versions are never edited: callers save a new version. */
export function withConfirmation(profile: LeagueProfile, fields: 'all' | readonly RuleField[]): LeagueProfile {
  const copy = structuredClone(profile);
  const chosen = fields === 'all' ? RULE_FIELDS : fields;
  for (const field of chosen) copy.fieldStatus[field] = 'confirmed';
  copy.status = 'partly-confirmed';
  delete copy.savedAt;
  return copy;
}
/** The label the review screen shows. `status` keeps its stored compatibility values; this derives the useful one. */
export function confirmationLabel(profile: LeagueProfile): 'proposed' | 'confirmed' | 'draft' | 'partly confirmed' {
  const statuses = RULE_FIELDS.map(f => statusOf(profile.fieldStatus, f));
  if (statuses.every(s => s === 'confirmed')) return 'confirmed';
  if (statuses.every(s => s === 'proposed')) return 'proposed';
  return profile.status === 'draft' ? 'draft' : 'partly confirmed';
}
/** Rules decided on the field by the umpire versus rules about how the book is kept (B-110 groups). */
export const RULE_GROUPS: readonly { label: string; fields: readonly RuleField[] }[] = [
  { label: 'Field and game rules', fields: ['innings', 'runCap', 'openLastInning', 'fence', 'fenceCount', 'fencePenalty', 'absence', 'reentry', 'coed', 'time', 'mercy', 'calledScore'] },
  { label: 'Scorekeeping choices', fields: ['roe', 'extraErrorRbi', 'sacFly'] },
];
export function applyAssociation<G extends Pick<GameplayRules, 'coed' | 'fence' | 'sacFly'>>(g: G, association: Association): G {
  const a = ASSOCIATIONS[association];
  return { ...g, coed: { ...g.coed, trigger: 'male-before-female', femaleOptionOuts: [...COED_PRESETS[a.coed].outs] }, fence: { ...g.fence, penalty: 'dead-ball-out' }, sacFly: a.sacFly };
}
/** Statuses an association supplies: confirmed only where the association's rule is known. */
export const associationStatus = (association: Association): Partial<Record<RuleField, FieldStatus>> => ({ coed: 'confirmed', fencePenalty: 'confirmed', sacFly: ASSOCIATIONS[association].sacFlyKnown ? 'confirmed' : 'unconfirmed' });
const template = (association: Association): LeagueProfile => ({
  profileId: `seed-${association.toLowerCase()}`, version: 1, name: `${association} template`, basedOn: association, status: 'draft',
  provenance: `${association} rules as a starting point for a league. Edit the rules and save them under your league’s name.`,
  gameplay: applyAssociation(baseGameplay(), association), extraErrorRbi: 'inherit',
  fieldStatus: { ...allStatus('unconfirmed'), ...associationStatus(association), roe: 'proposed', extraErrorRbi: 'proposed' },
  notes: { fence: 'Set your league’s fence home-run limit.' },
});
const MLS_FENCE = { mode: 'match' as const, initial: 2, lead: 1 }, MLS_MERCY = { enabled: true, threshold: 12, afterInning: 5, homeLeadAfterTop: false, homeBattingEnds: false };
const MLS_NOTES = { fence: 'Each team may hit two fence HRs. A team at two waits until both teams have two; after that a team may lead by at most one.', fenceCount: 'Counted across the game (proposed, not confirmed).' };
/** Built-in profiles (v0.8.1 ids are new, so they never collide with a version a user saved of a v0.8.0 built-in, such as seed-mls@2): Giovanni's leagues, each based on its association, and the three association templates. Nothing here is an official rulebook. */
export const SEED_PROFILES: readonly LeagueProfile[] = Object.freeze([
  {
    profileId: 'seed-snl-spn', version: 1, name: 'SNL (Sunday Night Lights)', basedOn: 'SPN', provenance: 'Men’s league based on SPN. No fence, so fence home runs do not apply.', status: 'draft',
    gameplay: { ...applyAssociation(baseGameplay(), 'SPN'), fence: { ...applyAssociation(baseGameplay(), 'SPN').fence, mode: 'none' } }, extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), ...associationStatus('SPN'), fence: 'confirmed', fenceCount: 'confirmed', roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: { fence: 'No fence: HR(F) does not apply. HR(I) is still available.', innings: 'No innings or run cap supplied: check the setup values.' },
  },
  {
    profileId: 'seed-mls-coed', version: 1, name: 'MLS Coed', basedOn: 'NSA', provenance: 'Coed league based on NSA. Fence HRs: 2, then up 1. Mercy: 12 runs after 5 innings.', status: 'partly-confirmed',
    gameplay: { ...applyAssociation(baseGameplay(), 'NSA'), fence: { ...applyAssociation(baseGameplay(), 'NSA').fence, ...MLS_FENCE }, mercy: MLS_MERCY }, extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), ...associationStatus('NSA'), fence: 'confirmed', fenceCount: 'proposed', mercy: 'confirmed', roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: MLS_NOTES,
  },
  {
    profileId: 'seed-mls-mens', version: 1, name: 'MLS Mens', basedOn: 'NSA', provenance: 'Men’s league based on NSA. Fence HRs: 2, then up 1. Mercy: 12 runs after 5 innings.', status: 'partly-confirmed',
    gameplay: { ...applyAssociation(baseGameplay(), 'NSA'), fence: { ...applyAssociation(baseGameplay(), 'NSA').fence, ...MLS_FENCE }, mercy: MLS_MERCY }, extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), ...associationStatus('NSA'), fence: 'confirmed', fenceCount: 'proposed', mercy: 'confirmed', roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: MLS_NOTES,
  },
  {
    profileId: 'seed-whitby', version: 1, name: 'Whitby Coed', basedOn: 'NSA', provenance: 'Coed league based on NSA. Its own limits have not been supplied yet.', status: 'draft',
    gameplay: applyAssociation(baseGameplay(), 'NSA'), extraErrorRbi: 'inherit',
    fieldStatus: { ...allStatus('unconfirmed'), ...associationStatus('NSA'), roe: 'proposed', extraErrorRbi: 'proposed' },
    notes: { fence: 'Fence home-run limit not supplied: set it under Edit rules.' },
  },
  template('NSA'), template('SPN'), template('USSSA'),
  {
    profileId: 'seed-generic', version: 1, name: 'Generic baseline (no association)', provenance: 'Every rule set by hand. Not based on an association.', status: 'draft',
    gameplay: baseGameplay(), extraErrorRbi: 'inherit', fieldStatus: { ...allStatus('proposed'), absence: 'unconfirmed', reentry: 'unconfirmed', fencePenalty: 'unconfirmed', calledScore: 'unconfirmed', sacFly: 'unconfirmed' },
    notes: { fence: 'Choose no fence, unlimited, fixed or matching.' },
  },
] satisfies LeagueProfile[]);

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
  if (g.sacFly !== undefined && !['outfield', 'any-fielder'].includes(g.sacFly)) p.push('Sacrifice-fly rule is invalid.');
  const courtesy = courtesyProblem(g.courtesy); if (courtesy) p.push(courtesy);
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
    sacFly: origin('sacFly', g.sacFly ?? 'outfield', pg.sacFly ?? 'outfield'),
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
/** v0.9.3 (F8): the current version of each profile (its highest version), in the order given. Older versions are never deleted: they stay
 *  stored and are only hidden from lists, because finished games keep the rules they were played under (each game has its own frozen copy). */
export function currentProfiles<T extends Pick<LeagueProfile, 'profileId' | 'version'>>(list: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const p of list) { const b = best.get(p.profileId); if (!b || p.version > b.version) best.set(p.profileId, p); }
  return list.filter(p => best.get(p.profileId) === p);
}
/** Available for new games. Existing schedules resolve against the complete version history. */
export function ruleTemplateChoices(list: readonly LeagueProfile[]): LeagueProfile[] {
  const published = new Set(list.filter(p => p.profileId.startsWith('template-')).map(p => p.profileId));
  const choices = currentProfiles(list.filter(p => p.profileId.startsWith('template-')
    || (p.profileId.startsWith('seed-') && !isUserProfile(p) && !published.has(`template-${p.profileId}`))));
  const generic = choices.find(p => ['seed-generic', 'template-seed-generic'].includes(p.profileId));
  return generic ? [generic, ...choices.filter(p => p !== generic)] : choices;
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

// ---- v0.6 Task 3: ROE inheritance, effective-rule summary and unresolved-rule reporting. Pure; no scoring or snapshot logic changes. ----
/** A profile the user saved on this device (stored versions carry `savedAt`; built-in seeds never do). */
export const isUserProfile = (p: LeagueProfile): boolean => p.savedAt !== undefined;
/** ROE choice to preload into a new game, or null when the scorer must decide.
 *  Only a user-saved profile whose ROE was explicitly chosen when it was saved (`roeConfigured`) supplies one. Seeds, profiles saved before v0.6 and
 *  profiles saved with ROE unchosen never do: `gameplay.roeEnabled` is `false` on all of those, and that default is not a decision. */
export const roePreload = (p: LeagueProfile): boolean | null => isUserProfile(p) && p.roeConfigured === true ? p.gameplay.roeEnabled : null;
/** The profile to show first at Confirm Game: the most recently saved user profile, else the first in the list. */
export function defaultProfile(profiles: readonly LeagueProfile[]): LeagueProfile {
  const saved = profiles.filter(isUserProfile).sort((a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? ''));
  return saved[0] ?? profiles[0];
}
export interface RuleRow { field: RuleField; label: string; value: string; status: FieldStatus }
export interface UnresolvedRule { field: RuleField; label: string; detail: string }
const fenceShort = (f: GameplayRules['fence']): string => {
  switch (f.mode) {
    case 'none': return 'No fence (fence HR not applicable)';
    case 'unlimited': return 'Unlimited fence HRs';
    case 'fixed': return `${f.total} per team${f.scope === 'half' ? ' per inning' : ''}`;
    case 'match': return `${f.initial} per team, then lead by at most ${f.lead}`;
    case 'unconfirmed': return `“${f.label}” (not defined)`;
  }
};
/** One plain-language line per rule, with the rule-confidence status shown beside it. Values are what the game will use; status never changes them. */
export function ruleRows(g: GameplayRules, status: Record<RuleField, FieldStatus>, extraLabel: string): RuleRow[] {
  const row = (field: RuleField, value: string): RuleRow => ({ field, label: FIELD_LABELS[field], value, status: statusOf(status, field) });
  const absence = g.absence.policy === 'skip' ? 'Skip the slot' : g.absence.policy === 'auto-out' ? `Auto-out (${g.absence.repeat === 'once' ? 'once per slot' : 'each turn'})` : 'Umpire decides each time';
  const reentry = { allowed: 'Allowed', 'not-allowed': 'Not allowed', unconfirmed: 'Not known: umpire check each time' }[g.reentry];
  const called = { actual: 'Keep the observed score', revert: 'Revert to last full inning', unconfirmed: 'Not known: choose at End Game' }[g.calledScore];
  const rows = [
    row('innings', `${g.innings} innings`), row('runCap', `${g.runCap} runs per half${g.openLastInning ? ', final inning open' : ''}`),
    row('fence', fenceShort(g.fence)),
    row('absence', absence), row('reentry', reentry),
    row('coed', g.coed.enabled ? `Coed · ${g.coed.femaleOptionOuts.length === 0 ? 'she must bat' : g.coed.femaleOptionOuts.length === 3 ? 'she chooses: walk or bat' : 'she may choose with two out'}` : 'Not coed'),
    row('sacFly', (g.sacFly ?? 'outfield') === 'any-fielder' ? 'Any fielder’s catch' : 'Outfielder’s catch only'),
    row('time', g.time.minutes ? `${g.time.minutes} min` : 'Not set: no timer'),
    row('mercy', g.mercy.enabled ? `${g.mercy.threshold}-run lead after inning ${g.mercy.afterInning}` : 'Off'),
    row('calledScore', called),
    row('extraErrorRbi', extraLabel),
  ];
  return rows;
}
/** Rules whose value leaves a decision to the umpire during play. These come from VALUES (unknown / unresolved), not from the status label. */
export function unresolvedRules(g: GameplayRules): UnresolvedRule[] {
  const out: UnresolvedRule[] = [];
  const add = (field: RuleField, detail: string) => out.push({ field, label: FIELD_LABELS[field], detail });
  if (g.fence.mode === 'unconfirmed') add('fence', `“${g.fence.label}” is not defined. Every fence ball needs an umpire ruling.`);
  if ((g.fence.mode === 'fixed' || g.fence.mode === 'match') && g.fence.penalty === 'unconfirmed') add('fencePenalty', 'What happens to an over-limit fence ball is not known. The umpire’s ruling is recorded each time.');
  if (g.absence.policy === 'unresolved') add('absence', 'When a batter is absent, the umpire rules each time (a reason note is required).');
  if (g.reentry === 'unconfirmed') add('reentry', 'Whether a substituted player may return is not known. A substitution that re-enters needs an umpire-check note.');
  if (g.calledScore === 'unconfirmed') add('calledScore', 'The score of a called or unfinished game is chosen at End Game.');
  return out;
}
/** Rules marked Unconfirmed whose current value is "off / not set" and which need no ruling during play. They are NOT known to be off: they are reported, never silently assumed. */
export function assumedRules(g: GameplayRules, status: Record<RuleField, FieldStatus>): { field: RuleField; label: string; value: string }[] {
  const flagged = new Set(unresolvedRules(g).map(r => r.field));
  const candidates: [RuleField, string][] = [['coed', g.coed.enabled ? 'coed' : 'not coed'], ['time', g.time.minutes ? `${g.time.minutes} min` : 'no time limit'], ['mercy', g.mercy.enabled ? 'mercy on' : 'no mercy rule'], ['fenceCount', g.fence.mode === 'none' ? 'no fence' : `fence counted ${g.fence.scope === 'game' ? 'across the game' : 'per inning'}`]];
  return candidates.filter(([f]) => statusOf(status, f) === 'unconfirmed' && !flagged.has(f)).map(([field, value]) => ({ field, label: FIELD_LABELS[field], value }));
}
