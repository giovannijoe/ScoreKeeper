// v0.9.0 Milestone 5: the app runs under the exact Content Security Policy that Cloudflare Pages serves (scripts/deploy/pages.mjs),
// with no violation: the local-only build (connect-src 'self') and the cloud build (connect-src 'self' + its one cloud address).
import { expect, test } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gameTab, tap } from './support.ts';
import { allow, CLOUD_URL, email, LOCAL_URL, makeTeam, nextSeq, openAccount, phone, pill, signIn, SIM_URL, startFor, strikeout } from './cloud-support.ts';
// @ts-expect-error: a plain ES module without type declarations (the deploy script itself)
import { contentSecurityPolicy } from '../../scripts/deploy/pages.mjs';

/** A small proxy in front of `site` that adds the production CSP to every page (a real server, as Cloudflare is: a header added by
 *  request interception would make the browser treat the page as coming from outside this computer). Records violations too. */
async function underCsp(site: string, origin: string): Promise<{ url: string; watch: (context: BrowserContext) => Promise<() => Promise<string[]>>; close: () => Promise<void> }> {
  const csp: string = contentSecurityPolicy(origin);
  const server = createServer((req, res) => {
    const upstream = httpRequest(site + (req.url ?? '/'), { method: req.method, headers: { ...req.headers, host: new URL(site).host } }, up => {
      const headers = { ...up.headers };
      if (String(headers['content-type'] ?? '').startsWith('text/html')) headers['content-security-policy'] = csp;
      res.writeHead(up.statusCode ?? 502, headers); up.pipe(res);
    });
    upstream.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const watch = async (context: BrowserContext) => {
    await context.addInitScript(() => {
      const w = window as unknown as { __csp: string[] }; w.__csp = [];
      document.addEventListener('securitypolicyviolation', e => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    return async () => (await Promise.all(context.pages().map(p => p.evaluate(() => (window as unknown as { __csp: string[] }).__csp ?? [])))).flat();
  };
  return {
    url, watch,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

test('the local-only build runs under the production Content Security Policy with no violation', async ({ browser }) => {
  const csp = await underCsp(LOCAL_URL, 'https://abcdefghijklmnopqrst.supabase.co');
  const context = await browser.newContext({ ...phone, baseURL: csp.url });
  const violations = await csp.watch(context);
  const page = await context.newPage();
  const header = page.waitForResponse(r => r.url() === csp.url + '/');
  await page.goto(csp.url + '/');
  expect((await (await header).allHeaders())['content-security-policy']).toContain("default-src 'self'");
  await page.getByLabel('Opponent').fill('Owls'); await tap(page, 'Next · lineup →'); await tap(page, 'Next · confirm league rules →');
  await page.getByRole('group', { name: 'ROE for this game' }).getByRole('button', { name: 'ROE OFF' }).click(); await tap(page, 'Start game →');
  await strikeout(page); await expect(pill(page)).toHaveText('● Saved on this device');
  await gameTab(page, 'Box Score').click(); await gameTab(page, 'More').click();
  expect(await violations()).toEqual([]);
  await context.close(); await csp.close();
});

test('the cloud build signs in, syncs and scores under the production Content Security Policy with no violation', async ({ browser }) => {
  const csp = await underCsp(CLOUD_URL, SIM_URL);
  const context = await browser.newContext({ ...phone, baseURL: csp.url });
  const violations = await csp.watch(context);
  const page = await context.newPage();
  const header = page.waitForResponse(r => r.url() === csp.url + '/');
  await page.goto(csp.url + '/');
  expect((await (await header).allHeaders())['content-security-policy']).toContain(`connect-src 'self' ${SIM_URL}`);
  const owner = email('csp'), team = `CSP ${nextSeq()}`;
  await allow(page, owner);
  await signIn(page, owner); await makeTeam(page, team);
  await openAccount(page);
  const teams = page.getByRole('region', { name: 'Teams in the cloud' });
  const manualUpload = teams.getByRole('button', { name: 'Put this team in the cloud' });
  expect(await manualUpload.count()).toBe(0);
  await expect(teams).toContainText(`${team} · In the cloud · Captain`);
  await expect(manualUpload).toHaveCount(0);
  await startFor(page, team);
  await strikeout(page); await expect(pill(page)).toHaveText('✓ Cloud Saved');
  expect(await violations()).toEqual([]);
  await context.close(); await csp.close();
});
