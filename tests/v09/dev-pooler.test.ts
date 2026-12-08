import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/ops/dev-pooler.mjs', import.meta.url));
const ref = 'wsjszsmqovapgdlqelxb';
const credential = 'example%40fixture-value';
const cloud = `https://${ref}.supabase.co`;
const pooler = 'aws-0-ca-central-1.pooler.supabase.com';
const uri = (user: string, host = pooler, port = 5432) => `postgresql://${user}:${credential}@${host}:${port}/postgres`;
const run = (url: string, publicUrl = cloud) => spawnSync(process.execPath, [script], {
  encoding: 'utf8', env: { ...process.env, SK_EFFECTIVE_DB_URL: url, SK_EFFECTIVE_CLOUD_URL: publicUrl },
});

test('development binding accepts plain and percent-encoded pooler users of the pinned project', () => {
  for (const user of [`postgres.${ref}`, `%70ostgres%2E${ref}`]) {
    const p = run(uri(user)); assert.equal(p.status, 0); assert.equal(p.stdout.trim(), ref);
  }
});

test('development binding rejects a different project, wrong host, wrong port and mismatched public cloud URL', () => {
  const user = `postgres.${ref}`;
  for (const [url, publicUrl] of [[uri('postgres.abcdefghijklmnopqrst'), cloud], [uri(user, `db.${ref}.supabase.co`), cloud], [uri(user, `${pooler}.example.test`), cloud], [uri(user, pooler, 6543), cloud], [uri(user), 'https://abcdefghijklmnopqrst.supabase.co']]) {
    const p = run(url, publicUrl); assert.equal(p.status, 1); assert.equal(p.stdout, '');
  }
});

test('development binding refuses query overrides, malformed encodings, and credential disclosure', () => {
  const user = `postgres.${ref}`;
  for (const url of [`${uri(user)}?user=postgres.abcdefghijklmnopqrst`, uri(`postgres%GG${ref}`), `${uri(user)}\n`]) {
    const p = run(url); assert.equal(p.status, 1); assert.match(p.stderr, /^Refusing operation: configure the session pooler/);
    assert.ok(!p.stderr.includes(credential) && !p.stderr.includes(url));
  }
});
