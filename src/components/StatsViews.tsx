import { useMemo, useState } from 'react';
import { importBackup } from '../domain/export.ts';
import { filterGames, opponentsOf, formatLeader, formatRate, leaderMetrics, leaders, libraryGames, matchup, seasonCsv, seasonKey, seasons, seasonView } from '../domain/library.ts';
import { seasonStatsLabel } from '../domain/statLabels.ts';
import type { GamesFilter, LeaderMetric, LibraryGame, LibraryRecord, SeasonFilter } from '../domain/library.ts';
import type { GameState } from '../domain/types.ts';
import { seasonBatting } from '../domain/boxScore.ts';
import { BattingTable } from './BattingTable.tsx';
import { StatsView } from './Panels.tsx';
import { ClutchTable } from './ClutchTable.tsx';
import { DEFAULT_CLUTCH_SORT, DEFAULT_CLUTCH_THRESHOLDS } from '../domain/clutch.ts';
import type { ClutchSort, ClutchThresholds } from '../domain/clutch.ts';

/** v0.8.0 Stats: This game (the box score, unchanged), Season (team summary, leaders, season batting) and Games (the game library). */
export type StatsTab = 'game' | 'season' | 'games';
interface Props {
  game: GameState | null; records: LibraryRecord[] | null; busy: boolean;
  /** Without a game in progress: the game still in the active slot (it cannot be removed until another game replaces it). */
  slotId?: string | null;
  /** v0.8.1: Discard (asks first): deletes the game from this device, whichever game it is. */
  onRemove: (gameId: string, label: string) => Promise<boolean>; onDownload: (state: GameState) => void; onBack?: () => void;
  /** v0.8.1: one backup file for every saved game, and importing one. */
  onExportAll?: () => void; onImportAll?: (file: File | undefined) => void;
  /** v0.8.1: downloads a CSV the Stats views built (the season stats). */
  onDownloadCsv?: (name: string, csv: string) => void;
  /** v0.9.2: the storage sentence for the games list, worked out from the real sync state (never "this browser only" for a cloud game). */
  libraryNote?: string;
}
const RESULT_TEXT = { W: 'Win', L: 'Loss', T: 'Tie', live: 'In progress' } as const;
const RESULT_MARK = { W: 'W', L: 'L', T: 'T', live: '•' } as const;
const dateText = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };
function ResultMark({ result }: { result: LibraryGame['summary']['result'] }) {
  return <span className={`result-mark result-${result}`} aria-hidden="true">{RESULT_MARK[result]}</span>;
}
/** One game in a list: a single button (opens the game), its result written out for screen readers. */
function GameRow({ g, onOpen }: { g: LibraryGame; onOpen: () => void }) {
  const s = g.summary;
  return <li><button className="game-row" onClick={onOpen} aria-label={`${matchup(s)}, ${dateText(s.date)}, ${RESULT_TEXT[s.result]} ${s.us}–${s.them}${g.current ? ', current game' : ''}`}>
    <ResultMark result={s.result} />
    <span className="game-row-text"><strong>{matchup(s)}</strong><span className="muted">{dateText(s.date)} · {s.detail}{g.current ? ' · current game' : ''}</span></span>
    <span className="game-row-score">{s.us}–{s.them}</span></button></li>;
}

