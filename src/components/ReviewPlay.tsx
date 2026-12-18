import { PlayIcon } from './PlayIcon.tsx';
import { useEffect, useRef, useState } from 'react';
import { availableActions } from '../domain/engine.ts';
import { bbAward } from '../domain/coed.ts';
import { canReorderOut, causeChoices, destinationOptions, fixedRbi, groundForceDP, hitCreditOptions, HIT_BASES, isCaught, outAtOptions, outKindOptions, sacFlyEligible, sacFlyRuleOf } from '../domain/rules.ts';
import { acceptProposedCauses, reviewFromSaved, CAUGHT_OUT_LABELS, caughtOutOptions, causeLabel, createReview, destinationLabel, dpChoices, fcStatement, fixedAppealNullification, fixedDestinationRepair, kindLabel, needsCause, needsReachedObservation, proposedCause, reviewCause, reviewCaught, reviewCaughtOut, reviewControls, reviewDestination, reviewError, reviewHit, reviewMovement, reviewNote, reviewOutcome, reviewOverride, reviewPreview, reviewProposal, reviewRows, reviewRuling, reviewSequence, reviewTarget, reviewTiming, reviewTimingOptions, selectDP, timingKey, unconfirmedCauses } from '../domain/review.ts';
import type { ReviewDraft } from '../domain/review.ts';
import type { Action, CaughtKind, CountEffect, Eligibility, GameState, Movement, Outcome, Participant, PlayAction, PlayProposal } from '../domain/types.ts';
import { Dialog } from './Dialog.tsx';
import { resolveFocusTarget } from './focusTarget.ts';
import type { ReviewFocusTarget } from './focusTarget.ts';

export interface PendingPlay { proposal: PlayProposal; eventId: string; version: number; before: GameState; /** v0.5 Edit: the saved play this review replaces (undo + replacement are saved together only when Save is pressed). */ editOf?: { id: string; action: PlayAction } }
type Panel = { kind: 'out' | 'cause' | 'actor'; runnerId: string } | { kind: 'change' | 'sequence' | 'details' } | null;
export const OUTCOME_LABELS: Record<Outcome, string> = { '1B': 'Single', '2B': 'Double', '3B': 'Triple', HR: 'Fence HR · HR(F)', HRI: 'Inside-the-park HR · HR(I)', BB: 'Walk', airout: 'Fly / line / pop out', groundout: 'Ground out', K: 'Strikeout', GIDP: 'Ground force DP', IFF: 'Declared infield fly', FC: 'Fielder’s choice', ROE: 'Ground ROE', XFR: 'Umpire fence ruling' };
const CAUGHT_LABELS: Record<CaughtKind, string> = { fly: 'Fly out', line: 'Line out', pop: 'Pop out' };
export const playLabel = (a: Pick<PlayAction, 'outcome' | 'caughtKind'>) => a.outcome === 'airout' ? CAUGHT_LABELS[a.caughtKind ?? 'fly'] : OUTCOME_LABELS[a.outcome];
const EFFECTS: [CountEffect, string][] = [['none', 'No count change'], ['allowance', 'Counts toward the allowance'], ['contact', 'Contact only (penalty ledger)'], ['unresolved', 'Unresolved — reconcile later']];
import { newId } from '../newId.ts';

