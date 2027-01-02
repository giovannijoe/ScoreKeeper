import { useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { importBackup } from '../domain/export.ts';
import { filterGames, opponentsOf, opponentViews, formatLeader, formatRate, leaderMetrics, leaders, libraryGames, matchup, NO_FILTER, seasonCsv, seasonView, withAcceptedCopies } from '../domain/library.ts';
import { seasonStatsLabel } from '../domain/statLabels.ts';
import type { GamesFilter, LeaderMetric, LibraryGame, LibraryRecord, SeasonFilter, SeasonScope, SeasonView, TimeOf } from '../domain/library.ts';
import type { Team } from '../domain/teams.ts';
import type { GameState } from '../domain/types.ts';
import { seasonBatting } from '../domain/boxScore.ts';
import { BattingGrid, BattingTable, fullSeasonColumns } from './BattingTable.tsx';
import type { BattingLine } from './BattingTable.tsx';
import { BoxScore, dateText, RESULT_TEXT } from './BoxScore.tsx';
import { ClutchTable } from './ClutchTable.tsx';
import { Dialog } from './Dialog.tsx';
import { DEFAULT_CLUTCH_SORT, DEFAULT_CLUTCH_THRESHOLDS } from '../domain/clutch.ts';
import type { ClutchSort, ClutchThresholds } from '../domain/clutch.ts';
import type { GameDiscard } from '../sync/permissions.ts';
import { seasonGameIds, statsChoices } from '../sync/teamSeason.ts';
import type { DateOf, StatsChoice } from '../sync/teamSeason.ts';
import type { GameIndex } from '../sync/gameIndex.ts';

type StatsTab = 'season' | 'games';
/** D-87 (WP-4): where season statistics come from. Only a cloud team's season, by team ID, has them; signed out there are none. */
export interface StatsSeasons {
  signedIn: boolean;
  index?: GameIndex | null;
  cloudTeams: readonly { teamId: string; name: string }[];
  /** The cloud team a game on this device belongs to (its team binding or the index), or null. */
  cloudTeamOf: (gameId: string) => string | null;
  /** The date of a game that is not on this device (its cloud row). */
  dateOf: DateOf;
  timeOf: TimeOf;
  /** #122: while offline, when this device last read the team's record; null online. */
  asOf: (teamId: string) => string | null;
  /** D-105: the team's accepted copies of Final games this device does not keep as they are (`engine.seasonStates`). */
  copies?: ReadonlyMap<string, GameState>;
}
const NO_COPIES: ReadonlyMap<string, GameState> = new Map();
const SIGNED_OUT: StatsSeasons = { signedIn: false, cloudTeams: [], cloudTeamOf: () => null, dateOf: () => null, timeOf: () => undefined, asOf: () => null };
/** D-87 (2), #121: why season statistics are not offered, signed out and for a team saved on this device only. */
export const NO_SEASON_SENTENCE = 'Season statistics are for cloud teams. Sign in and add this team to the cloud to see them.';
export const DEVICE_TEAM_SENTENCE = 'Season statistics are for cloud teams. This team is saved on this device only.';
export const noSeasonSentence = (signedIn: boolean): string => signedIn ? DEVICE_TEAM_SENTENCE : NO_SEASON_SENTENCE;
/** "As of 4:12 PM, last sync" (#122); an earlier day adds its date. */
export function asOfText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `As of ${at.toDateString() === now.toDateString() ? time : `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`}, last sync`;
}
/** The picker counts the games of the team and year on this device (Games lists them); the Season view counts its Final games. */
const choiceLabel = (c: StatsChoice, signedIn: boolean): string => {
  const n = c.gameIds.length;
  return `${c.teamName} · ${c.year} (${n} game${n === 1 ? '' : 's'})${c.kind === 'device' && signedIn ? ' · On this device only' : ''}`;
};
interface Props {
  initialTab?: StatsTab;
  seasons?: StatsSeasons;
  teams: readonly Team[]; gameTeamIds: ReadonlyMap<string, string>;
  game: GameState | null; records: LibraryRecord[] | null; busy: boolean;
  /** v0.8.1: Discard (asks first): deletes the game from this device, whichever game it is. */
  onRemove: (gameId: string, label: string) => Promise<boolean>; onDownload: (state: GameState) => void;
  /** #84 (WP-3b): what Discard offers for a game, the same answer as the post-game box score and Game ⋯ (src/sync/permissions.ts). */
  discardFor: (gameId: string) => GameDiscard;
  /** v0.8.1: one backup file for every saved game, and importing one. */
  onExportAll?: () => void; onImportAll?: (file: File | undefined) => void;
  /** D-94 (5): signed in, "Open a game file" restores one game file here, as Restore does (it moved from signed-in TEAMS). */
  onOpenFile?: (file: File | undefined) => void;
  /** v0.8.1: downloads a CSV the Stats views built (the season stats). */
  onDownloadCsv?: (name: string, csv: string) => void;
  /** v0.9.2: the storage sentence for the games list, worked out from the real sync state (never "this browser only" for a cloud game). */
  libraryNote?: string;
  /** D-91: Stats → Games opens the read-only Game page instead of its inline box score. */
  onOpenGame?: (gameId: string) => void;
  /** The app stores the Season/Games choice in history state so Back returns to it. */
  onTabChange?: (tab: StatsTab) => void;
}
const RESULT_MARK = { W: 'W', L: 'L', T: 'T', live: '•' } as const;
function ResultMark({ result }: { result: LibraryGame['summary']['result'] }) {
  return <span className={`result-mark result-${result}`} aria-hidden="true">{RESULT_MARK[result]}</span>;
}
/** One game in a list: a single button (opens the game), its result written out for screen readers. D-100: a device-only game with a
 *  cloud team's name reads "On this device only". */
