#!/usr/bin/env node
// v0.9.0 Milestone 5: checks a deployed ScoreKeeper over the internet (run by deploy.yml right after the upload).
// Usage: node scripts/deploy/check-live.mjs https://<id>.<project>.pages.dev https://<ref>.supabase.co
import { containsSupabaseSecretKey, contentSecurityPolicy, cloudOrigin } from './pages.mjs';

const [site, cloud] = process.argv.slice(2);
const problems = [];
const origin = cloudOrigin(cloud);
async function get(path, tries = 6) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(new URL(path, site), { redirect: 'manual' }); if (r.status < 500 || i >= tries) return r; } catch (e) { if (i >= tries) throw e; }
    await new Promise(r => setTimeout(r, 5000 * i)); // a fresh upload can take a few seconds to reach every edge
  }
}
if (!/^https:\/\/[a-z0-9.-]+\.pages\.dev$/.test(String(site))) problems.push(`not a pages.dev HTTPS address: ${site}`);
else {
  const page = await get('/');
  const html = await page.text();
  if (page.status !== 200) problems.push(`/ answered ${page.status}`);
  if (!/<div id="root">/.test(html)) problems.push('/ is not the ScoreKeeper page');
  const h = name => page.headers.get(name) ?? '';
  if (!/max-age=\d{7,}/.test(h('strict-transport-security'))) problems.push('Strict-Transport-Security is missing');
  if (h('content-security-policy') !== contentSecurityPolicy(origin)) problems.push(`Content-Security-Policy differs: ${h('content-security-policy') || 'missing'}`);
  if (h('x-content-type-options') !== 'nosniff') problems.push('X-Content-Type-Options is missing');
  const script = html.match(/src="\.?\/?(assets\/[^"]+\.js)"/)?.[1];
  if (!script) problems.push('no app script in the page');
  else { const js = await (await get('/' + script)).text(); if (!js.includes(origin)) problems.push('the app does not carry this project\'s cloud address'); if (containsSupabaseSecretKey(js)) problems.push('the app contains a secret key'); }
  const sw = await get('/sw.js');
  if (sw.status !== 200 || !/no-cache/.test(sw.headers.get('cache-control') ?? '')) problems.push('sw.js must be served with Cache-Control: no-cache');
  const http = await fetch(String(site).replace('https://', 'http://'), { redirect: 'manual' }).catch(() => null);
  if (http && !(http.status >= 300 && http.status < 400 && /^https:/.test(http.headers.get('location') ?? ''))) problems.push(`plain HTTP is not redirected to HTTPS (${http.status})`);
}
if (problems.length) { console.error('Live check FAILED:\n  - ' + problems.join('\n  - ')); process.exit(1); }
console.log(`Live check OK: ${site} serves the app over HTTPS with the security headers, for ${origin}.`);
