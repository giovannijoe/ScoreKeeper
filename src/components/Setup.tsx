import { RollPreviousLineup } from './RollPreviousLineup.tsx';
import { rotateLineup } from '../domain/rollingLineup.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { applyAssociation, ASSOCIATION_KEYS, ASSOCIATIONS, associationStatus, assumedRules, COED_CHOICES, COED_PRESETS, coedPreset, currentProfiles, FIELD_LABELS, fencePreview, resolveSnapshots, roePreload, ruleRows, statusOf, unresolvedRules } from '../domain/profiles.ts';
import type { Association } from '../domain/profiles.ts';
import type { GlobalDefaults, LeagueProfile } from '../domain/profiles.ts';
import { activePlayers, defaultCategory, keepInactive, lineupBeingReplaced, MAX_PLAYERS, resolveLineup, specFromPlayers, withDefaultLineup, withoutPreset, withPreset } from '../domain/teams.ts';
import type { Team } from '../domain/teams.ts';
import { configFrom, initialGameplay, lineupLabel, pickProfile, profileKey, quickPlan, quickStartLineup } from '../domain/quickSetup.ts';
import type { GameBasics, QuickPrefs, SetupBasics } from '../domain/quickSetup.ts';
import { setupStartLineup, withoutPlan } from '../domain/preparedGame.ts';
import type { CourtesyPolicy, FenceMode, FieldStatus, GameConfig, GameplayRules, Player, RuleCategory, RuleField } from '../domain/types.ts';
import { COURTESY_POLICIES, COURTESY_POLICY_LABEL, courtesyText } from '../domain/courtesy.ts';
import { statPolicyLabel } from '../domain/statLabels.ts';

import { newId } from '../newId.ts';
import { SidePicker, StepBar, Stepper } from './SetupParts.tsx';
import { Monogram, moveItem, RowMenu, useDragLists } from './RosterParts.tsx';
import type { DragBinding } from './RosterParts.tsx';

