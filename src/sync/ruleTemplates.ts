import { ASSOCIATION_KEYS, gameplayProblems, profileGameplayDefaults, RULE_FIELDS } from '../domain/profiles.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { AuthClient } from './auth.ts';

export function validRuleTemplate(value: unknown): value is LeagueProfile {
  const p = value as LeagueProfile | null;
  if (!p || !/^template-[a-z0-9-]{1,70}$/.test(p.profileId) || !Number.isSafeInteger(p.version)
    || p.version < 1 || p.version > 100000 || typeof p.name !== 'string' || !p.name.trim()
    || typeof p.provenance !== 'string' || !p.fieldStatus || typeof p.fieldStatus !== 'object'
    || !p.notes || typeof p.notes !== 'object' || Object.values(p.notes).some(note => typeof note !== 'string')
    || (p.basedOn !== undefined && !ASSOCIATION_KEYS.includes(p.basedOn)) || p.savedAt !== undefined
    || !['draft', 'partly-confirmed'].includes(p.status) || p.extraErrorRbi !== 'inherit'
    || p.gameplay?.roeEnabled !== false || !p.gameplay.fence || !p.gameplay.absence || !p.gameplay.coed
    || !p.gameplay.time || !p.gameplay.mercy || typeof p.gameplay.coed.enabled !== 'boolean'
    || (p.gameplay.openLastInning !== null && typeof p.gameplay.openLastInning !== 'boolean')
    || !['unconfirmed', 'dead-ball-out'].includes(p.gameplay.fence.penalty)
    || typeof p.gameplay.mercy.enabled !== 'boolean'
    || !Array.isArray(p.gameplay.coed.femaleOptionOuts) || typeof p.gameplay.fence.label !== 'string'
    || !RULE_FIELDS.every(f => p.fieldStatus[f] === undefined || ['confirmed', 'proposed', 'unconfirmed'].includes(p.fieldStatus[f]))) return false;
  return gameplayProblems(profileGameplayDefaults(p, { innings: 7, runCap: 5, openLastInning: false })).length === 0;
}

/** Public catalog reads use the publishable key, including for guests. */
export async function readRuleTemplates(auth: AuthClient, signal?: AbortSignal): Promise<LeagueProfile[]> {
  const out: LeagueProfile[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const res = await fetch(`${auth.config.url}/rest/v1/rule_templates?select=body&order=template_id.asc,version.asc&limit=${pageSize}&offset=${offset}`,
      { headers: auth.headers(), signal });
    if (!res.ok) throw new Error('The shared templates could not be loaded.');
    const rows: { body: unknown }[] = await res.json();
    out.push(...rows.map(row => row.body).filter(validRuleTemplate));
    if (rows.length < pageSize) return out;
  }
}
