// v0.9.0 Milestone 4: Account & sync (email-code sign-in, sync status, unsynced changes, conflicts, team access, joining a team)
// and the scoring-authority notice. Shown only when the cloud is configured (src/sync/cloud.ts); otherwise the app is v0.8.1.
import { EmailAddress } from './EmailAddress.tsx';
import { installErrorReports } from '../sync/errorReports.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AuthClient, localSessionStorage, sameSignIn, SESSION_KEY } from '../sync/auth.ts';
import type { CloudConfig, Session } from '../sync/auth.ts';
import { exclusive } from '../sync/cloud.ts';
import { commandFailure, LEAGUE_ADMIN_PROBLEM, SyncEngine } from '../sync/engine.ts';
import type { GameSync, LocalData, SyncSnapshot, TeamStatus, TeamSync } from '../sync/engine.ts';
import { canEditRoster, hasRole, ROLES } from '../sync/gateway.ts';
import type { AccountStatus, CloudGameRow, CloudGateway, LeagueAdmin, LeagueAdminRequest, Member, Role, TeamOwnership } from '../sync/gateway.ts';
import { STATUS_LABEL } from '../sync/model.ts';
import type { SyncStatus } from '../sync/model.ts';
import { SupabaseGateway } from '../sync/supabaseGateway.ts';
import { SyncStore } from '../sync/syncStore.ts';
import type { ConflictCopy, RosterRoleSnapshot } from '../sync/syncStore.ts';
import { joinMessage, joinOutcome, normalizeInvitationCode } from '../sync/invitations.ts';
import { conflictLocalGameId } from '../sync/syncStore.ts';
import { teamsExportJson } from '../domain/teams.ts';
import type { Team } from '../domain/teams.ts';
import { teamHref } from '../appRoute.ts';
import type { GameState } from '../domain/types.ts';
import { backupJson } from '../domain/export.ts';
import type { GameTeamBinding } from '../storage/persistence.ts';
import { conflictExportJson, mayExportSharedTeam } from '../storage/scopedAccess.ts';
import { teamCapabilities } from '../sync/permissions.ts';
import { roleLinkRefusal } from '../domain/preparedGame.ts';
import { Dialog } from './Dialog.tsx';
import { SyncDetails } from './SyncDetails.tsx';

export interface CloudApi { auth: AuthClient; store: SyncStore; session: Session | null; membership: RosterRoleSnapshot | null; snap: SyncSnapshot | null; engine: SyncEngine | null; gateway: CloudGateway | null }