function GameRow({ g, deviceOnly, onOpen }: { g: LibraryGame; deviceOnly: boolean; onOpen: () => void }) {
  const s = g.summary;
  return <li><button className="game-row" onClick={onOpen} aria-description="View Box Score" aria-label={`${matchup(s)}, ${dateText(s.date)}, ${RESULT_TEXT[s.result]} ${s.us}–${s.them}${g.current ? ', current game' : ''}${deviceOnly ? ', on this device only' : ''}`}>
    <ResultMark result={s.result} />
    <span className="game-row-text"><strong>{matchup(s)}</strong><span className="muted">{dateText(s.date)} · {s.detail}{g.current ? ' · current game' : ''}{deviceOnly ? ' · On this device only' : ''}</span></span>
    <span className="game-row-score">{s.us}–{s.them}</span></button></li>;
}

/** #84 (WP-3b): the one Discard control of a game's box score (Stats → Games and the box score after the game ends). Disabled only
 *  when neither discard is possible, and then it says why. */
export function DiscardGame({ offer, busy, onDiscard, children }: { offer: GameDiscard; busy: boolean; onDiscard: () => void; children?: ReactNode }) {
  const reasonId = useId(), reason = !offer.team && !offer.device ? offer.reason : null;
  return <>
    <div className="button-row">
      {children}
      <button className="danger" disabled={busy || !!reason} aria-describedby={reason ? reasonId : undefined} onClick={onDiscard}>Discard game</button>
    </div>
    {reason && <p id={reasonId} className="muted">{reason}</p>}
  </>;
}

