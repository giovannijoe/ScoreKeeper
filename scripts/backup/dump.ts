// v0.9.0 Milestone 5: reading, filtering and checking a data-only PostgreSQL dump in COPY format (`supabase db dump --data-only
// --use-copy`), with no database and no extra dependency. Used by scripts/backup/cli.ts in the backup workflow, in CI's backup
// round trip and in the recovery drill. The checks replay every game with the app's own engine.
import { chainHashes, configHash, payloadHash } from '../../src/sync/canonical.ts';
import { replay } from '../../src/domain/engine.ts';
import type { GameConfig, GameEvent } from '../../src/domain/types.ts';
import { createHash } from 'node:crypto';

/** Restored, in this order (every foreign key points to a table earlier in the list). Anything else in public or private stops the
 *  backup: a table added by a later migration must be added here on purpose. */
export const RESTORE_ORDER = [
  'auth.users', 'auth.identities',
  'private.signup_allowlist', 'public.captain_account_requests', 'public.league_admins',
  'public.rule_templates', 'public.rule_template_publishers',
  'public.teams', 'public.team_members', 'public.team_invitations', 'public.team_players', 'public.lineup_presets', 'public.league_profiles',
  'public.games', 'public.scheduled_games', 'public.game_events', 'public.game_event_ids', 'public.client_mutations', 'public.audit_log', 'public.client_error_reports',
] as const;
/** In public or private but deliberately not restored: short-lived rate-limit counters. */
export const NOT_RESTORED = ['private.rate_events'] as const;

export interface CopyTable { name: string; columns: string[]; header: string; lines: string[] }
export interface Dump { tables: Map<string, CopyTable>; setvals: string[] }

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"');
const HEADER = /^COPY\s+((?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*))\.((?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*))\s*\((.*)\)\s+FROM\s+stdin;\s*$/;

/** Parses every COPY block and every sequence setval of a plain-text dump. */
export function parseDump(text: string): Dump {
  const tables = new Map<string, CopyTable>(); const setvals: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = HEADER.exec(line);
    if (m) {
      const name = `${unquote(m[1])}.${unquote(m[2])}`;
      const columns = m[3].split(',').map(unquote);
      const rows: string[] = [];
      for (i++; i < lines.length && lines[i] !== '\\.'; i++) rows.push(lines[i]);
      if (i >= lines.length) throw new Error(`The dump ends inside the data of ${name}: the file is incomplete.`);
      if (tables.has(name)) tables.get(name)!.lines.push(...rows); else tables.set(name, { name, columns, header: line, lines: rows });
      continue;
    }
    if (/^SELECT pg_catalog\.setval\(/.test(line)) setvals.push(line);
  }
  return { tables, setvals };
}