export function StatsScreen({ game, slotId = null, records, busy, onRemove, onDownload, onBack, onExportAll, onImportAll, onDownloadCsv, libraryNote }: Props) {
  const [tab, setTab] = useState<StatsTab>(game ? 'game' : 'season');
  const [openId, setOpenId] = useState<string | null>(null);
  /** Replay each saved game once. The game in the active slot always comes from memory, so it is never behind the screen. */
  const { games, unreadable } = useMemo(() => libraryGames(records, game, importBackup), [records, game]);
  // v0.8.1: one Team and season picker for all three views. It opens on the current game's team and year (even mid-game).
  const list = useMemo(() => seasons(games), [games]);
  const [picked, setPicked] = useState<string | null>(null);
  const fallback = game ? seasonKey(game.config.teamName, game.config.date) : list[0]?.key ?? '';
  const season = picked && list.some(x => x.key === picked) ? picked : fallback;
  const opened = openId ? games.find(g => g.summary.gameId === openId) ?? null : null;
  const views: [StatsTab, string][] = game ? [['game', 'This game'], ['season', 'Season'], ['games', 'Games']] : [['season', 'Season'], ['games', 'Games']];
  const controls = <>
    {records !== null && list.length === 1 && <p className="season-name">{list[0].teamName} · {list[0].year}</p>}
    {records !== null && list.length > 1 && <label className="season-pick"><span className="sr-only">Team and season</span><select value={tab === 'game' ? fallback : season} onChange={e => { setPicked(e.target.value); setOpenId(null); if (tab === 'game') setTab('season'); }}>{list.map(x => <option key={x.key} value={x.key}>{x.teamName} · {x.year} ({x.games} game{x.games === 1 ? '' : 's'})</option>)}</select></label>}
    <div className="seg side-pill stats-tabs" role="group" aria-label="Stats views">{views.map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => { setTab(key); setOpenId(null); }}>{label}</button>)}</div>
  </>;
  return <div className="stats-screen">
    {onBack && <div className="section-heading"><h2>Season stats and past games</h2><button className="secondary small" onClick={onBack}>← Back to setup</button></div>}
    <StatsView state={tab === 'game' ? game : null} controls={controls} />
    {records === null && tab !== 'game' && <section className="panel"><p className="muted">Opening your game library…</p></section>}
    {unreadable > 0 && tab !== 'game' && <p className="notice">{unreadable} saved game{unreadable === 1 ? '' : 's'} could not be read and {unreadable === 1 ? 'is' : 'are'} left out. Nothing was changed.</p>}
    {tab === 'season' && records !== null && <Season games={games} seasonKey={season} onDownloadCsv={onDownloadCsv} onOpen={id => { setTab('games'); setOpenId(id); }} onAll={() => { setTab('games'); setOpenId(null); }} />}
    {tab === 'games' && records !== null && (opened ? <GameDetail g={opened} inSlot={!opened.current && opened.summary.gameId === slotId} busy={busy} onBack={() => setOpenId(null)} onThisGame={() => { setOpenId(null); setTab('game'); }} onDownload={() => onDownload(opened.state)} onRemove={async () => { if (await onRemove(opened.summary.gameId, `${matchup(opened.summary)} (${dateText(opened.summary.date)})`)) setOpenId(null); }} />
      : <Games games={games.filter(g => seasonKey(g.summary.teamName, g.summary.date) === season || list.length < 2)} busy={busy} onOpen={setOpenId} onExportAll={onExportAll} onImportAll={onImportAll} libraryNote={libraryNote} />)}
  </div>;
}