/** Signs in, runs one SyncEngine per signed-in user while the page is visible, and stops it on sign-out. Null when the cloud is off. */
export function useCloud(config: CloudConfig | null, local: (userId: string, isCurrent: () => boolean, store: SyncStore) => LocalData, onLocalChange: (what: 'teams' | 'profiles' | 'games', userId: string) => void, appVersion = ''): CloudApi | null {
  const auth = useMemo(() => (config ? new AuthClient(config, localSessionStorage()) : null), [config]);
  const store = useMemo(() => (config ? new SyncStore() : null), [config]);
  const [session, setSession] = useState<Session | null>(() => auth?.session() ?? null);
  const [engine, setEngine] = useState<SyncEngine | null>(null); const [gateway, setGateway] = useState<CloudGateway | null>(null);
  const [snap, setSnap] = useState<SyncSnapshot | null>(null);
  const localRef = useRef(local); localRef.current = local; const changeRef = useRef(onLocalChange); changeRef.current = onLocalChange;
  useEffect(() => {
    if (!auth) return;
    const off = auth.onChange(setSession);
    const other = (e: StorageEvent) => { if (e.key === SESSION_KEY) setSession(auth.session()); }; // signed in or out in another tab
    window.addEventListener('storage', other);
    return () => { off(); window.removeEventListener('storage', other); };
  }, [auth]);
  const userId = session?.userId ?? null;
  const signInId = session?.signInId;
  const membershipEpoch = useMemo(() => ({}), [userId, signInId]);
  const [membership, setMembership] = useState<{ epoch: object; snapshot: RosterRoleSnapshot | null } | null>(null);
  useEffect(() => {
    if (!auth || !store || !userId) { setEngine(null); setGateway(null); setSnap(null); return; }
    let cancelled = false, e: SyncEngine | null = null, unsubscribe = () => {}, stopReports = () => {};
    const isCurrent = () => !cancelled && sameSignIn(auth.session(), session);
    const showMembership = (snapshot: RosterRoleSnapshot | null) => {
      if (isCurrent()) setMembership(previous =>
        previous?.epoch === membershipEpoch && previous.snapshot && snapshot && previous.snapshot.version > snapshot.version ? previous : { epoch: membershipEpoch, snapshot });
    };
    const roles = store.watchRosterRoles(userId, showMembership);
    let engineMembershipVersion = 0;
    void store.deviceId().then(deviceId => {
      if (!isCurrent()) return;
      const g = new SupabaseGateway(auth, deviceId);
      stopReports = installErrorReports(window, (kind, message) => g.reportError(appVersion, kind, message)); // v0.9.0 M5: basic error monitoring
      e = new SyncEngine({ ctx: { gateway: g, store, userId }, signInId, local: localRef.current(userId, isCurrent, store),
        exclusive, onLocalChange: w => { if (isCurrent()) changeRef.current(w, userId); } });
      unsubscribe = e.subscribe(s => {
        if (!isCurrent()) return;
        setSnap(s);
        if (s.membership.version > engineMembershipVersion) { engineMembershipVersion = s.membership.version; showMembership(s.membership); }
      }); setGateway(g); setEngine(e);
      if (document.visibilityState !== 'hidden') e.start();
    });
    const wake = () => e?.nudge(0);
    const focus = () => { void roles.reload(); };
    const visibility = () => { if (document.visibilityState === 'hidden') e?.stop(); else { focus(); e?.start(); } }; // polls only while the app is on screen
    window.addEventListener('online', wake); window.addEventListener('focus', focus); document.addEventListener('visibilitychange', visibility);
    return () => { cancelled = true; roles.close(); unsubscribe(); stopReports(); e?.stop(); window.removeEventListener('online', wake); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', visibility); };
  }, [auth, store, userId, signInId, appVersion, membershipEpoch]);
  const current = engine?.ctx.userId === userId && gateway?.userId === userId;
  return auth && store ? { auth, store, session, membership: membership?.epoch === membershipEpoch ? membership.snapshot : null, snap: current ? snap : null, engine: current ? engine : null, gateway: current ? gateway : null } : null;
}

const PILL: Record<SyncStatus, string> = { 'not-saved': '● NOT SAVED', conflict: '▲ Conflict', syncing: '◌ Syncing', 'local-saved': '● Local Saved', 'cloud-saved': 'Cloud Saved' };
export type SavePill = { text: string; className: string; cloudSaved?: boolean };
/** #46: the status of a copy this device follows (downloaded from the team, scored elsewhere): current, or still downloading. */
export const SYNCED_PILL = 'Synced', UPDATING_PILL = '◌ Updating';
/** A Conflict's game, named from its own saved copy when this device no longer holds the game (D-77: a discarded game). */
function conflictGameLabel(c: ConflictCopy): string | null {
  try {
    const config = JSON.parse(c.json)?.config;
    return config?.teamName && config.opponent ? `${config.teamName} ${config.side === 'home' ? 'vs' : '@'} ${config.opponent} · ${config.date ?? ''}` : null;
  } catch { return null; }
}

/** The first status pill in cloud mode (signed in, game in a cloud team). Null: show the v0.8.1 text. */
export function cloudPill(cloud: CloudApi | null, gameId: string | null, localEvents?: number): SavePill | null {
  // #46 (WP-3b): a copy this device follows (live or Final) says it holds the team's plays, from the game index: "Synced", or
  // "Updating" while the cloud has plays this copy has not downloaded yet. A following device sends nothing, so never "Cloud Saved".
  const entry = gameId ? cloud?.snap?.index?.get(gameId) : undefined;
  if (entry?.copy === 'following' && entry.lifecycle !== 'discarded') {
    const behind = entry.acceptedVersion !== null && (localEvents ?? entry.localPlays ?? 0) < entry.acceptedVersion;
    return behind ? { text: UPDATING_PILL, className: '' } : { text: SYNCED_PILL, cloudSaved: true, className: 'is-ok' };
  }
  const g = gameId ? cloud?.snap?.games.find(x => x.gameId === gameId) : undefined;
  if (!g) return null;
  // The status was worked out for a different number of plays (one was just saved or undone): never claim Cloud Saved for it yet.
  const status = g.status === 'cloud-saved' && localEvents !== undefined && g.localEvents !== null && g.localEvents !== localEvents ? 'local-saved' : g.status;
  return { text: PILL[status], cloudSaved: status === 'cloud-saved', className: status === 'cloud-saved' ? 'is-ok' : status === 'conflict' ? 'status-bad' : status === 'syncing' ? '' : 'is-warn' };
}

/** v0.9.2 (SK-06): the sync state when no game is open (Setup, Teams, Home): the same words as a game's pill, worked out from the account's teams. */
export function accountPill(cloud: CloudApi | null): SavePill | null {
  if (!cloud?.session) return null;
  const s = cloud.snap;
  if (!s || s.phase === 'syncing') return { text: PILL.syncing, className: '' };
  if (s.conflicts.length > 0 || s.teams.some(t => t.status === 'conflict') || s.games.some(g => g.prepared?.link === 'refused')) return { text: PILL.conflict, className: 'status-bad' };
  if (s.phase === 'offline') return { text: '● Offline · changes saved on this device', className: 'is-warn' };
  if (s.phase === 'signed-out') return { text: '● Signed out · changes saved on this device', className: 'is-warn' };
  if (s.games.some(g => g.prepared?.link === 'pending')) return { text: PILL['local-saved'], className: 'is-warn' };
  if (s.teams.length === 0) return { text: '● Signed in', className: '' };
  if (s.teams.some(t => t.status !== 'cloud-saved')) return { text: PILL['local-saved'], className: 'is-warn' };
  return { text: PILL['cloud-saved'], cloudSaved: true, className: 'is-ok' };
}

export const TEAM_STATUS_LABEL: Record<TeamStatus, string> = { 'cloud-saved': 'In the cloud', pending: 'Saved on this device · Upload pending', offline: 'Saved on this device · Offline, waiting to upload', unverified: 'Saved on this device · Cloud access not verified', conflict: 'Conflict · Changes kept on this device', blocked: 'Not uploading · Saved on this device' };
// v0.9.4 (B-102, D-07): the team's roles as people say them. The database keeps 'owner' for the Captain.
export const ROLE_LABEL: Record<Role, string> = { owner: 'Captain', co_captain: 'Co-Captain', scorer: 'Scorer', viewer: 'Viewer' };
/** One line per role, for the invite and role choices. */
export const ROLE_HELP: Record<Role, string> = {
  owner: 'Captain: manages members, plus everything a Co-Captain does',
  co_captain: 'Co-Captain: builds the roster and lineups, and scores games',
  scorer: 'Scorer: scores games from the saved lineups',
  viewer: 'Viewer: sees games and statistics',
};
/** Who holds a game, said without an email (D-32): "you", or the holder's role when this device knows it. */
export function scorerName(isMe: boolean, scorerRole: Role | null | undefined): string {
  if (isMe) return 'you';
  return scorerRole ? `the ${ROLE_LABEL[scorerRole] ?? 'teammate'}` : 'a teammate';
}
const CASE_TEXT: Record<string, string> = {
  C2: 'A play on this device has the same id as a different play in the cloud.',
  C3: 'The cloud has plays this device does not have, scored after this device\'s last upload.',
  C4: 'Scoring was taken over by another device while this device was scoring offline.',
  C6: 'This device and the cloud have different plays after a common point.',
  C7: 'The team discarded this game. This device kept a scorebook with changes the team hadn’t saved.',
  C10: 'The cloud was restored to an earlier point and is missing plays this device had already uploaded.',
  record: 'This team was changed on another device as well.',
};
const KEEP_CONFIRM = 'Keep this device\u2019s team and replace the cloud\u2019s?\n\nThe cloud\u2019s version is saved as a file first. Anything a teammate changed that is not on this device is replaced in the cloud, and players they added are removed from the team. If a teammate changes the team again before this finishes, you get a new Conflict and nothing is replaced.';
const KEEP_HELP = 'Use the cloud team replaces this device\u2019s roster and lineups with the cloud\u2019s. Keep my team does the opposite: it saves the cloud\u2019s version as a file, then sends this device\u2019s roster and lineups to the cloud.';

/** v0.9.4 (B-104): the role of the member who holds a game, read from the team's member list (roles only for non-Captains: no emails).
 *  Best effort: offline, or before the answer, it is null and the notice says "a teammate". */
export function useScorerRole(gateway: CloudGateway | null | undefined, teamId: string | null | undefined, scorerUserId: string | null | undefined): Role | null {
  const [found, setFound] = useState<{ key: string; role: Role | null } | null>(null);
  const key = gateway && teamId && scorerUserId ? `${gateway.userId}|${teamId}|${scorerUserId}` : '';
  useEffect(() => {
    if (!key || !gateway || !teamId) return;
    let live = true;
    gateway.listMembers(teamId).then(members => { if (live) setFound({ key, role: members.find(m => m.user_id === scorerUserId)?.role ?? null }); }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return found?.key === key ? found.role : null;
}

/** Who is scoring the open game, and what this user may do about it. Play buttons stay disabled unless this device holds it. */
/** The take-over prompt in Score and on the Game page (one wording for one action). */
/** The reopen prompt in Game info and on the Game page (D-104 (2)). */
export const REOPEN_CONFIRM = 'Reopen this Final game for the team? A scorer can then claim it and record corrections. The reopening is recorded with your name.';
export const TAKE_OVER_CONFIRM = 'Take over scoring on this device? Plays the other device has not uploaded yet will not be added automatically; they stay on that device as a conflict copy.';
export function ScoringElsewhere({ game, role, isMe, scorerRole, busy, onBecome, onLoadNewer }: { game: GameSync; role: Role | null; isMe: boolean; scorerRole?: Role | null; busy: boolean; onBecome: (mode: 'claim' | 'take-over') => void; onLoadNewer: (() => void) | null }) {
  const final = game.row?.status === 'complete';   // v0.9.4 (B-106): a Final game is never claimed or taken over
  const canClaim = !final && game.scorer === 'nobody' && hasRole(role, 'scorer');
  // The server allows a take-over by the Captain, or by the same person from another device (take_over_scoring).
  const canTake = !final && game.scorer === 'other-device' && hasRole(role, 'scorer') && (role === 'owner' || isMe);
  const follower = !hasRole(role, 'scorer');
  // v0.9.4 (B-104): say who is scoring, and why there is no take-over button when there is none.
  const why = follower ? 'Following only.'
    : final ? 'This game is Final. To change it, a Captain or Co-Captain reopens it in Game info.'
    : game.scorer === 'other-device' && !canTake ? 'Ask them to hand off scoring on their device, or ask the Captain to take over.'
    : '';
  return <div className="notice scoring-authority" role="status" aria-label="Scoring authority">
    <strong>Read-only · {game.scorer === 'nobody' ? 'Nobody is scoring this game.' : `Scoring: ${scorerName(isMe, scorerRole)}, on another device.`}</strong> {why}
    <div className="button-row">
      {canClaim && <button className="secondary small" disabled={busy} onClick={() => onBecome('claim')}>Score this game</button>}
      {canTake && <button className="secondary small" disabled={busy} onClick={() => { if (window.confirm(TAKE_OVER_CONFIRM)) onBecome('take-over'); }}>Take over scoring</button>}
      {onLoadNewer && <button className="secondary small" disabled={busy} onClick={onLoadNewer}>Load newer copy</button>}
    </div></div>;
}

function SignIn({ auth }: { auth: AuthClient }) {
  const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [sent, setSent] = useState(false);
  const [message, setMessage] = useState(''); const [working, setWorking] = useState(false);
  const send = async () => { setWorking(true); setMessage(''); const r = await auth.sendCode(email); setWorking(false); if (r.ok) { setSent(true); setCode(''); } else setMessage(r.message); };
  const verify = async () => { setWorking(true); setMessage(''); const r = await auth.verifyCode(email, code); setWorking(false); if (!r.ok) setMessage(r.message); };
  return <section className="panel" aria-label="Sign in">
    <h2>Sign in</h2>
    <p className="muted">Sign in to keep your teams and games in the cloud and share them with your team. No password: we email you a 6-digit code. ScoreKeeper is invitation-only.</p>
    {!sent ? <form onSubmit={e => { e.preventDefault(); void send(); }}>
      <label>Email<input type="email" autoComplete="email" inputMode="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} /></label>
      <button className="primary full" disabled={working || !email.trim()}>Email me a code</button></form>
      : <form onSubmit={e => { e.preventDefault(); void verify(); }}>
        <p>We sent a 6-digit code to <strong>{email.trim().toLowerCase()}</strong>. It expires in an hour.</p>
        <label>6-digit code<input autoComplete="one-time-code" inputMode="numeric" value={code} maxLength={8} onChange={e => setCode(e.target.value)} /></label>
        <button className="primary full" disabled={working || code.replace(/\s+/g, '').length !== 6}>Sign in</button>
        <div className="button-row"><button type="button" className="quiet small" disabled={working} onClick={() => void send()}>Send a new code</button><button type="button" className="quiet small" disabled={working} onClick={() => { setSent(false); setMessage(''); }}>Use another email</button></div></form>}
    {message && <p className="error" role="alert">{message}</p>}
    <p className="muted">Without signing in, everything works on this device as before.</p>
  </section>;
}

/** v0.9.4 (B-101, D-25): the Captain restores a game that was discarded for the team. */
function DiscardedGames({ gateway, teamId, onRestore }: { gateway: CloudGateway; teamId: string; onRestore: (gameId: string) => Promise<string | null> }) {
  const [rows, setRows] = useState<CloudGameRow[] | null>(null); const [note, setNote] = useState('');
  // Offline or refused: nothing is shown here (the member list above already says the cloud cannot be reached).
  const load = async () => { try { setRows((await gateway.listGames(teamId)).filter(r => !!r.discarded_at)); } catch { setRows([]); } };
  useEffect(() => { void load(); }, [teamId]);
  const restore = async (r: CloudGameRow) => {
    setNote('');
    try { const why = await onRestore(r.id); setNote(why ?? 'Restored. It comes back with the next sync on this device and on teammates’ devices that did not remove it themselves.'); await load(); }
    catch (e) { setNote(commandFailure(e)); }
  };
  if (!rows?.length && !note) return null;
  return <>
    <h4>Discarded games</h4>
    <ul className="summary-list" aria-label="Discarded games">{(rows ?? []).map(r => <li key={r.id}>
      <span>{r.side === 'home' ? 'vs' : '@'} {r.opponent || 'Opponent'} · {r.game_date ?? ''}</span>{' '}
      <button className="secondary small" onClick={() => void restore(r)}>Restore</button></li>)}</ul>
    {note && <p className="muted" role="status">{note}</p>}</>;
}

export function TeamAccess({ gateway, teamId, myId, isOwner = false, onRestore }: { gateway: CloudGateway; teamId: string; myId: string; isOwner?: boolean; onRestore?: (gameId: string) => Promise<string | null> }) {
  const [members, setMembers] = useState<Member[] | null>(null); const [message, setMessage] = useState(''); const [loadProblem, setLoadProblem] = useState('');
  const [email, setEmail] = useState(''); const [role, setRole] = useState<Role>('scorer'); const [invite, setInvite] = useState<{ email: string; code: string; expires: string } | null>(null);
  // #118: a newer load always wins, so a slow failed read cannot bring the warning back after a later one succeeded.
  const loads = useRef(0);
  const load = async () => {
    const seq = ++loads.current;
    try { const list = await gateway.listMembers(teamId); if (seq === loads.current) { setMembers(list); setLoadProblem(''); } }
    catch (e) { if (seq === loads.current) { setMembers(old => old ?? []); setLoadProblem(`Members and invitations could not be loaded. ${commandFailure(e)}`); } }
  };
  useEffect(() => { void load(); }, [teamId]);
  // #118: the offline notice follows the connection, and the list is read again when the connection comes back.
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => { setOnline(true); void load(); }, down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [teamId, gateway]);
  useEffect(() => { if (!isOwner) setRole(r => r === 'owner' ? 'scorer' : r); }, [isOwner]);
  const act = async (fn: () => Promise<{ ok: boolean; code?: string }>, done: string) => {
    setMessage('');
    try { const r = await fn(); setMessage(r.ok ? done : r.code === 'LAST_OWNER' ? 'A team needs at least one Captain.' : r.code === 'OWNER_MEMBERSHIP' ? LEAGUE_ADMIN_PROBLEM.OWNER_MEMBERSHIP : `Not changed (${r.code}).`); await load(); }
    catch (e) { setMessage(/LAST_OWNER/.test(String((e as Error).message)) ? 'A team needs at least one Captain.' : /OWNER_MEMBERSHIP/.test(String((e as Error).message)) ? LEAGUE_ADMIN_PROBLEM.OWNER_MEMBERSHIP : commandFailure(e)); }
  };
  const create = async () => {
    setMessage('');
    try { const r = await gateway.createInvitation(teamId, email, role); if (r.ok) { setInvite({ email: email.trim().toLowerCase(), code: r.code, expires: r.expires_at.slice(0, 10) }); setEmail(''); await load(); } else setMessage(r.code === 'ALREADY_MEMBER' ? 'That email is already a member.' : `No invitation was created (${r.code}).`); }
    catch (e) { setMessage(commandFailure(e)); }
  };
  // Q-17: only the team's Owner may invite, promote, demote or remove a Captain (database role `owner`).
  const inviteRoles: Role[] = isOwner ? ['scorer', 'co_captain', 'viewer', 'owner'] : ['scorer', 'co_captain', 'viewer'];
  const memberRoles: Role[] = isOwner ? [...ROLES] : ROLES.filter(r => r !== 'owner');
  return <div className="team-access">
    {loadProblem && <p className="notice" role="status">{loadProblem} <button type="button" className="small secondary" onClick={() => void load()}>Try again</button></p>}
    {!online && <p className="notice" role="status">You're offline. Invitations and member changes need a connection.</p>}
    <h4>Members</h4>
    {members === null ? <p className="muted">Loading…</p> : members.length === 0 ? null : <ul className="summary-list">{members.map(m => {
      const captain = m.role === 'owner', mine = m.user_id === myId;
      return <li key={m.user_id}>
        <span>{m.email ?? 'Member'}{mine ? ' (you)' : ''}</span>{' '}
        {captain ? (isOwner && !mine ? <>
          <label className="inline">Role<select aria-label={`Role of ${m.email ?? 'member'}`} value={m.role} onChange={e => void act(() => gateway.changeRole(teamId, m.user_id, e.target.value as Role), 'Role changed.')}>{ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          <button className="quiet small" onClick={() => { if (window.confirm(`Remove ${m.email ?? 'this member'} from the team? Games they scored stay.`)) void act(() => gateway.removeMember(teamId, m.user_id), 'Member removed.'); }}>Remove</button>
        </> : <span className="badge">{mine && isOwner ? 'Owner' : 'Captain'}</span>) : <>
          <label className="inline">Role<select aria-label={`Role of ${m.email ?? 'member'}`} value={m.role} onChange={e => void act(() => gateway.changeRole(teamId, m.user_id, e.target.value as Role), 'Role changed.')}>{memberRoles.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          {!mine && <button className="quiet small" onClick={() => { if (window.confirm(`Remove ${m.email ?? 'this member'} from the team? Games they scored stay.`)) void act(() => gateway.removeMember(teamId, m.user_id), 'Member removed.'); }}>Remove</button>}
        </>}
      </li>;
    })}</ul>}
    <h4>Invite someone</h4>
    <form onSubmit={e => { e.preventDefault(); void create(); }}>
      <label>Their email<input type="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} /></label>
      <label>Invite as<select value={role} onChange={e => setRole(e.target.value as Role)}>{inviteRoles.map(r => <option key={r} value={r}>{ROLE_HELP[r]}</option>)}</select></label>
      <button className="secondary" disabled={!email.trim()}>Create invitation</button></form>
    {onRestore && <DiscardedGames gateway={gateway} teamId={teamId} onRestore={onRestore} />}
    {invite && <div className="info" role="status"><p>Invitation for <strong>{invite.email}</strong>, valid until {invite.expires}. Send them this code. They open <strong>Diamond Ledger</strong>, sign in with that email, then enter it under Join a team. It is not the 6-digit email sign-in code.</p>
      <label>Code to send<input readOnly value={invite.code} onFocus={e => e.target.select()} /></label></div>}
    {message && <p className="muted" role="status">{message}</p>}
  </div>;
}

const SCORER_TEXT: Record<GameSync['scorer'], string> = { 'this-device': 'Scoring on this device', 'other-device': 'Scoring on another device', nobody: 'Nobody is scoring', unknown: '' };

const transferFailure = (code: string): string => code === 'NOT_ELIGIBLE' ? LEAGUE_ADMIN_PROBLEM.NOT_ELIGIBLE
  : code === 'QUOTA' ? 'That League Admin has no team allocation left.'
  : code === 'NOT_FOUND' ? 'No account with that email.'
  : code === 'FORBIDDEN' ? 'Only the team’s Owner can transfer ownership.'
  : code === 'INVALID' ? 'Enter a valid email address.'
  : `Ownership was not transferred (${code}).`;
const accountFailure = (code: string): string => code === 'NOT_FOUND' ? 'No signed-in account has that email.'
  : code === 'INVALID' ? 'Enter a valid email address.'
  : `The account could not be changed (${code}).`;
const quotaFailure = (code: string): string => code === 'INVALID' ? 'Enter a quota from 0 to 50.'
  : code === 'NOT_ELIGIBLE' ? 'That account has never been a League Admin.'
  : code === 'NOT_FOUND' ? 'No account with that email.'
  : `The quota was not changed (${code}).`;

/** v0.9.6 (B-205): a signed-in account's League Admin status, allocation and owned teams. The Server decides every value. */
function LeagueAdminPanel({ gateway, busy, teams, onOpenTeam, onChanged }: {
  gateway: CloudGateway; busy: boolean; teams: readonly TeamSync[]; onOpenTeam?: (teamId: string) => void;
  /** v0.9.6: let the shell refresh its snapshot after an ownership change. */
  onChanged?: () => void;
}) {
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [canPublishTemplates, setCanPublishTemplates] = useState(false);
  const [serverTeams, setServerTeams] = useState<{ teamId: string; name: string; role: Role; isOwner: boolean }[] | null>(null);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  const [transfer, setTransfer] = useState<{ teamId: string; name: string } | null>(null);
  const refresh = async () => { setStatus(await gateway.accountStatus()); };
  const loadTeams = async () => {
    const rows = await gateway.listTeams();
    setServerTeams(rows.map(t => ({ teamId: t.id, name: t.name, role: t.role, isOwner: t.owned_by != null && t.owned_by === gateway.userId })));
  };
  useEffect(() => {
    let live = true;
    void gateway.ruleTemplateAccess().then(access => { if (live) setCanPublishTemplates(access.template_ids.length > 0); }).catch(() => {});
    void gateway.accountStatus().then(s => { if (live) setStatus(s); }).catch(e => { if (live) setMessage(commandFailure(e)); });
    void gateway.listTeams().then(rows => { if (live) setServerTeams(rows.map(t => ({ teamId: t.id, name: t.name, role: t.role, isOwner: t.owned_by != null && t.owned_by === gateway.userId }))); }).catch(() => {});
    return () => { live = false; };
  }, [gateway]);
  // A transfer or a newly created team changes owned counts; re-read the Server's allocation and teams.
  const allocationKey = teams.map(t => `${t.teamId}:${t.isOwner ? 1 : 0}:${t.role ?? ''}`).join('|');
  useEffect(() => {
    void refresh().catch(() => {});
    void loadTeams().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocationKey]);
  const act = async (fn: () => Promise<string | null>) => {
    setWorking(true); setMessage('');
    try { const m = await fn(); await refresh(); if (m) setMessage(m); }
    catch (e) { setMessage(commandFailure(e)); }
    finally { setWorking(false); }
  };
  const disabled = busy || working;
  const active = status?.league_admin?.active === true;
  const revoked = !!status?.league_admin && !active;
  const pending = status?.request?.status === 'pending';
  const remaining = status?.league_admin ? Math.max(0, status.league_admin.team_quota - status.league_admin.owned_count) : 0;
  const shownTeams: readonly { teamId: string; name: string; role: Role | null; isOwner?: boolean; accessRemoved?: true }[] = serverTeams ?? teams;
  const captainTeams = shownTeams.filter(t => t.role === 'owner' && !t.accessRemoved);
  const ownedTeams = shownTeams.filter(t => t.isOwner === true && !t.accessRemoved);
  const participating = shownTeams.filter(t => t.isOwner !== true && !!t.role && !t.accessRemoved);
  return <>
    <section className="panel" aria-label="League Admin">
      <h3>League Admin</h3>
      {status === null ? <p className="muted">Checking…</p> : <>
        {active ? <p>This account is a <strong>League Admin</strong>.</p>
          : revoked ? <p>This account’s League Admin access is <strong>revoked</strong>. Teams it owns stay with it.</p>
          : <p>This account does not create its own cloud teams.</p>}
        {active && canPublishTemplates && !status.is_app_admin && <a className="secondary small" href="#/rules">Manage rule templates</a>}
        {status.league_admin && <ul className="team-allocation" aria-label="Team allocation">
          <li>Owned teams: <strong>{status.league_admin.owned_count}</strong></li>
          <li>Team quota: <strong>{status.league_admin.team_quota}</strong></li>
          <li>Remaining: <strong>{remaining}</strong>{remaining === 0 ? ' · No allocation left' : ''}</li>
        </ul>}
        {captainTeams.length > 0 && <div>
          <h4>You are Captain of</h4>
          <ul className="summary-list" aria-label="Teams you are Captain of">{captainTeams.map(t => <li key={t.teamId}>{t.name}</li>)}</ul>
        </div>}
        {!active && (pending
          ? <p>Your League Admin request is <strong>pending</strong> and waiting for an App Admin.</p>
          : <div className="button-row"><label>Note for the App Admin<input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
              <button type="button" className="quiet" disabled={disabled} onClick={() => void act(async () => {
                const r = await gateway.requestLeagueAdmin(note);
                if (!r.ok) return 'The request could not be sent. Try again.';
                setNote('');
                return r.status === 'approved' ? 'This account is already a League Admin.' : 'Request sent.';
              })}>Request League Admin access</button></div>)}
        {!active && !pending && status.request?.status === 'declined' && <p className="muted">Your last request was declined. You can ask again.</p>}
        {ownedTeams.length > 0 && <div>
          <h4>Teams you own</h4>
          <ul className="summary-list" aria-label="Teams you own">{ownedTeams.map(t => <li key={t.teamId}><strong>{t.name}</strong>
            <div className="button-row">
              {onOpenTeam && <button type="button" className="secondary small" onClick={() => onOpenTeam(t.teamId)}>Open team</button>}
              <button type="button" className="secondary small" disabled={disabled} onClick={() => setTransfer({ teamId: t.teamId, name: t.name })}>Transfer ownership</button>
            </div>
          </li>)}</ul>
        </div>}
        {participating.length > 0 && <div>
          <h4>Your teams</h4>
          <ul className="summary-list" aria-label="Your teams">{participating.map(t => <li key={t.teamId}><strong>{t.name}</strong> · {t.role ? ROLE_LABEL[t.role] : 'Member'}</li>)}</ul>
        </div>}
      </>}
      {message && <p className="info" role="status">{message}</p>}
    </section>
    {status?.is_app_admin && <AppAdminPanel gateway={gateway} busy={busy} />}
    {transfer && <TransferOwnershipDialog gateway={gateway} team={transfer} busy={busy} onClose={() => setTransfer(null)} onChanged={async () => { await refresh(); await loadTeams(); onChanged?.(); }} />}
  </>;
}

/** v0.9.6 (B-205, Requirement 13.3/13.4): the Owner picks an eligible League Admin by email and confirms the team. */
function TransferOwnershipDialog({ gateway, team, busy, onClose, onChanged }: {
  gateway: CloudGateway; team: { teamId: string; name: string }; busy: boolean;
  onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const submit = async () => {
    setWorking(true); setMessage('');
    try {
      const r = await gateway.transferTeamOwnership(team.teamId, email.trim());
      if (r.ok) { setMessage(`Ownership of ${team.name} transferred to ${r.owned_by_email}.`); await onChanged(); }
      else setMessage(transferFailure(r.code));
    } catch (e) { setMessage(commandFailure(e)); }
    finally { setWorking(false); }
  };
  return <Dialog title={`Transfer ownership · ${team.name}`} onClose={onClose}>
    <p>Transfer <strong>{team.name}</strong> to another League Admin. They become its Owner and a Captain. You stay a Captain.</p>
    <label>New owner’s email<input type="email" value={email} maxLength={254} disabled={working} onChange={e => { setEmail(e.target.value); setConfirming(false); }} /></label>
    {!confirming ? <div className="button-row">
      <button type="button" className="primary" disabled={busy || working || !valid} onClick={() => setConfirming(true)}>Continue</button>
      <button type="button" className="quiet" disabled={working} onClick={onClose}>Cancel</button>
    </div> : <>
      <p>Transfer <strong>{team.name}</strong> to <strong>{email.trim()}</strong>?</p>
      <div className="button-row">
        <button type="button" className="primary" disabled={busy || working} onClick={() => void submit()}>Confirm transfer</button>
        <button type="button" className="quiet" disabled={working} onClick={() => setConfirming(false)}>Back</button>
      </div>
    </>}
    {message && <p className="info" role="status">{message}</p>}
  </Dialog>;
}

/** v0.9.6 (B-205): App Admin requests, League Admin grants/quotas and ownership oversight. Rendered only for App Admins. */
function AppAdminPanel({ gateway, busy }: { gateway: CloudGateway; busy: boolean }) {
  const [requests, setRequests] = useState<LeagueAdminRequest[]>([]);
  const [admins, setAdmins] = useState<LeagueAdmin[]>([]);
  const [ownership, setOwnership] = useState<TeamOwnership[]>([]);
  const [grantEmail, setGrantEmail] = useState('');
  const [quotaDraft, setQuotaDraft] = useState<Record<string, string>>({});
  const [reassignEmail, setReassignEmail] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  const refresh = async () => {
    const [r, a, o] = await Promise.all([gateway.adminListLeagueAdminRequests(), gateway.adminListLeagueAdmins(), gateway.adminListTeamOwnership()]);
    setRequests(r); setAdmins(a); setOwnership(o);
  };
  useEffect(() => {
    let live = true;
    void Promise.all([gateway.adminListLeagueAdminRequests(), gateway.adminListLeagueAdmins(), gateway.adminListTeamOwnership()])
      .then(([r, a, o]) => { if (!live) return; setRequests(r); setAdmins(a); setOwnership(o); })
      .catch(e => { if (live) setMessage(commandFailure(e)); });
    return () => { live = false; };
  }, [gateway]);
  const act = async (fn: () => Promise<string | null>) => {
    setWorking(true); setMessage('');
    try { const m = await fn(); await refresh(); if (m) setMessage(m); }
    catch (e) { setMessage(commandFailure(e)); }
    finally { setWorking(false); }
  };
  const disabled = busy || working;
  return <section className="panel" aria-label="App Admin">
    <h3>App Admin</h3>
    <a className="secondary small" href="#/rules">Manage rule templates</a>
    <p className="muted">Approve League Admin requests, set team quotas, and review who owns each cloud team.</p>
    <h4>League Admin requests</h4>
    {requests.length === 0 ? <p className="muted">No League Admin requests.</p> : <ul className="summary-list" aria-label="League Admin requests">{requests.map(r => <li key={r.request_id}>
      <strong><EmailAddress address={r.email} /></strong> · {r.status}{r.note ? ` · ${r.note}` : ''}{r.is_league_admin && r.status !== 'pending' ? ' · League Admin' : ''}
      <div className="button-row">
        {r.status === 'pending' && <>
          <button type="button" className="secondary small" aria-label={`Approve ${r.email}`} disabled={disabled} onClick={() => void act(async () => {
            const x = await gateway.adminDecideLeagueAdminRequest(r.request_id, true);
            return x.ok ? `Approved ${r.email}.` : x.code === 'ALREADY_DECIDED' ? 'That request was already decided.' : `The request could not be decided (${x.code}).`;
          })}>Approve</button>
          <button type="button" className="quiet small" aria-label={`Decline ${r.email}`} disabled={disabled} onClick={() => void act(async () => {
            const x = await gateway.adminDecideLeagueAdminRequest(r.request_id, false);
            return x.ok ? `Declined ${r.email}.` : x.code === 'ALREADY_DECIDED' ? 'That request was already decided.' : `The request could not be decided (${x.code}).`;
          })}>Decline</button>
        </>}
      </div>
    </li>)}</ul>}
    <h4>League Admins</h4>
    {admins.length === 0 ? <p className="muted">No League Admins yet.</p> : <ul className="summary-list" aria-label="League Admins">{admins.map(a => <li key={a.user_id}>
      <strong><EmailAddress address={a.email} /></strong> · {a.active ? 'Active' : 'Revoked'} · Owned teams: {a.owned_count} · Team quota: {a.team_quota}
      <div className="button-row">
        <label>Team quota<input type="number" min={0} max={50} aria-label={`Team quota for ${a.email}`} value={quotaDraft[a.email] ?? String(a.team_quota)} onChange={e => setQuotaDraft({ ...quotaDraft, [a.email]: e.target.value })} /></label>
        <button type="button" className="secondary small" disabled={disabled} onClick={() => void act(async () => {
          const quota = Number(quotaDraft[a.email] ?? a.team_quota);
          const r = await gateway.adminSetTeamQuota(a.email, quota);
          if (!r.ok) return quotaFailure(r.code);
          setQuotaDraft(d => { const next = { ...d }; delete next[a.email]; return next; });
          return `Quota for ${a.email} is ${r.team_quota}.`;
        })}>Save quota</button>
        <button type="button" className="quiet small" aria-label={`${a.active ? 'Revoke' : 'Grant'} ${a.email}`} disabled={disabled} onClick={() => void act(async () => {
          const r = await gateway.adminSetLeagueAdmin(a.email, !a.active);
          if (!r.ok) return accountFailure(r.code);
          return r.is_league_admin ? `Granted ${a.email}.` : `Revoked ${a.email}. Their teams stay with them.`;
        })}>{a.active ? 'Revoke' : 'Grant'}</button>
      </div>
    </li>)}</ul>}
    <h4>Grant League Admin</h4>
    <div className="button-row"><label>Account email<input type="email" value={grantEmail} onChange={e => setGrantEmail(e.target.value)} /></label>
      <button type="button" className="secondary" disabled={disabled || !grantEmail.trim()} onClick={() => void act(async () => {
        const r = await gateway.adminSetLeagueAdmin(grantEmail.trim(), true);
        if (!r.ok) return accountFailure(r.code);
        setGrantEmail('');
        return `Granted ${r.email}.`;
      })}>Grant League Admin</button></div>
    <h4>Team ownership</h4>
    {ownership.length === 0 ? <p className="muted">No cloud teams yet.</p> : <ul className="summary-list" aria-label="Team ownership">{ownership.map(t => <li key={t.team_id}>
      <strong>{t.name}</strong> · {t.owner_email != null ? <EmailAddress address={t.owner_email} /> : 'No owner'} · {t.member_count} {t.member_count === 1 ? 'member' : 'members'}
      {t.needs_review && <span className="badge">Needs review</span>}
      {!t.owner_is_league_admin && <span className="badge">Owner is not a League Admin</span>}
      <div className="button-row">
        <label>New owner email<input type="email" aria-label={`New owner email for ${t.name}`} value={reassignEmail[t.team_id] ?? ''} onChange={e => setReassignEmail({ ...reassignEmail, [t.team_id]: e.target.value })} /></label>
        <button type="button" className="secondary small" disabled={disabled || !(reassignEmail[t.team_id] ?? '').trim()} onClick={() => void act(async () => {
          const email = (reassignEmail[t.team_id] ?? '').trim();
          const r = await gateway.adminReassignTeamOwner(t.team_id, email);
          if (!r.ok) return transferFailure(r.code);
          setReassignEmail(d => { const next = { ...d }; delete next[t.team_id]; return next; });
          return `Ownership of ${t.name} moved to ${r.owned_by_email}.`;
        })}>Reassign {t.name}</button>
      </div>
    </li>)}</ul>}
    {message && <p className="info" role="status">{message}</p>}
  </section>;
}

export function AccountSync({ cloud, teams, activeId, focusGame, busy, onBack, onDownload, onOpenGame, canReadTeam, canShareTeam, onOpenTeam, onJoined, appVersion = '' }: {
  cloud: CloudApi; teams: Team[]; activeId: string | null; focusGame?: boolean; busy: boolean; onBack: () => void;
  /** Shown in the Sync details report. */
  appVersion?: string;
  onDownload: (name: string, json: string) => boolean | void;
  canReadTeam: (teamId: string) => boolean;
  canShareTeam: (team: Team) => boolean;
  /** v0.9.6: open one owned team from the League Admin panel. */
  onOpenTeam?: (teamId: string) => void;
  /** WP-5a (NEW-9, #116): after joining, open the team screen and show the outcome there. Resolves false, without opening anything,
   *  when the team is not on this device yet or this sign-in has ended; `message` words the outcome for whether the team is here. */
  onJoined?: (teamId: string, message: (teamOnDevice: boolean) => string) => Promise<boolean>;
  /** Opens a game in the active slot (asks first when another game is open). */
  onOpenGame: (state: GameState, source: GameTeamBinding) => Promise<boolean>;
}) {
  const { auth, session, snap, engine, gateway } = cloud;
  const [shown, setShown] = useState<{ where: string | null; text: string }>({ where: null, text: '' }); const [join, setJoin] = useState(''); const [preview, setPreview] = useState<{ code: string; team: string; role: Role } | null>(null); const [working, setWorking] = useState(false);
  /** #116: a join the Server accepted whose team has not reached this device yet; kept visible with Try again. */
  const [pendingJoin, setPendingJoin] = useState<{ teamId: string; team: string; role: Role } | null>(null);
  // v0.9.1 fix 2: a result is shown beside the button that was pressed (the page is long and the top may be out of view on a phone).
  // The text and the item it belongs to are set together when the action finishes, so overlapping actions can never show a result under the wrong item.
  const run = async (fn: () => Promise<string | null | void>, where: string | null = null) => { setWorking(true); setShown({ where: null, text: '' }); try { const r = await fn(); if (r) setShown({ where, text: r }); } catch (e) { setShown({ where, text: commandFailure(e) }); } finally { setWorking(false); } };
  const head = <div className="section-heading"><h2>Account &amp; sync</h2><button type="button" className="quiet small" onClick={onBack}>← Back</button></div>;
  const visibleTeam = (teamId: string | null) => !teamId || canReadTeam(teamId);
  const gameTeamRole = (teamId: string | null) => teamId ? cloud.membership?.roles.get(teamId) ?? null : null;
  const visibleGames = (snap?.games ?? []).filter(g => visibleTeam(g.teamId));
  const visibleConflicts = (snap?.conflicts ?? []).filter(c => visibleTeam(c.teamId));
  // Switch scorer links directly to this game's existing server-authorized actions.
  const scorerTarget = useRef<HTMLLIElement>(null);
  const showTarget = focusGame && visibleGames.some(g => g.gameId === activeId);
  useEffect(() => {
    if (!showTarget) return;
    scorerTarget.current?.focus({ preventScroll: true });
    scorerTarget.current?.scrollIntoView({ block: 'center' });
  }, [showTarget, activeId]);
  if (!session) return <>{<section className="panel account-panel" aria-label="Account and sync">{head}</section>}<SignIn auth={auth} /></>;
  const unsyncedTotal = visibleGames.reduce((n, g) => n + g.unsynced, 0);
  const signOut = () => { if (window.confirm(`Sign out on this device? Your games and teams stay on this device. Account teams and pending uploads are available when you sign back in.${unsyncedTotal ? ` ${unsyncedTotal} plays not yet in the cloud upload after you sign in again.` : ''}`)) void (async () => { await auth.signOut(); await engine?.ctx.store.clearCache(session.userId).catch(() => {}); })(); };
  const cloudTeams = (snap?.teams ?? []).filter(t => t.accessRemoved || visibleTeam(t.teamId)), cloudIds = new Set(cloudTeams.map(t => t.teamId));
  const localOnly = teams.filter(t => !cloudIds.has(t.teamId) && canShareTeam(t));
  const allocationLeft = snap?.leagueAdmin?.active ? Math.max(0, snap.leagueAdmin.team_quota - snap.leagueAdmin.owned_count) : null;
  const phase = !snap ? 'Starting…' : snap.phase === 'syncing' ? 'Syncing…' : snap.phase === 'offline' ? (snap.message ?? 'Offline') : snap.phase === 'signed-out' ? (snap.message ?? 'Signed out') : snap.lastSyncAt ? `Last synced ${new Date(snap.lastSyncAt).toLocaleTimeString()}` : 'Not synced yet';
  const fileName = (g: { label: string }, suffix: string) => `${g.label.replace(/[^\w-]+/g, '-').replace(/-+/g, '-').toLowerCase()}-${suffix}.json`;
  const isCurrent = () => sameSignIn(auth.session(), session);
  const downloadConflict = async (c: ConflictCopy, label: string) => {
    const json = c.gameId ? await engine?.conflictGameFile(c.id)
      : await conflictExportJson(session.userId, cloud.store, c, undefined, isCurrent);
    if (json == null || !isCurrent()) return null;
    return onDownload(fileName({ label }, 'my-version'), json) === false ? null : json;
  };
  const noAccess = 'This account no longer has access to this copy.';
  const joinFailure = (code: string, team?: string) => code === 'ALREADY_MEMBER' ? `You are already a member of ${team ?? 'that team'}.` : code === 'RATE_LIMITED' ? 'Too many attempts. Try again in an hour.' : 'That code is not valid for this email. Ask the owner for a new invitation.';
  /** v0.9.2: look first (nothing is joined), then confirm: the person sees the team and the role before accepting. */
  const checkCode = () => run(async () => {
    const code = normalizeInvitationCode(join);
    if (!code) return 'Enter the invitation code a Captain gave you.';
    const r = await gateway!.invitationPreview(code);
    if (r.ok) { setPreview({ code, team: r.team_name, role: r.role }); return null; }
    return joinFailure(r.code, 'team_name' in r ? r.team_name : undefined);
  }, 'join');
  const accept = (p: { code: string; team: string; role: Role }) => run(async () => {
    const who = auth.session();
    const r = await gateway!.acceptInvitation(normalizeInvitationCode(p.code));
    if (!r.ok) { setPreview(null); return joinFailure(r.code); }
    setPreview(null); setJoin('');
    return finishJoin({ teamId: r.team_id, team: p.team, role: p.role }, who);
  }, 'join');
  /** WP-5a (NEW-9): membership is accepted by the Server; say separately whether the team's roster and games actually arrived.
   *  #116: nothing is shown or opened once the sign-in that joined has ended, and a team that has not arrived stays here with Try again. */
  const finishJoin = async (j: { teamId: string; team: string; role: Role }, who: Session | null): Promise<string | null> => {
    await engine?.syncNow();
    if (!sameSignIn(who, auth.session())) return null;
    const snapAfter = engine?.snapshot() ?? null;
    const message = (teamOnDevice: boolean) => joinMessage(j.team, ROLE_LABEL[j.role], joinOutcome(snapAfter, j.teamId, teamOnDevice));
    const opened = onJoined ? await onJoined(j.teamId, message) : false;
    if (!sameSignIn(who, auth.session())) return null;
    if (opened) { setPendingJoin(null); return null; }
    setPendingJoin(j);
    return message(false);
  };
  /** v0.9.2: the cloud's version is saved as a file BEFORE it is replaced; if that cannot be done, nothing changes. */
  const keepMine = (teamId: string, label: string, where: string | null) => run(async () => {
    if (!engine) return null;
    if (!await mayExportSharedTeam(session.userId, cloud.store, teamId, isCurrent) || !isCurrent()) return noAccess;
    const snapshot = await engine.cloudTeamSnapshot(teamId);
    if (snapshot === null) return 'You are no longer a member of this team.';
    onDownload(fileName({ label }, 'cloud-version'), snapshot.json);
    const r = await engine.keepMyTeam(teamId, snapshot);
    return r ?? 'This device\u2019s team is now the cloud\u2019s. The cloud\u2019s earlier version was saved as a file.';
  }, where);
  const resolveGame = (c: ConflictCopy) => run(async () => {
    if (!engine || !c.gameId) return noAccess;
    const json = await downloadConflict(c, c.gameId);
    if (json === null) return noAccess;
    const localId = conflictLocalGameId(c) ?? c.gameId;
    let r: Awaited<ReturnType<typeof engine.useCloudCopy>>;
    try { r = await engine.useCloudCopy(c.id, json, c.gameId === activeId || localId === activeId, onOpenGame); }
    catch (e) { return `Your version was downloaded. The conflict could not be completed. ${commandFailure(e)}`; }
    return typeof r === 'string' ? `Your version was downloaded. ${r}` : 'The cloud game is on this device now. Your version was downloaded.';
  }, c.id);
  /** v0.9.5 (JF-1 option A): both versions are downloaded first, then this device's log becomes a new cloud game. */
  const keepMyGame = (c: ConflictCopy) => run(async () => {
    if (!engine || !c.gameId) return noAccess;
    const localId = conflictLocalGameId(c) ?? c.gameId;
    const label = localId;
    const json = await downloadConflict(c, label);
    if (json === null) return noAccess;
    const cloudJson = await engine.cloudGameFile(c.gameId);
    if (!isCurrent()) return noAccess;
    if (cloudJson === null) return 'Your version was downloaded, but the cloud game could not be fetched, so nothing was changed.';
    if (onDownload(fileName({ label }, 'cloud-version'), cloudJson) === false) return 'The second download could not start, so nothing was changed.';
    if (!window.confirm('Keep this device’s game as a new cloud game?\n\nThis publishes the scorebook saved on this device under a new game ID. If the earlier game is still listed and you are a Captain or Co-Captain, this also discards it for the team. Both scorebooks were downloaded.')) return 'Both versions were downloaded. Nothing else changed.';
    const r = await engine.keepMyGame(c.id, json, cloudJson, c.gameId === activeId || localId === activeId, onOpenGame);
    return typeof r === 'string' ? r : r.message;
  }, null);
  const note = (id: string) => shown.text && shown.where === id ? <p className="info" role="status">{shown.text}</p> : null;
  const become = (g: GameSync, mode: 'claim' | 'take-over') => run(async () => {
    if (!engine) return null;
    let r = await engine.becomeScorer(g.gameId, mode);
    if ('reason' in r && r.foreignCopy) {
      // v0.9.1: a separate copy of this game on this browser is never replaced silently. Say what it holds, download it first, then replace it.
      const copy = await engine.gameCopy(g.gameId);
      if (!copy) return r.reason;
      if (copy.teamId && copy.teamId !== g.teamId) return 'This browser holds a copy of this game that belongs to another team. Nothing was replaced.';
      if (copy.open) return `${r.reason} It is the game open on this device: start or open a different game first (this one stays saved on this device), then try again.`;
      const plays = copy.events === 1 ? '1 play' : `${copy.events} plays`;
      if (copy.json && !window.confirm(`This browser holds a separate copy of this game (${plays}) that is not linked to this account.\n\nReplace it with the cloud game? Its file is downloaded first and a copy is kept inside this browser. Plays in it that are not in the cloud are not added automatically.`)) return 'Nothing was replaced.';
      if (copy.json) onDownload(fileName(g, 'replaced-copy'), copy.json);
      r = await engine.becomeScorer(g.gameId, mode, { replaceForeignCopy: true, expectedJson: copy.json });
    }
    if ('reason' in r) return r.reason;
    return (await onOpenGame(r.state, r.source)) ? (r.c10 ? 'This device is the scorer. The cloud is missing plays this device had uploaded: see Conflicts.' : 'This device is now the scorer.') : 'Not opened.';
  }, g.gameId);
  return <>
    <section className="panel account-panel" aria-label="Account and sync">{head}
      <p className="signed-in"><span className="muted">Signed in as </span><strong><EmailAddress address={session.email} /></strong></p>
      <p className="muted" role="status">{phase}</p>
      <div className="button-row"><button className="primary" disabled={!engine || working} onClick={() => void run(async () => { await engine!.syncNow(); })}>Sync now</button><button className="quiet" onClick={signOut}>Sign out</button></div>
      {shown.text && (shown.where === null || !(shown.where === 'join' || visibleConflicts.some(c => c.id === shown.where) || visibleGames.some(g => g.gameId === shown.where) || cloudTeams.some(t => t.teamId === shown.where) || localOnly.some(t => t.teamId === shown.where))) && <p className="info" role="status">{shown.text}</p>}
    </section>
    {gateway && <LeagueAdminPanel gateway={gateway} busy={working || busy} teams={snap?.teams ?? []} onOpenTeam={onOpenTeam} onChanged={() => engine?.nudge(0)} />}
    {snap && visibleConflicts.length > 0 && <section className="panel" aria-label="Conflicts"><h3>Conflicts</h3>
      <p className="muted">Nothing was overwritten. Choose what to keep; you can download your version while you have team access.{visibleConflicts.some(c => !c.gameId && c.teamId) ? ` ${KEEP_HELP}` : ''}</p>
      <ul className="summary-list">{visibleConflicts.map(c => { const localId = conflictLocalGameId(c) ?? c.gameId; const g = visibleGames.find(x => x.gameId === localId) ?? visibleGames.find(x => x.gameId === c.gameId); const t = snap.teams.find(x => x.teamId === c.teamId); return <li key={c.id}>
        <strong>{c.gameId ? (g?.label ?? conflictGameLabel(c) ?? 'A game') : `Team ${t?.name ?? ''}`}</strong> · {CASE_TEXT[c.case] ?? c.case}
        {c.case === 'C7' && hasRole(gameTeamRole(c.teamId), 'scorer') && ' Keep my game publishes this scorebook as a new team game.'}
        <div className="button-row">
          <button className="secondary small" onClick={() => void run(async () => await downloadConflict(c, g?.label ?? t?.name ?? 'conflict') ? 'Your version was saved as a file. Nothing else changed: the Conflict is still open.' : noAccess, c.id)}>Download my version</button>
          {/* D-77: a game discarded for the team has no team copy to use; Download my version and Keep my game stay. */}
          {c.gameId && snap.index?.get(c.gameId)?.lifecycle !== 'discarded' && <button className="secondary small" disabled={working || busy} onClick={() => { if (window.confirm('Use the cloud game on this device? Your version is downloaded first.')) void resolveGame(c); }}>Use the cloud game</button>}
          {c.gameId && hasRole(gameTeamRole(c.teamId), 'scorer') && <button className="secondary small" disabled={working || busy} onClick={() => void keepMyGame(c)}>Keep my game</button>}
          {c.case === 'C10' && c.gameId && g && hasRole(gameTeamRole(c.teamId), 'scorer') && (gameTeamRole(c.teamId) === 'owner' || g.scorer === 'this-device') && <button className="secondary small" disabled={working} onClick={() => { if (window.confirm('Re-send this device\'s plays to the cloud? Only plays after the point the cloud still has are sent.')) void run(async () => { const s = await engineGame(cloud, c.gameId!); return s ? (await engine!.resend(c.gameId!, s.state)) ?? 'Re-sent. The game is Cloud Saved.' : 'This game is no longer on this device.'; }, c.id); }}>Re-send from this device</button>}
          {!c.gameId && c.teamId && <button className="secondary small" disabled={working || !engine} onClick={() => void run(async () => await downloadConflict(c, t?.name ?? 'team') ? engine!.useCloudTeam(c.teamId!) : noAccess, c.id)}>Use the cloud team</button>}
          {!c.gameId && c.teamId && canEditRoster(t?.role) && <button className="secondary small" disabled={working || !engine} onClick={() => { if (window.confirm(KEEP_CONFIRM)) void keepMine(c.teamId!, t?.name ?? 'team', c.id); }}>Keep my team</button>}
        </div>{note(c.id)}</li>; })}</ul></section>}
    <section className="panel" aria-label="Games and sync"><h3>Games in the cloud</h3>
      {!visibleGames.length ? <p className="muted">No games in a cloud team on this device yet. Choose a cloud team under “Playing for” when you set up a game.</p>
        : <ul className="summary-list">{visibleGames.map(g => <li key={g.gameId} ref={focusGame && g.gameId === activeId ? scorerTarget : undefined} tabIndex={focusGame && g.gameId === activeId ? -1 : undefined}>
          <strong>{g.label}</strong> · {STATUS_LABEL[g.status]}{g.unsynced > 0 ? ` · ${g.unsynced} plays ${g.scoringAccessLost ? 'saved on this device' : 'waiting to upload'}` : ''}{SCORER_TEXT[g.scorer] && !g.scoringAccessLost ? ` · ${SCORER_TEXT[g.scorer]}` : ''}
          {g.scoringAccessLost
            ? <p className="muted">Your Viewer role can read and download this game. A Captain can restore scoring access.</p>
            : g.problem && <p className="muted">{g.problem}</p>}
          {g.prepared?.link === 'pending' && !g.scoringAccessLost && <p className="muted">Start saved on this device · cloud link pending</p>}
          {g.prepared?.link === 'refused' && engine && teamCapabilities({ role: gameTeamRole(g.teamId) }).score && <div className="button-row">
            {g.prepared.reason !== 'AMBIGUOUS' && <button className="secondary small" disabled={working || busy} onClick={() => void run(() => engine.resolvePreparedStart(g.gameId, 'retry'), g.gameId)}>Try the link again</button>}
            {!roleLinkRefusal(g.prepared.reason) && <button className="secondary small" disabled={working || busy} onClick={() => {
              if (window.confirm('Share this as an unscheduled team game? All plays will be shared. The scheduled game stays separate and the team could have two games.')) {
                void run(() => engine.resolvePreparedStart(g.gameId, 'unscheduled'), g.gameId);
              }
            }}>Share as an unscheduled game</button>}
          </div>}
          <div className="button-row">
            {(g.unsynced > 0 || g.scoringAccessLost) && engine && <button className="secondary small" onClick={() => void run(async () => {
              const json = await engine.unsyncedGameFile(g.gameId, g.teamId);
              if (!json || !isCurrent()) return noAccess;
              return onDownload(fileName(g, 'unsynced'), json) === false ? 'The download could not start.' : 'Saved as a file. Your game stays on this device.';
            }, g.gameId)}>Download unsynced changes</button>}
            {g.scorer === 'this-device' && g.row && g.row.status !== 'complete' && g.unsynced === 0 && g.status === 'cloud-saved' && <button className="secondary small" disabled={working} onClick={() => void run(() => engine!.release(g.gameId).then(r => r ?? 'Scoring handed off. Another scorer can now score this game.'), g.gameId)}>Hand off scoring</button>}
            {g.scorer === 'nobody' && g.row?.status !== 'complete' && hasRole(engine?.role(g.teamId), 'scorer') && <button className="secondary small" disabled={working || busy} onClick={() => void become(g, 'claim')}>Score this game here</button>}
            {g.scorer === 'other-device' && g.row?.status !== 'complete' && (engine?.role(g.teamId) === 'owner' || (hasRole(engine?.role(g.teamId), 'scorer') && g.row?.scorer_user_id === session.userId)) && <button className="secondary small" disabled={working || busy} onClick={() => { if (window.confirm('Take over scoring on this device? Plays the other device has not uploaded yet will not be added automatically.')) void become(g, 'take-over'); }}>Take over scoring</button>}
          </div>{note(g.gameId)}</li>)}</ul>}
      <p className="muted">Plays are saved on this device first. Teammates see a game once its plays are Cloud Saved.</p>
    </section>
    <section className="panel" aria-label="Teams in the cloud"><h3>Teams</h3>
      <ul className="summary-list">
        {cloudTeams.map(t => <li key={t.teamId}><strong>{t.name}</strong> · {TEAM_STATUS_LABEL[t.status]}{t.role ? ` · ${ROLE_LABEL[t.role]}` : ''}{t.problem && <p className="muted">{t.problem}</p>}
          <div className="button-row">{(t.role === 'owner' || t.isOwner) && gateway && (t.status === 'cloud-saved' || t.status === 'unverified') && <button className="secondary small" onClick={() => { window.location.hash = teamHref(t.teamId, 'access'); }}>Team access</button>}
            {t.problem && t.role && <button className="secondary small" disabled={working} onClick={() => {
              const local = teams.find(x => x.teamId === t.teamId);
              if (!local || !visibleTeam(t.teamId) || auth.session()?.userId !== session.userId || !window.confirm('Replace this device’s roster with the cloud copy? Your current roster will be downloaded first.')) return;
              void run(async () => {
                if (!await mayExportSharedTeam(session.userId, cloud.store, t.teamId, isCurrent) || !isCurrent()) return noAccess;
                onDownload(fileName({ label: t.name }, 'my-version'), teamsExportJson([local], new Date().toISOString()));
                return engine!.useCloudTeam(t.teamId);
              });
            }}>Use the cloud team</button>}
            {t.problem && canEditRoster(t.role) && <button className="secondary small" disabled={working || !engine} onClick={() => { if (window.confirm(KEEP_CONFIRM)) void keepMine(t.teamId, t.name, t.teamId); }}>Keep my team</button>}</div>{note(t.teamId)}</li>)}
        {localOnly.map(t => <li key={t.teamId}><strong>{t.name}</strong> · On this device only
          {snap?.canCreateTeams === false ? <p className="muted">League Admins create cloud teams. Your teams on this device still work.</p>
            : allocationLeft === 0 ? <p className="muted">No team allocation left. Ask the App Admin for more.</p>
            : <div className="button-row"><button className="secondary small" disabled={working || !engine} onClick={() => void run(async () => (await engine!.shareTeam(t)) ?? `${t.name} is in the cloud. You are its owner.`, t.teamId)}>Put this team in the cloud</button></div>}{note(t.teamId)}</li>)}
      </ul>
      {!cloudTeams.length && !localOnly.length && <p className="muted">No teams yet. Create one in Teams, or join one with an invitation code.</p>}
      <form onSubmit={e => { e.preventDefault(); if (!preview) void checkCode(); }}>
        <h4>Join a team</h4>
        <label>Team invitation code<input value={join} maxLength={100} autoComplete="off" readOnly={!!preview} onChange={e => { setJoin(e.target.value); setPreview(null); }} /></label>
        <p className="muted">The code a Captain gave you (not the 6-digit email sign-in code). Spaces and line breaks are ignored.</p>
        {!preview && <button className="secondary" disabled={!join.trim() || working || !gateway}>Join</button>}
        {preview && <div className="info" role="group" aria-label="Confirm joining">
          <p>You are joining <strong>{preview.team}</strong> as <strong>{ROLE_LABEL[preview.role]}</strong>.</p>
          <div className="button-row"><button type="button" className="primary" disabled={working} onClick={() => void accept(preview)}>Join this team</button><button type="button" className="quiet" disabled={working} onClick={() => setPreview(null)}>Cancel</button></div></div>}
        {note('join')}
        {pendingJoin && !working && <div className="button-row"><button type="button" className="secondary" disabled={!engine} onClick={() => void run(() => finishJoin(pendingJoin, auth.session()), 'join')}>Try again</button></div>}</form>
    </section>
    <SyncDetails engine={engine} appVersion={appVersion} />
  </>;
}

/** The device's own copy of a game (open or in the library), as a normal game backup the existing Restore can open. */
async function engineGame(cloud: CloudApi, gameId: string): Promise<{ state: GameState; json: string } | null> {
  const state = await cloud.engine?.localGame(gameId);
  return state ? { state, json: backupJson(state) } : null;
}