export function StatsScreen({ initialTab, seasons: source = SIGNED_OUT, game, records, teams, gameTeamIds, busy, onRemove, onDownload, discardFor, onExportAll, onImportAll, onOpenFile, onDownloadCsv, libraryNote, onOpenGame, onTabChange }: Props) {
  const [tab, setTab] = useState<StatsTab | null>(initialTab ?? null);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Replay each saved game once. The game in the active slot always comes from memory, so it is never behind the screen. */
  const local = useMemo(() => libraryGames(records, game, importBackup, { teams, gameTeamIds }), [records, game, teams, gameTeamIds]);
  const teamOf = useRef(source.cloudTeamOf); teamOf.current = source.cloudTeamOf;
  // D-105: the team record's games, as accepted, on every device (also those removed from this one).
  const games = useMemo(() => withAcceptedCopies(local.games, source.copies ?? NO_COPIES, { teams, teamOf: id => teamOf.current(id) }), [local, source.copies, teams]);
  const unreadable = local.unreadable;
  // D-87: cloud teams' seasons by team ID, then this device's other games by name and year (no season statistics for those).
  const list = useMemo(() => {
    const dates = new Map(games.map(g => [g.summary.gameId, g.summary.date]));
    return statsChoices({ games: games.map(g => ({ gameId: g.summary.gameId, teamName: g.summary.teamName, date: g.summary.date })),
      index: source.index, cloudTeams: source.cloudTeams, cloudTeamOf: source.cloudTeamOf, dateOf: id => dates.get(id) ?? source.dateOf(id) });
  }, [games, source]);
  const [picked, setPicked] = useState<string | null>(null);
  // In-game Stats starts with the open game's team and year, including its latest saved play.
  const choice = list.find(c => c.key === picked) ?? (game ? list.find(c => c.gameIds.includes(game.config.id)) : undefined) ?? list[0] ?? null;
  // D-87: Season opens for a cloud team's season (and for a signed-in account with no game yet); otherwise Games, with the sentence.
  const shownTab: StatsTab = tab ?? ((choice ? choice.kind === 'cloud' : source.signedIn) ? 'season' : 'games');
  // D-100: signed in, a game that belongs to no cloud team reads "On this device only" (a teammate's downloaded game never does).
  const deviceOnly = useMemo(() => new Set(source.signedIn ? list.flatMap(c => c.kind === 'device' ? c.gameIds : []) : []), [list, source.signedIn]);
  const opened = openId ? games.find(g => g.summary.gameId === openId) ?? null : null;
  const views: [StatsTab, string][] = [['season', 'Season'], ['games', 'Games']];
  const changeTab = (key: StatsTab) => { setTab(key); setOpenId(null); onTabChange?.(key); };
  // Resolve by id on every render. Losing access immediately removes the saved game from view.
  if (opened) return <>
    <BoxScore key={opened.summary.gameId} state={opened.state} onBack={() => setOpenId(null)} />
    <DiscardGame offer={discardFor(opened.summary.gameId)} busy={busy} onDiscard={async () => {
      const s = opened.summary;
      if (await onRemove(s.gameId, `${matchup(s)} (${dateText(s.date)})`)) setOpenId(null);
    }}><button className="secondary" onClick={() => onDownload(opened.state)}>Download JSON backup</button></DiscardGame>
  </>;
  const scope: SeasonScope | null = choice?.kind === 'cloud'
    ? { teamId: choice.teamId, teamName: choice.teamName, year: choice.year, gameIds: seasonGameIds(choice.season, source.copies ?? NO_COPIES), timeOf: source.timeOf } : null;
  const asOf = choice?.kind === 'cloud' ? source.asOf(choice.teamId) : null;
  return <div className="stats-screen">
    {game ? <div className="section-heading"><h2>Stats</h2></div> : <h2 className="sr-only">Season stats and past games</h2>}
    {records !== null && list.length === 1 && choice && <p className="season-name">{choice.teamName} · {choice.year}{choice.kind === 'device' && source.signedIn ? ' · On this device only' : ''}</p>}
    {records !== null && list.length > 1 && choice && <label className="season-pick"><span className="sr-only">Team and season</span><select value={choice.key} onChange={e => { setPicked(e.target.value); setOpenId(null); }}>{list.map(x => <option key={x.key} value={x.key}>{choiceLabel(x, source.signedIn)}</option>)}</select></label>}
    <div className="seg side-pill stats-tabs" role="group" aria-label="Stats views">{views.map(([key, label]) => <button key={key} aria-pressed={shownTab === key} onClick={() => changeTab(key)}>{label}</button>)}</div>
    {records === null && <section className="panel"><p className="muted">Opening your game library…</p></section>}
    {unreadable > 0 && <p className="notice">{unreadable} saved game{unreadable === 1 ? '' : 's'} could not be read and {unreadable === 1 ? 'is' : 'are'} left out. Nothing was changed.</p>}
    {shownTab === 'season' && records !== null && (scope && choice?.kind === 'cloud'
      ? <Season games={games} scope={scope} asOf={asOf ? asOfText(asOf) : null} onDownloadCsv={onDownloadCsv} />
      : <section className="panel" aria-label="Season"><h2>Season</h2><p className="muted">{choice || !source.signedIn ? noSeasonSentence(source.signedIn) : 'No saved games yet. Every game you score is kept here.'}</p></section>)}
    {shownTab === 'games' && records !== null && <>
      {choice && choice.kind !== 'cloud' && <p className="muted">{noSeasonSentence(source.signedIn)}</p>}
      <Games games={games.filter(g => list.length < 2 || !!choice?.gameIds.includes(g.summary.gameId))} deviceOnly={deviceOnly} timeOf={source.timeOf} busy={busy} onOpen={onOpenGame ?? setOpenId} onExportAll={onExportAll} onImportAll={onImportAll} onOpenFile={onOpenFile} libraryNote={libraryNote} />
    </>}
  </div>;
}

