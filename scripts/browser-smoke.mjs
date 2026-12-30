// Real-browser smoke test for Diamond Ledger v0.5 (production preview). Optional: needs Playwright + Chromium.
// Usage: npm run build && npx vite preview --port 4173 &  then  node scripts/browser-smoke.mjs
// Env: APP_URL (default http://127.0.0.1:4173/), PLAYWRIGHT_MODULE (path to playwright), CHROMIUM (executable), SHOTS (screenshot dir),
//      LEGACY_JSON (schema-2 backup seeded into the v0.1–v0.3 DB), V04_JSON (schema-3 backup seeded into the v0.4 DB, e.g. tests/fixtures/v04-schema3.json)
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const URL0 = process.env.APP_URL ?? 'http://127.0.0.1:4173/';
const SHOTS = process.env.SHOTS ?? 'browser-evidence'; mkdirSync(SHOTS, { recursive: true });
const legacyJson = process.env.LEGACY_JSON ? readFileSync(process.env.LEGACY_JSON, 'utf8') : null;
const v04Json = process.env.V04_JSON ? readFileSync(process.env.V04_JSON, 'utf8') : null;
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await context.newPage();
const pageErrors = [], consoleErrors = []; page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); }); page.on('pageerror', e => pageErrors.push(String(e)));
const overflowAt = async label => { const r = await page.evaluate(() => { const W = document.documentElement.clientWidth; return { overflow: document.documentElement.scrollWidth - W, culprits: Array.from(document.querySelectorAll('body *')).filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > W + 1 && !e.closest('.table-scroll'); }).slice(0, 5).map(e => `${e.tagName}.${e.className}`) }; }); check(`${label}: no horizontal page overflow at 360px / 200% text`, r.overflow <= 1, `overflow=${r.overflow}px ${r.culprits.join(' ')}`); };
const narrow = async (label, fn) => { await page.setViewportSize({ width: 360, height: 740 }); await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await page.waitForTimeout(200); if (fn) await fn(); await overflowAt(label); await page.evaluate(() => { document.documentElement.style.fontSize = ''; }); await page.setViewportSize({ width: 390, height: 844 }); };
const shot = async (name, fullPage = false) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
const button = (name, exact = false) => page.getByRole('button', { name, exact });
const dialogOpen = () => page.locator('role=dialog').count().then(n => n > 0);
const saved = () => page.locator('.saved-play-bar').innerText().catch(() => '');
// The app projects each scoring action only after IndexedDB settles. A fixed delay races these writes.
const tap = async name => {
  await button(name).first().click();
  await page.getByText('◌ Saving locally…', { exact: true }).waitFor({ state: 'hidden' });
};
const seed = (db, json, revision) => page.evaluate(([db, json, revision]) => new Promise((resolve, reject) => { const r = indexedDB.open(db, 1); r.onupgradeneeded = () => r.result.createObjectStore('snapshots'); r.onsuccess = () => { const tx = r.result.transaction('snapshots', 'readwrite'); tx.objectStore('snapshots').put({ revision, json }, 'active'); tx.oncomplete = () => { r.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); }; r.onerror = () => reject(r.error); }), [db, json, revision]);
const readDb = db => page.evaluate(db => new Promise(resolve => { const r = indexedDB.open(db); r.onsuccess = () => { const d = r.result; const v = d.version; if (!d.objectStoreNames.contains('snapshots')) { d.close(); resolve({ v, rec: null }); return; } const tx = d.transaction('snapshots', 'readonly'); const g = tx.objectStore('snapshots').get('active'); g.onsuccess = () => { d.close(); resolve({ v, rec: g.result ?? null }); }; }; }), db);

// 0. Earlier versions' games are found and opened read-only.
await page.goto(new URL('manifest.webmanifest', URL0).href);
if (legacyJson) await seed('diamond-ledger', legacyJson, 7);
if (v04Json) await seed('diamond-ledger-v3', v04Json, 4);
await page.goto(URL0); await page.waitForSelector('text=1 · Game');
if (v04Json) {
  check('v0.4 game detected in its own database and offered read-only', await page.getByText(/Previous-version game found in this browser \(v0\.4, schema 3\)/).isVisible());
  await button('View read-only').first().click(); await page.waitForSelector('text=Previous-version game · read-only');
  check('v0.4 game opens through the frozen v0.4 replay (no v0.5 rescoring)', await page.getByText('Us 0 — 2 Them').isVisible() && await page.getByText(/v0\.4 league-aware/).isVisible()); await shot('01-v04-readonly');
  await button('Close').click();
}
if (legacyJson) check('v0.3 game still detected read-only', await page.getByText(/v0\.1–v0\.3, schema 2/).isVisible());