function Season({ games, seasonKey: key, onOpen, onAll, onDownloadCsv }: { games: LibraryGame[]; seasonKey: string; onOpen: (id: string) => void; onAll: () => void; onDownloadCsv?: (name: string, csv: string) => void }) {
  const [filter, setFilter] = useState<SeasonFilter>({ search: '', minPA: 0, women: false, lastN: null });
  const [metric, setMetric] = useState<LeaderMetric>('OBP');
  const [category, setCategory] = useState<'batting' | 'clutch'>('batting');
  // B-212: held here, not in ClutchTable, so switching category keeps the minimums and sort while the Season view is open (Requirement 11.8).
  const [clutchThresholds, setClutchThresholds] = useState<ClutchThresholds>(DEFAULT_CLUTCH_THRESHOLDS);
  const [clutchSort, setClutchSort] = useState<ClutchSort>(DEFAULT_CLUTCH_SORT);
  const view = useMemo(() => seasonView(games, key, filter), [games, key, filter]);
  if (!view) return <section className="panel"><h2>Season</h2><p className="muted">No saved games yet. Every game you score is kept here.</p></section>;
  const shownMetric = leaderMetrics(view).includes(metric) ? metric : 'OBP';
  const k = view.kpis, top = leaders(view.players, shownMetric);
  const max = Math.max(...top.map(t => t.value), 0);
  const chip = (label: string, pressed: boolean, change: Partial<SeasonFilter>) => <button className="chip" aria-pressed={pressed} onClick={() => setFilter(f => ({ ...f, ...change }))}>{label}</button>;
  const plain = !filter.minPA && !filter.women && filter.lastN === null && !filter.search;
  return <>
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
    {view.pendingGames > 0 && <p className="notice">{view.pendingGames} game{view.pendingGames === 1 ? ' has' : 's have'} pending credit: season figures include what is known, and players marked “…” are affected. Resolve it in that game’s Scorebook.</p>}
    <section className="season-players" aria-labelledby="season-players-heading">
      <h2 id="season-players-heading" className="sr-only">Season players</h2>
      <label className="search-field">Search players<input type="search" value={filter.search} maxLength={60} placeholder="Name or number" onChange={e => setFilter(f => ({ ...f, search: e.target.value }))} /></label>
      <div className="chip-row" role="group" aria-label="Player filters">
        {chip('All players', plain, { search: '', minPA: 0, women: false, lastN: null })}
        {chip('Min 10 PA', filter.minPA === 10, { minPA: filter.minPA === 10 ? 0 : 10 })}
        {view.hasCoed && chip('Women (F)', filter.women, { women: !filter.women })}
        {chip('Last 5 games', filter.lastN === 5, { lastN: filter.lastN === 5 ? null : 5 })}
      </div>
      <div className="seg side-pill stats-tabs" role="group" aria-label="Statistics category"><button type="button" aria-pressed={category === 'batting'} onClick={() => setCategory('batting')}>Batting</button><button type="button" aria-pressed={category === 'clutch'} onClick={() => setCategory('clutch')}>Clutch</button></div>
      {category === 'clutch' ? <><h2>Clutch hitting</h2><ClutchTable view={view} thresholds={clutchThresholds} setThresholds={setClutchThresholds} sort={clutchSort} setSort={setClutchSort} /></> : <>
      <h2>Season batting</h2>
      {view.players.length === 0 && <p className="muted">0 of {view.allPlayers} player{view.allPlayers === 1 ? '' : 's'}</p>}
      {view.players.length > 0 && <BattingTable season summary={<span className="muted">{view.players.length} of {view.allPlayers} player{view.allPlayers === 1 ? '' : 's'}</span>} hasCourtesy={view.hasCourtesy}
        rows={seasonBatting(view).map(l => ({
          key: l.key, name: l.name, number: l.number, pending: l.pending,
          values: { ...l.stats, GP: l.games, SO: l.SO, HR: l.HR, 'HR(F)': l.stats.HR_F, 'HR(I)': l.stats.HR_I, CR: l.CR, OBP: formatRate(l.OBP), OPS: formatRate(l.OPS), SLG: formatRate(l.SLG), AVG: formatRate(l.AVG) },
        }))} />}
      </>}
      {onDownloadCsv && <div className="button-row"><button className="secondary" onClick={() => onDownloadCsv(`season-stats-${view.season.teamName.replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'team'}-${view.season.year}.csv`, seasonCsv(seasonView(games, key)!))}>Season stats CSV</button></div>}
    </section>
    <section className="panel" aria-label="Season leaders">
      <div className="section-heading leaders-heading"><h2>Leaders</h2><div className="chip-row metric-chips" role="group" aria-label="Leader measure">{leaderMetrics(view).map(m => <button key={m} className="chip" aria-pressed={shownMetric === m} onClick={() => setMetric(m)}>{m}</button>)}</div></div>
      {top.length === 0 ? <p className="muted">No player matches these filters yet.</p>
        : <ol className="leader-list">{top.map(({ line, value }, i) => <li key={line.key}><span className="leader-rank">{i + 1}</span><span className="jersey-badge" aria-hidden="true">{line.number || '–'}</span><span className="leader-name">{line.name}{line.number && <span className="sr-only"> #{line.number}</span>}</span>
          <span className="leader-bar" aria-hidden="true"><span style={{ inlineSize: `${max ? Math.max(4, Math.round(value / max * 100)) : 0}%` }} /></span><strong className="leader-value">{formatLeader(value, shownMetric)}{line.pending ? '…' : ''}</strong></li>)}</ol>}
    </section>
    <section className="panel" aria-labelledby="recent-games-heading"><div className="section-heading"><h2 id="recent-games-heading">Recent games</h2><button className="quiet small" onClick={onAll}>All games →</button></div>
      <ul className="game-list">{view.games.slice(0, 3).map(g => <GameRow key={g.summary.gameId} g={g} onOpen={() => onOpen(g.summary.gameId)} />)}</ul></section>
  </>;
}

function Games({ games, busy, onOpen, onExportAll, onImportAll, libraryNote }: { games: LibraryGame[]; busy: boolean; onOpen: (id: string) => void; onExportAll?: () => void; onImportAll?: (file: File | undefined) => void; libraryNote?: string }) {
  const [search, setSearch] = useState(''), [filter, setFilter] = useState<GamesFilter>('all');
  const [opponent, setOpponent] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const opponents = useMemo(() => opponentsOf(games), [games]);
  const shown = filterGames(games, search, filter, { opponent, from, to });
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
    {shown.length ? <ul className="game-list">{shown.map(g => <GameRow key={g.summary.gameId} g={g} onOpen={() => onOpen(g.summary.gameId)} />)}</ul> : <p className="muted">No game matches.</p>}
    {(onExportAll || onImportAll) && <div className="library-file"><h3>All games</h3><p className="muted">{libraryNote ?? 'Games are saved on this device only. Back them up to one file now and then, and keep it somewhere safe.'}</p>
      <div className="button-row">{onExportAll && <button className="secondary" disabled={busy || games.length === 0} onClick={onExportAll}>Back up all games</button>}
        {onImportAll && <label className="secondary file-picker">Import games (JSON)<input type="file" accept="application/json,.json" disabled={busy} onChange={e => { onImportAll(e.target.files?.[0]); e.target.value = ''; }} /></label>}</div></div>}
  </section>;
}

function GameDetail({ g, busy, onBack, onThisGame, onDownload, onRemove }: { g: LibraryGame; inSlot: boolean; busy: boolean; onBack: () => void; onThisGame: () => void; onDownload: () => void; onRemove: () => void }) {
  const s = g.summary, st = g.state, innings = st.view.innings;
  return <>
    <section className="panel" aria-labelledby="game-detail-heading"><div className="section-heading"><h2 id="game-detail-heading">{matchup(s)}</h2><button className="secondary small" onClick={onBack}>← All games</button></div>
      <p className="game-detail-line"><ResultMark result={s.result} /><strong>{RESULT_TEXT[s.result]} {s.us}–{s.them}</strong><span className="muted">{dateText(s.date)} · {s.teamName} · {s.detail}</span></p>
      <div className="table-scroll"><table className="line-score"><thead><tr><th>Team</th>{innings.map((_, i) => <th key={i}>{i + 1}</th>)}<th>R</th></tr></thead>
        <tbody><tr><th>{s.side === 'away' ? s.teamName : s.opponent}</th>{innings.map((r, i) => <td key={i}>{(s.side === 'away' ? r.us : r.opponent) ?? ''}</td>)}<td><strong>{s.side === 'away' ? s.us : s.them}</strong></td></tr>
          <tr><th>{s.side === 'away' ? s.opponent : s.teamName}</th>{innings.map((r, i) => <td key={i}>{(s.side === 'away' ? r.opponent : r.us) ?? ''}</td>)}<td><strong>{s.side === 'away' ? s.them : s.us}</strong></td></tr></tbody></table></div>
      <div className="button-row">{g.current ? <button className="primary" onClick={onThisGame}>Open in This game</button> : null}<button className="secondary" onClick={onDownload}>Download JSON backup</button>
        <button className="danger" disabled={busy} onClick={onRemove}>Discard game</button></div>
    </section>
    {!g.current && <StatsView state={st} />}
  </>;
}
