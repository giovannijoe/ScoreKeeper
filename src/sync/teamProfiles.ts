// v0.9.1: the league profiles of the cloud teams an account belongs to, shown beside the device's own profiles. They are read from the team
// data this device already cached, never written to the device profile list, and cannot be changed here (a team's profiles are saved by its owner
// in a later release). A malformed row from the cloud is skipped, never repaired.
import type { LeagueProfile } from '../domain/profiles.ts';

const isProfile = (x: unknown): x is LeagueProfile => {
  const p = x as Partial<LeagueProfile> | null;
  return !!p && typeof p === 'object' && typeof p.profileId === 'string' && p.profileId !== '' && Number.isSafeInteger(p.version) && (p.version as number) >= 1
    && typeof p.name === 'string' && p.name !== '' && !!p.gameplay && typeof p.gameplay === 'object' && !!p.fieldStatus && typeof p.fieldStatus === 'object';
};
export const profileId = (p: Pick<LeagueProfile, 'profileId' | 'version'>) => `${p.profileId}@${p.version}`;
/** The profiles in cached team data (`records.profiles[].body`), valid ones only, each version once. */
export function teamProfilesFrom(cached: readonly ({ records: { profiles: readonly { body: unknown }[] } } | null | undefined)[]): LeagueProfile[] {
  const seen = new Set<string>(), out: LeagueProfile[] = [];
  for (const entry of cached) for (const row of entry?.records.profiles ?? []) {
    if (!isProfile(row.body) || seen.has(profileId(row.body))) continue;
    seen.add(profileId(row.body)); out.push(row.body);
  }
  return out;
}
/** The device's profiles first (a version both have stays the device's), then the team's. Neither list is changed. */
export function mergeProfiles(device: readonly LeagueProfile[], team: readonly LeagueProfile[]): LeagueProfile[] {
  const have = new Set(device.map(profileId));
  return [...device, ...team.filter(p => !have.has(profileId(p)))];
}