// 1. Setup: one coed switch, M/F on the lineup card (required).
await page.getByLabel('Opponent').fill('Northside Owls');
check('M/F toggles hidden until the game is marked coed', await page.locator('.mf-toggle').count() === 0);
await page.getByLabel(/Coed game/).check();
await button('Next · lineup →').click(); await page.waitForSelector('text=2 · Lineup');
check('coed switch shows an M/F toggle on every lineup and bench row', await page.locator('.mf-toggle:visible').count() === 11);
await button('Next · confirm league rules →').click(); await page.waitForTimeout(150);
check('coed game cannot continue until every player is marked M or F', await page.getByText(/Coed game: tap M or F for/).isVisible());
const rows = page.locator('.mf-toggle');
for (let i = 0; i < 11; i++) await rows.nth(i).getByRole('button', { name: i < 10 && i % 2 === 1 ? 'F' : 'M', exact: true }).click();
await shot('02-setup-coed', true);
await narrow('setup screen with M/F toggles');
await button('Next · confirm league rules →').click(); await page.waitForSelector('text=3 · League rules');
await page.getByLabel('League profile').selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
await button('Edit rules').click();
check('Confirm Game: coed is a single Coed / Not coed choice carried from the lineup card', await page.getByRole('group', { name: 'Coed game' }).getByRole('button', { name: 'Coed', exact: true }).getAttribute('aria-pressed') === 'true');
check('association walk options offered (USA Softball no longer); default “She chooses”', await page.getByRole('button', { name: /She chooses: take first base or bat/ }).getAttribute('aria-pressed') === 'true' && await page.getByText('SPN Rule 10 Sec. 3').isVisible() && await page.getByRole('group', { name: 'Coed walk option' }).getByRole('button').count() === 2);
await page.getByRole('button', { name: '← Lineup' }).first().click(); await page.waitForSelector('text=2 · Lineup');
check('Back from Confirm Game keeps everything entered (opponent, coed, M/F)', await page.getByLabel('Opponent').inputValue() === 'Northside Owls' && await page.getByLabel(/Coed game/).isChecked() && await page.locator('.mf-btn.on').count() === 11);
await button('Next · confirm league rules →').click(); await page.waitForSelector('text=3 · League rules');
await page.getByLabel('League profile').selectOption({ label: 'MLS Coed · v1 · partly confirmed' });
await button('ROE OFF').click(); await shot('03-confirm-coed', true);
await button('Start game →').click(); await page.waitForSelector('text=OUR HALF');
check('lineup strip shows M/F for each batter', await page.locator('.upcoming .mf').count() === 3);

// 2. Speed: K and BB save with no confirm screen; coed choice is one tap.
await tap(/^BB/);
check('walk saves with no confirm screen', !(await dialogOpen()) && /two-base walk/.test(await saved()), await saved());
check('coed card asks the woman on deck: take first base or bat', await page.getByText(/Giovanni: take first base or bat\?/).isVisible());
await shot('04-coed-choice');
await tap(/Giovanni bats/);
check('the walked man is on second', await page.locator('.base-2').innerText().then(t => t.includes('Mike')));
await tap(/^1B/); check('single with a runner on opens Review (runner advancement is a judgment)', await dialogOpen());
check('runner moving on the hit is pre-marked “on hit” — Save is one tap', await page.getByRole('button', { name: /^Save single/ }).isEnabled());
await page.getByRole('button', { name: /^Save single/ }).click();
// The review stays open until the async local save completes. Check the resulting bases after that transition.
await page.getByRole('dialog').waitFor({ state: 'hidden' });
check('1st & 3rd after the single', await page.locator('.base-1').innerText().then(t => t.includes('Giovanni')) && await page.locator('.base-3').innerText().then(t => t.includes('Mike')));
await tap(/^K/);
check('strikeout with runners on: no confirm screen (dead ball, runners cannot move)', !(await dialogOpen()) && /strikeout/.test(await saved()), await saved());

// 3. Feedback #1 + #5: caught out, runner from 3rd scores, runner from 1st thrown out advancing → sacrifice fly; no LDP button.
check('no LDP or SF buttons on the grid', await page.getByRole('button', { name: /^LDP|^SF/ }).count() === 0);
await tap(/^Caught/); await page.waitForSelector('role=dialog');
await tap(/^Edit runners/);
check('caught-ball Review offers plain jargon for runner outs', await page.getByRole('button', { name: /Thrown out advancing/ }).count() === 2 && await page.getByRole('button', { name: /Doubled off/ }).count() === 2 && await page.getByRole('button', { name: /Left early · appeal/ }).count() === 2);
await page.getByRole('region', { name: /Mike.*on 3B/ }).getByRole('button', { name: /SAFE Home/ }).click();
await page.getByRole('region', { name: /Giovanni.*on 1B/ }).getByRole('button', { name: /Thrown out advancing/ }).click();
check('third-out time play asks whether the run crossed first', await page.getByText(/crossed…/).isVisible());
await page.getByRole('button', { name: 'Before out' }).click();
const footer = await page.locator('.review-credit').innerText();
check('footer shows SACRIFICE FLY with the RBI before saving', /SACRIFICE FLY/.test(footer) && /RBI 1/.test(footer), footer);
await shot('05-review-caught-sacfly');
await narrow('review sheet (caught ball with runner outs)');
await page.getByRole('button', { name: /^Save sacrifice fly/ }).click(); await page.waitForSelector('text=Half complete — 3 outs');
await tap(/Confirm End Half/);

