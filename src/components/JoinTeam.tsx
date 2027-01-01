import { useState } from 'react';
import { sameSignIn } from '../sync/auth.ts';
import type { Session } from '../sync/auth.ts';
import { commandFailure } from '../sync/engine.ts';
import type { Role } from '../sync/gateway.ts';
import { joinMessage, joinOutcome, normalizeInvitationCode } from '../sync/invitations.ts';
import type { CloudApi } from './Cloud.tsx';
import { ROLE_LABEL } from './Cloud.tsx';

/**
 * Join a team with an invitation code (v0.9.2 look first, then confirm; WP-5a #116 open the team once it is on this device).
 * Extracted from Account so Home offers the same form (D-95 (4), Requirement 29.2). The Server decides; nothing is joined before
 * "Join this team".
 */
export function JoinTeam({ cloud, onJoined }: {
  cloud: CloudApi;
  /** After joining, open the team screen and show the outcome there. Resolves false, without opening anything, when the team is not
   *  on this device yet or this sign-in has ended; `message` words the outcome for whether the team is here. */
  onJoined?: (teamId: string, message: (teamOnDevice: boolean) => string) => Promise<boolean>;
}) {
  const { auth, engine, gateway } = cloud;
  const [join, setJoin] = useState(''); const [preview, setPreview] = useState<{ code: string; team: string; role: Role } | null>(null);
  const [working, setWorking] = useState(false); const [note, setNote] = useState('');
  /** #116: a join the Server accepted whose team has not reached this device yet; kept visible with Try again. */
  const [pendingJoin, setPendingJoin] = useState<{ teamId: string; team: string; role: Role } | null>(null);
  const run = async (fn: () => Promise<string | null | void>) => {
    setWorking(true); setNote('');
    try { const r = await fn(); if (r) setNote(r); } catch (e) { setNote(commandFailure(e)); } finally { setWorking(false); }
  };
  const joinFailure = (code: string, team?: string) => code === 'ALREADY_MEMBER' ? `You are already a member of ${team ?? 'that team'}.` : code === 'RATE_LIMITED' ? 'Too many attempts. Try again in an hour.' : 'That code is not valid for this email. Ask the owner for a new invitation.';
  /** v0.9.2: look first (nothing is joined), then confirm: the person sees the team and the role before accepting. */
  const checkCode = () => run(async () => {
    const code = normalizeInvitationCode(join);
    if (!code) return 'Enter the invitation code a Captain gave you.';
    const r = await gateway!.invitationPreview(code);
    if (r.ok) { setPreview({ code, team: r.team_name, role: r.role }); return null; }
    return joinFailure(r.code, 'team_name' in r ? r.team_name : undefined);
  });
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
  const accept = (p: { code: string; team: string; role: Role }) => run(async () => {
    const who = auth.session();
    const r = await gateway!.acceptInvitation(normalizeInvitationCode(p.code));
    if (!r.ok) { setPreview(null); return joinFailure(r.code); }
    setPreview(null); setJoin('');
    return finishJoin({ teamId: r.team_id, team: p.team, role: p.role }, who);
  });
  return <form onSubmit={e => { e.preventDefault(); if (!preview) void checkCode(); }}>
    <label>Team invitation code<input value={join} maxLength={100} autoComplete="off" readOnly={!!preview} onChange={e => { setJoin(e.target.value); setPreview(null); }} /></label>
    <p className="muted">The code a Captain gave you (not the 6-digit email sign-in code). Spaces and line breaks are ignored.</p>
    {!preview && <button className="secondary" disabled={!join.trim() || working || !gateway}>Join</button>}
    {preview && <div className="info" role="group" aria-label="Confirm joining">
      <p>You are joining <strong>{preview.team}</strong> as <strong>{ROLE_LABEL[preview.role]}</strong>.</p>
      <div className="button-row"><button type="button" className="primary" disabled={working} onClick={() => void accept(preview)}>Join this team</button><button type="button" className="quiet" disabled={working} onClick={() => setPreview(null)}>Cancel</button></div></div>}
    {note && <p className="info" role="status">{note}</p>}
    {pendingJoin && !working && <div className="button-row"><button type="button" className="secondary" disabled={!engine} onClick={() => void run(() => finishJoin(pendingJoin, auth.session()))}>Try again</button></div>}</form>;
}
