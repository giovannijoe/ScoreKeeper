#!/usr/bin/env node
// Static checks on supabase/migrations and supabase/tests (no database needed). Run in CI before the
// database tests, and locally:  node scripts/check-db-conventions.mjs
// The pgTAP suite checks the same rules again inside a real database (01_privileges.test.sql).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: the folder may contain spaces or other characters a URL encodes.
const root = fileURLToPath(new URL('..', import.meta.url));
const migDir = join(root, 'supabase/migrations');
const testDir = join(root, 'supabase/tests/database');
const problems = [];
const note = (file, msg) => problems.push(`${file}: ${msg}`);

const strip = sql => sql.replace(/--[^\n]*/g, '');
const migrations = readdirSync(migDir).filter(f => f.endsWith('.sql')).sort();
if (migrations.length === 0) note('supabase/migrations', 'no migrations found');
for (const f of migrations) if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(f)) note(f, 'migration names must be <14-digit timestamp>_<snake_case>.sql');

const tables = new Set(); const rls = new Set(); let functions = 0; const publicFns = new Set(); const granted = new Set();
for (const f of migrations) {
  const sql = strip(readFileSync(join(migDir, f), 'utf8'));
  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_]+\.[a-z_]+)/gi)) tables.add(m[1].toLowerCase());
  for (const m of sql.matchAll(/alter\s+table\s+([a-z_]+\.[a-z_]+)\s+enable\s+row\s+level\s+security/gi)) rls.add(m[1].toLowerCase());
  if (/disable\s+row\s+level\s+security/i.test(sql)) note(f, 'never disable Row Level Security');
  if (/no\s+force\s+row\s+level\s+security/i.test(sql)) note(f, 'never weaken Row Level Security');
  // Function headers: from "create function" to the body's opening "as $$".
  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([a-z_]+\.[a-z_]+)\s*\(([\s\S]*?)\bas\s+\$\$/gi)) {
    functions++;
    const name = m[1].toLowerCase(); const header = m[2];
    if (!/set\s+search_path\s*=\s*''/i.test(header)) note(f, `${name} must pin set search_path = ''`);
    if (name.startsWith('public.')) {
      publicFns.add(name);
      if (!/security\s+definer/i.test(header)) note(f, `${name} is a public API function and must be SECURITY DEFINER (it checks the caller itself)`);
    }
    if (/security\s+invoker/i.test(header)) note(f, `${name}: SECURITY INVOKER is not used in this schema`);
  }
  for (const m of sql.matchAll(/grant\s+execute\s+on\s+function\s+([\s\S]*?)\bto\s+authenticated/gi))
    for (const g of m[1].matchAll(/(public\.[a-z_]+)\s*\(/gi)) granted.add(g[1].toLowerCase());
  for (const m of sql.matchAll(/\bgrant\s+([\s\S]*?)\bto\s+([a-z_,\s]+?);/gi)) {
    const what = m[1].toLowerCase(); const to = m[2].toLowerCase();
    // The guest catalog contains published template bodies only. Team profiles and all writes stay private.
    const publicCatalog = what.trim() === 'select on public.rule_templates' && to.trim() === 'anon, authenticated';
    if (!publicCatalog && /\b(anon|public|service_role)\b/.test(to)) note(f, `grant to ${to.trim()} is not allowed: ${what.trim().slice(0, 60)}`);
    if (/\b(insert|update|delete|truncate|all)\b/.test(what) && !/^usage\b/.test(what.trim())) note(f, `table write grants are not allowed: grant ${what.trim().slice(0, 60)}`);
  }
  for (const m of sql.matchAll(/create\s+policy\s+\w+\s+on\s+[a-z_.]+\s+(?:as\s+\w+\s+)?for\s+(\w+)/gi))
    if (m[1].toLowerCase() !== 'select') note(f, `policy for ${m[1]}: clients may only SELECT; writes go through functions`);
  if (/create\s+(?:or\s+replace\s+)?view\b/i.test(sql)) note(f, 'views are not used (they could bypass RLS); use a function instead');
}
for (const t of tables) if (!rls.has(t)) note('migrations', `${t} has no "enable row level security"`);
for (const fn of publicFns) if (!granted.has(fn)) note('migrations', `${fn} is never granted to authenticated (dead or forgotten API)`);
for (const fn of granted) if (!publicFns.has(fn)) note('migrations', `${fn} is granted but never created`);

// pgTAP files: transaction, rollback, and a plan that matches the number of assertions.
const tests = readdirSync(testDir).filter(f => f.endsWith('.test.sql')).sort();
let assertions = 0;
for (const f of tests) {
  const sql = readFileSync(join(testDir, f), 'utf8');
  const plan = Number((sql.match(/select\s+plan\((\d+)\)/i) || [])[1]);
  const n = (sql.match(/^select (ok|is|isnt|throws_ok|lives_ok|cmp_ok|matches|is_empty)\(/gm) || []).length;
  assertions += n;
  if (!/^begin;/m.test(sql) || !/^rollback;\s*$/m.test(sql)) note(f, 'a test file must run in one transaction and roll back');
  if (plan !== n) note(f, `plan(${plan}) but ${n} assertions`);
  if (!/select \* from finish\(\);/.test(sql)) note(f, 'missing finish()');
}

if (problems.length) {
  console.error(`Database conventions: ${problems.length} problem(s)\n` + problems.map(p => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Database conventions OK: ${migrations.length} migrations, ${tables.size} tables (all with RLS), ${functions} functions ` +
  `(all pin search_path; ${publicFns.size} public API functions, all SECURITY DEFINER and granted), ` +
  `${tests.length} pgTAP files with ${assertions} planned assertions.`);