// 4. Feedback #6: opponent half defaults to live, scoring above our lineup; fence HR adds runs; limit enforced.
check('opponent half opens in LIVE tracking', await page.getByRole('heading', { name: 'Opponent scoring' }).isVisible() && await page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true }).isVisible());
const order = await page.evaluate(() => { const o = document.querySelector('.opponent-score'), d = document.querySelector('.due-up'); return !!o && !!d && !!(o.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) && !document.querySelector('.field-lineup'); });
check('opponent scoring is above our lineup (our lineup is a compact “due up” line below)', order);
await shot('06-opponent-live');
await narrow('opponent live half');
await tap(/^Fence HR…/); await tap(/^Solo$/);
check('opponent solo fence HR tabulates its run', (await page.locator('.half-summary .value').nth(1).innerText()) === '1');
await tap(/^Fence HR…/); await tap(/^2-run$/);
check('opponent 2-run fence HR adds 2 more runs (3 this half)', (await page.locator('.half-summary .value').nth(1).innerText()) === '3');
await tap(/^Fence HR…/);
check('opponent at 2 must wait for us to reach 2: no HR choices, over-limit ball is an out', await page.getByRole('button', { name: /^Solo$/ }).count() === 0 && await button(/Over-limit HR → batter OUT/).isVisible());
await shot('07-opponent-limit');
await tap(/Over-limit HR → batter OUT/); await tap(/^\+ Out/); await tap(/^\+ Out/);
await page.waitForSelector('text=Half complete — 3 outs'); await tap(/Confirm End Half/);

// 5. Edit a play that saved without Review: Cancel keeps it; Save replaces it.
await tap(/^Ground out/);
check('ground out with the bases empty saves with no confirm screen, with Edit and Undo', !(await dialogOpen()) && await button('Edit', true).isVisible(), await saved());
await button('Edit', true).click(); await page.waitForSelector('role=dialog');
check('Edit reopens the saved play in Review', await page.getByText('Editing the play you just saved').isVisible());
await page.getByRole('button', { name: 'Cancel' }).first().click(); await page.waitForTimeout(250);
check('Cancel after Edit keeps the saved play (still 1 out)', (await page.locator('.half-summary .value').first().innerText()).startsWith('1/3'));
await button('Edit', true).click(); await page.waitForSelector('role=dialog'); await tap(/^Save ground out/); await page.getByRole('dialog').waitFor({ state: 'hidden' });
check('Save after Edit replaces the play (still 1 out, not 2)', (await page.locator('.half-summary .value').first().innerText()).startsWith('1/3'));
// 6. Our half: two fence HRs to 2–2 (no confirm), then the opponent may go 3–2 but never 4–2 (feedback #2/#8).
await tap(/^HR\(F\)/); check('fence HR saves with no confirm screen', !(await dialogOpen()));
await tap(/^HR\(F\)/);
check('fence count shows us 2 / opponent 2', await page.getByText(/Fence HR · Us 2 \/ Northside Owls 2/).isVisible());
// 6. Feedback #9: call the last inning from the score header.
await tap(/^Call last inning/); await page.waitForSelector('text=Call last inning');
await shot('08-last-inning');
await tap(/Next inning \(3\) is the last/);
check('last inning called in one tap from the header (no Game menu)', await page.getByText(/TOP 2 of 3 · OUR HALF · CALLED/).isVisible() && await page.getByRole('button', { name: /Last: inning 3 · change/ }).isVisible());
for (let i = 0; i < 2; i++) await tap(/^K/);
await tap(/Confirm End Half/);
await tap(/^Fence HR…/); await tap(/^Solo$/);
check('opponent may go one ahead (3–2)', await page.getByText(/Fence HR · Us 2 \/ Northside Owls 3/).isVisible());
await tap(/^Fence HR…/);
check('opponent can NOT go two ahead (4–2): blocked with the lead-limit reason', await page.getByRole('button', { name: /^Solo$/ }).count() === 0 && await page.getByText(/more than 1 ahead/).isVisible());
await tap(/^Fence HR…/);
await tap(/^\+ Run/);
check('saved bar shows the opponent action with Undo', /Opponent \+1 run/.test(await saved()), await saved());

