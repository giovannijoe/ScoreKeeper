import { useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { DEFAULT_POLICY, ENGINE } from '../domain/engine.ts';
import { assumedRules, COED_PRESETS, coedPreset, defaultProfile, FIELD_LABELS, fencePreview, profileGameplayDefaults, resolveSnapshots, roePreload, ruleRows, unresolvedRules } from '../domain/profiles.ts';
import type { CoedPreset } from '../domain/profiles.ts';
import type { GlobalDefaults, LeagueProfile } from '../domain/profiles.ts';
import { activePlayers, resolveLineup, specFromPlayers, withDefaultLineup, withoutPreset, withPreset } from '../domain/teams.ts';
import type { Team } from '../domain/teams.ts';
import type { FenceMode, FieldStatus, GameConfig, GameplayRules, Player, RuleCategory, RuleField } from '../domain/types.ts';

import { newId } from '../newId.ts';

const uid = () => newId();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
interface Basics { teamName: string; opponent: string; date: string; side: 'home' | 'away'; innings: number; runCap: number; openLastInning: boolean; coed: boolean; lineup: Player[]; bench: Player[] }
const SAMPLE: Player[] = [['Mike', '12'], ['Giovanni', '24'], ['Chris', '7'], ['Alex', '18'], ['Taylor', '31'], ['Jordan', '9'], ['Sam', '42'], ['Riley', '5'], ['Morgan', '16'], ['Casey', '33']].map(([name, number]) => ({ id: `${name.toLowerCase()}-${number}`, name, number }));
function Roster({ title, players, onChange, note, coed, across }: { title: string; players: Player[]; onChange: (p: Player[]) => void; note: string; coed: boolean; across?: { label: string; aria: string; onMove: (p: Player) => void } }) {
  const move = (i: number, step: number) => { const next = [...players]; [next[i], next[i + step]] = [next[i + step], next[i]]; onChange(next); };
  const edit = (id: string, change: Partial<Player>) => onChange(players.map(p => p.id === id ? { ...p, ...change } : p));
  return <section><div className="section-heading"><h2>{title}</h2><span className="muted">{note}</span></div>
    <ol className="roster-list">{players.map((p, i) => <li key={p.id}>
      <span className="order-number">{i + 1}</span>
      <input aria-label={`${title} ${i + 1} name`} value={p.name} maxLength={100} required onChange={e => edit(p.id, { name: e.target.value })} />
      <input className="jersey" aria-label={`${title} ${i + 1} number`} value={p.number} maxLength={12} onChange={e => edit(p.id, { number: e.target.value })} />
      <div className="row-actions">
        {coed && <span className="mf-toggle" role="group" aria-label={`${p.name || 'Player'}: male or female (coed walk rule)`}>{(['M', 'F'] as RuleCategory[]).map(cat => <button type="button" key={cat} className={`mf-btn${p.category === cat ? ' on' : ''}${!p.category ? ' missing' : ''}`} aria-pressed={p.category === cat} onClick={() => edit(p.id, { category: cat })}>{cat}</button>)}</span>}
        <button type="button" className="small quiet" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
        <button type="button" className="small quiet" aria-label={`Move ${p.name} down`} disabled={i === players.length - 1} onClick={() => move(i, 1)}>↓</button>
        {across && <button type="button" className="small quiet" aria-label={`Move ${p.name || 'player'} ${across.aria}`} onClick={() => across.onMove(p)}>{across.label}</button>}
        <button type="button" className="small quiet" aria-label={`Remove ${p.name}`} onClick={() => onChange(players.filter(x => x.id !== p.id))}>Remove</button>
      </div></li>)}</ol>
    <button type="button" className="secondary" onClick={() => onChange([...players, { id: uid(), name: '', number: '' }])}>+ Add {title === 'Batting order' ? 'batter' : 'bench player'}</button></section>;
}
export function Setup({ busy, onNext, legacyBanner, initial, teams = [], onManageTeams, onSaveTeam }: { busy: boolean; onNext: (basics: Basics) => void; legacyBanner?: ReactNode; initial?: Basics | null; teams?: Team[]; onManageTeams?: () => void; onSaveTeam?: (team: Team) => Promise<boolean> }) {
  // v0.5: Back from Confirm Game returns here with everything already entered (names, numbers, order, M/F, coed).
  const [lineup, setLineup] = useState<Player[]>(initial?.lineup ?? SAMPLE);
  const [bench, setBench] = useState<Player[]>(initial?.bench ?? [{ id: 'pat-3', name: 'Pat', number: '3' }]);
  const [teamName, setTeamName] = useState(initial?.teamName ?? 'Sunday Sluggers'); const [savedTeam, setSavedTeam] = useState('');
  // v0.6: loading a saved team copies its active players (same ids, so identity carries across games) and its name. Later edits here affect only this game.
  // Task 2: the starting batting order and bench come from the team's default lineup or a named preset ('default' | preset id). Roster data is read, never written, by moves made here.
  const [lineupChoice, setLineupChoice] = useState('default'); const [presetName, setPresetName] = useState(''); const [lineupNote, setLineupNote] = useState('');
  const team = teams.find(x => x.teamId === savedTeam);
  const applyLineup = (t: Team, choice: string) => { const spec = choice === 'default' ? t.defaultLineup : t.presets?.find(x => x.id === choice); const r = resolveLineup(t, spec); setLineup(r.lineup); setBench(r.bench); setLineupNote(''); };
  const loadTeam = (teamId: string) => { setSavedTeam(teamId); setLineupChoice('default'); const t = teams.find(x => x.teamId === teamId); if (!t) return; setTeamName(t.name); applyLineup(t, 'default'); };
  const chooseLineup = (choice: string) => { setLineupChoice(choice); if (team) applyLineup(team, choice); };
  const saveLineup = async (kind: 'default' | 'preset') => {
    if (!team || !onSaveTeam) return;
    const { spec, skipped } = specFromPlayers(team, lineup, bench), now = new Date().toISOString();
    if (!spec.lineup.length) { setLineupNote('Put at least one saved player in the batting order first.'); return; }
    if (kind === 'preset' && !presetName.trim()) { setLineupNote('Name the preset first.'); return; }
    const next = kind === 'default' ? withDefaultLineup(team, spec, now) : withPreset(team, presetName, spec, uid(), now);
    if (!await onSaveTeam(next)) { setLineupNote('Lineup not saved.'); return; }
    const saved = kind === 'preset' ? next.presets?.find(x => x.name === presetName.trim()) : undefined;
    if (saved) { setLineupChoice(saved.id); setPresetName(''); }
    setLineupNote(`${kind === 'default' ? 'Saved as the default lineup' : `Saved preset “${presetName.trim()}”`} for ${team.name}.${skipped ? ` ${skipped} player${skipped === 1 ? '' : 's'} added only for this game ${skipped === 1 ? 'was' : 'were'} left out. Add them under Teams & rosters to save them.` : ''}`);
  };
  const deletePreset = async () => {
    const preset = team?.presets?.find(x => x.id === lineupChoice); if (!team || !preset || !onSaveTeam) return;
    if (await onSaveTeam(withoutPreset(team, preset.id, new Date().toISOString()))) { setLineupChoice('default'); setLineupNote(`Deleted preset “${preset.name}”. The batting order below is unchanged.`); }
  };
  const [error, setError] = useState(''); const [coed, setCoed] = useState(initial?.coed ?? false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    const all = [...lineup, ...bench];
    if (!lineup.length) { setError('Add at least one batter.'); return; }
    if (all.some(p => !p.name.trim())) { setError('Every player needs a name.'); return; }
    const unmarked = all.filter(p => !p.category);
    if (coed && unmarked.length) { setError(`Coed game: tap M or F for ${unmarked.map(p => p.name.trim()).join(', ')}.`); return; }
    onNext({ teamName: String(data.get('teamName')).trim(), opponent: String(data.get('opponent')).trim(), date: String(data.get('date')), side: data.get('side') === 'home' ? 'home' : 'away',
      innings: Number(data.get('innings')), runCap: Number(data.get('cap')), openLastInning: data.has('openLast'), coed,
      lineup: lineup.map(p => ({ ...p, name: p.name.trim(), number: p.number.trim() })), bench: bench.map(p => ({ ...p, name: p.name.trim(), number: p.number.trim() })) });
  };
  return <>{legacyBanner}<section className="hero"><span className="eyebrow">Slowpitch · single device · v0.5</span><h1>League-aware scoring.</h1><p>Pick your league rules, confirm what is known, and keep every decision in the book.</p></section>
    <form className="panel" onSubmit={submit}>
      <h2>1 · Set up your game</h2>
      <div className="form-grid">
        <label>Our team<input name="teamName" value={teamName} onChange={e => setTeamName(e.target.value)} maxLength={100} required /></label>
        <label>Opponent<input name="opponent" defaultValue={initial?.opponent ?? ''} placeholder="e.g. Northside Owls" maxLength={100} required /></label>
        <label>Game date<input type="date" name="date" defaultValue={initial?.date ?? today()} required /></label>
        <label>We are<select name="side" defaultValue={initial?.side ?? 'away'}><option value="away">Away · bat top</option><option value="home">Home · bat bottom</option></select></label>
        <label>Scheduled innings<input name="innings" type="number" defaultValue={initial?.innings ?? 7} min={1} max={12} required /></label>
        <label>Run cap / half<input name="cap" type="number" defaultValue={initial?.runCap ?? 5} min={1} max={99} required /></label>
      </div>
      <label className="check"><input type="checkbox" name="openLast" defaultChecked={initial?.openLastInning ?? false} />Scheduled final inning is open (no run cap; outs still apply)</label>
      <p className="muted">These basic values are reviewed again on the next screen against the league profile.</p>
      <label className="check coed-switch"><input type="checkbox" checked={coed} onChange={e => setCoed(e.target.checked)} /><span><strong>Coed game</strong> — mark each player M or F. A walked man ahead of a woman takes two bases; she then takes first base or bats (per your league).</span></label>
      {onManageTeams && <div className="rule-field"><label>Saved team<select value={savedTeam} onChange={e => loadTeam(e.target.value)}><option value="">Enter players below</option>{teams.map(t => <option key={t.teamId} value={t.teamId}>{t.name} · {activePlayers(t).length} active</option>)}</select></label>
        <p className="muted">Choosing a team fills the batting order and bench from its saved lineup. Changes made below apply to this game only.</p>
        {team && <>
          <label>Lineup<select value={lineupChoice} onChange={e => chooseLineup(e.target.value)}><option value="default">{team.defaultLineup ? 'Default lineup' : 'All active players (no default saved)'}</option>{(team.presets ?? []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <div className="button-row"><button type="button" className="secondary small" onClick={() => chooseLineup(lineupChoice)}>Reset to saved lineup</button>{team.presets?.some(x => x.id === lineupChoice) && <button type="button" className="secondary small" disabled={busy} onClick={() => void deletePreset()}>Delete this preset</button>}</div>
          <details><summary>Save this lineup</summary>
            <p className="muted">Saves who bats where and who is on the bench. Names, numbers and M/F always come from the roster.</p>
            <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void saveLineup('default')}>Save as default lineup</button></div>
            <label>Preset name<input value={presetName} maxLength={100} placeholder="e.g. vs lefty pitchers" onChange={e => setPresetName(e.target.value)} /></label>
            <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void saveLineup('preset')}>Save as preset</button></div></details>
          {lineupNote && <p className="info" role="status">{lineupNote}</p>}</>}
        <button type="button" className="secondary" onClick={onManageTeams}>Manage teams &amp; rosters</button></div>}
      <Roster title="Batting order" players={lineup} onChange={setLineup} note="Stable slots" coed={coed} across={{ label: 'Bench', aria: 'to bench', onMove: p => { setLineup(lineup.filter(x => x.id !== p.id)); setBench([...bench, p]); } }} />
      <Roster title="Bench" players={bench} onChange={setBench} note="Substitutes" coed={coed} across={{ label: 'Bat', aria: 'to batting order', onMove: p => { setBench(bench.filter(x => x.id !== p.id)); setLineup([...lineup, p]); } }} />
      {coed && <p className="muted">M / F is what you tap on the lineup card — it is never guessed from names. Every player needs one in a coed game.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary full big" disabled={busy}>Next · confirm league rules →</button>
    </form></>;
}
export type { Basics };
function Status({ status, field, origin, onChange }: { status: FieldStatus; field: RuleField; origin: string; onChange: (s: FieldStatus) => void }) {
  return <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}><select aria-label={`${FIELD_LABELS[field]} status`} className={`status-chip ${status}`} style={{ width: 'auto', minHeight: 44, padding: '4px 8px' }} value={status} onChange={e => onChange(e.target.value as FieldStatus)}><option value="confirmed">confirmed</option><option value="proposed">proposed</option><option value="unconfirmed">unconfirmed</option></select>{origin === 'override' && <span className="status-chip override">changed for this game</span>}{origin === 'global' && <span className="status-chip proposed">global default</span>}</span>;
}
const MODES: [FenceMode, string][] = [['none', 'No fence (N/A)'], ['unlimited', 'Unlimited'], ['fixed', 'Fixed total C'], ['match', 'Match, then lead by K'], ['unconfirmed', 'Unconfirmed named mode']];
export function ConfirmGame({ basics, profiles, globals, busy, onBack, onStart, onSaveProfile, onSaveGlobals }: {
  basics: Basics; profiles: LeagueProfile[]; globals: GlobalDefaults; busy: boolean;
  onBack: () => void; onStart: (config: GameConfig) => void; onSaveProfile: (profile: LeagueProfile) => Promise<LeagueProfile | null>; onSaveGlobals: (g: GlobalDefaults) => void;
}) {
  // v0.6: open on the profile the scorer saved most recently (else the first listed), with a compact rule summary; the detailed editor is behind Edit rules.
  const [profileKey, setProfileKey] = useState(() => { const d = defaultProfile(profiles); return `${d.profileId}@${d.version}`; });
  const profile = profiles.find(p => `${p.profileId}@${p.version}` === profileKey) ?? profiles[0];
  const [editing, setEditing] = useState(false); const [roeNote, setRoeNote] = useState('');
  const initial = (p: LeagueProfile) => { const g0 = profileGameplayDefaults(p, basics); return { ...g0, coed: { ...g0.coed, enabled: basics.coed } }; };
  const [g, setG] = useState<GameplayRules>(() => initial(profile));
  // ROE starts from the profile only when it is the scorer's own saved choice (roePreload); otherwise null = an explicit decision is required.
  const [roe, setRoe] = useState<boolean | null>(() => roePreload(profile));
  const [extra, setExtra] = useState<'inherit' | 'on' | 'off'>(profile.extraErrorRbi);
  const [newName, setNewName] = useState(''); const [message, setMessage] = useState('');
  const [status, setStatus] = useState<Record<RuleField, FieldStatus>>({ ...profile.fieldStatus });
  const choose = (key: string) => { const p = profiles.find(x => `${x.profileId}@${x.version}` === key)!; setProfileKey(key); setG(initial(p)); setRoe(roePreload(p)); setExtra(p.extraErrorRbi); setStatus({ ...p.fieldStatus }); setMessage(''); setRoeNote(''); };
  const gameplay: GameplayRules = { ...g, roeEnabled: roe ?? g.roeEnabled };
  const statusProfile = { ...profile, fieldStatus: status };
  const resolved = useMemo(() => resolveSnapshots({ profile: statusProfile, gameplay, extraErrorRbiSelection: extra, globals }), [profile, JSON.stringify(gameplay), JSON.stringify(status), extra, globals]);
  const origins = resolved.league.valueOrigins;
  const unmarked = [...basics.lineup, ...basics.bench].filter(p => !p.category), coedMissing = g.coed.enabled && unmarked.length > 0;
  const problems = [...resolved.problems, ...(roe === null ? ['Choose whether ROE is enabled for this game (explicit per-game choice).'] : []), ...(coedMissing ? [`Coed is on: go back and tap M or F for ${unmarked.map(p => p.name).join(', ')}.`] : [])];
  const set = (change: Partial<GameplayRules>) => setG(old => ({ ...old, ...change }));
  const setFence = (change: Partial<GameplayRules['fence']>) => setG(old => ({ ...old, fence: { ...old.fence, ...change } }));
  const num = (v: string) => v === '' ? null : Number(v);
  const start = () => {
    if (problems.length) return;
    const roster = [...basics.lineup, ...basics.bench];
    onStart({ schema: 4, engine: ENGINE, id: uid(), teamName: basics.teamName, opponent: basics.opponent, date: basics.date, side: basics.side, roster,
      lineup: basics.lineup.map(p => ({ slotId: `slot-${p.id}`, playerId: p.id })),
      rules: { innings: gameplay.innings, runCap: gameplay.runCap, openLastInning: gameplay.openLastInning, outsPerHalf: 3 }, policy: DEFAULT_POLICY, league: resolved.league, stat: resolved.stat });
  };
  const save = async (asNew: boolean) => {
    // Only an explicit ROE choice is remembered as one; an unchosen ROE stays "ask every game" (never saved as OFF by default).
    const roeConfigured = roe !== null || (roePreload(profile) !== null);
    const base: LeagueProfile = { ...profile, gameplay: { ...gameplay }, roeConfigured, extraErrorRbi: extra, fieldStatus: { ...status }, notes: { ...profile.notes }, status: Object.values(status).some(v => v === 'confirmed') ? 'partly-confirmed' : 'draft' };
    const next = asNew ? { ...base, profileId: `local-${uid()}`, version: 1, name: newName.trim() || `${profile.name} (copy)`, provenance: `Cloned from ${profile.name} v${profile.version}. Local edits are not league certification.` } : { ...base, version: profile.version + 1 };
    const saved = await onSaveProfile(next);
    if (saved) { setMessage(`Saved ${saved.name} v${saved.version}. Existing games keep their own frozen snapshots.`); setRoeNote(roeConfigured ? '' : 'ROE was not chosen, so it is not saved: it will still be asked for each game.'); setProfileKey(`${saved.profileId}@${saved.version}`); }
  };
  const field = (f: RuleField, body: ReactNode, note?: string) => <section className="rule-field" aria-label={FIELD_LABELS[f]}><header><h3>{FIELD_LABELS[f]}</h3><Status status={status[f]} field={f} origin={origins[f]} onChange={v => setStatus(old => ({ ...old, [f]: v }))} /></header>{(note ?? profile.notes[f]) && <p className="muted">{note ?? profile.notes[f]}</p>}{body}</section>;
  const preloaded = roePreload(profile);
  const summary = ruleRows(gameplay, status, `${resolved.stat.label.toUpperCase()} statistics`), unresolved = unresolvedRules(gameplay), assumed = assumedRules(gameplay, status);
  const roeControl = <><div className="seg" role="group" aria-label="ROE for this game"><button type="button" className="secondary" aria-pressed={roe === false} onClick={() => setRoe(false)}>ROE OFF</button><button type="button" className="secondary" aria-pressed={roe === true} onClick={() => setRoe(true)}>ROE ON</button></div>
    <p className="muted">{roe === null ? 'Not chosen yet: pick ON or OFF for this game. ' : preloaded !== null && roe === preloaded ? `Using the ROE choice saved in this profile (${preloaded ? 'ON' : 'OFF'}). Tap to change it for this game only. ` : 'Chosen for this game. Save these rules as a profile to remember it. '}When off, ROE is gray with a reason everywhere; throw/error advancement details stay available.</p></>;
  return <div className="panel">
    <div className="section-heading"><h2>2 · Confirm game rules</h2><button className="quiet small" onClick={onBack}>← Back</button></div>
    <label>League profile<select value={profileKey} onChange={e => choose(e.target.value)}>{profiles.map(p => <option key={`${p.profileId}@${p.version}`} value={`${p.profileId}@${p.version}`}>{p.name} · v{p.version}{p.status === 'draft' ? ' · draft' : ' · partly confirmed'}</option>)}</select></label>
    <p className="info"><strong>{profile.status === 'draft' ? 'Draft' : 'Draft / partly confirmed'} — never an official rulebook.</strong> {profile.provenance}</p>
    <details><summary>What confirmed / proposed / unconfirmed mean</summary><p className="muted">These labels say how sure you are about a league rule. They never change what the game does: the value shown is the value used. Unknown is not the same as off: <span className="status-chip unconfirmed">unconfirmed</span> rules are listed, and any value needed by an enabled feature must be settled before Start. Mark a rule <em>confirmed</em> only when you have the league’s answer; the status is saved with this game’s snapshot and with any profile version you save.</p></details>
    {!editing && <section className="rule-field" aria-label="Effective rules"><header><h3>Rules for this game</h3><span className="badge">{resolved.league.hash}</span></header>
      <ul className="rule-summary">{summary.map(r => <li key={r.field}><span className="rule-name">{r.label}</span><strong>{r.value}</strong><span className={`status-chip ${r.status}`}>{r.status}</span></li>)}</ul></section>}
    {!editing && <section className="rule-field" aria-label="ROE availability"><header><h3>{FIELD_LABELS.roe}</h3><span className={`status-chip ${status.roe}`}>{status.roe}</span></header>{roeControl}</section>}
    {unresolved.length > 0 && <div className="notice" role="note" aria-label="Rules that may need an umpire ruling"><strong>Not settled: the umpire may have to rule during the game</strong><ul className="summary-list">{unresolved.map(u => <li key={u.field}><strong>{u.label}.</strong> {u.detail}</li>)}</ul><p className="muted">Settle them under Edit rules to avoid those prompts. They are never treated as “off”.</p></div>}
    {assumed.length > 0 && <p className="muted" aria-label="Rules not confirmed with your league">Not confirmed with your league (shown as currently set, not known): {assumed.map(a => `${a.label.toLowerCase()} — ${a.value}`).join('; ')}.</p>}
    <button type="button" className="secondary full" aria-expanded={editing} onClick={() => setEditing(e => !e)}>{editing ? 'Done editing rules' : 'Edit rules'}</button>
    {editing && <>
    {field('innings', <div className="inline-fields"><label>Innings<input type="number" min={1} max={12} value={g.innings} onChange={e => set({ innings: Number(e.target.value) })} /></label><label>Run cap / half<input type="number" min={1} max={99} value={g.runCap} onChange={e => set({ runCap: Number(e.target.value) })} /></label><label className="check"><input type="checkbox" checked={g.openLastInning} onChange={e => set({ openLastInning: e.target.checked })} />Final inning open</label></div>, profile.gameplay.innings === null ? 'From your setup. No league value was supplied — review it.' : undefined)}
    {field('fence', <><div className="seg" role="group" aria-label="Fence mode">{MODES.map(([mode, label]) => <button type="button" key={mode} className="secondary" aria-pressed={g.fence.mode === mode} onClick={() => setFence({ mode })}>{label}</button>)}</div>
      {g.fence.mode === 'fixed' && <label>Total C per team<input type="number" min={0} max={99} value={g.fence.total ?? ''} onChange={e => setFence({ total: num(e.target.value) })} /></label>}
      {g.fence.mode === 'match' && <div className="inline-fields"><label>Initial per team N<input type="number" min={1} max={99} value={g.fence.initial ?? ''} onChange={e => setFence({ initial: num(e.target.value) })} /></label><label>May lead by K<input type="number" min={1} max={99} value={g.fence.lead ?? ''} onChange={e => setFence({ lead: num(e.target.value) })} /></label></div>}
      {g.fence.mode === 'unconfirmed' && <label>League’s own label<input value={g.fence.label} maxLength={60} onChange={e => setFence({ label: e.target.value })} /></label>}
      <p className="info">{fencePreview(gameplay)}</p></>)}
    {g.fence.mode !== 'none' && field('fenceCount', <><label>Count scope<select value={g.fence.scope} onChange={e => setFence({ scope: e.target.value as 'game' | 'half' })}><option value="game">Across the game (proposed)</option><option value="half">Within each inning (requires confirmation)</option></select></label>
      <label className="check"><input type="checkbox" checked={g.fence.capException} onChange={e => setFence({ capException: e.target.checked })} />A legal fence HR counts every run even at the half cap (otherwise v0.3 hard cap)</label>
      <label className="check"><input type="checkbox" checked={g.fence.walkoffException} onChange={e => setFence({ walkoffException: e.target.checked })} />A legal fence HR walk-off counts every run (out-of-park exception)</label></>, 'Counts credited allowed fence HRs for both teams. Runs never establish a fence count.')}
    {g.fence.mode !== 'none' && field('fencePenalty', <label>Over-limit fence ball<select value={g.fence.penalty} onChange={e => setFence({ penalty: e.target.value as 'unconfirmed' | 'dead-ball-out' })}><option value="unconfirmed">Not confirmed — record the umpire’s ruling each time (stats pending)</option><option value="dead-ball-out">Confirmed: batter dead-ball out (AB charged)</option></select></label>)}
    {field('roe', roeControl)}
    {field('extraErrorRbi', <><div className="seg" role="group" aria-label="Extra throw/error RBI">{(['inherit', 'on', 'off'] as const).map(v => <button type="button" key={v} className="secondary" aria-pressed={extra === v} onClick={() => setExtra(v)}>{v === 'inherit' ? `Inherit global (${globals.extraErrorRbi ? 'ON' : 'OFF'})` : v.toUpperCase()}</button>)}</div>
      <label className="check"><input type="checkbox" checked={globals.extraErrorRbi} onChange={e => onSaveGlobals({ ...globals, extraErrorRbi: e.target.checked })} />Global default: allow errors for RBI (proposed ON)</label>
      <p className="muted">Resolves to <strong>{resolved.stat.label.toUpperCase()}</strong> statistics. Custom ON makes extra throw/error-mediated runs RBI-eligible (default YES, labeled custom); strict asks the scorer per run. Never creates hits.</p></>)}
    {field('absence', <div className="inline-fields"><label>Absent batter<select value={g.absence.policy} onChange={e => set({ absence: { ...g.absence, policy: e.target.value as GameplayRules['absence']['policy'] } })}><option value="unresolved">Unresolved — umpire rules each time</option><option value="skip">Skip (no PA, AB or out)</option><option value="auto-out">Auto-out</option></select></label>
      {g.absence.policy === 'auto-out' && <label>Auto-out repeats<select value={g.absence.repeat} onChange={e => set({ absence: { ...g.absence, repeat: e.target.value as 'each-turn' | 'once' } })}><option value="each-turn">Each due turn</option><option value="once">Once per slot</option></select></label>}
      {g.absence.policy !== 'skip' && <label>Auto-out statistics<select value={g.absence.stat} onChange={e => set({ absence: { ...g.absence, stat: e.target.value as 'pending' | 'team-only' } })}><option value="pending">Player AB/PA pending until confirmed</option><option value="team-only">Team-only (player PA 0 / AB 0)</option></select></label>}</div>)}
    {field('reentry', <label>Substitution re-entry<select value={g.reentry} onChange={e => set({ reentry: e.target.value as GameplayRules['reentry'] })}><option value="unconfirmed">Unconfirmed — record the umpire check</option><option value="allowed">Allowed</option><option value="not-allowed">Not allowed</option></select></label>)}
    {field('coed', <><div className="seg" role="group" aria-label="Coed game"><button type="button" className="secondary" aria-pressed={!g.coed.enabled} onClick={() => set({ coed: { ...g.coed, enabled: false } })}>Not coed</button><button type="button" className="secondary" aria-pressed={g.coed.enabled} onClick={() => set({ coed: { ...g.coed, enabled: true } })}>Coed</button></div>
      {g.coed.enabled && <><p><strong>Woman batting after a walked man</strong> <span className="muted">(he always takes first and second; other runners move only if forced)</span></p>
        <div className="preset-list" role="group" aria-label="Coed walk option">{(Object.keys(COED_PRESETS) as CoedPreset[]).map(k => <button type="button" key={k} className="secondary" aria-pressed={coedPreset(g.coed) === k} onClick={() => set({ coed: { ...g.coed, trigger: 'male-before-female', femaleOptionOuts: [...COED_PRESETS[k].outs] } })}><strong>{COED_PRESETS[k].label}</strong><small>{COED_PRESETS[k].source}</small></button>)}</div>
        <details><summary>Advanced coed details</summary><label>Two-base walk trigger<select value={g.coed.trigger} onChange={e => set({ coed: { ...g.coed, trigger: e.target.value as 'male-before-female' | 'any-male' } })}><option value="male-before-female">Man immediately before the next woman due up</option><option value="any-male">Any walk to a man</option></select></label>
          <p className="muted">She may choose at:</p><div className="seg" role="group" aria-label="Outs for female option">{[0, 1, 2].map(o => <button type="button" key={o} className="secondary" aria-pressed={g.coed.femaleOptionOuts.includes(o)} onClick={() => set({ coed: { ...g.coed, femaleOptionOuts: g.coed.femaleOptionOuts.includes(o) ? g.coed.femaleOptionOuts.filter(x => x !== o) : [...g.coed.femaleOptionOuts, o].sort() } })}>{o} out{o === 1 ? '' : 's'}</button>)}</div></details>
        {coedMissing && <div className="notice"><p>Coed needs M or F for: {unmarked.map(p => p.name).join(', ')}.</p><button type="button" className="secondary small" onClick={onBack}>← Back to the lineup card</button></div>}
        <p className="muted">If she takes first base it is scored as a walk (BB, no at-bat) and also counted separately as a coed walk, so a league that scores it differently can reclassify it. No rulebook found defines this.</p></>}</>, 'One switch: coed or not. The walk option follows the rulebook your league uses.')}
    {field('time', <div className="inline-fields"><label>Minutes (blank = unconfigured)<input type="number" min={1} max={300} value={g.time.minutes ?? ''} onChange={e => set({ time: { ...g.time, minutes: num(e.target.value) } })} /></label>
      <label>When time is reached<select value={g.time.expiry} onChange={e => set({ time: { ...g.time, expiry: e.target.value as GameplayRules['time']['expiry'] } })}><option value="finish-inning">No new inning / finish the inning</option><option value="finish-pa">Finish the current PA</option><option value="hard-stop">Umpire hard stop</option></select></label></div>, 'Time reached never ends the game by itself: it asks for the umpire decision.')}
    {field('mercy', <><label className="check"><input type="checkbox" checked={g.mercy.enabled} onChange={e => set({ mercy: { ...g.mercy, enabled: e.target.checked } })} />Mercy / run-ahead enabled</label>
      {g.mercy.enabled && <><div className="inline-fields"><label>Lead of at least<input type="number" min={1} max={99} value={g.mercy.threshold ?? ''} onChange={e => set({ mercy: { ...g.mercy, threshold: num(e.target.value) } })} /></label><label>After inning<input type="number" min={1} max={12} value={g.mercy.afterInning ?? ''} onChange={e => set({ mercy: { ...g.mercy, afterInning: num(e.target.value) } })} /></label></div>
        <label className="check"><input type="checkbox" checked={g.mercy.homeLeadAfterTop} onChange={e => set({ mercy: { ...g.mercy, homeLeadAfterTop: e.target.checked } })} />Home leading after the visitors’ turn may end without the bottom</label>
        <label className="check"><input type="checkbox" checked={g.mercy.homeBattingEnds} onChange={e => set({ mercy: { ...g.mercy, homeBattingEnds: e.target.checked } })} />Home reaching the lead while batting ends after that completed play</label></>}</>)}
    {field('calledScore', <label>Unfinished game score<select value={g.calledScore} onChange={e => set({ calledScore: e.target.value as GameplayRules['calledScore'] })}><option value="unconfirmed">Unconfirmed — choose at End Game</option><option value="actual">Keep the actual observed score</option><option value="revert">Revert to the last completed inning</option></select></label>)}
    <section className="rule-field"><header><h3>Immutable game snapshot</h3><span className="badge">{resolved.league.hash} · {resolved.stat.hash}</span></header>
      <ul className="summary-list"><li>{profile.name} v{profile.version} · {resolved.stat.label.toUpperCase()} statistics</li><li>{gameplay.innings} innings · cap {gameplay.runCap}{gameplay.openLastInning ? ' · final inning open' : ''} · ROE {roe === null ? 'NOT CHOSEN' : roe ? 'ON' : 'OFF'}</li><li>{fencePreview(gameplay)}</li><li>Absent: {gameplay.absence.policy}{gameplay.coed.enabled ? ` · coed ${gameplay.coed.trigger}` : ''}{gameplay.mercy.enabled ? ` · mercy ${gameplay.mercy.threshold} after ${gameplay.mercy.afterInning}` : ''}{gameplay.time.minutes ? ` · ${gameplay.time.minutes} min` : ' · time unconfigured'}</li></ul>
      <p className="muted">Later profile or global edits never change this game. Only recorded in-game decisions (last inning, timer, lineup, reconciliation, umpire rulings) change dynamic facts.</p></section>
    </>}
    {problems.length > 0 && <div className="error" role="alert"><strong>Before Start:</strong><ul className="summary-list">{problems.map(p => <li key={p}>{p}</li>)}</ul></div>}
    {message && <p className="info" role="status">{message}</p>}
    {message && roeNote && <p className="muted">{roeNote}</p>}
    <details><summary>Save these rules as a profile version</summary><p className="muted">Editing creates a new version; old versions stay available to games that use them.</p>
      <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void save(false)}>Save as {profile.name} v{profile.version + 1}</button></div>
      <label>New profile name (clone)<input value={newName} maxLength={80} onChange={e => setNewName(e.target.value)} placeholder={`${profile.name} (copy)`} /></label>
      <div className="button-row"><button type="button" className="secondary" disabled={busy} onClick={() => void save(true)}>Save as new profile</button></div></details>
    <button className="primary full big" disabled={busy || problems.length > 0} onClick={start}>Start game →</button>
  </div>;
}
