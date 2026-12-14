// v0.9.2 (SK-12): a pregame place to see every rule profile the app can use, with who may change what.
//   Built-in profiles ship with the app and are protected: nothing here (or in the cloud) can change them.
//   Profiles saved on this device can be shared with a team the person OWNS; a team's own profiles can be changed only by its owners.
// Making or changing rules still happens on the League rules step of game setup (it saves a new version; an old version never changes).
// v0.9.3 (F8): only the CURRENT version of each profile is listed, one line each; the notes that apply to a whole section are said once.
// Older versions stay stored and hidden: finished games keep the rules they were played under in their own copy.
import { useState } from 'react';
import { confirmationLabel, currentProfiles, FIELD_LABELS, isUserProfile, RULE_GROUPS, SEED_PROFILES, statusOf, teamCopyFromTemplate } from '../domain/profiles.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { RuleField } from '../domain/types.ts';
import { profileId } from '../sync/teamProfiles.ts';

export interface RuleProfilesProps {
  deviceProfiles: readonly LeagueProfile[]; teamProfiles: readonly LeagueProfile[];
  /** Cloud teams this account OWNS: the only places it may share a profile with. Empty when signed out or not an owner anywhere. */
  ownerTeams: readonly { teamId: string; name: string }[]; signedIn: boolean;
  onShare: (teamId: string, profile: LeagueProfile) => Promise<string | null>; onBack: () => void;
  /** v0.9.5 (B-110): which team each shared profile belongs to, and the Captain's confirm action. */
  teamProfileEntries?: readonly { teamId: string; profile: LeagueProfile }[];
  onConfirmTeamProfile?: (teamId: string, profile: LeagueProfile, fields: 'all' | readonly RuleField[]) => Promise<string | null>;
}
const isBuiltIn = (p: LeagueProfile) => SEED_PROFILES.some(s => s.profileId === p.profileId);
const STATUS = (p: LeagueProfile) => confirmationLabel(p);
const summary = (p: LeagueProfile) => {
  const g = p.gameplay;
  return `${g.innings === null ? 'Innings chosen per game' : `${g.innings} innings`} · ${g.runCap === null ? 'run cap chosen per game' : `run cap ${g.runCap}`}${g.coed?.enabled ? ' · co-ed' : ''}`;
};

