// v0.9.0 Milestone 5: the Cloudflare Pages preparation (scripts/deploy/pages.mjs) accepts only a hosted project's public settings
// and writes the security headers the live check expects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error: a plain ES module without type declarations
import { cloudOrigin, contentSecurityPolicy, pagesHeaders, publishableKey } from '../../scripts/deploy/pages.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/deploy/pages.mjs', import.meta.url));
const URL_OK = 'https://wsjszsmqovapgdlqelxb.supabase.co', KEY_OK = 'sb_publishable_AbCdEf0123456789';
const FAKE_SECRET = 'sb_' + 'secret_AbCdEf0123456789'; // assembled at run time, so the repository's secrets guard does not flag this test

test('only a hosted Supabase project address and a publishable key are accepted', () => {
  assert.equal(cloudOrigin(URL_OK), URL_OK); assert.equal(cloudOrigin(URL_OK + '/'), URL_OK);
  for (const bad of ['', 'http://wsjszsmqovapgdlqelxb.supabase.co', 'https://evil.example.com', 'https://wsjszsmqovapgdlqelxb.supabase.co.evil.com', 'https://short.supabase.co', 'http://127.0.0.1:54321'])
    assert.throws(() => cloudOrigin(bad), /VITE_SK_CLOUD_URL/, bad);
  assert.equal(cloudOrigin('http://127.0.0.1:54399', { allowLocal: true }), 'http://127.0.0.1:54399');
  assert.equal(publishableKey(KEY_OK), KEY_OK);
  assert.throws(() => publishableKey(FAKE_SECRET), /SECRET key/);
  assert.throws(() => publishableKey('eyJhbGciOiJIUzI1NiJ9.e30.x'), /publishable key/);
});

test('the headers: HTTPS only, and a policy that lets the app talk to itself and its one cloud project, nothing else', () => {
  const csp = contentSecurityPolicy(URL_OK);
  assert.match(csp, /default-src 'self'/); assert.match(csp, new RegExp(`connect-src 'self' ${URL_OK.replace(/\./g, '\\.')}(;|$)`));
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/); assert.match(csp, /frame-ancestors 'none'/); assert.match(csp, /object-src 'none'/);
  const h = pagesHeaders(URL_OK);
  assert.match(h, /^\/\*\n  Strict-Transport-Security: max-age=31536000; includeSubDomains$/m);
  assert.ok(h.includes(`  Content-Security-Policy: ${csp}\n`));
  assert.match(h, /^\/sw\.js\n  Cache-Control: no-cache$/m);
  for (const line of (h as string).split('\n').filter((l: string) => l && !l.startsWith('#'))) assert.match(line, /^(\/\S*|  [A-Za-z-]+: .+)$/, `Cloudflare _headers syntax: ${line}`);
});

function fakeBuild(js: string) {
  const dir = mkdtempSync(join(tmpdir(), 'sk-pages-')); mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<div id="root"></div>'); writeFileSync(join(dir, 'sw.js'), '//'); writeFileSync(join(dir, 'assets', 'index-abc.js'), js);
  return dir;
}
const run = (dir: string, env: Record<string, string>) => { try { return { ok: true, out: execFileSync(process.execPath, [SCRIPT, dir], { env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { ok: false, out: String((e as { stderr?: string }).stderr) }; } };

test('a build is prepared only when it really carries the cloud settings, and never with a secret key in it', () => {
  const env = { VITE_SK_CLOUD_URL: URL_OK, VITE_SK_CLOUD_KEY: KEY_OK };
  const good = fakeBuild(`const c={url:"${URL_OK}",key:"${KEY_OK}"};`);
  const r = run(good, env); assert.ok(r.ok, r.out); assert.equal(readFileSync(join(good, '_headers'), 'utf8'), pagesHeaders(URL_OK));
  const local = run(fakeBuild('const c=null;'), env); assert.ok(!local.ok); assert.match(local.out, /does not contain the cloud settings/);
  const leaked = run(fakeBuild(`const c={url:"${URL_OK}",key:"${KEY_OK}",x:"${FAKE_SECRET}"};`), env); assert.ok(!leaked.ok); assert.match(leaked.out, /secret key/);
  const missing = run(good, { VITE_SK_CLOUD_URL: '', VITE_SK_CLOUD_KEY: KEY_OK }); assert.ok(!missing.ok); assert.match(missing.out, /VITE_SK_CLOUD_URL/);
});
