#!/usr/bin/env node
// Secrets guard. Fails when the repository (every file Git tracks) or a production build (dist/) contains
// something that must never leave a password manager or the Supabase / GitHub / Google dashboards:
//   Supabase secret keys (sb_secret_...), service-role JWTs, database connection strings with a password,
//   Resend API keys, age private keys and PEM private keys.
// Public values are allowed by design: the project URL and the publishable key (sb_publishable_...).
// Usage: node scripts/check-no-secrets.mjs [extra paths...]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: the folder may contain spaces or other characters a URL encodes.
const root = fileURLToPath(new URL('..', import.meta.url));

const b64json = s => { try { return JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch { return null; } };
const RULES = [
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{8,}/g },
  { name: 'service-role JWT', re: /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g,
    keep: m => ['service_role', 'supabase_admin'].includes(b64json(m[1])?.role) },
  { name: 'database connection string with a password', re: /postgres(?:ql)?:\/\/[^\s:@/'"]+:([^\s@/'"]+)@([^\s/:'"]+)/g,
    keep: m => !/^[<[{$]|^(password|your-password|postgres)$/i.test(m[1]) && !/^(localhost|127\.0\.0\.1|db|0\.0\.0\.0)$/.test(m[2]) },
  { name: 'Resend API key', re: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g },
  { name: 'age private key', re: /AGE-SECRET-KEY-1[0-9A-Z]{20,}/g },
  { name: 'PEM private key', re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g },
];

function scan(text) {
  const hits = [];
  for (const rule of RULES) for (const m of text.matchAll(rule.re)) if (!rule.keep || rule.keep(m)) hits.push(rule.name);
  return hits;
}

// Self-test, so a broken pattern can never pass silently. Samples are assembled at run time.
const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = role => `eyJhbGciOiJIUzI1NiJ9.${enc({ iss: 'supabase', role, exp: 2000000000 })}.c2lnbmF0dXJlc2lnbmF0dXJl`;
const positives = [
  'sb_' + 'secret_' + 'AbCdEf0123456789xyz', jwt('service' + '_role'),
  'postgresql://postgres.abcdefgh:' + 'S3cr3t-pass' + '@aws-0-ca-central-1.pooler.supabase.com:5432/postgres',
  're_' + 'AbCd1234_' + 'ZyXwVuTsRqPoNmLk1234', 'AGE-SECRET-' + 'KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQ',
  '-----BEGIN ' + 'PRIVATE KEY-----',
];
const negatives = [
  'sb_publishable_AbCdEf0123456789', jwt('anon'), 'sb_secret_…', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  'postgresql://postgres.<ref>:<password>@aws-0-region.pooler.supabase.com:5432/postgres', 'are_you_sure', 'revoke all ... from service_role',
];
const bad = positives.filter(s => scan(s).length !== 1).concat(negatives.filter(s => scan(s).length !== 0));
if (bad.length) { console.error('Secrets guard self-test FAILED for:\n  ' + bad.join('\n  ')); process.exit(2); }

// Fail closed: a guard that cannot list the repository must not report "OK".
function tracked() {
  try { return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean); }
  catch (e) { console.error(`Secrets guard FAILED: could not list the repository's files in ${root}: ${e.message}`); process.exit(2); }
}
function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) out.push(...walk(p)); else out.push(relative(root, p)); }
  return out;
}
const files = new Set(tracked());
if (existsSync(join(root, 'dist'))) for (const f of walk(join(root, 'dist'))) files.add(f);
for (const extra of process.argv.slice(2)) { const p = join(root, extra); if (existsSync(p)) for (const f of statSync(p).isDirectory() ? walk(p) : [relative(root, p)]) files.add(f); }

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|zip|gz|pdf)$/i;
const found = []; let scanned = 0;
for (const f of files) {
  if (BINARY.test(f)) continue;
  const p = join(root, f); if (!existsSync(p)) continue;
  const buf = readFileSync(p); if (buf.includes(0)) continue;
  scanned++;
  for (const name of scan(buf.toString('utf8'))) found.push(`${f}: ${name}`);
}
if (found.length) {
  console.error('Secrets guard FAILED. Remove these and rotate the credential:\n  ' + found.join('\n  '));
  process.exit(1);
}
if (scanned === 0) { console.error(`Secrets guard FAILED: no files were scanned in ${root}.`); process.exit(2); }
console.log(`Secrets guard OK: ${scanned} text files scanned (${positives.length} + ${negatives.length} self-test samples passed).`);
