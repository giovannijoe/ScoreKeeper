// v0.9.0 Milestone 5: the backup's dump reader, restore file and checks (scripts/backup/dump.ts), on a synthetic dump in the exact
// COPY text format pg_dump writes. The real dump -> restore -> compare -> sign-in round trip runs in CI's backup job on a real stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessPlan, checkDump, compareDumps, decodeField, filterDump, parseDump, RESTORE_ORDER } from '../../scripts/backup/dump.ts';
import { chainHashes, configHash, payloadHash } from '../../src/sync/canonical.ts';
import type { GameState } from '../../src/domain/types.ts';
import { finishOurHalf, game, play, quick } from '../v05/helpers.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Type-only imports: they put the command-line tools into the typecheck (npm run typecheck) without running them here.
import type * as _cli from '../../scripts/backup/cli.ts';
import type * as _access from '../../scripts/backup/access-check.ts';

const enc = (v: string | null) => v === null ? '\\N' : v.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', U3 = '33333333-3333-3333-3333-333333333333';

function scored(): GameState { let s = game(); s = play(s, '1B'); s = play(s, 'K'); s = play(s, '2B'); s = finishOurHalf(s); return quick(s, 2); }
type Row = (string | null)[];
interface Spec { [table: string]: { columns: string[]; rows: Row[] } }
const GAME = scored(); // one game for every spec(): event ids come from a counter
function spec(g: GameState = GAME, teamName = 'Mavs\tA\\B\nC'): Spec {
  const config = { ...g.config, id: 'g1' };
  const events = g.events; const chain = chainHashes(config, events);
  const empty = (columns: string[]) => ({ columns, rows: [] as Row[] });
  return {
    'auth.users': { columns: ['instance_id', 'id', 'email', 'created_at'], rows: [[null, U1, 'owner@example.com', '2026-11-30 12:00:00+00'], [null, U2, 'mate@example.com', '2026-11-30 12:00:00+00'], [null, U3, 'other@example.com', '2026-11-30 12:00:00+00']] },
    'auth.identities': { columns: ['provider_id', 'user_id', 'provider'], rows: [[U1, U1, 'email'], [U2, U2, 'email'], [U3, U3, 'email']] },
    'auth.sessions': { columns: ['id', 'user_id'], rows: [['44444444-4444-4444-4444-444444444444', U1]] },
    'auth.schema_migrations': { columns: ['version'], rows: [['20240101']] },
    'private.signup_allowlist': { columns: ['email', 'note'], rows: [['owner@example.com', 'bootstrap']] },
    'private.rate_events': { columns: ['user_id', 'kind', 'at'], rows: [[U1, 'invite', '2026-11-30 12:00:00+00']] },
    'public.teams': { columns: ['id', 'name'], rows: [['t1', teamName], ['t2', 'Others']] },
    'public.team_members': { columns: ['team_id', 'user_id', 'role'], rows: [['t1', U1, 'owner'], ['t1', U2, 'viewer'], ['t2', U3, 'owner']] },
    'public.team_invitations': empty(['id']), 'public.team_players': empty(['team_id', 'player_id']), 'public.lineup_presets': empty(['team_id']),
    'public.captain_account_requests': empty(['id']),
    'public.league_admins': { columns: ['user_id', 'active'], rows: [[U1, 't']] },
    'public.league_profiles': empty(['team_id']),
    'public.rule_templates': { columns: ['template_id', 'version', 'body'], rows: [['template-snl', '1', '{"name":"SNL"}']] },
    'public.rule_template_publishers': { columns: ['template_id', 'user_id'], rows: [['template-snl', U1]] },
    'public.games': { columns: ['id', 'team_id', 'config', 'config_hash', 'version', 'head_hash', 'status', 'discarded_at'], rows: [['g1', 't1', JSON.stringify(config), configHash(config), String(events.length), chain[events.length], 'active', null]] },
    'public.scheduled_games': empty(['team_id', 'plan_id']),
    'public.game_events': { columns: ['game_id', 'seq', 'team_id', 'event_id', 'at', 'action', 'payload_hash', 'chain_hash'], rows: events.map((e, i) => ['g1', String(i + 1), 't1', e.id, e.at, JSON.stringify(e.action), payloadHash(e), chain[i + 1]]) },
    'public.game_event_ids': empty(['game_id', 'id']), 'public.client_mutations': empty(['user_id']), 'public.audit_log': empty(['id']), 'public.client_error_reports': empty(['id']),
    'supabase_migrations.schema_migrations': { columns: ['version', 'name'], rows: [['20261129000100', 'v090_schema'], ['20261219000100', 'v100_rule_templates']] },
  };
}
/** Writes a dump the way pg_dump --data-only --quote-all-identifiers does (tables in alphabetical order, not restore order). */
function dumpText(s: Spec): string {
  const out = ['--', '-- PostgreSQL database dump', '--', "SET statement_timeout = 0;", ''];
  for (const name of Object.keys(s).sort()) {
    const [schema, table] = name.split('.');
    out.push(`COPY "${schema}"."${table}" (${s[name].columns.map(c => `"${c}"`).join(', ')}) FROM stdin;`, ...s[name].rows.map(r => r.map(enc).join('\t')), '\\.', '');
  }
  out.push(`SELECT pg_catalog.setval('"public"."audit_log_id_seq"', 7, true);`, `SELECT pg_catalog.setval('"auth"."refresh_tokens_id_seq"', 99, true);`, '');
  return out.join('\n');
}

