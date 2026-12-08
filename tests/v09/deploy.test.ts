// v0.9.0 Milestone 5: the Cloudflare Pages preparation (scripts/deploy/pages.mjs) accepts only a hosted project's public settings
// and writes the security headers the live check expects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
// @ts-expect-error: a plain ES module without type declarations
import { cloudOrigin, containsSupabaseSecretKey, contentSecurityPolicy, pagesHeaders, publishableKey } from '../../scripts/deploy/pages.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/deploy/pages.mjs', import.meta.url));
const LIVE_CHECK = fileURLToPath(new URL('../../scripts/deploy/check-live.mjs', import.meta.url));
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

// The client's own guard against secret keys ships in the bundle as a regular expression whose source starts with the prefix. It is not a key.
const GUARD_ONLY = '/^sb_' + 'secret_/';
const SITE = 'https://3f2a9c1b.scorekeeper-dev.pages.dev';

test('the secret-key rule is one shared boolean: a credential matches, the client guard and the publishable key do not', () => {
  assert.equal(containsSupabaseSecretKey(FAKE_SECRET), true);
  assert.equal(containsSupabaseSecretKey(`x:"${FAKE_SECRET}"`), true);
  assert.equal(containsSupabaseSecretKey(GUARD_ONLY), false);
  assert.equal(containsSupabaseSecretKey(`if(${GUARD_ONLY}.test(k))throw 1`), false);
  assert.equal(containsSupabaseSecretKey('sb_' + 'secret_'), false);
  assert.equal(containsSupabaseSecretKey('sb_' + 'secret_short'), false);
  assert.equal(containsSupabaseSecretKey(KEY_OK), false);
  assert.equal(containsSupabaseSecretKey(undefined), false);
  for (let i = 0; i < 3; i++) assert.equal(containsSupabaseSecretKey(FAKE_SECRET), true, 'no regular-expression state is kept between calls');
});

/** A stand-in site on a real local socket. The live check runs unchanged in a child process; only name resolution and TLS are replaced:
 *  the preload below sends requests for *.pages.dev to this server and tells it whether https or http was asked for. */
type Site = { js: string; hsts?: boolean; csp?: string; swCache?: string; httpRedirect?: boolean };
async function liveCheck(site: Site) {
  const origin = cloudOrigin(URL_OK);
  const server = createServer((req, res) => {
    const https = req.headers['x-sk-scheme'] === 'https:';
    if (!https) { res.writeHead(site.httpRedirect === false ? 200 : 301, site.httpRedirect === false ? {} : { location: SITE + (req.url ?? '/') }); res.end(); return; }
    if (req.url === '/') {
      const h: Record<string, string> = { 'content-type': 'text/html', 'content-security-policy': site.csp ?? contentSecurityPolicy(origin), 'x-content-type-options': 'nosniff' };
      if (site.hsts !== false) h['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
      res.writeHead(200, h); res.end('<!doctype html><div id="root"></div><script type="module" src="/assets/index-abc.js"></script>'); return;
    }
    if (req.url === '/assets/index-abc.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(site.js); return; }
    if (req.url === '/sw.js') { res.writeHead(200, { 'cache-control': site.swCache ?? 'no-cache' }); res.end('//'); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const preload = 'const f=globalThis.fetch;globalThis.fetch=(i,o)=>{const u=new URL(String(i?.url??i));'
    + 'return u.hostname.endsWith(".pages.dev")?f("http://"+process.env.SK_TEST_UPSTREAM+u.pathname+u.search,{...o,headers:{...o?.headers,"x-sk-scheme":u.protocol}}):f(i,o)};';
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload), LIVE_CHECK, SITE, URL_OK],
      { env: { ...process.env, SK_TEST_UPSTREAM: `127.0.0.1:${(server.address() as AddressInfo).port}` }, encoding: 'utf8' });
    return { ok: true, out: stdout + stderr };
  } catch (e) { const x = e as { stdout?: string; stderr?: string }; return { ok: false, out: String(x.stdout) + String(x.stderr) }; }
  finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
const appJs = (extra: string) => `const c={url:"${URL_OK}",key:"${KEY_OK}"};${extra}`;

test('the live check accepts the shipped app, whose client guard names the secret-key prefix, and the pre-upload check agrees', async () => {
  const js = appJs(`function g(k){if(${GUARD_ONLY}.test(k))throw new Error("secret key")}`);
  const live = await liveCheck({ js });
  assert.ok(live.ok, live.out); assert.match(live.out, /Live check OK: https:\/\/3f2a9c1b\.scorekeeper-dev\.pages\.dev /); assert.doesNotMatch(live.out, /secret key/);
  const prepared = run(fakeBuild(js), { VITE_SK_CLOUD_URL: URL_OK, VITE_SK_CLOUD_KEY: KEY_OK }); assert.ok(prepared.ok, prepared.out);
});

test('a real secret key in the app is refused by the pre-upload check and by the live check, and is never printed', async () => {
  const js = appJs(`const x="${FAKE_SECRET}";`);
  const live = await liveCheck({ js });
  assert.ok(!live.ok); assert.match(live.out, /Live check FAILED/); assert.match(live.out, /the app contains a secret key/);
  const prepared = run(fakeBuild(js), { VITE_SK_CLOUD_URL: URL_OK, VITE_SK_CLOUD_KEY: KEY_OK }); assert.ok(!prepared.ok); assert.match(prepared.out, /secret key/);
  for (const out of [live.out, prepared.out]) { assert.ok(!out.includes(FAKE_SECRET)); assert.ok(!out.includes('AbCdEf0123456789')); }
});

test('the live check still requires the public key settings, headers, redirect and service-worker caching', async () => {
  assert.ok((await liveCheck({ js: appJs('') })).ok, 'the publishable key alone is accepted');
  const cases: Array<[Site, RegExp]> = [
    [{ js: 'const c=null;' }, /does not carry this project's cloud address/],
    [{ js: appJs(''), hsts: false }, /Strict-Transport-Security is missing/],
    [{ js: appJs(''), csp: "default-src *" }, /Content-Security-Policy differs/],
    [{ js: appJs(''), swCache: 'max-age=600' }, /sw\.js must be served with Cache-Control: no-cache/],
    [{ js: appJs(''), httpRedirect: false }, /plain HTTP is not redirected to HTTPS/],
  ];
  for (const [site, expected] of cases) { const r = await liveCheck(site); assert.ok(!r.ok, String(expected)); assert.match(r.out, expected); }
});