function battingLine(line: ReturnType<typeof seasonBatting>[number]): BattingLine {
  return {
    key: line.key, name: line.name, number: line.number, pending: line.pending,
    values: { ...line.stats, GP: line.games, SO: line.SO, HR: line.HR, 'HR(F)': line.stats.HR_F, 'HR(I)': line.stats.HR_I, CR: line.CR, OBP: line.OBP, OPS: line.OPS, SLG: line.SLG, AVG: line.AVG },
  };
}

function PlayerBatting({ player, view, onClose }: { player: BattingLine; view: SeasonView; onClose: () => void }) {
  const splits = opponentViews(view).flatMap(({ key, opponent, view: opponentView }) => {
    const line = seasonBatting(opponentView).find(line => line.key === player.key);
    return line ? [{ ...battingLine(line), key, name: opponent, number: '' }] : [];
  });
  const columns = ['OPS', ...fullSeasonColumns(view.hasCourtesy).filter(stat => stat !== 'OPS')];
  return <Dialog title={`${player.name}${player.number ? ` #${player.number}` : ''}`} onClose={onClose}>
    <h3>Batting splits by opponent</h3>
    <BattingGrid season rowLabel="Opponent" label="Batting splits by opponent" columns={columns}
      rows={[{ ...player, key: 'total', name: 'Total', number: '' }, ...splits.map(split => ({ ...split, key: `opponent:${split.key}` }))]} />
  </Dialog>;
}

function Season({ games, scope, asOf, onDownloadCsv }: { games: LibraryGame[]; scope: SeasonScope; asOf: string | null; onDownloadCsv?: (name: string, csv: string) => void }) {
  const [filter, setFilter] = useState<SeasonFilter>(NO_FILTER);
  const [metric, setMetric] = useState<LeaderMetric>('OBP');
  const [category, setCategory] = useState<'batting' | 'clutch'>('batting');
  const [playerKey, setPlayerKey] = useState<string | null>(null);
  // B-212: held here, not in ClutchTable, so switching category keeps the minimums and sort while the Season view is open (Requirement 11.8).
  const [clutchThresholds, setClutchThresholds] = useState<ClutchThresholds>(DEFAULT_CLUTCH_THRESHOLDS);
  const [clutchSort, setClutchSort] = useState<ClutchSort>(DEFAULT_CLUTCH_SORT);
  const view = useMemo(() => seasonView(games, scope, filter), [games, scope, filter]);
  const rows = useMemo(() => view ? seasonBatting(view).map(battingLine) : [], [view]);
  const notes = asOf && <p className="muted season-coverage" role="status">{asOf}</p>;
  if (!view) return <section className="panel" aria-label="Season"><h2>Season</h2>{notes}<p className="muted">No Final games of this team yet.</p></section>;
  const shownMetric = leaderMetrics(view).includes(metric) ? metric : 'OBP';
  const k = view.kpis, top = leaders(view.players, shownMetric);
  const max = Math.max(...top.map(t => t.value), 0);
  const chip = (label: string, pressed: boolean, change: Partial<SeasonFilter>) => <button className="chip" aria-pressed={pressed} onClick={() => setFilter(f => ({ ...f, ...change }))}>{label}</button>;
  const plain = !filter.minPA && !filter.women && filter.lastN === null && !filter.search && !filter.excludeCallUps;
  const player = rows.find(line => line.key === playerKey);
  return <>
    {notes}
    <section className="panel" aria-label="Season leaders">
      <div className="section-heading leaders-heading"><h2>Leaders</h2><div className="chip-row metric-chips" role="group" aria-label="Leader measure">{leaderMetrics(view).map(m => <button key={m} className="chip" aria-pressed={shownMetric === m} onClick={() => setMetric(m)}>{m}</button>)}</div></div>
      <label className="search-field">Search players<input type="search" value={filter.search} maxLength={60} placeholder="Name or number" onChange={e => setFilter(f => ({ ...f, search: e.target.value }))} /></label>
      <div className="chip-row" role="group" aria-label="Player filters">
        {chip('All players', plain, { ...NO_FILTER, excludeCallUps: false })}
        {chip('Min 10 PA', filter.minPA === 10, { minPA: filter.minPA === 10 ? 0 : 10 })}
        {chip('Exclude Call-ups', !!filter.excludeCallUps, { excludeCallUps: !filter.excludeCallUps })}
        {view.hasCoed && chip('Women (F)', filter.women, { women: !filter.women })}
        {chip('Last 5 games', filter.lastN === 5, { lastN: filter.lastN === 5 ? null : 5 })}
      </div>
      {top.length === 0 ? <p className="muted">No player matches these filters yet.</p>
        : <ol className="leader-list">{top.map(({ line, value }, i) => <li key={line.key}><button className="leader-row" type="button" onClick={() => setPlayerKey(line.key)}>
          <span className="leader-rank" aria-hidden="true">{i + 1}</span><span className="jersey-badge" aria-hidden="true">{line.number || '–'}</span><span className="leader-name">{line.name}{line.number && <span className="sr-only"> #{line.number}</span>}</span>
          <span className="leader-bar" aria-hidden="true"><span style={{ inlineSize: `${max ? Math.max(4, Math.round(value / max * 100)) : 0}%` }} /></span><strong className="leader-value">{formatLeader(value, shownMetric)}{line.pending ? '…' : ''}</strong>
        </button></li>)}</ol>}
    </section>
    {view.pendingGames > 0 && <p className="notice">{view.pendingGames} game{view.pendingGames === 1 ? ' has' : 's have'} pending credit: season figures include what is known, and players marked “…” are affected. Resolve it in that game’s Scorebook.</p>}
    <section className="season-players" aria-labelledby="season-players-heading">
      <h2 id="season-players-heading" className="sr-only">Season players</h2>
      <div className="seg side-pill stats-tabs" role="group" aria-label="Statistics category"><button type="button" aria-pressed={category === 'batting'} onClick={() => setCategory('batting')}>Batting</button><button type="button" aria-pressed={category === 'clutch'} onClick={() => setCategory('clutch')}>Clutch</button></div>
      {category === 'clutch' ? <><h2>Clutch hitting</h2><ClutchTable view={view} thresholds={clutchThresholds} setThresholds={setClutchThresholds} sort={clutchSort} setSort={setClutchSort} /></> : <>
      <h2>Season batting</h2>
      {rows.length === 0 && <p className="muted">0 of {view.allPlayers} player{view.allPlayers === 1 ? '' : 's'}</p>}
      {rows.length > 0 && <BattingTable season summary={<span className="muted">{rows.length} of {view.allPlayers} player{view.allPlayers === 1 ? '' : 's'}</span>} hasCourtesy={view.hasCourtesy} rows={rows} onPlayer={setPlayerKey} />}
      </>}
      {onDownloadCsv && <div className="button-row"><button className="secondary" onClick={() => onDownloadCsv(`season-stats-${view.season.teamName.replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'team'}-${view.season.year}.csv`, seasonCsv(seasonView(games, scope, { ...NO_FILTER, lastN: filter.lastN })!))}>Season stats CSV</button></div>}
    </section>
    <section className="season-card" aria-label="Season summary">
      <div className="season-card-head"><span>{view.season.teamName} · {view.season.year} season{filter.lastN !== null ? ` · last ${view.games.length}` : ''}</span><span>{seasonStatsLabel(view.label)} stats</span></div>
      <dl className="season-kpis">
        <div><dt>Games</dt><dd>{k.games}</dd></div>
        <div><dt>Record</dt><dd>{k.wins}–{k.losses}{k.ties ? `–${k.ties}` : ''}</dd></div>
        <div><dt>Runs / G</dt><dd>{k.runsPerGame === null ? '–' : k.runsPerGame.toFixed(1)}</dd></div>
        <div><dt>Team OBP</dt><dd>{formatRate(k.teamOBP)}</dd></div>
        <div><dt>Team OPS</dt><dd>{formatRate(k.teamOPS)}</dd></div>
      </dl>
      <p className="season-card-foot">{k.finished ? `${k.runsFor} runs scored · ${k.runsAgainst} allowed in ${k.finished} finished game${k.finished === 1 ? '' : 's'}` : 'No finished game yet'}{k.live ? ` · ${k.live} in progress (not in the record or runs)` : ''}</p>
    </section>
    {player && <PlayerBatting player={player} view={view} onClose={() => setPlayerKey(null)} />}
  </>;
}

function Games({ games, deviceOnly, timeOf, busy, onOpen, onExportAll, onImportAll, onOpenFile, libraryNote }: { games: LibraryGame[]; deviceOnly: ReadonlySet<string>; timeOf: TimeOf; busy: boolean; onOpen: (id: string) => void; onExportAll?: () => void; onImportAll?: (file: File | undefined) => void; onOpenFile?: (file: File | undefined) => void; libraryNote?: string }) {
  const [search, setSearch] = useState(''), [filter, setFilter] = useState<GamesFilter>('all');
  const [opponent, setOpponent] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const opponents = useMemo(() => opponentsOf(games), [games]);
  const shown = filterGames(games, search, filter, { opponent, from, to }, timeOf);
  const narrowed = !!(search || opponent || from || to || filter !== 'all');
  const counts = { all: games.length, W: games.filter(g => g.summary.result === 'W').length, L: games.filter(g => g.summary.result === 'L').length, live: games.filter(g => g.summary.result === 'live').length };
  const chips: [GamesFilter, string][] = [['all', 'All'], ['W', 'Wins'], ['L', 'Losses'], ['live', 'In progress']];
  return <section className="games-view" aria-labelledby="games-heading"><div className="section-heading"><h2 id="games-heading">Games</h2><span className="badge">{games.length} saved</span></div>
    <label className="search-field">Search games<input type="search" value={search} maxLength={60} placeholder="Opponent, team or date" onChange={e => setSearch(e.target.value)} /></label>
    <div className="filter-row">
      <label>Opponent<select value={opponent} onChange={e => setOpponent(e.target.value)}><option value="">All opponents</option>{opponents.map(o => <option key={o} value={o}>{o}</option>)}</select></label>
      <label>From date<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
      <label>To date<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label></div>
    <div className="chip-row" role="group" aria-label="Game filters">{chips.map(([key, label]) => <button key={key} className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {counts[key]}</button>)}</div>
    {narrowed && <p className="muted" role="status">Showing {shown.length} of {games.length} games. <button type="button" className="quiet small" onClick={() => { setSearch(''); setFilter('all'); setOpponent(''); setFrom(''); setTo(''); }}>Clear filters</button></p>}
    {shown.length ? <ul className="game-list">{shown.map(g => <GameRow key={g.summary.gameId} g={g} deviceOnly={deviceOnly.has(g.summary.gameId)} onOpen={() => onOpen(g.summary.gameId)} />)}</ul> : <p className="muted">No game matches.</p>}
    {(onExportAll || onImportAll) && <div className="library-file"><h3>All games</h3><p className="muted">{libraryNote ?? 'Games are saved on this device only. Back them up to one file now and then, and keep it somewhere safe.'}</p>
      <div className="button-row">{onExportAll && <button className="secondary" disabled={busy || games.length === 0} onClick={onExportAll}>Back up all games</button>}
        {onImportAll && <label className="secondary file-picker">Import games (JSON)<input type="file" accept="application/json,.json" disabled={busy} onChange={e => { onImportAll(e.target.files?.[0]); e.target.value = ''; }} /></label>}
        {onOpenFile && <label className="secondary file-picker">Open a game file<input type="file" accept="application/json,.json" disabled={busy} onChange={e => { onOpenFile(e.target.files?.[0]); e.target.value = ''; }} /></label>}</div>
      {onOpenFile && <p className="muted">Open a game file opens one game saved from this app. Files from versions before v0.5 open read-only.</p>}</div>}
  </section>;
}
