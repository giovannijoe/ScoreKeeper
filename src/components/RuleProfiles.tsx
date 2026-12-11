// v0.9.2 (SK-12): a pregame place to see every rule profile the app can use, with who may change what.
//   Built-in profiles ship with the app and are protected: nothing here (or in the cloud) can change them.
//   Profiles saved on this device can be shared with a team the person OWNS; a team's own profiles can be changed only by its owners.
// Making or changing rules still happens on the League rules step of game setup (it saves a new version; an old version never changes).
import { useState } from 'react';
import { SEED_PROFILES } from '../domain/profiles.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import { profileId } from '../sync/teamProfiles.ts';

export interface RuleProfilesProps {
  deviceProfiles: readonly LeagueProfile[]; teamProfiles: readonly LeagueProfile[];
  /** Cloud teams this account OWNS: the only places it may share a profile with. Empty when signed out or not an owner anywhere. */
  ownerTeams: readonly { teamId: string; name: string }[]; signedIn: boolean;
  onShare: (teamId: string, profile: LeagueProfile) => Promise<string | null>; onBack: () => void;
}
const isBuiltIn = (p: LeagueProfile) => SEED_PROFILES.some(s => s.profileId === p.profileId);
const STATUS = (p: LeagueProfile) => p.status === 'draft' ? 'draft' : 'partly confirmed';
const summary = (p: LeagueProfile) => {
  const g = p.gameplay;
  return `${g.innings === null ? 'Innings chosen per game' : `${g.innings} innings`} · ${g.runCap === null ? 'run cap chosen per game' : `run cap ${g.runCap}`}${g.coed?.enabled ? ' · co-ed' : ''}`;
};

export function RuleProfiles({ deviceProfiles, teamProfiles, ownerTeams, signedIn, onShare, onBack }: RuleProfilesProps) {
  const [shown, setShown] = useState<{ id: string; text: string } | null>(null); const [working, setWorking] = useState(false);
  const [target, setTarget] = useState<Record<string, string>>({});
  const builtIn = SEED_PROFILES, custom = deviceProfiles.filter(p => !isBuiltIn(p));
  const share = async (p: LeagueProfile) => {
    const teamId = target[profileId(p)] ?? ownerTeams[0]?.teamId; if (!teamId) return;
    setWorking(true); setShown(null);
    try { setShown({ id: profileId(p), text: (await onShare(teamId, p)) ?? `Shared with ${ownerTeams.find(t => t.teamId === teamId)?.name ?? 'the team'}. Teammates see it after their next sync. This version can no longer be changed.` }); }
    catch (e) { setShown({ id: profileId(p), text: e instanceof Error ? e.message : 'Not shared.' }); }
    finally { setWorking(false); }
  };
  return <section className="panel" aria-label="Rule profiles">
    <div className="section-heading"><h2>Rule profiles</h2><button type="button" className="quiet small" onClick={onBack}>← Back</button></div>
    <p className="muted">A rule profile is the set of league rules a game follows. Choose one when you set up a game; the game keeps its own copy, so changing a profile later never changes a game already played.</p>
    <h3>Built in</h3>
    <ul className="summary-list" aria-label="Built-in profiles">{builtIn.map(p => <li key={profileId(p)}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">Built into the app and protected: it cannot be edited or replaced. {summary(p)}.</p></li>)}</ul>
    <h3>Saved on this device</h3>
    {custom.length === 0 ? <p className="muted">None yet. On the League rules step of game setup, choose your rules and save them to make one.</p>
      : <ul className="summary-list" aria-label="Device profiles">{custom.map(p => { const id = profileId(p); return <li key={id}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">{summary(p)}.</p>
        {signedIn && ownerTeams.length > 0 ? <div className="button-row">
          {ownerTeams.length > 1 && <label className="inline">Team<select aria-label={`Share ${p.name} v${p.version} with`} value={target[id] ?? ownerTeams[0].teamId} onChange={e => setTarget({ ...target, [id]: e.target.value })}>{ownerTeams.map(t => <option key={t.teamId} value={t.teamId}>{t.name}</option>)}</select></label>}
          <button type="button" className="secondary small" disabled={working} onClick={() => void share(p)}>{ownerTeams.length === 1 ? `Share with ${ownerTeams[0].name}` : 'Share with team'}</button></div>
          : <p className="muted">{signedIn ? 'Only a team owner can share a profile with a team.' : 'Sign in as a team owner to share a profile with your team.'}</p>}
        {shown?.id === id && <p className="info" role="status">{shown.text}</p>}</li>; })}</ul>}
    <h3>Shared by your teams</h3>
    {teamProfiles.length === 0 ? <p className="muted">{signedIn ? 'No team has shared a profile with you yet.' : 'Sign in to see the profiles your teams share.'}</p>
      : <ul className="summary-list" aria-label="Team profiles">{teamProfiles.map(p => <li key={profileId(p)}><strong>{p.name}</strong> · v{p.version} · {STATUS(p)}<p className="muted">Read-only here: only a team owner can change a team’s profiles. {summary(p)}.</p></li>)}</ul>}
  </section>;
}