const uid = () => newId();
function Unavailable<T extends string | number>({ options, name }: { options: readonly Eligibility<T>[]; name: string }) {
  const disabled = options.filter(o => !o.enabled);
  return disabled.length ? <details className="review-why"><summary>Why unavailable? · {name}</summary>{disabled.map(o => <p key={String(o.value)}><strong>{String(o.value)}:</strong> {o.reason}</p>)}</details> : null;
}
function retirement(m: Movement): string {
  if (m.outKind === 'caught') return 'OUT · caught';
  if (m.outKind === 'strikeout') return 'OUT · strikeout';
  if (m.outKind === 'infield-fly') return 'OUT · declared infield fly';
  if (m.outKind === 'batter-before-first') return 'OUT · before 1B';
  if (m.outKind === 'ruling') return `OUT · umpire ruling${m.outAt && m.outAt !== 1 ? ` at ${destinationLabel(m.outAt)}` : ''}`;
  return `OUT at ${destinationLabel(m.outAt ?? 1)} · ${kindLabel(m.outKind)}`;
}
export function ReviewPlay({ pending, busy, acceptedId, stale, failure, onConfirm, onRetry, onBackup, onCancel }: {
  pending: PendingPlay; busy: boolean; acceptedId: string | null; stale: boolean; failure: string;
  onConfirm: (action: Action, eventId: string) => Promise<boolean>; onRetry: () => Promise<boolean>; onBackup: () => void; onCancel: () => void;
}) {
  const state = pending.before;
  const [draft, setDraft] = useState<ReviewDraft>(() => pending.editOf ? reviewFromSaved(state, pending.proposal, pending.editOf.action, pending.editOf.id, pending.eventId) : createReview(state, pending.proposal));
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<Panel>(null), [sequenceMessage, setSequenceMessage] = useState('');
  const [localError, setLocalError] = useState(''); const [submittedId, setSubmittedId] = useState(pending.eventId);
  const content = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<ReviewFocusTarget | null>(null), restoreFocus = useRef(false);
  const accepted = acceptedId !== null && acceptedId === submittedId;
  const p = reviewProposal(pending.proposal, draft), action = draft.action;
  const shownOutcome = draft.displayOutcome ?? action.outcome;
  const sequences = dpChoices(state, pending.proposal, draft);
  const controls = reviewControls({ busy, accepted, stale }), locked = !controls.canEdit;
  const error = reviewError(state, p, draft), preview = reviewPreview(state, p, draft, pending.eventId);
  const order = action.outOrder ?? [], third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  const key = timingKey(state, p, action), timingRequired = !!key, timingAnswered = key === draft.timingAcknowledgment;
  const label = (runnerId: string) => p.participants.find(p => p.runner.id === runnerId)?.label.replace(/ · .*$/, '') ?? runnerId;
  const sacFly = sacFlyEligible(state.view.outs ?? 0, action, sacFlyRuleOf(state.config));
  const dp = groundForceDP(p, action), homes = action.movements.filter(m => m.to === 'home'), fixed = fixedRbi(action.outcome, dp, sacFly);
  const missingCauses = unconfirmedCauses(pending.proposal, draft), proposable = missingCauses.filter(a => proposedCause(p, a, action.movements.find(m => m.runnerId === a.runner.id)!));
  const update = (runnerId: string, changes: Partial<Movement>) => setDraft(old => reviewMovement(state, pending.proposal, old, runnerId, changes));
  const open = (next: Panel) => {
    const active = document.activeElement as HTMLElement | null;
    returnFocus.current = { control: active?.dataset.reviewControl ?? 'cancel', ...(active?.dataset.reviewRunner ? { runnerId: active.dataset.reviewRunner } : {}) };
    setPanel(next);
  };
  const closePanel = () => { restoreFocus.current = true; setPanel(null); };
  useEffect(() => {
    if (panel) { content.current?.querySelector<HTMLElement>('h3')?.focus(); return; }
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const candidates = Array.from(content.current?.closest('.review-sheet')?.querySelectorAll<HTMLButtonElement>('[data-review-control]') ?? []).map(element => ({
      control: element.dataset.reviewControl!, runnerId: element.dataset.reviewRunner, connected: element.isConnected && !element.disabled && element.getClientRects().length > 0, element }));
    resolveFocusTarget(returnFocus.current, candidates)?.element.focus();
  }, [panel]);
  const cancel = () => {
    if (busy) return;
    if (panel) { closePanel(); return; }
    if (accepted) { setLocalError('This event is accepted but not saved. Retry the same state or export a backup; do not abandon this review.'); return; }
    onCancel();
  };
  const submit = async () => {
    if (locked) return;
    const checked = reviewError(state, reviewProposal(pending.proposal, draft), draft);
    if (checked) { setLocalError(checked); return; }
    setSubmittedId(pending.eventId);
    if (await onConfirm(draft.action, pending.eventId)) onCancel();
  };
  const actorPanel = panel && 'runnerId' in panel ? p.participants.find(p => p.runner.id === panel.runnerId) : undefined;
  const movement = actorPanel ? action.movements.find(m => m.runnerId === actorPanel.runner.id)! : undefined;
  const kinds = actorPanel ? outKindOptions(p, actorPanel, action.movements, order) : [];
  const locations = actorPanel && movement ? outAtOptions(p, actorPanel, { ...movement, outKind: undefined }).map(o => movement.outKind === 'appeal' && o.value !== actorPanel.from ? { ...o, enabled: false, reason: 'A supported retouch appeal concerns the source base, not a missed base elsewhere.' } : o) : [];
  const award = action.outcome === 'BB' ? (action.elected ? { award: 1, reason: 'Authorized coed walk: normal one-base award.' } : bbAward(state.config, state.view)) : null;
  const causeRow = (actor: Participant, m: Movement) => {
    const show = needsCause(p, actor, m) || (m.advanceCause && m.to !== 'out' && m.to !== actor.from && !['BB', 'HR', 'HRI'].includes(action.outcome)) || (actor.from > 0 && m.to !== actor.from && m.to !== 'out' && ['FC', 'groundout', 'ROE', 'XFR'].includes(action.outcome));
    if (!show) return null;
    const proposed = !m.advanceCause ? proposedCause(p, actor, m) : undefined;
    const choices = causeChoices(action.outcome, actor, m).filter(o => o.enabled);
    return <div className="cause-row" role="group" aria-label={`Cause for ${label(actor.runner.id)}`}><span>Cause{needsCause(p, actor, m) ? '' : ' (optional)'}:</span>
      {choices.map(o => <button key={o.value} data-review-control={`cause-${o.value}`} data-review-runner={actor.runner.id} className={`chip${proposed === o.value ? ' proposed' : ''}${needsCause(p, actor, m) && !m.advanceCause ? ' required-missing' : ''}`} disabled={locked} aria-pressed={m.advanceCause === o.value} onClick={() => setDraft(old => reviewCause(state, pending.proposal, old, actor.runner.id, o.value))}>{m.advanceCause === o.value ? '✓ ' : ''}{causeLabel(o.value)}{proposed === o.value ? ' · proposed' : ''}</button>)}
      {needsCause(p, actor, m) && !m.advanceCause && <span role="status" style={{ color: 'var(--amber-ink)' }}>Choose cause</span>}
      {m.advanceCause === 'error' && actor.from > 0 && m.to !== 'out' && <button className="quiet small" disabled={locked} onClick={() => open({ kind: 'cause', runnerId: actor.runner.id })}>Error details</button>}</div>;
  };
  const rbiRow = (actor: Participant, m: Movement) => {
    if (m.to !== 'home') return null;
    const credited = preview ? preview.creditedRunIds.includes(actor.runner.id) : null;
    const extra = (m.advanceCause === 'throw' || m.advanceCause === 'error');
    return <div className="rbi-row">{fixed ? <span>{fixed}</span> : <><button className="chip" disabled={locked} aria-pressed={m.rbi} data-review-control="rbi" data-review-runner={actor.runner.id} onClick={() => update(actor.runner.id, { rbi: !m.rbi })}>RBI {m.rbi ? '✓ YES' : 'NO'}</button>
      <span className="muted">{extra ? state.config.stat.extraErrorRbi ? 'Custom policy: extra throw/error run RBI-eligible.' : `Strict: RBI only if ${label(actor.runner.id)} would have scored without the ${m.advanceCause}.` : 'Eligible counted run · editable judgment'}</span></>}
      {credited === false && <span className="badge amber">crossing not credited</span>}</div>;
  };
  const title = playLabel({ ...action, outcome: shownOutcome });
  const resultingOuts = preview && state.view.outs !== null ? state.view.outs + preview.outs : null;
  // Keep required decisions in reach, even when a reclassification invalidates the previous destinations.
  const editing = expanded || !!error || action.outcome === 'XFR';
  const rows = reviewRows(p);
  // Read multiple outs in recorded order. Keep editing controls stationary while the scorer changes the order.
  if (!editing && order.length > 1) {
    const rank = (actor: Participant) => order.includes(actor.runner.id) ? order.indexOf(actor.runner.id) : order.length;
    rows.sort((a, b) => rank(a) - rank(b));
  }
  return <Dialog title="Review play" sheet onClose={cancel}>
    <header className="review-header">
      <div className="review-title"><h2>Review: {title}</h2>
        <button data-review-control="change" className="quiet" disabled={locked} onClick={() => open({ kind: 'change' })}>Change</button>
      </div>
      {action.outcome === 'BB' && action.award === 2 && <strong>Two-base award (coed BB2)</strong>}
      {HIT_BASES[action.outcome] && action.outcome !== 'HR' && <span>Hit credit {action.outcome === 'HRI' ? 'HR(I)' : action.outcome}</span>}
    </header>
    <div ref={content} className="review-content">
      {accepted && <section className="review-failure" role="alert"><strong>{stale ? 'Storage conflict · read-only' : 'Accepted once · NOT SAVED'}</strong><p>Edits are locked. {stale ? 'Back up before reloading; retry is blocked.' : 'Retry writes the exact accepted state, without another event.'}</p><p>{failure || localError}</p><div className="button-row"><button data-review-control="backup" className="secondary" onClick={onBackup}>Backup now</button><button className="primary" disabled={busy || stale} onClick={() => void onRetry().then(ok => { if (ok) onCancel(); })}>Retry save</button></div></section>}
      {pending.editOf && <p className="info">Editing the play you just saved. Save replaces it; Cancel keeps it unchanged.</p>}
      {!accepted && (failure || localError) && <p className="notice" role="alert">{failure || localError}</p>}
      {panel ? <section className="review-detail"><div className="review-detail-heading"><h3 tabIndex={-1}>{actorPanel?.label ?? (panel.kind === 'change' ? 'Change scorer decision' : panel.kind === 'sequence' ? 'Edit out sequence' : 'Play details')}</h3><button className="secondary" onClick={closePanel}>Done</button></div>
        {panel.kind === 'out' && actorPanel && movement && <>
          <p>{retirement(movement)}</p>
          {needsReachedObservation(p, actorPanel, movement, action) && <section><h4>Already reached {destinationLabel(actorPanel.from + 1 === 4 ? 'home' : actorPanel.from + 1 as 2 | 3)} before this out?</h4><div className="review-options">{([false, true] as const).map(value => <button key={String(value)} className="secondary" disabled={locked} aria-pressed={(movement.forceBaseReached ?? false) === value} onClick={() => update(movement.runnerId, { forceBaseReached: value || undefined })}>{value ? 'Yes' : 'Not yet'}</button>)}</div><p>Yes removes the force; explicitly choose Tag.</p></section>}
          <h4>Where?</h4><div className="review-options">{locations.map(o => <button key={o.value} className="secondary" aria-pressed={movement.outAt === o.value} disabled={locked || !o.enabled} onClick={() => update(movement.runnerId, { outAt: o.value })}>{destinationLabel(o.value)}</button>)}</div><Unavailable options={locations} name="out locations" />
          <h4>How?</h4><div className="review-options">{kinds.map(o => <button key={o.value} className="secondary" aria-pressed={movement.outKind === o.value} disabled={locked || !o.enabled} onClick={() => update(movement.runnerId, { outKind: o.value, ...(o.value === 'tag' ? {} : { forceBaseReached: undefined }) })}>{kindLabel(o.value)}</button>)}</div><Unavailable options={kinds} name="out classifications" />
          {error && <p className="notice" role="status">{error} Classifications are never silently relabeled.</p>}
        </>}
        {panel.kind === 'actor' && actorPanel && movement && <><Unavailable options={destinationOptions(state, p, actorPanel)} name={`${actorPanel.label} destinations`} />{movement.to === 'out' && actorPanel.from > 0 && <button className="secondary full" disabled={locked} onClick={() => setPanel({ kind: 'out', runnerId: actorPanel.runner.id })}>Edit out location / classification</button>}<p>Home records a crossing; the footer applies official run-credit rules (timing, appeal, cap, winning run).</p></>}
        {panel.kind === 'cause' && actorPanel && movement && <><h4>Without the error, out at</h4><select value={movement.wouldBeOutAt ?? ''} disabled={locked} onChange={e => update(movement.runnerId, { wouldBeOutAt: e.target.value === '' ? undefined : e.target.value === 'home' ? 'home' : Number(e.target.value) as 1 | 2 | 3 })}><option value="">No out saved by the error</option>{([1, 2, 3, 'home'] as const).map(b => <option key={b} value={b}>{destinationLabel(b)}</option>)}</select><p className="muted">No fielder attribution or error statistics are collected.</p></>}
        {panel.kind === 'change' && <>
          {HIT_BASES[action.outcome] && action.outcome !== 'HR' && <section><h4>Hit credit · separate from final base</h4><div className="review-options">{hitCreditOptions(p, action).map(o => <button key={o.value} className="secondary" disabled={locked || !o.enabled} aria-pressed={action.outcome === o.value} onClick={() => { setDraft(old => reviewHit(state, pending.proposal, old, o.value)); closePanel(); }}>{o.value === 'HRI' ? 'HR(I)' : o.value}</button>)}</div><Unavailable options={hitCreditOptions(p, action)} name="hit credit" /></section>}
          <h4>Reclassify play</h4><div className="review-options">{(Object.keys(OUTCOME_LABELS) as Outcome[]).filter(o => o !== 'XFR').map(value => { const o = availableActions(state).find(o => o.value === value)!; return <button key={value} className="secondary" disabled={locked || !o.enabled} aria-pressed={shownOutcome === value} onClick={() => { setDraft(old => reviewOutcome(state, pending.proposal, old, value, pending.eventId)); closePanel(); }}>{OUTCOME_LABELS[value]}</button>; })}</div><Unavailable options={availableActions(state).filter(o => o.value !== 'XFR')} name="play decisions" />
        </>}
        {panel.kind === 'sequence' && <><p></p><ol className="book-list">{order.map((runnerId, i) => <li key={runnerId}><span>{i + 1}. {label(runnerId)} · {kindLabel(action.movements.find(m => m.runnerId === runnerId)?.outKind)}</span><div className="review-options"><button className="secondary" disabled={locked || !canReorderOut(p, action, i, -1)} aria-label={`Move ${label(runnerId)} earlier`} onClick={() => { setDraft(old => reviewSequence(state, pending.proposal, old, i, -1)); setSequenceMessage('Sequence changed. Confirm the resulting classifications.'); }}>Earlier</button><button className="secondary" disabled={locked || !canReorderOut(p, action, i, 1)} aria-label={`Move ${label(runnerId)} later`} onClick={() => { setDraft(old => reviewSequence(state, pending.proposal, old, i, 1)); setSequenceMessage('Sequence changed. Confirm the resulting classifications.'); }}>Later</button></div></li>)}</ol>{sequenceMessage && <p role="status">{sequenceMessage}</p>}</>}
        {panel.kind === 'details' && <>
          <label>Optional scorer note<textarea maxLength={300} disabled={locked} value={action.note ?? ''} onChange={e => setDraft(old => reviewNote(state, pending.proposal, old, e.target.value))} /></label><p className="muted">{action.note?.length ?? 0}/300</p>
          {!!homes.length && <section><h4>Crossings</h4><ol>{action.scoringOrder.map(runnerId => <li key={runnerId}>{label(runnerId)}{preview?.creditedRunIds.includes(runnerId) ? ' · credited' : preview ? ' · not credited' : ' · pending validation'}</li>)}</ol></section>}
          <details><summary>Why? · supported scope</summary><p>Interference, obstruction, missed-base/fourth-out appeals and dropped-fly sacrifices remain unsupported. Use a note and a supported classification, or LIFO undo. Courtesy runners are recorded from the Score screen when the league rules allow them.</p></details>
        </>}
      </section> : <>
        {award && <p className="info"><strong>Dead-ball award: {award.award === 2 ? 'two bases (BB2)' : 'one base'}.</strong> {award.reason} Forced runners move only as far as needed; BB / PA, not a hit or AB.</p>}
        {action.umpireOverride !== undefined && <section className="review-section"><label>Umpire’s confirmation that this fence HR is legal (required)<textarea maxLength={300} disabled={locked} value={action.umpireOverride} onChange={e => setDraft(old => reviewOverride(state, pending.proposal, old, e.target.value))} placeholder="e.g. Plate umpire ruled within the limit after conference" /></label><p className="muted">Used only when the automated fence budget cannot adjudicate. Counts as a credited fence HR.</p></section>}
        {action.outcome === 'XFR' && <section className="review-section"><h3>Over-limit / uncertain fence ball · observed facts</h3><label>Umpire’s decision (required)<textarea maxLength={300} disabled={locked} value={action.ruling?.note ?? ''} onChange={e => setDraft(old => reviewRuling(state, pending.proposal, old, { note: e.target.value }))} placeholder="e.g. Over the limit: batter out, runners return" /></label>
          <p><strong>Fence-count effect</strong></p><div className="seg" role="group" aria-label="Fence count effect">{EFFECTS.map(([v, t]) => <button key={v} className="secondary" disabled={locked} aria-pressed={action.ruling?.countEffect === v} onClick={() => setDraft(old => reviewRuling(state, pending.proposal, old, { countEffect: v }))}>{t}</button>)}</div>
          <p className="muted">Record each participant’s actual destination below. This is not a K, HR, hit or ROE. {state.config.league.gameplay.fence.penalty === 'dead-ball-out' ? 'Profile penalty: dead-ball out (AB charged).' : 'AB / H / TB (and RBI if runs count) stay PENDING until resolved in the Scorebook.'}</p></section>}
        {isCaught(action.outcome) && <section className="review-section caught-facts" aria-label="Catch"><div className="seg" role="group" aria-label="Kind of catch">{(['fly', 'line', 'pop'] as const).map(k => <button key={k} className="secondary" disabled={locked} aria-pressed={action.caughtKind === k} onClick={() => setDraft(old => reviewCaught(state, pending.proposal, old, { caughtKind: k }))}>{CAUGHT_LABELS[k]}</button>)}</div>
          <div className="seg" role="group" aria-label="Caught by"><button className="secondary" disabled={locked} aria-pressed={action.caughtBy === 'outfield'} onClick={() => setDraft(old => reviewCaught(state, pending.proposal, old, { caughtBy: 'outfield' }))}>Outfielder caught it</button><button className="secondary" disabled={locked} aria-pressed={action.caughtBy === 'infield'} onClick={() => setDraft(old => reviewCaught(state, pending.proposal, old, { caughtBy: 'infield' }))}>Infielder caught it</button></div>
          <p className="muted">{(state.view.outs ?? 0) >= 2 ? 'The catch is the third out.' : sacFly ? 'A run scoring after this catch makes it a sacrifice fly (no at-bat, RBI) — even if another runner is retired on the play.' : 'Infield catch: a run scoring after it is an RBI but not a sacrifice fly.'}</p></section>}
        {!error && action.outcome !== 'XFR' && <button type="button" className="review-toggle secondary" aria-expanded={expanded} disabled={locked}
          onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide edits' : 'Edit runners & outs'} <span aria-hidden="true">{expanded ? '−' : '+'}</span></button>}
        {editing && sequences.length > 0 && <section className="review-section review-presets"><h3>Complete double-play sequence</h3>{sequences.map(choice => {
          const selected = action.outcome === choice.draft.action.outcome && order.length === choice.draft.action.outOrder?.length
            && order.every((id, i) => id === choice.draft.action.outOrder?.[i]) && action.movements.every(m => {
              const expected = choice.draft.action.movements.find(c => c.runnerId === m.runnerId);
              return !!expected && m.to === expected.to && m.outKind === expected.outKind && m.outAt === expected.outAt;
            });
          return <div key={choice.id}><button className="secondary full" disabled={locked || !!choice.error} aria-pressed={selected} onClick={() => setDraft(old => selectDP(state, pending.proposal, old, choice.id))}>{choice.label}</button></div>;
        })}</section>}
        {editing && action.outcome !== 'GIDP' && order.length >= 2 && <div className="review-summary"><span>{order.map((runnerId, i) => `${i + 1}. ${label(runnerId)} · ${kindLabel(action.movements.find(m => m.runnerId === runnerId)?.outKind)}`).join(' → ')}</span><button data-review-control="sequence" className="quiet" disabled={locked} onClick={() => open({ kind: 'sequence' })}>Edit sequence</button></div>}
        <div className="review-actors">{rows.map(actor => {
          const m = action.movements.find(m => m.runnerId === actor.runner.id)!;
          const options = destinationOptions(state, p, actor), onlyOne = options.filter(o => o.enabled).length === 1;
          const repair = fixedDestinationRepair(state, p, actor, action);
          const player = state.config.roster.find(player => player.id === actor.runner.playerId)!;
          const fixedOut = actor.from === 0 && ['caught', 'strikeout', 'infield-fly', 'batter-before-first'].includes(m.outKind ?? '');
          const caughtRunner = isCaught(action.outcome) && actor.from > 0 && (state.view.outs ?? 0) < 2;
          const cr = actor.runner.runBy && state.config.roster.find(r => r.id === actor.runner.runBy);
          const out = m.to === 'out';
          const destination = out ? retirement(m) : m.to === actor.from ? `Hold at ${destinationLabel(m.to)}` : `To ${destinationLabel(m.to)}`;
          return <section className="review-actor" key={actor.runner.id} aria-label={actor.label}>
            <div className="review-actor-name">
              <PlayIcon batter={actor.from === 0} />
              <div>
                <strong>{player.name}{player.number?.trim() && ` #${player.number}`}</strong>
                {cr && <span>Courtesy runner {cr.name}</span>}
                <span>{actor.from === 0 ? 'Batter' : `From ${actor.from}B`} · <span>{destination}</span></span>
                {!editing && m.advanceCause && <span>{causeLabel(m.advanceCause)}{m.wouldBeOutAt && ` · saved out at ${destinationLabel(m.wouldBeOutAt)}`}</span>}
                {!editing && m.to === 'home' && <span>{preview?.creditedRunIds.includes(actor.runner.id) ? (m.rbi ? 'Run · RBI' : 'Run · No RBI') : 'Crossing not credited'}</span>}
              </div>
              <span className={out ? 'outcome-out' : 'outcome-safe'}>{out ? 'OUT' : 'SAFE'}</span>
            </div>
            {editing && <>
              <button data-review-control="details" data-review-runner={actor.runner.id} className="quiet" disabled={locked} aria-label={`Details and Why unavailable? for ${actor.label}`} onClick={() => open({ kind: 'actor', runnerId: actor.runner.id })}>Details</button>
              {onlyOne ? repair !== undefined ? <div className="review-summary"><span>{destinationLabel(m.to)} · invalid for this outcome</span><button className="secondary" disabled={locked} onClick={() => setDraft(old => reviewDestination(state, pending.proposal, old, actor.runner.id, repair))}>{repair === actor.from ? `Restore hold at ${destinationLabel(repair)}` : repair === 'out' ? 'Apply batter retirement' : `Apply ${destinationLabel(repair)} award`}</button></div> : null
                : <div className="review-destinations">{options.filter(o => !(caughtRunner && o.value === 'out')).map(o => <button data-review-control={`destination-${o.value}`} data-review-runner={actor.runner.id} className={o.value === 'out' ? 'dest-out' : ''} key={o.value} disabled={locked || !o.enabled} aria-pressed={m.to === o.value} aria-label={`${actor.label}: ${o.value === 'out' ? 'OUT' : `SAFE ${destinationLabel(o.value)}`}`} onClick={() => setDraft(old => reviewDestination(state, pending.proposal, old, actor.runner.id, o.value))}>{o.value === 'out' ? 'OUT' : destinationLabel(o.value)}{m.to === o.value && <span className="selected-check" aria-hidden="true">✓</span>}</button>)}</div>}
              {caughtRunner && <div className="caught-outs" role="group" aria-label={`${player.name}: out after the catch`}>{caughtOutOptions(state, pending.proposal, draft, actor.runner.id).map(o => <button key={o.value} className={`chip out-chip`} disabled={locked || !o.enabled} aria-pressed={o.selected} title={CAUGHT_OUT_LABELS[o.value].help} onClick={() => setDraft(old => reviewCaughtOut(state, pending.proposal, old, actor.runner.id, o.value))}>{o.selected ? '✓ ' : ''}{CAUGHT_OUT_LABELS[o.value].label}</button>)}</div>}
              {m.to === 'out' && !fixedOut && !caughtRunner && <div className="review-summary"><span>Out location &amp; type</span><button className="quiet" disabled={locked} aria-label={`Edit out for ${actor.label}`} onClick={() => { returnFocus.current = { runnerId: actor.runner.id, control: 'destination-out' }; setPanel({ kind: 'out', runnerId: actor.runner.id }); }}>Edit</button></div>}
              {causeRow(actor, m)}{rbiRow(actor, m)}
            </>}
          </section>;
        })}</div>
        {action.outcome === 'FC' && <section className="review-section">{p.participants.filter(p => p.from > 0).length === 1 ? <p>Defense target: <strong>{label(action.fcAttempt!.runnerId)}</strong></p> : <label>Defense target<select value={action.fcAttempt?.runnerId} disabled={locked} onChange={e => setDraft(old => reviewTarget(state, pending.proposal, old, e.target.value))}>{reviewRows(p).filter(p => p.from > 0).map(actor => <option key={actor.runner.id} value={actor.runner.id}>{actor.label}</option>)}</select></label>}<p>{fcStatement(p, action)}</p></section>}
        {third && <section className="review-section">{timingRequired ? <><h3>Crossings and third out · actual timing</h3>{action.scoringOrder.length === 1 ? <><p>{label(action.scoringOrder[0])} crossed…</p><div className="review-options">{[{ value: 1, title: 'Before out' }, { value: 0, title: 'After out' }].map(o => <button key={o.value} className="secondary" disabled={locked || !reviewTimingOptions(p, action).find(t => t.value === o.value)!.enabled} aria-pressed={timingAnswered && action.observedBeforeThirdOutIds?.length === o.value} onClick={() => setDraft(old => reviewTiming(state, pending.proposal, old, o.value))}>{o.title}</button>)}</div></> : <><ol>{action.scoringOrder.map(runnerId => <li key={runnerId}>{label(runnerId)} crosses</li>)}</ol><h4>Place third out: {label(third.runnerId)}</h4><div className="review-options">{reviewTimingOptions(p, action).map(o => <button key={o.value} className="secondary" disabled={locked || !o.enabled} aria-pressed={timingAnswered && action.observedBeforeThirdOutIds?.length === o.value} onClick={() => setDraft(old => reviewTiming(state, pending.proposal, old, o.value))}>{o.value === 0 ? 'Before all crossings' : `After ${label(action.scoringOrder[o.value - 1])}${o.value < action.scoringOrder.length ? ` · before ${label(action.scoringOrder[o.value])}` : ''}`}</button>)}</div></>}</> : <p><strong>0 runs count</strong> · {fixedAppealNullification(p, action) ? 'preceding runner retouch appeal nullifies following runs, even if they crossed first.' : `third out ${kindLabel(third.outKind).toLowerCase()}.`}</p>}</section>}
        <button data-review-control="play-details" className="quiet" disabled={locked} onClick={() => open({ kind: 'details' })}>Details · note{homes.length ? ' / crossings' : ''}</button>
      </>}
    </div>
    <footer className="review-footer">
      {resultingOuts !== null && <div className="review-result">
        <span className="outs-dots" aria-hidden="true">{[0, 1, 2].map(i => <i key={i} className={i < resultingOuts ? 'on' : ''} />)}</span>
        {resultingOuts} {resultingOuts === 1 ? 'out' : 'outs'} after play
      </div>}
      <div role="status" className="review-credit">{timingRequired && !timingAnswered ? 'Run credit: choose timing' : preview ? `${preview.summary} · +${preview.outs} ${preview.outs === 1 ? 'out' : 'outs'} · RBI ${preview.rbi}` : 'Run credit: finish required facts'}</div>
      {preview?.pendingStats && <p className="muted">Statistics for this ruling stay PENDING (shown in the Scorebook).</p>}
      {proposable.length > 0 && !locked && <button className="secondary full" data-review-control="confirm-causes" onClick={() => setDraft(old => acceptProposedCauses(state, pending.proposal, old))}>Confirm proposed causes · {proposable.map(a => label(a.runner.id)).join(', ')}</button>}
      {!accepted && error && <p id="review-error" className="review-error" role="status">{error}</p>}
      <div className="review-actions">
        <button data-review-control="cancel" className="secondary" disabled={busy || accepted} onClick={cancel}>Cancel</button>
        <button className="primary" disabled={locked || !!error} aria-describedby={error ? 'review-error' : undefined} onClick={() => void submit()}>{busy ? 'Saving…' : accepted ? 'Accepted · retry above' : `Save ${preview?.sacFly ? 'sacrifice fly' : title.toLowerCase()}`}</button>
      </div>
    </footer>
  </Dialog>;
}
