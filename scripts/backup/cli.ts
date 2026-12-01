// v0.9.0 Milestone 5: command line for scripts/backup/dump.ts. Run with: node --experimental-strip-types scripts/backup/cli.ts <command> …
//   filter <data.sql> <restore.sql>         keep only what a restore loads, in a safe order (fails on an unknown app table)
//   check <restore.sql> [summary.json]      replay every game, check hash chains, members and owners
//   compare <restore.sql> <restored.sql>    the restored database holds exactly the backup's rows
//   access-plan <restore.sql>               who to sign in as when checking access after a test restore (JSON)
//   migrations <data.sql> <migrations-dir>  the database's applied migrations against the repository's
//   expect <restore.sql>                    per-table row counts and every game's version and head hash, one per line (the drill
//                                           compares them with the same lines read from the restored project by psql)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { accessPlan, checkDump, compareDumps, filterDump, parseDump, RESTORE_ORDER, rowsOf } from './dump.ts';

const [cmd, a, b] = process.argv.slice(2);
const read = (p: string) => parseDump(readFileSync(p, 'utf8'));
function fail(msg: string): never { console.error(msg); process.exit(1); }
try {
  switch (cmd) {
    case 'filter': {
      const out = filterDump(read(a)); writeFileSync(b, out);
      console.log(`Restore file written: ${b} (${out.length} bytes)`); break;
    }
    case 'check': {
      const r = checkDump(read(a)); if (b) writeFileSync(b, JSON.stringify(r.summary, null, 2) + '\n');
      const s = r.summary;
      console.log(`Backup contents: ${s.users} users, ${s.teams} teams, ${s.members} memberships, ${s.games} games (${s.completeGames} complete), ${s.plays} plays.`);
      if (r.problems.length) fail(`Backup check FAILED (${r.problems.length}):\n  - ${r.problems.slice(0, 50).join('\n  - ')}`);
      console.log('Backup check OK: every game replays with the app\'s engine and matches its hash chain; every team has an owner.'); break;
    }
    case 'compare': {
      const p = compareDumps(read(a), read(b));
      if (p.length) fail(`Restore comparison FAILED:\n  - ${p.join('\n  - ')}`);
      console.log('Restore comparison OK: the restored database holds exactly the backup\'s rows, table by table.'); break;
    }
    case 'access-plan': { const plan = accessPlan(read(a)); if (!plan) fail('No team with games in this backup: nothing to check access with.'); console.log(JSON.stringify(plan)); break; }
    case 'migrations': {
      const t = read(a).tables.get('supabase_migrations.schema_migrations');
      const repo = readdirSync(b).filter(f => /^\d{14}_.*\.sql$/.test(f)).map(f => f.slice(0, 14)).sort();
      if (!t) { console.log(`Migrations: the dump does not list them; the repository has ${repo.length}.`); break; }
      const db = rowsOf(t).map(r => r.version!).sort();
      const unknown = db.filter(v => !repo.includes(v)), behind = repo.filter(v => !db.includes(v));
      if (unknown.length) fail(`Migrations FAILED: the database has migrations this commit does not have: ${unknown.join(', ')}. Run the backup from the commit that deployed them.`);
      console.log(`Migrations: the database has ${db.length} of this commit's ${repo.length}${behind.length ? ` (not yet applied: ${behind.join(', ')})` : ' (up to date)'}.`);
      console.log(`MIGRATIONS=${db.join(',')}`); break;
    }
    case 'expect': {
      const d = read(a);
      for (const n of RESTORE_ORDER) console.log(`${n} ${d.tables.get(n)?.lines.length ?? 0}`);
      for (const g of rowsOf(d.tables.get('public.games')!)) console.log(`game ${g.id} ${g.version} ${g.head_hash}`);
      break;
    }
    default: fail('Usage: cli.ts filter|check|compare|access-plan|migrations …');
  }
} catch (e) { fail(`Backup tool FAILED: ${e instanceof Error ? e.message : String(e)}`); }