test('COPY fields decode exactly: nulls, tabs, newlines, backslashes and octal escapes', () => {
  assert.equal(decodeField('\\N'), null);
  assert.equal(decodeField('a\\tb\\nc\\\\d\\r'), 'a\tb\nc\\d\r');
  assert.equal(decodeField('\\101\\x42'), 'AB');
  assert.equal(decodeField(enc('Mavs\tA\\B\nC')), 'Mavs\tA\\B\nC');
});

test('the restore file keeps only app data and its users, in foreign-key order, and no sessions or migration bookkeeping', () => {
  const restore = filterDump(parseDump(dumpText(spec())));
  assert.match(restore, /^-- ScoreKeeper restore file/);
  const order = [...restore.matchAll(/^COPY "([^"]+)"\."([^"]+)"/gm)].map(m => `${m[1]}.${m[2]}`);
  assert.deepEqual(order, [...RESTORE_ORDER]);
  assert.doesNotMatch(restore, /auth"\."sessions|schema_migrations|rate_events|refresh_tokens_id_seq/);
  assert.match(restore, /setval\('"public"\."audit_log_id_seq"', 7, true\)/);
  const again = parseDump(restore); // the restore file is itself a valid dump with the same rows
  assert.deepEqual(compareDumps(parseDump(dumpText(spec())), again), []);
});

test('the test-stack wipe before a restore empties every restored app table (v0.9.6: captain_account_requests was left behind)', () => {
  const script = readFileSync(fileURLToPath(new URL('../../scripts/backup/restore.sh', import.meta.url)), 'utf8');
  const wipe = script.split('\n').find(l => l.includes('Wiping') === false && /\btruncate\b/.test(l));
  assert.ok(wipe, 'restore.sh has a truncate statement for --test-stack');
  assert.ok(wipe.includes('truncate public.teams cascade'), 'team tables are emptied through the cascade from public.teams');
  // Restored tables with no foreign key to public.teams are not reached by that cascade, so the wipe must name each one.
  const outsideTeamCascade = ['private.signup_allowlist', 'public.captain_account_requests', 'public.league_admins', 'public.rule_template_publishers', 'public.rule_templates', 'public.client_mutations', 'public.audit_log', 'public.client_error_reports'];
  for (const t of outsideTeamCascade) {
    assert.ok((RESTORE_ORDER as readonly string[]).includes(t), `${t} is restored`);
    assert.ok(wipe.includes(t), `the wipe names ${t}`);
  }
});
test('a table a later migration adds is never silently left out of backups', () => {
  const s = spec(); s['public.new_feature'] = { columns: ['id'], rows: [['x']] };
  assert.throws(() => filterDump(parseDump(dumpText(s))), /public\.new_feature.*RESTORE_ORDER/);
  const m = spec(); delete m['public.games'];
  assert.throws(() => filterDump(parseDump(dumpText(m))), /no data section for: public\.games/);
  assert.throws(() => parseDump('COPY "public"."teams" ("id") FROM stdin;\nt1\n'), /incomplete/);
});

test('pre-catalog backups can be read, but a current dump missing catalog tables is refused', () => {
  const backup = spec();
  delete backup['public.rule_templates'];
  delete backup['public.rule_template_publishers'];
  assert.throws(() => filterDump(parseDump(dumpText(backup))), /no data section.*public.rule_templates/);
  backup['supabase_migrations.schema_migrations'].rows.pop();
  const restored = parseDump(filterDump(parseDump(dumpText(backup))));
  assert.equal(restored.tables.has('public.rule_templates'), false);
  assert.deepEqual(checkDump(restored).problems, []);
});