export function RuleProfiles({ deviceProfiles, teamProfiles, ownerTeams, signedIn, onShare, onBack, teamProfileEntries = [], onConfirmTeamProfile }: RuleProfilesProps) {
  const [shown, setShown] = useState<{ id: string; text: string } | null>(null); const [working, setWorking] = useState(false);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [review, setReview] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<RuleField>>(new Set());
  // v0.9.3 (F8): a version saved on this device of a built-in profile is that profile's current version here, as in game setup.
  const builtIn = [...SEED_PROFILES, ...deviceProfiles.filter(p => isBuiltIn(p) && !SEED_PROFILES.includes(p))], custom = deviceProfiles.filter(p => !isBuiltIn(p));
  const share = async (p: LeagueProfile) => {
    const teamId = target[profileId(p)] ?? ownerTeams[0]?.teamId; if (!teamId) return;
    setWorking(true); setShown(null);
    try { setShown({ id: profileId(p), text: (await onShare(teamId, p)) ?? `Shared with ${ownerTeams.find(t => t.teamId === teamId)?.name ?? 'the team'}. Teammates see it after their next sync. This version can no longer be changed.` }); }
    catch (e) { setShown({ id: profileId(p), text: e instanceof Error ? e.message : 'Not shared.' }); }
    finally { setWorking(false); }
  };
  const shareNote = signedIn ? 'Only the team’s Captain can share a profile with a team.' : 'Sign in as the team’s Captain to share a profile with your team.';
  const teamList = currentProfiles(teamProfiles), canShare = signedIn && ownerTeams.length > 0;
  const createCopy = async (p: LeagueProfile) => {
    const teamId = target[profileId(p)] ?? ownerTeams[0]?.teamId; if (!teamId) return;
    const teamName = ownerTeams.find(t => t.teamId === teamId)?.name ?? 'team';
    const id = `team-${teamId}-${p.profileId}`.slice(0, 100);
    const version = Math.max(0, ...teamProfileEntries.filter(e => e.teamId === teamId && e.profile.profileId === id).map(e => e.profile.version)) + 1;
    const copy = teamCopyFromTemplate(p, { profileId: id, name: `${p.name} · ${teamName}`, version });
    setWorking(true); setShown(null);
    try { setShown({ id: profileId(p), text: (await onShare(teamId, copy)) ?? `Created a proposed team copy for ${teamName}.` }); }
    catch (e) { setShown({ id: profileId(p), text: e instanceof Error ? e.message : 'Team copy not created.' }); }
    finally { setWorking(false); }
  };
  const confirm = async (teamId: string, profile: LeagueProfile, fields: 'all' | readonly RuleField[]) => {
    if (!onConfirmTeamProfile) return;
    const key = `${teamId}|${profile.profileId}`;
    setWorking(true); setShown(null);
    try { setShown({ id: key, text: (await onConfirmTeamProfile(teamId, profile, fields)) ?? 'Confirmed. A new profile version was saved for the team.' }); setReview(null); setPicked(new Set()); }
    catch (e) { setShown({ id: key, text: e instanceof Error ? e.message : 'Not confirmed.' }); }
    finally { setWorking(false); }
  };
  const currentByTeam = new Map<string, { teamId: string; profile: LeagueProfile }>();
  for (const entry of teamProfileEntries) {
    if (!ownerTeams.some(t => t.teamId === entry.teamId)) continue;
    const key = `${entry.teamId}|${entry.profile.profileId}`;
    const prior = currentByTeam.get(key);
    if (!prior || entry.profile.version > prior.profile.version) currentByTeam.set(key, entry);
  }
  const reviewable = [...currentByTeam.values()].sort((a, b) => a.profile.name.localeCompare(b.profile.name));
  return <section className="panel" aria-label="Rule profiles">
    <div className="section-heading"><h2>Rule profiles</h2><button type="button" className="quiet small" onClick={onBack}>← Back</button></div>
    <p className="muted">The league rules a game follows. Each game keeps its own copy, so changing a profile never changes a game already played. The current version of each profile is shown.</p>
    <h3>Built in</h3>
    <p className="muted">Built into the app and protected: they cannot be edited or replaced. A newer version you saved is listed in place of the built-in one, which stays stored.</p>
    <ul className="summary-list" aria-label="Built-in profiles">{currentProfiles(builtIn).map(p => { const id = profileId(p); return <li key={id}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">{summary(p)}{isUserProfile(p) ? ' · your saved version' : ''}</p>
      {canShare && <div className="button-row">
        {ownerTeams.length > 1 && <label className="inline">Team<select aria-label={`Create a team copy of ${p.name} for`} value={target[id] ?? ownerTeams[0].teamId} onChange={e => setTarget({ ...target, [id]: e.target.value })}>{ownerTeams.map(t => <option key={t.teamId} value={t.teamId}>{t.name}</option>)}</select></label>}
        <button type="button" className="secondary small" disabled={working} onClick={() => void createCopy(p)}>Create team copy</button></div>}
      {shown?.id === id && <p className="info" role="status">{shown.text}</p>}</li>; })}</ul>
    <h3>Saved on this device</h3>
    {custom.length === 0 ? <p className="muted">None yet. On the League rules step of game setup, choose your rules and save them to make one.</p>
      : <>{!canShare && <p className="muted">{shareNote}</p>}<ul className="summary-list" aria-label="Device profiles">{currentProfiles(custom).map(p => { const id = profileId(p); return <li key={id}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">{summary(p)}</p>
        {canShare && <div className="button-row">
          {ownerTeams.length > 1 && <label className="inline">Team<select aria-label={`Share ${p.name} v${p.version} with`} value={target[id] ?? ownerTeams[0].teamId} onChange={e => setTarget({ ...target, [id]: e.target.value })}>{ownerTeams.map(t => <option key={t.teamId} value={t.teamId}>{t.name}</option>)}</select></label>}
          <button type="button" className="secondary small" disabled={working} onClick={() => void share(p)}>{ownerTeams.length === 1 ? `Share with ${ownerTeams[0].name}` : 'Share with team'}</button></div>}
        {shown?.id === id && <p className="info" role="status">{shown.text}</p>}</li>; })}</ul></>}
    <h3>Shared by your teams</h3>
    {teamList.length === 0 ? <p className="muted">{signedIn ? 'No team has shared a profile with you yet.' : 'Sign in to see the profiles your teams share.'}</p>
      : <><p className="muted">Read-only here: only the team’s Captain can change a team’s profiles.</p><ul className="summary-list" aria-label="Team profiles">{teamList.map(p => <li key={profileId(p)}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">{summary(p)}</p></li>)}</ul></>}
    {reviewable.length > 0 && <><h3>Confirm team rules</h3>
      <p className="muted">The Captain confirms the team’s copy. Confirming creates a new version; games already played keep their frozen rules.</p>
      <ul className="summary-list" aria-label="Team rule confirmation">{reviewable.map(({ teamId, profile }) => { const key = `${teamId}|${profile.profileId}`; return <li key={key}>
        <strong>{profile.name}</strong> · v{profile.version} · {STATUS(profile)}
        <div className="button-row"><button type="button" className="secondary small" aria-expanded={review === key} onClick={() => { setReview(review === key ? null : key); setPicked(new Set()); }}>{review === key ? 'Close review' : 'Review rules'}</button></div>
        {review === key && <div>
          {RULE_GROUPS.map(group => <fieldset key={group.label}><legend>{group.label}</legend>{group.fields.map(field => <label className="check" key={field}><input type="checkbox" checked={picked.has(field)} onChange={e => setPicked(old => { const next = new Set(old); if (e.target.checked) next.add(field); else next.delete(field); return next; })} /> {FIELD_LABELS[field]} · {statusOf(profile.fieldStatus, field)}</label>)}</fieldset>)}
          <div className="button-row"><button type="button" className="primary small" disabled={working} onClick={() => void confirm(teamId, profile, 'all')}>Confirm all</button>
            <button type="button" className="secondary small" disabled={working || picked.size === 0} onClick={() => void confirm(teamId, profile, [...picked])}>Confirm selected</button></div>
        </div>}
        {shown?.id === key && <p className="info" role="status">{shown.text}</p>}
      </li>; })}</ul></>}
  </section>;
}