/** One COPY text field: null, or the text with its backslash escapes decoded. */
export function decodeField(f: string): string | null {
  if (f === '\\N') return null;
  return f.replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (_, e: string) => {
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return ({ b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' } as Record<string, string>)[e] ?? e;
  });
}
export const rowsOf = (t: CopyTable): Record<string, string | null>[] =>
  t.lines.map(l => { const f = l.split('\t').map(decodeField); return Object.fromEntries(t.columns.map((c, i) => [c, f[i] ?? null])); });

const schemaOf = (name: string) => name.split('.')[0];
const seqSchema = (line: string) => unquote((/setval\('([^']+)'/.exec(line)?.[1] ?? '').split('.')[0] ?? '');

/** The restore file: only the tables in RESTORE_ORDER, in that order, plus their schemas' sequence positions. Throws if the dump
 *  holds an app table that is not covered, or misses one of the app's tables entirely. */
export function filterDump(d: Dump): string {
  const unknown = [...d.tables.keys()].filter(n => ['public', 'private'].includes(schemaOf(n)) && !(RESTORE_ORDER as readonly string[]).includes(n) && !(NOT_RESTORED as readonly string[]).includes(n));
  if (unknown.length) throw new Error(`The dump has app tables the backup does not restore yet: ${unknown.join(', ')}. Add them to RESTORE_ORDER in scripts/backup/dump.ts.`);
  const migrations = d.tables.get('supabase_migrations.schema_migrations');
  const catalogTables = ['public.rule_templates', 'public.rule_template_publishers'];
  const appliedVersions = migrations ? rowsOf(migrations).map(row => row.version) : [];
  const beforeCatalog = appliedVersions.length > 0
    && appliedVersions.every(version => version && /^\d{14}$/.test(version) && version < '20261219000100')
    && catalogTables.every(name => !d.tables.has(name));
  const missing = RESTORE_ORDER.filter(n => !d.tables.has(n) && !(beforeCatalog && catalogTables.includes(n)));
  if (missing.length) throw new Error(`The dump has no data section for: ${missing.join(', ')}. Was it made with --data-only --use-copy of the whole database?`);
  const out = ['-- ScoreKeeper restore file (scripts/backup/dump.ts). Load into a database that has the migrations applied and no data:', '--   psql "$TARGET" -v ON_ERROR_STOP=1 --single-transaction -f restore.sql', 'SET client_encoding = \'UTF8\';', 'SET standard_conforming_strings = on;', ''];
  for (const n of RESTORE_ORDER) { const t = d.tables.get(n); if (t) out.push(t.header, ...t.lines, '\\.', ''); }
  out.push(...d.setvals.filter(l => ['public', 'private'].includes(seqSchema(l))), '');
  return out.join('\n');
}

export interface TableFingerprint { rows: number; sha256: string }
/** Per table: row count and a hash of the rows (order-independent), using only `columns` (default: the table's own). */
export function fingerprint(d: Dump, columnsOf: (name: string) => string[] | undefined = () => undefined): Record<string, TableFingerprint> {
  const out: Record<string, TableFingerprint> = {};
  for (const n of RESTORE_ORDER) {
    const t = d.tables.get(n); if (!t) continue;
    const cols = columnsOf(n) ?? t.columns;
    const idx = cols.map(c => t.columns.indexOf(c));
    if (idx.some(i => i < 0)) throw new Error(`${n} has no column ${cols[idx.findIndex(i => i < 0)]} in the restored database`);
    const rows = t.lines.map(l => { const f = l.split('\t'); return idx.map(i => f[i]).join('\t'); }).sort();
    out[n] = { rows: rows.length, sha256: createHash('sha256').update(rows.join('\n')).digest('hex') };
  }
  return out;
}

/** Compares the restored database's dump with the backup: every restored table must hold exactly the backup's rows. */
export function compareDumps(backup: Dump, restored: Dump): string[] {
  const a = fingerprint(backup), b = fingerprint(restored, n => backup.tables.get(n)?.columns);
  const problems: string[] = [];
  for (const n of RESTORE_ORDER) {
    if (!a[n]) continue;
    if (!b[n]) problems.push(`${n}: missing after the restore`);
    else if (a[n].rows !== b[n].rows) problems.push(`${n}: ${a[n].rows} rows in the backup, ${b[n].rows} after the restore`);
    else if (a[n].sha256 !== b[n].sha256) problems.push(`${n}: same number of rows (${a[n].rows}) but different contents`);
  }
  return problems;
}

export interface Check { problems: string[]; summary: { users: number; teams: number; members: number; games: number; plays: number; completeGames: number } }
/** The backup's own integrity: every game's play log replays with the app's engine and matches its hash chain and stored head,
 *  every member is a known user, and every team has an owner. */
export function checkDump(d: Dump): Check {
  const problems: string[] = [];
  const get = (n: string) => { const t = d.tables.get(n); return t ? rowsOf(t) : []; };
  const users = new Set(get('auth.users').map(u => u.id)); const teams = get('public.teams'); const members = get('public.team_members');
  for (const m of members) if (!users.has(m.user_id)) problems.push(`member ${m.user_id} of team ${m.team_id} is not a user in the backup`);
  for (const t of teams) if (!members.some(m => m.team_id === t.id && m.role === 'owner')) problems.push(`team ${t.id} has no owner`);
  const events = new Map<string, Record<string, string | null>[]>();
  for (const e of get('public.game_events')) { const l = events.get(e.game_id!) ?? []; l.push(e); events.set(e.game_id!, l); }
  const games = get('public.games'); let plays = 0, complete = 0;
  for (const g of games) {
    const id = g.id!;
    try {
      const config = JSON.parse(g.config!) as GameConfig;
      const rows = (events.get(id) ?? []).sort((x, y) => Number(x.seq) - Number(y.seq));
      rows.forEach((r, i) => { if (Number(r.seq) !== i + 1) throw new Error(`play ${i + 1} is missing (found seq ${r.seq})`); });
      const log: GameEvent[] = rows.map(r => ({ id: r.event_id!, at: r.at!, action: JSON.parse(r.action!) }) as GameEvent);
      if (configHash(config) !== g.config_hash) throw new Error('the game settings do not match their stored hash');
      const chain = chainHashes(config, log);
      log.forEach((e, i) => {
        if (payloadHash(e) !== rows[i].payload_hash) throw new Error(`play ${i + 1} does not match its stored hash`);
        if (chain[i + 1] !== rows[i].chain_hash) throw new Error(`play ${i + 1} breaks the hash chain`);
      });
      if (Number(g.version) !== log.length) throw new Error(`version ${g.version} but ${log.length} plays`);
      if (chain[log.length] !== g.head_hash) throw new Error('the last play does not match the game\'s stored head');
      const r = replay(config, log);
      if (!r.ok) throw new Error(`the play log does not replay: ${r.error.message}`);
      plays += log.length; if (g.status === 'complete') complete++;
    } catch (e) { problems.push(`game ${id}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  for (const gameId of events.keys()) if (!games.some(g => g.id === gameId)) problems.push(`plays for an unknown game ${gameId}`);
  return { problems, summary: { users: users.size, teams: teams.length, members: members.length, games: games.length, plays, completeGames: complete } };
}

/** Who to sign in as after a test restore: a member of the team with the most games, and a user who is in none of that team. */
export function accessPlan(d: Dump): { teamId: string; games: number; member: { id: string; email: string; role: string }; outsider: { id: string; email: string } | null } | null {
  const users = rowsOf(d.tables.get('auth.users')!); const members = rowsOf(d.tables.get('public.team_members')!);
  const deleted = new Set(rowsOf(d.tables.get('public.teams')!).filter(t => t.deleted_at).map(t => t.id!)); // hidden from everyone
  const games = rowsOf(d.tables.get('public.games')!).filter(g => g.discarded_at === null && !deleted.has(g.team_id!));
  const count = new Map<string, number>(); for (const g of games) count.set(g.team_id!, (count.get(g.team_id!) ?? 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (!best) return null;
  const m = members.filter(x => x.team_id === best[0]).sort((a, b) => a.user_id!.localeCompare(b.user_id!))[0];
  const mu = users.find(u => u.id === m?.user_id); if (!m || !mu?.email) return null;
  const inTeam = new Set(members.filter(x => x.team_id === best[0]).map(x => x.user_id));
  const o = users.filter(u => !inTeam.has(u.id) && u.email).sort((a, b) => a.id!.localeCompare(b.id!))[0];
  return { teamId: best[0], games: best[1], member: { id: mu.id!, email: mu.email, role: m.role! }, outsider: o ? { id: o.id!, email: o.email! } : null };
}
