import { useId, useRef, useState } from 'react';
import { matchup } from '../domain/library.ts';
import { activityCsv, inningsCsv, playByPlayCsv, statsCsv } from '../domain/export.ts';
import type { GameState } from '../domain/types.ts';
import type { GamePageView } from '../appRoute.ts';
import { hasRole } from '../sync/gateway.ts';
import type { Role } from '../sync/gateway.ts';
import type { GameActions, GameHolder, GameLifecycle } from '../sync/permissions.ts';
import { BoxScore, dateText } from './BoxScore.tsx';
import { REOPEN_CONFIRM } from './Cloud.tsx';
import { Scorebook } from './Panels.tsx';

export interface GamePageProps {
  state: GameState;
  view: GamePageView;
  actions: GameActions;
  role?: Role | null;
  lifecycle: GameLifecycle;
  holder: GameHolder;
  teamGame: boolean;
  /** D-104: the plays are Final while the team has reopened the game. */
  reopened?: boolean;
  busy?: boolean;
  onBack: () => void;
  onView: (view: GamePageView) => void;
  onSaveFile: () => void;
  onDownloadCsv: (name: string, csv: string) => void;
  onResume?: () => void;
  /** Claim scoring when nobody scores the game; it then opens in Score. */
  onClaim?: () => void;
  /** Take over scoring after the confirmation; it then opens in Score. Pending state stays until this settles. */
  onTakeOver?: () => void | Promise<void>;
  /** Shows the shared last-accepted-play confirmation (#148, D-111) and resolves to the person's choice. */
  confirmTakeOver: () => Promise<boolean>;
  onReopen?: () => void;
  onDiscardTeam?: () => void;
  onDiscardDevice?: () => void;
  onRestore?: () => void;
  /** D-100 (#69): the cloud team a device-only game can be added to, and the action (it asks first). */
  addTeamName?: string | null;
  onAddToTeam?: () => void;
}

/** D-91: one read-only page per game ID. It never writes the scoring slot. */
export function GamePage(props: GamePageProps) {
  const { state, view, actions, role, lifecycle, holder, teamGame } = props;
  const reasonId = useId();
  const disabled = (a: { allowed: boolean; reason: string | null }) => !a.allowed;
  const describedBy = (a: { allowed: boolean; reason: string | null }) => (!a.allowed && a.reason ? reasonId : undefined);
  const reason = (a: { allowed: boolean; reason: string | null }) => (!a.allowed && a.reason
    ? <p id={reasonId} className="muted">{a.reason}</p>
    : null);
  // #148 review: one Take over flow at a time. The read before the confirmation is async, so the pending guard starts before it
  // and stays until the authority action settles; a cancel releases it. The ref also blocks a same-tick double tap.
  const [takeOverPending, setTakeOverPending] = useState(false);
  const takeOverInFlight = useRef(false);
  const requestTakeOver = async () => {
    if (takeOverInFlight.current) return;
    takeOverInFlight.current = true;
    setTakeOverPending(true);
    try {
      if (await props.confirmTakeOver()) await props.onTakeOver?.();
    } finally {
      takeOverInFlight.current = false;
      setTakeOverPending(false);
    }
  };
  const takeOverOffered = teamGame && lifecycle === 'live' && holder === 'other-device' && hasRole(role, 'scorer');
  const reopenOffered = teamGame && lifecycle === 'final' && hasRole(role, 'co_captain');
  const csv = (name: string, result: { ok: true; csv: string } | { ok: false; reason: string }) => {
    if (result.ok) props.onDownloadCsv(name, result.csv);
  };
  return <section className="panel game-page" aria-label="Game page">
    <div className="section-heading">
      <button type="button" className="quiet small" onClick={props.onBack}>← Back</button>
    </div>
    <h1>{matchup(state.config)}</h1>
    <p className="muted"><span className="badge">{props.reopened ? 'Reopened' : state.view.status === 'complete' ? 'Final' : 'In progress'}</span> {dateText(state.config.date)}</p>
    <div className="seg side-pill stats-tabs" role="group" aria-label="Game page views">
      {(['summary', 'plays', 'file'] as const).map(key => <button key={key} type="button" aria-pressed={view === key}
        onClick={() => props.onView(key)}>{key === 'summary' ? 'Summary' : key === 'plays' ? 'Play-by-play' : 'Game file'}</button>)}
    </div>
    {view === 'summary' && <BoxScore state={state} />}
    {view === 'plays' && <section className="panel" aria-label="Play-by-play"><Scorebook state={state} disabled run={async () => false} readOnly /></section>}
    {view === 'file' && <section className="panel" aria-labelledby="game-page-file-heading">
      <h2 id="game-page-file-heading">Game file</h2>
      <p className="muted">Save the game file to restore this game's plays on any device. CSV files are for spreadsheets.</p>
      <div className="button-row">
        <button type="button" className="secondary" disabled={disabled(actions.saveFile)} aria-describedby={describedBy(actions.saveFile)} onClick={props.onSaveFile}>Save game file</button>
        <button type="button" className="secondary" onClick={() => csv('batting-stats.csv', statsCsv(state, 'strict'))}>Batting stats CSV</button>
        <button type="button" className="secondary" onClick={() => props.onDownloadCsv('play-by-play.csv', playByPlayCsv(state))}>Play-by-play CSV</button>
        <button type="button" className="secondary" onClick={() => props.onDownloadCsv('innings.csv', inningsCsv(state))}>Innings CSV</button>
        <button type="button" className="secondary" onClick={() => props.onDownloadCsv('activity.csv', activityCsv(state))}>Activity CSV</button>
      </div>
      {reason(actions.saveFile)}
    </section>}
    {lifecycle === 'discarded' ? (
      actions.restore.allowed && <div className="button-row"><button type="button" className="secondary" onClick={props.onRestore}>Restore</button></div>
    ) : <>
      <div className="button-row">
        {actions.resume.allowed && <button type="button" className="primary" disabled={props.busy} onClick={props.onResume}>Resume</button>}
        {actions.claim.allowed && <button type="button" className="secondary" disabled={props.busy} onClick={props.onClaim}>Score this game</button>}
        {takeOverOffered && <button type="button" className="secondary" disabled={props.busy || takeOverPending || disabled(actions.takeOver)} aria-describedby={describedBy(actions.takeOver)} onClick={() => { void requestTakeOver(); }}>Take over scoring</button>}
        {reopenOffered && <button type="button" className="secondary" disabled={props.busy || disabled(actions.reopen)} aria-describedby={describedBy(actions.reopen)} onClick={() => { if (window.confirm(REOPEN_CONFIRM)) props.onReopen?.(); }}>Reopen this game</button>}
        {teamGame && <button type="button" className="danger" disabled={props.busy || disabled(actions.discardTeam)} aria-describedby={describedBy(actions.discardTeam)} onClick={props.onDiscardTeam}>Discard for the team</button>}
        {!teamGame && actions.discardDevice.allowed && <button type="button" className="danger" disabled={props.busy} onClick={props.onDiscardDevice}>Discard from this device</button>}
        {teamGame && actions.removeDownload.allowed && <button type="button" className="secondary" onClick={props.onDiscardDevice}>Remove from this device</button>}
        {actions.addToTeam.allowed && props.addTeamName && props.onAddToTeam && <button type="button" className="secondary" disabled={props.busy} onClick={props.onAddToTeam}>Add this game to {props.addTeamName}</button>}
      </div>
      {reason(actions.discardTeam)}
      {takeOverOffered && reason(actions.takeOver)}
      {reopenOffered && reason(actions.reopen)}
    </>}
  </section>;
}