test('recovery checks every catalog table and reports zero for a genuinely pre-catalog target', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scorekeeper-recovery-'));
  try {
    writeFileSync(join(dir, 'psql'), `#!/usr/bin/env node
const sql = process.argv.at(-1);
if (sql.startsWith('select case')) console.log(process.env.RECOVERY_TEST_CATALOG);
else for (const match of sql.matchAll(/select '([a-z_.]+) '\\|\\|count/g)) console.log(match[1] + ' 1');
`, { mode: 0o700 });
    const script = fileURLToPath(new URL('../../scripts/ops/expected-sql.sh', import.meta.url));
    for (const catalog of ['present', 'older']) {
      const out = execFileSync('bash', [script], { encoding: 'utf8', env: {
        ...process.env, PATH: `${dir}:${process.env.PATH}`, SK_TARGET_DB_URL: 'local-test', RECOVERY_TEST_CATALOG: catalog,
      } });
      assert.deepEqual(out.trim().split('\n').sort(), RESTORE_ORDER.map(name => {
        const count = catalog === 'older' && name.startsWith('public.rule_template') ? 0 : 1;
        return `${name} ${count}`;
      }).sort());
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('restore refuses a nonempty catalog before migrations and preserves the existing user/team refusal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scorekeeper-restore-guard-'));
  try {
    const backup = join(dir, 'restore.sql');
    writeFileSync(backup, '-- ScoreKeeper restore file\n');
    writeFileSync(join(dir, 'psql'), `#!/usr/bin/env node
const sql = process.argv.at(-1);
if (sql.includes("to_regclass(")) console.log('t');
else if (sql.includes('count(*) from auth.users')) console.log(process.env.RECOVERY_TEST_USERS);
else if (sql.includes('count(*) from public.teams')) console.log('0');
else if (sql.includes('count(*) from public.rule_templates')) console.log('2');
else process.exit(79);
`, { mode: 0o700 });
    writeFileSync(join(dir, 'supabase'), '#!/bin/sh\nexit 79\n', { mode: 0o700 });
    const script = fileURLToPath(new URL('../../scripts/backup/restore.sh', import.meta.url));
    for (const [users, expected] of [['3', '3 users and teams'], ['0', '2 published template versions']]) {
      assert.throws(() => execFileSync('bash', [script, backup, 'url', '--apply-migrations'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {
          ...process.env, PATH: `${dir}:${process.env.PATH}`, SK_TARGET_DB_URL: 'local-test', RECOVERY_TEST_USERS: users,
        },
      }), { status: 3, stderr: `REFUSED: the target already holds ${expected}. Restore only into a new, empty project.\n` });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the check replays every game with the engine and verifies its hash chain, members and owners', () => {
  const ok = checkDump(parseDump(filterDump(parseDump(dumpText(spec())))));
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.summary.games, 1); assert.equal(ok.summary.users, 3); assert.ok(ok.summary.plays >= 4);
});

test('the check finds a changed play, a missing play, a wrong head, a broken replay, an orphan member and a team without owner', () => {
  const problems = (mutate: (s: Spec) => void) => { const s = spec(); mutate(s); return checkDump(parseDump(dumpText(s))).problems.join(' | '); };
  assert.match(problems(s => { const r = s['public.game_events'].rows[1]; r[5] = r[5]!.replace('"K"', '"BB"'); }), /play 2 does not match its stored hash/);
  assert.match(problems(s => { s['public.game_events'].rows.splice(1, 1); }), /play 2 is missing/);
  assert.match(problems(s => { s['public.games'].rows[0][5] = 'f'.repeat(64); }), /stored head/);
  assert.match(problems(s => { s['public.games'].rows[0][4] = '99'; }), /version 99/);
  assert.match(problems(s => { // hashes recomputed by an attacker or a bug, but the log itself cannot be replayed
    const ev = s['public.game_events'].rows; const cfg = JSON.parse(s['public.games'].rows[0][2]!);
    const log = ev.map(r => ({ id: r[3]!, at: r[4]!, action: JSON.parse(r[5]!) })); log[0] = { ...log[0], action: { type: 'undo', targetId: 'nothing' } };
    const chain = chainHashes(cfg, log as never);
    ev.forEach((r, i) => { r[5] = JSON.stringify(log[i].action); r[6] = payloadHash(log[i] as never); r[7] = chain[i + 1]; });
    s['public.games'].rows[0][5] = chain[log.length];
  }), /does not replay/);
  assert.match(problems(s => { s['public.team_members'].rows.push(['t2', '99999999-9999-9999-9999-999999999999', 'viewer']); }), /is not a user/);
  assert.match(problems(s => { s['public.team_members'].rows[2][2] = 'scorer'; }), /team t2 has no owner/);
});

test('the comparison finds any difference after a restore, and ignores row order and columns a newer project adds', () => {
  const backup = parseDump(dumpText(spec()));
  const same = spec(); for (const t of Object.values(same)) t.rows.reverse();
  same['auth.users'].columns.push('is_sso_user'); same['auth.users'].rows.forEach(r => r.push('f'));
  assert.deepEqual(compareDumps(backup, parseDump(dumpText(same))), []);
  const fewer = spec(); fewer['public.team_members'].rows.pop();
  assert.deepEqual(compareDumps(backup, parseDump(dumpText(fewer))), ['public.team_members: 3 rows in the backup, 2 after the restore']);
  const changed = spec(); changed['public.team_members'].rows[1][2] = 'owner';
  assert.deepEqual(compareDumps(backup, parseDump(dumpText(changed))), ['public.team_members: same number of rows (3) but different contents']);
});

test('the access plan signs in a member of the team with games and a user outside it', () => {
  const plan = accessPlan(parseDump(dumpText(spec())));
  assert.deepEqual(plan, { teamId: 't1', games: 1, member: { id: U1, email: 'owner@example.com', role: 'owner' }, outsider: { id: U3, email: 'other@example.com' } });
});

test('the command line: filter, check and expect succeed on a good dump; check and compare fail (exit 1) on a damaged one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sk-backup-')); const cli = fileURLToPath(new URL('../../scripts/backup/cli.ts', import.meta.url));
  const run = (...a: string[]) => { try { return { code: 0, out: execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', cli, ...a], { encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: x.stdout + x.stderr }; } };
  writeFileSync(join(dir, 'data.sql'), dumpText(spec()));
  assert.equal(run('filter', join(dir, 'data.sql'), join(dir, 'restore.sql')).code, 0);
  const c = run('check', join(dir, 'restore.sql'), join(dir, 'summary.json')); assert.equal(c.code, 0, c.out); assert.match(c.out, /Backup check OK/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8')).teams, 2);
  const e = run('expect', join(dir, 'restore.sql')); assert.equal(e.code, 0);
  assert.match(e.out, /^public\.team_members 3$/m); assert.match(e.out, /^game g1 \d+ [0-9a-f]{64}$/m);
  const m = run('migrations', join(dir, 'data.sql'), fileURLToPath(new URL('../../supabase/migrations', import.meta.url))); assert.equal(m.code, 0, m.out);
  const bad = spec(); bad['public.games'].rows[0][5] = '0'.repeat(64); writeFileSync(join(dir, 'bad.sql'), dumpText(bad));
  const b = run('check', join(dir, 'bad.sql')); assert.equal(b.code, 1); assert.match(b.out, /Backup check FAILED/);
  const d = run('compare', join(dir, 'restore.sql'), join(dir, 'bad.sql')); assert.equal(d.code, 1); assert.match(d.out, /public\.games: same number of rows/);
  const unknownMigration = spec(); unknownMigration['supabase_migrations.schema_migrations'].rows.push(['29990101000000', 'future']); writeFileSync(join(dir, 'future.sql'), dumpText(unknownMigration));
  const f = run('migrations', join(dir, 'future.sql'), fileURLToPath(new URL('../../supabase/migrations', import.meta.url))); assert.equal(f.code, 1); assert.match(f.out, /29990101000000/);
});

test('a deleted team (hidden from everyone) is not expected to be visible after a restore', () => {
  const s = spec(); s['public.teams'].columns.push('deleted_at'); s['public.teams'].rows[0].push('2026-11-30 12:00:00+00'); s['public.teams'].rows[1].push(null);
  assert.equal(accessPlan(parseDump(dumpText(s))), null, 'the only team with games is deleted: nothing to sign in to');
  s['public.games'].rows.push(['g2', 't2', s['public.games'].rows[0][2], 'x', '0', 'y', 'active', null]);
  assert.equal(accessPlan(parseDump(dumpText(s)))?.teamId, 't2');
});