// 7. Feedback #4: stats sheet has 2B / 3B, no LDP; SF / BB credited as expected.
await page.getByRole('navigation', { name: 'Game views' }).getByRole('button', { name: 'Box Score' }).click(); await page.waitForTimeout(200);
const stats = page.getByRole('region', { name: 'Box Score', exact: true });
await page.getByRole('button', { name: 'More columns', exact: true }).click();
// #87: PA, BB2 and the HR types live in the expanded totals; the separate breakdown disclosure is gone.
const batting = stats.getByRole('region', { name: 'Game batting totals' });
const tables = await batting.getByRole('table').all();
const headers = await batting.getByRole('columnheader').allInnerTexts();
check('stats sheet columns include 2B and 3B; LDP removed', headers.includes('2B') && headers.includes('3B') && !headers.includes('LDP'), headers.join(' '));
const row = async name => {
  const result = {};
  for (const table of tables) {
    const columns = await table.getByRole('columnheader').allInnerTexts();
    const cells = await table.getByRole('row', { name: new RegExp(`^${name}\\b`) }).getByRole('cell').allInnerTexts();
    columns.slice(1).forEach((field, i) => { result[field] = cells[i]; });
  }
  return result;
};
const alex = await row('Alex'), mike = await row('Mike');
check('line-out batter: PA 1, AB 0, SF 1, RBI 1', alex.PA === '1' && alex.AB === '0' && alex.SF === '1' && alex.RBI === '1', JSON.stringify(alex));
check('walked man: BB 1, BB2 1, AB 0', mike.BB === '1' && mike.BB2 === '1' && mike.AB === '0', JSON.stringify(mike));
await shot('09-stats', true);
await page.getByRole('navigation', { name: 'Game views' }).getByRole('button', { name: 'Scorebook' }).click(); await page.waitForTimeout(200);
check('scorebook narrative uses plain softball terms', await page.getByText(/caught out — sacrifice fly\. Mike scores on tag-up; Giovanni thrown out advancing to 2B/).isVisible());
await shot('10-scorebook', true);
await page.getByRole('navigation', { name: 'Game views' }).getByRole('button', { name: 'Score', exact: true }).click();

// 8. Durability and isolation.
async function waitForOpponent(timeout = 30_000) {
  await page.getByRole('heading', { name: 'Opponent scoring' }).waitFor({ timeout });
  await page.getByRole('region', { name: 'Score', exact: true }).getByText('Northside Owls', { exact: true }).waitFor({ timeout });
}
await page.reload(); await waitForOpponent();
check('reload restores the v0.5 game from its own database', await page.getByText(/Fence HR · Us 2 \/ Northside Owls 3/).isVisible());
const dbs = await page.evaluate(() => indexedDB.databases()); check('v0.5 uses its own diamond-ledger-v4 database', dbs.some(d => d.name === 'diamond-ledger-v4'), JSON.stringify(dbs));
if (v04Json) { const r = await readDb('diamond-ledger-v3'); check('v0.4 database untouched (version 1, identical bytes and revision)', r.v === 1 && r.rec?.json === v04Json && r.rec?.revision === 4); }
if (legacyJson) { const r = await readDb('diamond-ledger'); check('v0.1–v0.3 database untouched', r.v === 1 && r.rec?.json === legacyJson && r.rec?.revision === 7); }
const small = await page.evaluate(() => Array.from(document.querySelectorAll('button')).filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map(b => { const r = b.getBoundingClientRect(); return { t: (b.textContent ?? '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(b => b.w < 40 || b.h < 40));
check('visible buttons are at least 40×40 CSS px', small.length === 0, JSON.stringify(small));
// 9. Offline shell.
// v0.9.2: offline readiness is stated in About (observation 6), no longer in the status strip.
if (!(await page.locator('details.about').evaluate(d => d.open))) await page.locator('details.about > summary').click();
await page.waitForFunction(() => document.body.innerText.includes('Works offline: ready'), null, { timeout: 15000 }).catch(() => {});
const cached = await page.getByText(/Works offline: ready/).isVisible(); check('production offline shell cached', cached);
if (cached) { await context.setOffline(true); await page.reload(); const ok = await waitForOpponent(10000).then(() => true).catch(() => false); check('offline reload renders the saved game', ok); await context.setOffline(false); }
check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
console.log(`(console resource messages, informational: ${consoleErrors.length ? consoleErrors.join(' | ') : 'none'})`);
writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
await browser.close();
const failed = results.filter(r => !r.ok).length; console.log(`\n${results.length - failed}/${results.length} browser checks passed`); process.exit(failed ? 1 : 0);