const uid = () => newId();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Setup values handed to Confirm Game (src/domain/quickSetup.ts, SetupBasics). */
type Basics = SetupBasics;
const SAMPLE: Player[] = [['Mike', '12'], ['Giovanni', '24'], ['Chris', '7'], ['Alex', '18'], ['Taylor', '31'], ['Jordan', '9'], ['Sam', '42'], ['Riley', '5'], ['Morgan', '16'], ['Casey', '33']].map(([name, number]) => ({ id: `${name.toLowerCase()}-${number}`, name, number }));
function Roster({ batting, title, players, onChange, note, coed, across, badge, dnd }: { batting?: boolean; title: string; players: Player[]; onChange: (p: Player[]) => void; note: string; coed: boolean; across?: { label: string; aria: string; onMove: (p: Player) => void }; /** v0.9.2: a small label for a player (a call-up is marked so nobody is mistaken for a regular). v0.9.3 (F1): on the row's second line, so the ⋮ menu keeps its place. */ badge?: (p: Player) => ReactNode;
  /** v0.9.3 (F4): the shared drag binding, so a row can be dragged to the other list as well as within this one. */ dnd: DragBinding }) {
  const move = (from: number, to: number) => onChange(moveItem(players, from, to));
  const edit = (id: string, change: Partial<Player>) => onChange(players.map(p => p.id === id ? { ...p, ...change } : p));
  const { listRef, listClass, handle, rowClass } = dnd;
  const last = players.length - 1;
  return <section><div className="section-heading"><h2>{title}</h2><span className="muted">{note}</span></div>
    {/* Compact rows: drag grip, slot, jersey badge, name and a ⋮ menu (move to top / up / down / bottom, bench, remove). M / F and the call-up mark sit on a second line. */}
    <ol className={`roster-list${listClass}`} ref={listRef} aria-label={title}>{players.map((p, i) => { const mark = badge?.(p); return <li key={p.id} className={`roster-row has-grip${rowClass(i)}`}>
      <button {...handle(i, p.name || `player ${i + 1}`)}><span aria-hidden="true">⠿</span></button>
      <span className="order-number">{i + 1}</span>
      <input className="jersey" aria-label={`${title} ${i + 1} number`} value={p.number} maxLength={12} placeholder="#" onChange={e => edit(p.id, { number: e.target.value })} />
      <input className="player-name" aria-label={`${title} ${i + 1} name`} value={p.name} maxLength={100} required placeholder="Name" onChange={e => edit(p.id, { name: e.target.value })} />
      <RowMenu label={`${p.name || 'Player'}: move or remove`}>
        {batting && <button type="button" aria-label={`Set as Leadoff Batter: ${p.name || 'Player'}`} disabled={i === 0} onClick={() => onChange(rotateLineup(players, i))}>Set as Leadoff Batter</button>}
        <button type="button" aria-label={`Move ${p.name} to the top`} disabled={i === 0} onClick={() => move(i, 0)}><span aria-hidden="true">⤒</span> Move {p.name || 'player'} to the top</button>
        <button type="button" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><span aria-hidden="true">↑</span> Move {p.name || 'player'} up</button>
        <button type="button" aria-label={`Move ${p.name} down`} disabled={i === last} onClick={() => move(i, i + 1)}><span aria-hidden="true">↓</span> Move {p.name || 'player'} down</button>
        <button type="button" aria-label={`Move ${p.name} to the bottom`} disabled={i === last} onClick={() => move(i, last)}><span aria-hidden="true">⤓</span> Move {p.name || 'player'} to the bottom</button>
        {across && <button type="button" aria-label={`Move ${p.name || 'player'} ${across.aria}`} onClick={() => across.onMove(p)}><span aria-hidden="true">⇄</span> Move {p.name || 'player'} {across.aria}</button>}
        <button type="button" className="menu-danger" aria-label={`Remove ${p.name}`} onClick={() => onChange(players.filter(x => x.id !== p.id))}><span aria-hidden="true">✕</span> Remove {p.name || 'player'}</button>
      </RowMenu>
      {(coed || mark) && <div className="row-extra">{coed && <span className="mf-toggle" role="group" aria-label={`${p.name || 'Player'}: male or female (coed walk rule)`}>{(['M', 'F'] as RuleCategory[]).map(cat => <button type="button" key={cat} className={`mf-btn${p.category === cat ? ' on' : ''}${!p.category ? ' missing' : ''}`} aria-pressed={p.category === cat} onClick={() => edit(p.id, { category: cat })}>{cat}</button>)}</span>}{mark}</div>}
      </li>; })}</ol>
    <button type="button" className="secondary" onClick={() => onChange([...players, { id: uid(), name: '', number: '' }])}>+ Add {title === 'Batting order' ? 'batter' : 'bench player'}</button></section>;
}
export function Setup({ busy, onNext, legacyBanner, initial, teams = [], onManageTeams, onManageRules, onSaveTeam, canEditTeam, deviceOnlyTeam, quick, profiles = [], scheduledProfile, globals, onQuickStart, step: routeStep, onStep, onEditPlan, onUnschedule, onDraftChange, startProblem }: {
  busy: boolean; onNext: (basics: Basics) => void; legacyBanner?: ReactNode; initial?: Basics | null; teams?: Team[]; onManageTeams?: () => void; /** v0.9.2: opens the Rule profiles screen. */ onManageRules?: () => void; onSaveTeam?: (team: Team, isNew: false, expected: Team) => Promise<boolean>; canEditTeam?: (team: Team) => boolean;
  /** D-100: signed in, a team saved on this device only reads "On this device only" in Playing for. */ deviceOnlyTeam?: (team: Team) => boolean;
  step?: 'game' | 'lineup'; onStep?: (step: 'game' | 'lineup', back?: boolean) => void;
  quick?: QuickPrefs | null; profiles?: LeagueProfile[]; scheduledProfile?: LeagueProfile; globals?: GlobalDefaults; onQuickStart?: (config: GameConfig, basics: Basics) => void;
  /** v1.2.2 (#94): opens the prepared game's plan; offered only to Co-Captain or above (src/sync/permissions.ts). */ onEditPlan?: () => void;
  /** v1.2.2 (#94): "Start as an unscheduled game" clears the plan link on purpose; the setup so far is kept. */ onUnschedule?: (basics: Basics) => void;
  /** v1.2.2 (#60, D-82): a prepared setup's current values, kept as a local draft. */ onDraftChange?: (basics: Basics) => void;
  startProblem?: (team: Team | undefined) => string | null;
}) {
  // v0.6 Task 4: a returning user (last game started from a saved team that still exists) gets the quick layout, starting from the remembered selections.
  // Back from Confirm Game (initial) always wins over remembered selections. A new user, or one who never used a saved team, sees the original layout.
  const quickTeam = quick ? teams.find(t => t.teamId === quick.teamId) : undefined;
  const [quickMode] = useState(() => !!quickTeam && !!onQuickStart && profiles.length > 0 && !!globals);
  const [start0] = useState(() => !initial && quickMode && quick && quickTeam ? quickStartLineup(quickTeam, quick) : null);
  // v0.5: Back from Confirm Game returns here with everything already entered (names, numbers, order, M/F, coed).
  // v1.2.2 (#60): sample players only for a team typed by hand, never for a saved team.
  const startTeamId = initial?.savedTeamId ?? (start0 && quick ? quick.teamId : '');
  const [lineup, setLineup] = useState<Player[]>(() => setupStartLineup(initial?.lineup, start0?.lineup, startTeamId, SAMPLE));
  const [bench, setBench] = useState<Player[]>(() => setupStartLineup(initial?.bench, start0?.bench, startTeamId, [{ id: 'pat-3', name: 'Pat', number: '3' }]));
  // v1.2.2 (#94): a prepared game's team, opponent, date and side are fixed here; the lineup stays today's choice (D-24).
  const pinned = !!initial?.scheduledPlanId;
  const [teamName, setTeamName] = useState(initial?.teamName ?? (start0 && quickTeam ? quickTeam.name : 'Sunday Sluggers')); const [savedTeam, setSavedTeam] = useState(initial?.savedTeamId ?? (start0 && quick ? quick.teamId : ''));
  const remembered = !initial && quickMode ? quick : null;
  const [side, setSide] = useState<'home' | 'away'>(initial?.side ?? remembered?.side ?? 'away');
  const [innings, setInnings] = useState(String(initial?.innings ?? 7)); const [cap, setCap] = useState(String(initial?.runCap ?? 5));
  const [openLast, setOpenLast] = useState(initial?.openLastInning ?? false);
  const [quickProfile, setQuickProfile] = useState(initial?.profileKey ?? quick?.profileKey);
  // v0.8.1: League rules sit on the Game page for everyone (Confirm Game opens on the choice).
  const profile = scheduledProfile ?? (profiles.length ? pickProfile(profiles, quickProfile) : null);
  const [quickErrors, setQuickErrors] = useState<string[]>([]);
  const [gameDate, setGameDate] = useState(initial?.date ?? today());
  const form = useRef<HTMLFormElement>(null);
  // v0.6: loading a saved team copies its active players (same ids, so identity carries across games) and its name. Later edits here affect only this game.
  // Task 2: the starting batting order and bench come from the team's default lineup or a named preset ('default' | preset id). Roster data is read, never written, by moves made here.
  const [lineupChoice, setLineupChoice] = useState(initial?.lineupChoice ?? start0?.lineupChoice ?? 'default'); const [presetName, setPresetName] = useState(''); const [lineupNote, setLineupNote] = useState('');
  const team = teams.find(x => x.teamId === savedTeam);
  const blockedStart = startProblem?.(team) ?? null;
  const applyLineup = (t: Team, choice: string) => { const spec = choice === 'default' ? t.defaultLineup : t.presets?.find(x => x.id === choice); const r = resolveLineup(t, spec); setLineup(r.lineup); setBench(r.bench); setLineupNote(''); };
  const loadTeam = (teamId: string) => { setSavedTeam(teamId); setLineupChoice('default'); const t = teams.find(x => x.teamId === teamId); if (!t) return; setTeamName(t.name); applyLineup(t, 'default'); };
  const chooseLineup = (choice: string) => { setLineupChoice(choice); if (team) applyLineup(team, choice); };
  const saveLineup = async (kind: 'default' | 'preset') => {
    if (!team || !onSaveTeam || (canEditTeam && !canEditTeam(team))) return;
    const { spec: edited, skipped } = specFromPlayers(team, lineup, bench), now = new Date().toISOString();
    // v0.9.4 (B-105): Inactive players are not in today's lineup, but they keep their place in the saved lineup this replaces (as in Teams).
    const spec = keepInactive(team, lineupBeingReplaced(team, kind, presetName), edited);
    if (!spec.lineup.length) { setLineupNote('Put at least one saved player in the batting order first.'); return; }
    if (kind === 'preset' && !presetName.trim()) { setLineupNote('Name the preset first.'); return; }
    const next = kind === 'default' ? withDefaultLineup(team, spec, now) : withPreset(team, presetName, spec, uid(), now);
    if (!await onSaveTeam(next, false, team)) { setLineupNote('Lineup not saved.'); return; }
    const saved = kind === 'preset' ? next.presets?.find(x => x.name === presetName.trim()) : undefined;
    if (saved) { setLineupChoice(saved.id); setPresetName(''); }
    setLineupNote(`${kind === 'default' ? 'Saved as the default lineup' : `Saved preset “${presetName.trim()}”`} for ${team.name}.${skipped ? ` ${skipped} player${skipped === 1 ? '' : 's'} added only for this game ${skipped === 1 ? 'was' : 'were'} left out. Add them under Teams & rosters to save them.` : ''}`);
  };
  const deletePreset = async () => {
    const preset = team?.presets?.find(x => x.id === lineupChoice); if (!team || !preset || !onSaveTeam || (canEditTeam && !canEditTeam(team))) return;
    if (await onSaveTeam(withoutPreset(team, preset.id, new Date().toISOString()), false, team)) { setLineupChoice('default'); setLineupNote(`Deleted preset “${preset.name}”. The batting order below is unchanged.`); }
  };
  // v0.8.1: two pages, Game then Lineup (League rules is the next screen). One form, so nothing typed is lost moving between them.
  const [localStep, setLocalStep] = useState<'game' | 'lineup'>(initial ? 'lineup' : 'game');
  const step = routeStep ?? localStep;
  const setStep = (next: 'game' | 'lineup', back = false) => onStep ? onStep(next, back) : setLocalStep(next);
  const [error, setError] = useState('');
  const [coedOverride, setCoed] = useState(initial?.coedOverride);
  const coed = coedOverride ?? profile?.gameplay.coed.enabled ?? false;
  /** Everything on the form as Basics. Read the uncontrolled opponent field from the form. */
  const currentBasics = (data: FormData): Basics => ({ teamName: String(data.get('teamName') ?? '').trim(), opponent: String(data.get('opponent') ?? '').trim(), date: String(data.get('date') ?? ''), side,
    innings: Number(innings), runCap: Number(cap), openLastInning: openLast, coed, coedOverride,
    lineup: lineup.map(p => ({ ...p, name: p.name.trim(), number: p.number.trim() })), bench: bench.map(p => ({ ...p, name: p.name.trim(), number: p.number.trim() })),
    savedTeamId: team ? team.teamId : '', lineupChoice: team ? lineupChoice : 'default', ...(profile ? { profileKey: profileKey(profile) } : {}), ...(initial?.scheduledPlanId ? { scheduledPlanId: initial.scheduledPlanId } : {}) });
  /** Problems on the Game page, checked when the game is started (its fields are hidden while the Lineup page shows; the page reopens on a problem). */
  const gameProblem = (data: FormData): string => !String(data.get('teamName') ?? '').trim() ? 'Enter your team’s name.' : !String(data.get('opponent') ?? '').trim() ? 'Enter the opponent.'
    : !/^\d{4}-\d{2}-\d{2}$/.test(String(data.get('date') ?? '')) ? 'Choose the game date.' : !(Number(innings) >= 1 && Number(innings) <= 12) ? 'Scheduled innings must be 1–12.' : !(Number(cap) >= 1 && Number(cap) <= 99) ? 'Run cap must be 1–99.' : '';
  const toLineup = () => { if (!blockedStart) { setError(''); setStep('lineup'); window.scrollTo({ top: 0 }); } };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (blockedStart) return;
    if (step === 'game') { toLineup(); return; } // Enter on the Game page goes to the Lineup page, like Next
    const data = new FormData(event.currentTarget);
    const problem = gameProblem(data); if (problem) { setError(problem); setStep('game'); return; }
    const all = [...lineup, ...bench];
    if (!lineup.length) { setError('Add at least one batter.'); return; }
    if (all.some(p => !p.name.trim())) { setError('Every player needs a name.'); return; }
    const unmarked = all.filter(p => !p.category);
    if (coed && unmarked.length) { setError(`Coed game: tap M or F for ${unmarked.map(p => p.name.trim()).join(', ')}.`); return; }
    onNext(currentBasics(data));
  };
  /** Quick Start: validate the complete effective configuration (setup + saved profile + saved ROE) and create the game without the rules screen. */
  const quickStart = () => {
    if (blockedStart || !form.current || !profile || !globals || !onQuickStart) return;
    const problem = gameProblem(new FormData(form.current)); if (problem) { setQuickErrors([problem]); setStep('game'); return; }
    const b = currentBasics(new FormData(form.current)), plan = quickPlan(b, profile, globals, uid(), team?.roeDefault);
    setQuickErrors(plan.problems);
    if (plan.config) onQuickStart(plan.config, b);
  };
  // Live summary: the same plan as Start, with placeholder opponent and date (those are only checked when Start is tapped).
  const preview: GameBasics = { teamName, opponent: '-', date: '2000-01-01', side, innings: Number(innings), runCap: Number(cap), openLastInning: openLast, coed, lineup, bench };
  const live = quickMode && profile && globals ? quickPlan(preview, profile, globals, 'preview', team?.roeDefault) : null;
  const unmarked = [...lineup, ...bench].filter(p => !p.category);
  const basicsFields = <>
    <Stepper label="Scheduled innings" name="innings" value={innings} onChange={setInnings} min={1} max={12} less="Fewer innings" more="More innings" />
    <Stepper label="Run cap / half" name="cap" value={cap} onChange={setCap} min={1} max={99} less="Lower run cap" more="Higher run cap" /></>;
  // v0.7.2: switches (styled checkboxes, same labels and names), text first and the switch at the end of the row.
  const openLastField = <label className="check switch"><span>Scheduled final inning is open (no run cap; outs still apply)</span><input type="checkbox" name="openLast" checked={openLast} onChange={e => setOpenLast(e.target.checked)} /></label>;
  const coedField = <label className="check coed-switch switch"><span><strong>Coed game</strong> — every player needs M or F.</span><input type="checkbox" checked={coed} onChange={e => setCoed(e.target.checked)} /></label>;
  const teamField = <div className="team-identity"><Monogram name={teamName} /><label>Our team<input name="teamName" value={teamName} onChange={e => setTeamName(e.target.value)} readOnly={pinned} maxLength={100} required /></label></div>;
  const primaryFields = <>
    {pinned ? <label>Opponent<input name="opponent" value={initial?.opponent ?? ''} readOnly maxLength={100} required /></label>
      : <label>Opponent<input name="opponent" defaultValue={initial?.opponent ?? ''} placeholder="e.g. Northside Owls" maxLength={100} required /></label>}
    <label>Game date<input type="date" name="date" value={gameDate} onChange={e => setGameDate(e.target.value)} readOnly={pinned} required /></label>
    </>;
  const sideField = <SidePicker side={side} onChange={setSide} disabled={pinned} />;
  /** The setup as it stands, from state (the prepared game's identity is fixed, so no form read is needed). */
  const pinnedBasics = (): Basics | null => initial && pinned && Number(innings) >= 1 && Number(innings) <= 12 && Number(cap) >= 1 && Number(cap) <= 99
    ? { ...initial, innings: Number(innings), runCap: Number(cap), openLastInning: openLast, coed, coedOverride, lineup, bench, lineupChoice } : null;
  // v1.2.2 (#60, D-82): keep the prepared setup as a local draft, so a refresh, remount or account change restores it.
  useEffect(() => { const b = pinnedBasics(); if (b) onDraftChange?.(b); }, [lineup, bench, innings, cap, openLast, coedOverride, lineupChoice]); // eslint-disable-line react-hooks/exhaustive-deps
  const unschedule = () => {
    const b = pinnedBasics(); if (!b || !onUnschedule) return;
    if (window.confirm(`Start as an unscheduled game? It will not be linked to the scheduled game against ${initial?.opponent ?? 'this opponent'}, which stays scheduled. You can then change the team, opponent, date and side.`)) onUnschedule(withoutPlan(b));
  };
  const planNote = pinned && <div className="rule-field">
    <p className="muted">The team, opponent, date and side come from the scheduled game and are fixed here. Today’s lineup can still change.</p>
    <div className="button-row">
      {onEditPlan && <button type="button" className="secondary small" onClick={onEditPlan}>Edit the scheduled game</button>}
      {onUnschedule && <button type="button" className="secondary small" disabled={busy} onClick={unschedule}>Start as an unscheduled game</button>}
    </div></div>;
  // v0.8.1: "Your team" is the first field of the Game page, so playing for another team (another league) is one choice, not a long scroll.
  const yourTeam = <div className="your-team">
    {teams.length > 0 && <label>Playing for<select value={savedTeam} disabled={pinned} onChange={e => loadTeam(e.target.value)}><option value="">Enter a team by hand</option>{teams.map(t => <option key={t.teamId} value={t.teamId}>{t.name} · {activePlayers(t).length} active{deviceOnlyTeam?.(t) ? ' · On this device only' : ''}</option>)}</select></label>}
    {onManageTeams && <button type="button" className="secondary small" onClick={onManageTeams}>Manage teams &amp; rosters</button>}
    {onManageRules && <button type="button" className="secondary small" onClick={onManageRules}>Rule profiles</button>}</div>;
  const leagueField = scheduledProfile ? <p>Scheduled rules: {scheduledProfile.name} · v{scheduledProfile.version}</p>
    : profile && <label>League rules<select value={profileKey(profile)} onChange={e => { setQuickProfile(e.target.value); setQuickErrors([]); }}>{currentProfiles(profiles).map(p => <option key={profileKey(p)} value={profileKey(p)}>{p.name} · v{p.version}{p.status === 'draft' ? ' · draft' : ' · partly confirmed'}</option>)}</select></label>;
  const lineupPicker = team && <div className="rule-field">
    <div className="team-card"><Monogram name={team.name} /><div><strong>{team.name}</strong><span className="muted">{lineup.length} batting · {bench.length} on the bench</span></div></div>
    <label>Lineup<select value={lineupChoice} onChange={e => chooseLineup(e.target.value)}><option value="default">{team.defaultLineup ? 'Default lineup' : 'All active players (no default saved)'}</option>{(team.presets ?? []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <div className="button-row"><button type="button" className="secondary small" onClick={() => chooseLineup(lineupChoice)}>Reset to saved lineup</button>{(!canEditTeam || canEditTeam(team)) && team.presets?.some(x => x.id === lineupChoice) && <button type="button" className="secondary small" disabled={busy} onClick={() => void deletePreset()}>Delete this preset</button>}</div>
    {(!canEditTeam || canEditTeam(team)) && <details><summary>Save this lineup</summary>
      <p className="muted">Saves the batting order and bench. Names, numbers and M/F come from the roster.</p>
      <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void saveLineup('default')}>Save as default lineup</button></div>
      <label>Preset name<input value={presetName} maxLength={100} placeholder="e.g. vs lefty pitchers" onChange={e => setPresetName(e.target.value)} /></label>
      <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void saveLineup('preset')}>Save as preset</button></div></details>}
    {lineupNote && <p className="info" role="status">{lineupNote}</p>}</div>;
  // v0.9.2 (SK-07): a call-up is marked in the lineup. Roster status (Regular, Call-up, Inactive) belongs to the team; Starter, Bench and Not attending are today's choices.
  // v0.9.3 (F1): the mark is a small badge on the row's second line (it used to sit between the name and the ⋮ menu and pushed the menu onto its own line).
  const callUp = (p: Pick<Player, 'id' | 'name'>) => team?.players.find(x => x.id === p.id)?.rosterStatus === 'call_up' ? <span className="badge call-up" aria-label={`${p.name || 'Player'} is a call-up`}>Call-up</span> : null;
  // v0.9.2 (SK-08): players typed in for today only can be added to the team's roster, once, with the same ids (so the saved lineup includes them).
  const [rosterNote, setRosterNote] = useState('');
  const rosterIds = new Set(team?.players.map(p => p.id) ?? []);
  const newPlayers = team ? [...lineup, ...bench].filter(p => p.name.trim() && !rosterIds.has(p.id)) : [];
  const addToRoster = async () => {
    if (!team || !onSaveTeam || (canEditTeam && !canEditTeam(team))) return;
    const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
    const byName = new Map(team.players.map(p => [key(p.name), p]));
    const add: Team['players'] = [], same: string[] = [];
    for (const p of newPlayers) {
      const have = byName.get(key(p.name));
      if (have) { same.push(`${have.name}${have.number ? ` (#${have.number})` : ''}`); continue; }
      const category = p.category ?? defaultCategory(team.teamType);
      add.push({ id: p.id, name: p.name.trim(), number: p.number.trim(), ...(category ? { category } : {}), active: true, rosterStatus: 'call_up' }); // v0.9.4 (D-07): a promoted today-only player joins as a Call-up, same id byName.set(key(p.name), add[add.length - 1]);
    }
    if (team.players.length + add.length > MAX_PLAYERS) { setRosterNote(`A roster holds at most ${MAX_PLAYERS} players.`); return; }
    if (!add.length) { setRosterNote(`${same.join(', ')} ${same.length === 1 ? 'is' : 'are'} already on the roster under the same name, so nobody was added twice. Remove the duplicate from today’s lineup and pick the roster player instead.`); return; }
    if (!await onSaveTeam({ ...team, players: [...team.players, ...add], updatedAt: new Date().toISOString() }, false, team)) { setRosterNote('The roster was not changed.'); return; }
    setRosterNote(`Added ${add.map(p => p.name).join(', ')} to ${team.name}’s roster as ${add.length === 1 ? 'a Call-up' : 'Call-ups'}.${same.length ? ` ${same.join(', ')} ${same.length === 1 ? 'was' : 'were'} already on the roster under the same name and ${same.length === 1 ? 'was' : 'were'} not added again.` : ''} Today’s lineup did not change.`);
  };
  // v0.9.3 (F4): one drag binding for both lists, so a grip can be dropped in the other list too (the ⋮ menu does the same without dragging).
  const dragLists = useDragLists({ lineup: lineup.length, bench: bench.length }, (from, to) => {
    const lists = { lineup, bench }, set = { lineup: setLineup, bench: setBench } as const;
    const a = from.list as keyof typeof lists, b = to.list as keyof typeof lists;
    if (a === b) { set[a](moveItem(lists[a], from.index, to.index)); return; }
    const player = lists[a][from.index]; if (!player) return;
    set[a](lists[a].filter((_, i) => i !== from.index)); set[b]([...lists[b].slice(0, to.index), player, ...lists[b].slice(to.index)]);
  });
  // v0.9.3 (F3, and F2 before the game): roster players who are neither batting nor on the bench today are listed as Not attending, each with Bat
  // and Bench to bring them back with their roster identity (same id). Inactive players are not listed. Nothing here is written to the game record.
  const hereToday = new Set([...lineup, ...bench].map(p => p.id));
  const away = team ? team.players.filter(p => p.active && !hereToday.has(p.id)) : [];
  const fromRoster = (id: string): Player | undefined => { const p = team?.players.find(x => x.id === id); return p && { id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) }; };
  const bringBack = (id: string, to: 'lineup' | 'bench') => { const p = fromRoster(id); if (!p) return; if (to === 'lineup') setLineup([...lineup, p]); else setBench([...bench, p]); };
  const notAttending = team && <section aria-label="Not attending today"><div className="section-heading"><h2>Not attending today</h2><span className="muted">{away.length === 0 ? 'Nobody' : `${away.length} on the roster`}</span></div>
    {away.length === 0 ? <p className="muted">Every Regular and Call-up on the roster is batting or on the bench.</p>
      : <ul className="roster-list away-list">{away.map(p => <li key={p.id} className="away-row">
        <span className="away-name"><strong>{p.name || 'Unnamed player'}</strong>{p.number && <span className="muted"> #{p.number}</span>}{callUp(p)}</span>
        <span className="away-actions"><button type="button" className="secondary small" aria-label={`Put ${p.name} in the batting order`} onClick={() => bringBack(p.id, 'lineup')}>Bat</button><button type="button" className="secondary small" aria-label={`Put ${p.name} on the bench`} onClick={() => bringBack(p.id, 'bench')}>Bench</button></span></li>)}</ul>}</section>;
  const rosters = <>
    <p className="muted">Starter: in the batting order. Bench: here today, not batting. {team ? 'Not attending today: on the roster but not here; Bat or Bench brings a player back.' : 'Not attending: removed from today’s list with the ⋮ menu.'} Drag a grip to reorder, or into the other list to move a player between the batting order and the bench; the ⋮ menu does the same.</p>
    <Roster batting title="Batting order" players={lineup} badge={callUp} onChange={setLineup} note="Stable slots" coed={coed} dnd={dragLists('lineup')} across={{ label: 'Bench', aria: 'to bench', onMove: p => { setLineup(lineup.filter(x => x.id !== p.id)); setBench([...bench, p]); } }} />
    <Roster title="Bench" players={bench} badge={callUp} onChange={setBench} note="Substitutes" coed={coed} dnd={dragLists('bench')} across={{ label: 'Bat', aria: 'to batting order', onMove: p => { setBench(bench.filter(x => x.id !== p.id)); setLineup([...lineup, p]); } }} />
    {notAttending}
    {coed && <p className="muted">Coed: tap M or F for every player.</p>}
    {team && newPlayers.length > 0 && (!canEditTeam || canEditTeam(team)) && onSaveTeam && <section className="rule-field" aria-label="New players"><h3>New players</h3>
      <p className="muted">{newPlayers.map(p => p.name.trim()).join(', ')} {newPlayers.length === 1 ? 'is' : 'are'} only in today’s lineup, not on {team.name}’s roster. Add them so they are there next time.</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => void addToRoster()}>Add to team roster</button></section>}
    {rosterNote && <p className="info" role="status">{rosterNote}</p>}</>;
  const plan = quickMode && profile && live ? live : null, g = plan?.gameplay;
  const summary = plan && g && <section className="rule-field" aria-label="Game summary"><header><h3 className="team-heading"><Monogram name={teamName} />{teamName || 'Our team'}</h3><span className="badge">{lineupLabel(team, lineupChoice)}</span></header>
    <ul className="rule-summary">
      <li><span className="rule-name">Players</span><strong>{lineup.length} batting · {bench.length} on the bench</strong></li>
      <li><span className="rule-name">Coed</span><strong>{coed ? 'Coed game' : 'Not coed'}</strong></li>
      <li><span className="rule-name">Innings and run cap</span><strong>{g.innings} innings · {g.runCap} runs per half{g.openLastInning ? ' · final inning open' : ''}</strong></li>
      <li><span className="rule-name">League rules</span><strong>{profile!.name} v{profile!.version}</strong></li>
      <li><span className="rule-name">ROE</span><strong>{plan.roe === null ? 'Ask before this game' : `${plan.roe ? 'ON' : 'OFF'} (${team?.roeDefault === undefined ? 'saved rule' : 'team default'})`}</strong></li>
    </ul>
    {(g.innings !== Number(innings) || g.runCap !== Number(cap)) && <p className="muted">These league rules set the innings and run cap.</p>}
    {plan.roe === null && <p className="notice">Choose whether to track ROE on the League rules page (<strong>Next</strong>). Set a default in Team settings.</p>}
    {coed && unmarked.length > 0 && <p className="notice">Coed: tap M or F for {unmarked.map(p => p.name || 'a new player').join(', ')} on the Lineup page.</p>}
    {plan.unresolved.length > 0 && <p className="muted" aria-label="Rules that may need an umpire ruling">The umpire may have to rule on: {plan.unresolved.map(u => u.label.toLowerCase()).join(', ')}.</p>}
    {quickErrors.length > 0 && <div className="error" role="alert"><strong>Before Start:</strong><ul className="summary-list">{quickErrors.map(p => <li key={p}>{p}</li>)}</ul></div>}
    <button type="button" className="primary full big" disabled={busy || !!blockedStart} onClick={quickStart}>Start game →</button>
  </section>;
  return <>{legacyBanner}
    <form ref={form} className="panel setup-form" onSubmit={submit} noValidate>
      {blockedStart && <p className="notice" role="status">{blockedStart}</p>}
      <div hidden={step !== 'game'}>
        <div className="section-heading"><h2>1 · Game</h2>{plan && <span className="badge">Quick setup</span>}</div>
        <StepBar at="game" />
        <div className="setup-card"><h3 className="card-label">Team and league</h3>
          {yourTeam}
          {teamField}
          {leagueField}
        </div>
        <div className="setup-card"><h3 className="card-label">This game</h3>
          <div className="form-grid">{primaryFields}</div>
          {sideField}
          {planNote}
        </div>
        <div className="setup-card"><h3 className="card-label">Format</h3>
          <div className="stepper-grid">{basicsFields}</div>
          {openLastField}
          {coedField}
        </div>
        {summary}
        {step === 'game' && error && <p className="error" role="alert">{error}</p>}
        <div className="sticky-actions"><button type="button" className={`${plan ? 'secondary' : 'primary'} full big`} disabled={busy || !!blockedStart} onClick={toLineup}>Next · lineup →</button></div>
      </div>
      <div hidden={step !== 'lineup'}>
        <div className="section-heading"><h2>2 · Lineup</h2><button type="button" className="quiet small" onClick={() => { setError(''); setStep('game', true); }}>← Game</button></div>
        <StepBar at="lineup" />
        {lineupPicker}
        {team && initial?.scheduledPlanId && step === 'lineup' && <RollPreviousLineup team={team} date={gameDate}
          ids={lineup.map(p => p.id)} apply={ids => setLineup(ids.map(id => lineup.find(p => p.id === id)!))} />}
        {rosters}
        {onManageTeams && <button type="button" className="secondary" onClick={onManageTeams}>Manage teams &amp; rosters</button>}
        {step === 'lineup' && error && <p className="error" role="alert">{error}</p>}
        {plan && quickErrors.length > 0 && <div className="error" role="alert"><strong>Before Start:</strong><ul className="summary-list">{quickErrors.map(p => <li key={p}>{p}</li>)}</ul></div>}
        <div className="sticky-actions">{plan && <button type="button" className="primary full big" disabled={busy || !!blockedStart} onClick={quickStart}>Start game →</button>}
          <button className={`${plan ? 'secondary' : 'primary'} full big`} disabled={busy || !!blockedStart}>Next · confirm league rules →</button></div>
      </div>
    </form></>;
}
export type { Basics };
function Status({ status, field, origin, onChange }: { status: FieldStatus; field: RuleField; origin: string | undefined; onChange: (s: FieldStatus) => void }) {
  return <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap', alignItems: 'center' }}><select aria-label={`${FIELD_LABELS[field]} status`} className={`status-chip ${status}`} style={{ width: 'auto', minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-2)' }} value={status} onChange={e => onChange(e.target.value as FieldStatus)}><option value="confirmed">confirmed</option><option value="proposed">proposed</option><option value="unconfirmed">unconfirmed</option></select>{origin === 'override' && <span className="status-chip override">changed for this game</span>}{origin === 'global' && <span className="status-chip proposed">global default</span>}</span>;
}
const MODES: [FenceMode, string][] = [['none', 'No fence (N/A)'], ['unlimited', 'Unlimited'], ['fixed', 'Fixed total C'], ['match', 'Match, then lead by K'], ['unconfirmed', 'Unconfirmed named mode']];
export function ConfirmGame({ basics, profiles, globals, busy, onBack, onStart, preferredProfile, teamRoe, pinnedProfile, publishTemplate, startProblem }: {
  basics: Basics; profiles: LeagueProfile[]; globals: GlobalDefaults; busy: boolean; preferredProfile?: string;
  teamRoe?: boolean; pinnedProfile?: LeagueProfile;
  startProblem?: string | null;
  onBack: () => void; onStart?: (config: GameConfig) => void;
  publishTemplate?: { draft: LeagueProfile; onPublish: (draft: LeagueProfile) => Promise<void> };
}) {
  const [available] = useState(profiles);
  const [profile, setProfile] = useState(() => publishTemplate?.draft ?? pinnedProfile ?? pickProfile(available, preferredProfile));
  const [editing, setEditing] = useState(!!publishTemplate);
  const [gameDefaults, setGameDefaults] = useState(() => ({
    innings: profile.gameplay.innings === null,
    runCap: profile.gameplay.runCap === null,
    openLastInning: profile.gameplay.openLastInning === null,
  }));
  const initial = (p: LeagueProfile) => initialGameplay(p, {
    ...basics, coed: basics.coedOverride ?? p.gameplay.coed.enabled,
  });
  const [g, setG] = useState<GameplayRules>(() => initial(profile));
  // An exact legacy scheduled version can carry an older ROE choice. A team default wins.
  const [roe, setRoe] = useState<boolean | null>(() => teamRoe ?? roePreload(profile));
  const [extra, setExtra] = useState<'inherit' | 'on' | 'off'>(profile.extraErrorRbi);
  const [templateName, setTemplateName] = useState(profile.name);
  const [message, setMessage] = useState(''); const [publishing, setPublishing] = useState(false);
  // Statuses exactly as the profile holds them (one saved before v0.8.1 has no sacrifice-fly status), so Start here and quick Start build the same snapshot.
  const [status, setStatus] = useState<Record<RuleField, FieldStatus>>({ ...profile.fieldStatus });
  // v0.8.1: the association the league is based on. Choosing one applies its coed, over-limit and sacrifice-fly rules to the values below.
  const [basedOn, setBasedOn] = useState<Association | undefined>(profile.basedOn);
  const choose = (key: string) => {
    const p = available.find(x => profileKey(x) === key);
    if (!p) return;
    setProfile(p); setG(initial(p)); setRoe(teamRoe ?? roePreload(p)); setExtra(p.extraErrorRbi);
    setStatus({ ...p.fieldStatus }); setBasedOn(p.basedOn);
  };
  const chooseAssociation = (a: Association) => { setBasedOn(a); setG(old => applyAssociation(old, a)); setStatus(old => ({ ...old, ...associationStatus(a) })); };
  const gameplay: GameplayRules = { ...g, roeEnabled: publishTemplate ? false : roe ?? g.roeEnabled };
  const statusProfile = { ...profile, fieldStatus: status };
  const resolved = useMemo(() => resolveSnapshots({ profile: statusProfile, gameplay, extraErrorRbiSelection: extra, globals }), [profile, JSON.stringify(gameplay), JSON.stringify(status), extra, globals]);
  const origins = resolved.league.valueOrigins;
  const unmarked = [...basics.lineup, ...basics.bench].filter(p => !p.category), coedMissing = g.coed.enabled && unmarked.length > 0;
  const problems = [...resolved.problems, ...(!publishTemplate && roe === null ? ['Choose whether ROE is enabled for this game (explicit per-game choice).'] : []), ...(coedMissing ? [`Coed is on: go back and tap M or F for ${unmarked.map(p => p.name).join(', ')}.`] : [])];
  const set = (change: Partial<GameplayRules>) => setG(old => ({ ...old, ...change }));
  const setFence = (change: Partial<GameplayRules['fence']>) => setG(old => ({ ...old, fence: { ...old.fence, ...change } }));
  // "Not allowed" removes the rule (absent), so a profile or game without courtesy runners is stored exactly as before v0.9.3.
  const setCourtesy = (policy: CourtesyPolicy, sameBatterOnce: boolean) => setG(old => { const { courtesy: _old, ...rest } = old; return policy === 'none' ? rest : { ...rest, courtesy: { policy, sameBatterOnce } }; });
  const num = (v: string) => v === '' ? null : Number(v);
  const start = () => {
    if (startProblem || problems.length) return;
    onStart?.(configFrom(basics, gameplay, resolved.league, resolved.stat, uid()));
  };
  const publish = async () => {
    if (!publishTemplate || problems.length || !templateName.trim() || publishing) return;
    setPublishing(true); setMessage('');
    try {
      const draft = publishTemplate.draft;
      await publishTemplate.onPublish({
        ...draft, name: templateName.trim(), ...(basedOn ? { basedOn } : {}),
        fieldStatus: status, gameplay: {
          ...gameplay,
          innings: gameDefaults.innings ? null : gameplay.innings,
          runCap: gameDefaults.runCap ? null : gameplay.runCap,
          openLastInning: gameDefaults.openLastInning ? null : gameplay.openLastInning,
        },
        extraErrorRbi: 'inherit',
        status: Object.values(status).some(v => v === 'confirmed') ? 'partly-confirmed' : 'draft',
      });
    } catch (e) { setMessage(e instanceof Error ? e.message : 'The template could not be published.'); }
    finally { setPublishing(false); }
  };
  const field = (f: RuleField, body: ReactNode, note?: string) => <section className="rule-field" aria-label={FIELD_LABELS[f]}><header><h3>{FIELD_LABELS[f]}</h3><Status status={statusOf(status, f)} field={f} origin={f === 'roe' && teamRoe === roe ? undefined : origins[f]} onChange={v => setStatus(old => ({ ...old, [f]: v }))} /></header>{(note ?? profile.notes[f]) && <p className="muted">{note ?? profile.notes[f]}</p>}{body}</section>;
  const preloaded = teamRoe ?? roePreload(profile);
  const summary = ruleRows(gameplay, status, `${resolved.stat.label.toUpperCase()} statistics`), unresolved = unresolvedRules(gameplay), assumed = assumedRules(gameplay, status);
  const roeControl = <><div className="seg" role="group" aria-label="ROE for this game"><button type="button" className="secondary" aria-pressed={roe === false} onClick={() => setRoe(false)}>ROE OFF</button><button type="button" className="secondary" aria-pressed={roe === true} onClick={() => setRoe(true)}>ROE ON</button></div>
    <p className="muted">{roe === null ? 'Not chosen yet: pick ON or OFF for this game. ' : preloaded !== null && roe === preloaded ? `Using ${teamRoe === undefined ? 'the saved ROE choice' : 'your team’s ROE default'} (${preloaded ? 'ON' : 'OFF'}). Tap to change it for this game only. ` : 'Chosen for this game only. '}When off, ROE is gray with a reason everywhere; throw/error advancement details stay available.</p></>;
  return <div className="panel rules-setup">
    {publishTemplate ? <>
      <div className="section-heading"><h2>Publish rule template · v{profile.version}</h2><button className="quiet small" disabled={publishing} onClick={onBack}>Cancel</button></div>
      <label>Template name<input value={templateName} maxLength={80} onChange={e => setTemplateName(e.target.value)} /></label>
      <p className="muted">Publishing makes this version available for new games.</p>
    </> : <>
      <div className="section-heading"><h2>3 · League rules</h2><button className="quiet small" onClick={onBack}>← Lineup</button></div>
      <StepBar at="rules" />
      {pinnedProfile ? <p>Scheduled rules: {pinnedProfile.name} · v{pinnedProfile.version}</p>
        : <label>League profile<select value={profileKey(profile)} onChange={e => choose(e.target.value)}>{currentProfiles(available).map(p => <option key={profileKey(p)} value={profileKey(p)}>{p.name} · v{p.version}{p.status === 'draft' ? ' · draft' : ' · partly confirmed'}</option>)}</select></label>}
      <p className="info"><strong>{profile.status === 'draft' ? 'Draft' : 'Draft / partly confirmed'} — never an official rulebook.</strong> {profile.provenance}</p>
      <details><summary>What confirmed / proposed / unconfirmed mean</summary><p className="muted">How sure you are about each rule. The label never changes what the game does: the value shown is the value used. Mark a rule <em>confirmed</em> once your league has said so.</p></details>
    </>}
    {!editing && <section className="rule-field" aria-label="Effective rules"><header><h3>Rules for this game</h3></header>
      <ul className="rule-summary"><li><span className="rule-name">Based on</span><strong>{basedOn ? ASSOCIATIONS[basedOn].name : 'No association'}</strong></li>{summary.map(r => <li key={r.field}><span className="rule-name">{r.label}</span><strong>{r.value}</strong><span className={`status-chip ${r.status}`}>{r.status}</span></li>)}
        <li><span className="rule-name">Courtesy runners</span><strong>{courtesyText(gameplay.courtesy)}</strong></li></ul></section>}
    {!editing && <section className="rule-field" aria-label="ROE availability"><header><h3>{FIELD_LABELS.roe}</h3><span className={`status-chip ${status.roe}`}>{status.roe}</span></header>{roeControl}</section>}
    {!publishTemplate && unresolved.length > 0 && <div className="notice" role="note" aria-label="Rules that may need an umpire ruling"><strong>Not settled: the umpire may have to rule during the game</strong><ul className="summary-list">{unresolved.map(u => <li key={u.field}><strong>{u.label}.</strong> {u.detail}</li>)}</ul><p className="muted">Settle them under Edit rules to avoid those prompts. They are never treated as “off”.</p></div>}
    {!publishTemplate && assumed.length > 0 && <p className="muted" aria-label="Rules not confirmed with your league">Not confirmed with your league (shown as currently set, not known): {assumed.map(a => `${a.label.toLowerCase()} — ${a.value}`).join('; ')}.</p>}
    {!publishTemplate && <button type="button" className="secondary full" aria-expanded={editing} onClick={() => setEditing(e => !e)}>{editing ? 'Done editing rules' : 'Edit rules'}</button>}
    {editing && <>
    {!publishTemplate && <p className="muted">Changes apply to this game only.</p>}
    <section className="rule-field" aria-label="Based on"><header><h3>Based on</h3></header>
      <div className="seg" role="group" aria-label="Association">{ASSOCIATION_KEYS.map(a => <button type="button" key={a} className="secondary" aria-pressed={basedOn === a} onClick={() => chooseAssociation(a)}>{ASSOCIATIONS[a].name}</button>)}</div>
      <p className="muted">{basedOn ? ASSOCIATIONS[basedOn].summary : 'Not based on an association: every rule below is set by hand.'} Choosing an association sets those rules; change any of them below for your league.</p></section>
    {field('innings', publishTemplate ? <div className="inline-fields">
      <label>Innings (blank = chosen per game)<input type="number" min={1} max={12} value={gameDefaults.innings ? '' : g.innings}
        onChange={e => { setGameDefaults(old => ({ ...old, innings: !e.target.value })); set({ innings: Number(e.target.value || basics.innings) }); }} /></label>
      <label>Run cap / half (blank = chosen per game)<input type="number" min={1} max={99} value={gameDefaults.runCap ? '' : g.runCap}
        onChange={e => { setGameDefaults(old => ({ ...old, runCap: !e.target.value })); set({ runCap: Number(e.target.value || basics.runCap) }); }} /></label>
      <label>Final inning<select value={gameDefaults.openLastInning ? '' : String(g.openLastInning)}
        onChange={e => { setGameDefaults(old => ({ ...old, openLastInning: !e.target.value })); set({ openLastInning: e.target.value === 'true' }); }}>
        <option value="">Chosen per game</option><option value="true">Open</option><option value="false">Capped</option>
      </select></label>
    </div> : <div className="inline-fields"><label>Innings<input type="number" min={1} max={12} value={g.innings} onChange={e => set({ innings: Number(e.target.value) })} /></label><label>Run cap / half<input type="number" min={1} max={99} value={g.runCap} onChange={e => set({ runCap: Number(e.target.value) })} /></label><label className="check switch"><span>Final inning open</span><input type="checkbox" checked={g.openLastInning} onChange={e => set({ openLastInning: e.target.checked })} /></label></div>, profile.gameplay.innings === null ? 'From your setup. No league value was supplied — review it.' : undefined)}
    {field('fence', <><div className="seg" role="group" aria-label="Fence mode">{MODES.map(([mode, label]) => <button type="button" key={mode} className="secondary" aria-pressed={g.fence.mode === mode} onClick={() => setFence({ mode })}>{label}</button>)}</div>
      {g.fence.mode === 'fixed' && <label>Total C per team<input type="number" min={0} max={99} value={g.fence.total ?? ''} onChange={e => setFence({ total: num(e.target.value) })} /></label>}
      {g.fence.mode === 'match' && <div className="inline-fields"><label>Initial per team N<input type="number" min={1} max={99} value={g.fence.initial ?? ''} onChange={e => setFence({ initial: num(e.target.value) })} /></label><label>May lead by K<input type="number" min={1} max={99} value={g.fence.lead ?? ''} onChange={e => setFence({ lead: num(e.target.value) })} /></label></div>}
      {g.fence.mode === 'unconfirmed' && <label>League’s own label<input value={g.fence.label} maxLength={60} onChange={e => setFence({ label: e.target.value })} /></label>}
      <p className="info">{fencePreview(gameplay)}</p></>)}
    {g.fence.mode !== 'none' && field('fenceCount', <><label>Count scope<select value={g.fence.scope} onChange={e => setFence({ scope: e.target.value as 'game' | 'half' })}><option value="game">Across the game (proposed)</option><option value="half">Within each inning (requires confirmation)</option></select></label>
      <label className="check switch"><span>A legal fence HR counts every run, even past the half’s run cap</span><input type="checkbox" checked={g.fence.capException} onChange={e => setFence({ capException: e.target.checked })} /></label>
      <label className="check switch"><span>A legal fence HR walk-off counts every run (out-of-park exception)</span><input type="checkbox" checked={g.fence.walkoffException} onChange={e => setFence({ walkoffException: e.target.checked })} /></label></>, 'Counts credited allowed fence HRs for both teams. Runs never establish a fence count.')}
    {g.fence.mode !== 'none' && field('fencePenalty', <label>Over-limit fence ball<select value={g.fence.penalty} onChange={e => setFence({ penalty: e.target.value as 'unconfirmed' | 'dead-ball-out' })}><option value="unconfirmed">Not confirmed — record the umpire’s ruling each time (stats pending)</option><option value="dead-ball-out">Confirmed: batter dead-ball out (AB charged)</option></select></label>)}
    {!publishTemplate && field('roe', roeControl)}
    {!publishTemplate && field('extraErrorRbi', <><div className="seg" role="group" aria-label="Extra throw/error RBI">{(['inherit', 'on', 'off'] as const).map(v => <button type="button" key={v} className="secondary" aria-pressed={extra === v} onClick={() => setExtra(v)}>{v === 'inherit' ? `Inherit global (${globals.extraErrorRbi ? 'ON' : 'OFF'})` : v.toUpperCase()}</button>)}</div>
      <p className="muted">Resolves to <strong>{statPolicyLabel(resolved.stat.label)}</strong> statistics. Custom ON makes extra throw/error-mediated runs RBI-eligible (default YES, labeled custom); strict asks the scorer per run. Never creates hits.</p></>)}
    {field('absence', <div className="inline-fields"><label>Absent batter<select value={g.absence.policy} onChange={e => set({ absence: { ...g.absence, policy: e.target.value as GameplayRules['absence']['policy'] } })}><option value="unresolved">Unresolved — umpire rules each time</option><option value="skip">Skip (no PA, AB or out)</option><option value="auto-out">Auto-out</option></select></label>
      {g.absence.policy === 'auto-out' && <label>Auto-out repeats<select value={g.absence.repeat} onChange={e => set({ absence: { ...g.absence, repeat: e.target.value as 'each-turn' | 'once' } })}><option value="each-turn">Each due turn</option><option value="once">Once per slot</option></select></label>}
      {g.absence.policy !== 'skip' && <label>Auto-out statistics<select value={g.absence.stat} onChange={e => set({ absence: { ...g.absence, stat: e.target.value as 'pending' | 'team-only' } })}><option value="pending">Player AB/PA pending until confirmed</option><option value="team-only">Team-only (player PA 0 / AB 0)</option></select></label>}</div>)}
    {field('reentry', <label>Substitution re-entry<select value={g.reentry} onChange={e => set({ reentry: e.target.value as GameplayRules['reentry'] })}><option value="unconfirmed">Unconfirmed — record the umpire check</option><option value="allowed">Allowed</option><option value="not-allowed">Not allowed</option></select></label>)}
    {field('coed', <><div className="seg" role="group" aria-label="Coed game"><button type="button" className="secondary" aria-pressed={!g.coed.enabled} onClick={() => set({ coed: { ...g.coed, enabled: false } })}>Not coed</button><button type="button" className="secondary" aria-pressed={g.coed.enabled} onClick={() => set({ coed: { ...g.coed, enabled: true } })}>Coed</button></div>
      {g.coed.enabled && <><p><strong>Woman batting after a walked man</strong> <span className="muted">(he always takes first and second; other runners move only if forced)</span></p>
        <div className="preset-list" role="group" aria-label="Coed walk option">{COED_CHOICES.map(k => <button type="button" key={k} className="secondary" aria-pressed={coedPreset(g.coed) === k} onClick={() => set({ coed: { ...g.coed, trigger: 'male-before-female', femaleOptionOuts: [...COED_PRESETS[k].outs] } })}><strong>{COED_PRESETS[k].label}</strong><small>{COED_PRESETS[k].source}</small></button>)}</div>
        <details><summary>Advanced coed details</summary><label>Two-base walk trigger<select value={g.coed.trigger} onChange={e => set({ coed: { ...g.coed, trigger: e.target.value as 'male-before-female' | 'any-male' } })}><option value="male-before-female">Man immediately before the next woman due up</option><option value="any-male">Any walk to a man</option></select></label>
          <p className="muted">She may choose at:</p><div className="seg" role="group" aria-label="Outs for female option">{[0, 1, 2].map(o => <button type="button" key={o} className="secondary" aria-pressed={g.coed.femaleOptionOuts.includes(o)} onClick={() => set({ coed: { ...g.coed, femaleOptionOuts: g.coed.femaleOptionOuts.includes(o) ? g.coed.femaleOptionOuts.filter(x => x !== o) : [...g.coed.femaleOptionOuts, o].sort() } })}>{o} out{o === 1 ? '' : 's'}</button>)}</div></details>
        {coedMissing && <div className="notice"><p>Coed needs M or F for: {unmarked.map(p => p.name).join(', ')}.</p><button type="button" className="secondary small" onClick={onBack}>← Back to the lineup card</button></div>}
        <p className="muted">If she takes first base it is scored as a walk (BB, no at-bat).</p></>}</>, 'One switch: coed or not. The walk option follows the rulebook your league uses.')}
    {field('sacFly', <div className="seg" role="group" aria-label="Sacrifice fly catch"><button type="button" className="secondary" aria-pressed={(g.sacFly ?? 'outfield') === 'outfield'} onClick={() => set({ sacFly: 'outfield' })}>Outfielder’s catch only</button><button type="button" className="secondary" aria-pressed={g.sacFly === 'any-fielder'} onClick={() => set({ sacFly: 'any-fielder' })}>Any fielder’s catch</button></div>, 'Fewer than two out, a caught fly or liner, and a run scores after the catch.')}
    {/* v0.9.3 (SK-11): courtesy runners. Not allowed unless the league says so; no field status (absent = not allowed, as in every earlier profile). */}
    <section className="rule-field" aria-label="Courtesy runners"><header><h3>Courtesy runners</h3></header>
      <label>Courtesy runners<select value={g.courtesy?.policy ?? 'none'} onChange={e => setCourtesy(e.target.value as CourtesyPolicy, g.courtesy?.sameBatterOnce ?? false)}>{COURTESY_POLICIES.map(k => <option key={k} value={k}>{COURTESY_POLICY_LABEL[k]}</option>)}</select></label>
      {g.courtesy && g.courtesy.policy !== 'none' && <label className="check switch"><span>The same courtesy runner may not run for the same player twice in a game</span><input type="checkbox" checked={g.courtesy.sameBatterOnce} onChange={e => setCourtesy(g.courtesy!.policy, e.target.checked)} /></label>}
      <p className="muted">A courtesy runner runs for a player on base (not a substitution). A run counts for the player who reached base; the courtesy runner is tracked as a CR. With a limit, the app keeps track and notes a choice outside it; it never blocks the umpire’s call.</p></section>
    {field('time', <div className="inline-fields"><label>Minutes (blank = unconfigured)<input type="number" min={1} max={300} value={g.time.minutes ?? ''} onChange={e => set({ time: { ...g.time, minutes: num(e.target.value) } })} /></label>
      <label>When time is reached<select value={g.time.expiry} onChange={e => set({ time: { ...g.time, expiry: e.target.value as GameplayRules['time']['expiry'] } })}><option value="finish-inning">No new inning / finish the inning</option><option value="finish-pa">Finish the current PA</option><option value="hard-stop">Umpire hard stop</option></select></label></div>, 'Time reached never ends the game by itself: it asks for the umpire decision.')}
    {field('mercy', <><label className="check switch"><span>Mercy / run-ahead enabled</span><input type="checkbox" checked={g.mercy.enabled} onChange={e => set({ mercy: { ...g.mercy, enabled: e.target.checked } })} /></label>
      {g.mercy.enabled && <><div className="inline-fields"><label>Lead of at least<input type="number" min={1} max={99} value={g.mercy.threshold ?? ''} onChange={e => set({ mercy: { ...g.mercy, threshold: num(e.target.value) } })} /></label><label>After inning<input type="number" min={1} max={12} value={g.mercy.afterInning ?? ''} onChange={e => set({ mercy: { ...g.mercy, afterInning: num(e.target.value) } })} /></label></div>
        <label className="check switch"><span>Home leading after the visitors’ turn may end without the bottom</span><input type="checkbox" checked={g.mercy.homeLeadAfterTop} onChange={e => set({ mercy: { ...g.mercy, homeLeadAfterTop: e.target.checked } })} /></label>
        <label className="check switch"><span>Home reaching the lead while batting ends after that completed play</span><input type="checkbox" checked={g.mercy.homeBattingEnds} onChange={e => set({ mercy: { ...g.mercy, homeBattingEnds: e.target.checked } })} /></label></>}</>)}
    {field('calledScore', <label>Unfinished game score<select value={g.calledScore} onChange={e => set({ calledScore: e.target.value as GameplayRules['calledScore'] })}><option value="unconfirmed">Unconfirmed — choose at End Game</option><option value="actual">Keep the actual observed score</option><option value="revert">Revert to the last completed inning</option></select></label>)}
    {!publishTemplate && <section className="rule-field"><header><h3>Immutable game snapshot</h3><span className="badge">{resolved.league.hash} · {resolved.stat.hash}</span></header>
      <ul className="summary-list"><li>{profile.name} v{profile.version} · {resolved.stat.label.toUpperCase()} statistics</li><li>{gameplay.innings} innings · cap {gameplay.runCap}{gameplay.openLastInning ? ' · final inning open' : ''} · ROE {roe === null ? 'NOT CHOSEN' : roe ? 'ON' : 'OFF'}</li><li>{fencePreview(gameplay)}</li><li>Absent: {gameplay.absence.policy}{gameplay.coed.enabled ? ` · coed ${gameplay.coed.trigger}` : ''}{gameplay.mercy.enabled ? ` · mercy ${gameplay.mercy.threshold} after ${gameplay.mercy.afterInning}` : ''}{gameplay.time.minutes ? ` · ${gameplay.time.minutes} min` : ' · time unconfigured'}</li></ul>
      <p className="muted">Changing league rules later never changes this game.</p></section>}
    </>}
    {problems.length > 0 && <div className="error" role="alert"><strong>{publishTemplate ? 'Before publishing' : 'Before Start:'}</strong><ul className="summary-list">{problems.map(p => <li key={p}>{p}</li>)}</ul></div>}
    {startProblem && <p className="notice" role="status">{startProblem}</p>}
    {message && <p className="info" role="status">{message}</p>}
    <div className="sticky-actions">{publishTemplate
      ? <button type="button" className="primary full big" disabled={publishing || busy || problems.length > 0 || !templateName.trim()} onClick={() => void publish()}>Publish version {profile.version}</button>
      : <button className="primary full big" disabled={busy || !!startProblem || problems.length > 0} onClick={start}>Start game →</button>}</div>
  </div>;
}
