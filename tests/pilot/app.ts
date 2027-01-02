import { expect, type Browser, type Locator, type Page, type Response } from '@playwright/test';
import type { Mailbox } from './mailbox.ts';
import { authFailure, PilotDiagnostic } from './diagnostics.ts';

export const PILOT_URL = 'https://scorekeeper-dev.pages.dev/';
export const CLOUD = 'https://wsjszsmqovapgdlqelxb.supabase.co';
export const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: true });
export const pill = (page: Page) => page.locator('.status-strip .status-pill').first();
export const saved = (page: Page) => expect(pill(page)).toHaveText('Cloud Saved', { timeout: 35_000 });
export const playing = (page: Page) => page.getByRole('region', { name: 'Score', exact: true });
export const games = (page: Page) => page.getByRole('region', { name: 'Games and sync' });
export const row = (scope: Locator, opponent: string) => scope.getByRole('listitem').filter({ hasText: opponent });
export const gameRow = (page: Page, opponent: string) => row(games(page), opponent);
export const planCard = (page: Page, opponent: string, started = false) =>
  row(page.getByRole('list', { name: started ? 'Started scheduled games' : 'Upcoming games', exact: true }), opponent);

export async function makePhone(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    timezoneId: 'UTC', locale: 'en-US', acceptDownloads: true,
  });
  const page = await context.newPage();
  let headers: { apikey: string; authorization: string } | undefined;
  page.on('request', request => {
    if (!request.url().startsWith(`${CLOUD}/rest/v1/`)) return;
    void request.allHeaders().then(h => {
      if (h.apikey && h.authorization) headers = { apikey: h.apikey, authorization: h.authorization };
    }).catch(() => {});
  });
  await page.goto(PILOT_URL);
  return {
    page, context,
    async read<T>(table: 'games' | 'game_events' | 'scheduled_games', query: Record<string, string>): Promise<T[]> {
      if (!headers) throw new Error('No signed-in Supabase request was observed.');
      const url = `${CLOUD}/rest/v1/${table}?${new URLSearchParams(query)}`;
      const response = await context.request.get(url, { headers, maxRedirects: 0, timeout: 12_000 });
      if (!response.ok()) throw new Error(`QA cloud read failed (HTTP ${response.status()}).`);
      return response.json() as Promise<T[]>;
    },
  };
}

export type Phone = Awaited<ReturnType<typeof makePhone>>;
export type Plan = { plan_id: string; started_game_id: string | null; deleted_at: string | null };
export type Game = { id: string; discarded_at: string | null };
export type Play = { id: string; at: string; action: unknown };
export type ScenarioContext = {
  a: Phone; b: Phone; team: string; teamId: string; scorer: string; third: string; mailbox: Mailbox;
  opponent: (suffix?: string) => string;
  track: (id: string) => void;
};
export type Scenario = { check: number; title: string; run: (pilot: ScenarioContext) => Promise<void> };

export async function verifyBuild(page: Page, build: string) {
  await page.getByText('About Diamond Ledger', { exact: true }).click();
  await expect(page.locator('.about-version')).toHaveText(`Version: ${build}`);
  await page.getByText('About Diamond Ledger', { exact: true }).click();
}
export async function account(page: Page) {
  const heading = page.getByRole('heading', { name: 'Account & sync', exact: true });
  const entry = button(page, /Open Account & sync$|^Sign in$/u).first();
  // On reload the account route has no header button, even while the
  // scorebook is still opening and the heading hasn't rendered yet.
  await expect(heading.or(entry).first()).toBeVisible();
  if (await heading.isVisible()) return;
  await entry.click();
  await expect(heading).toBeVisible();
}
const lastCodeRequest = new Map<string, number>();

export async function signIn(page: Page, address: string, mailbox: Mailbox, afterSubmit?: () => Promise<void>) {
  let stage = 'open the sign-in screen';
  let requestStatus: number | undefined;
  let verifyStatus: number | undefined;
  const observe = (response: Response) => {
    if (response.request().method() !== 'POST') return;
    if (response.url() === `${CLOUD}/auth/v1/otp`) requestStatus = response.status();
    if (response.url() === `${CLOUD}/auth/v1/verify`) verifyStatus = response.status();
  };
  page.on('response', observe);
  try {
    await account(page);
    const form = page.getByRole('region', { name: 'Sign in', exact: true });
    await form.getByLabel('Email', { exact: true }).fill(address);
    // Supabase throttles repeat OTP sends for one address.
    const cooldown = (lastCodeRequest.get(address) ?? 0) + 61_000 - Date.now();
    if (cooldown > 0) await new Promise(resolve => setTimeout(resolve, cooldown));
    stage = 'read the QA mailbox before requesting a code';
    const seen = await mailbox.before(address);
    const since = Date.now() - 1000;
    stage = 'request the sign-in code';
    const codeField = form.getByLabel('6-digit code');
    const alert = form.getByRole('alert');
    await button(form, 'Email me a code').click();
    lastCodeRequest.set(address, Date.now());
    await expect(codeField.or(alert).first()).toBeVisible().catch(() => { throw authFailure('request', requestStatus); });
    if (await alert.isVisible()) throw authFailure('request', requestStatus);

    stage = 'find the new sign-in code in Gmail';
    const code = await mailbox.code(address, seen, since);
    stage = 'submit the sign-in code';
    await codeField.fill(code);
    await button(form, 'Sign in').click();
    const signedIn = page.locator('.signed-in').getByText(address, { exact: true });
    await expect(signedIn.or(alert).first()).toBeVisible().catch(() => { throw authFailure('verify', verifyStatus); });
    if (await alert.isVisible()) throw authFailure('verify', verifyStatus);
    stage = 'apply the post-sign-in test conditions';
    if (afterSubmit) await afterSubmit();
  } catch (error) {
    if (error instanceof PilotDiagnostic) throw error;
    throw new PilotDiagnostic(`Could not ${stage}.`);
  } finally {
    page.off('response', observe);
  }
}
export async function signOut(page: Page) {
  await account(page);
  await confirm(page, () => button(page, 'Sign out').click(), [/sign out/iu]);
  await expect(page.getByRole('region', { name: 'Sign in', exact: true })).toBeVisible();
}
export async function home(page: Page) {
  await page.locator('a.brand').click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
}
export const teamButton = (page: Page, name: string) =>
  button(page.getByRole('list', { name: 'My Teams' }), `Open ${name}`);

export async function teamSection(page: Page, team: string, section: 'Games' | 'Access' | 'Overview') {
  await home(page);
  await teamButton(page, team).click();
  await expect(page.getByRole('heading', { name: team, exact: true })).toBeVisible();
  await button(page.getByRole('group', { name: 'Team sections' }), section).click();
}
export async function sync(page: Page) {
  await account(page);
  await button(page, 'Sync now').click();
  await expect(button(page, 'Sync now')).toBeEnabled();
}
export const scheduleDate = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

export async function schedule(pilot: ScenarioContext, opponent: string, cache = true) {
  const { a, b, team, teamId } = pilot;
  await teamSection(a.page, team, 'Games');
  await button(a.page, '+ Schedule a game').click();
  const editor = a.page.getByRole('region', { name: 'Scheduled game', exact: true });
  await editor.getByLabel('Opponent').fill(opponent);
  // Away puts the QA lineup at bat first.
  await editor.getByRole('combobox', { name: 'Home or away', exact: true }).selectOption('away');
  const date = scheduleDate();
  await editor.getByLabel('Game date').fill(date);
  await button(editor, 'Save scheduled game').click();
  await expect(planCard(a.page, opponent)).toBeVisible();
  const lookup = () => a.read<Plan>('scheduled_games', {
    select: 'plan_id,started_game_id,deleted_at', team_id: `eq.${teamId}`, opponent: `eq.${opponent}`,
  });
  await expect.poll(async () => (await lookup()).length).toBe(1);
  if (cache) {
    await sync(b.page);
    await teamSection(b.page, team, 'Games');
    await expect(button(planCard(b.page, opponent), 'Start scoring')).toBeVisible();
  }
  return { date, lookup, plan: (await lookup())[0] };
}

export async function startPlan(page: Page, opponent: string) {
  await button(planCard(page, opponent), 'Start scoring').click();
  await expect(page.getByLabel('Opponent', { exact: true })).toHaveValue(opponent);
}
export async function lineup(page: Page) {
  await button(page, 'Next · lineup →').click();
  await expect(page.getByRole('heading', { name: '2 · Lineup', exact: true })).toBeVisible();
}
export async function startScoring(page: Page) {
  await lineup(page);
  await button(page, 'Next · confirm league rules →').click();
  await button(page.getByRole('group', { name: 'ROE for this game' }), 'ROE OFF').click();
  await button(page, 'Start game →').click();
  await expect(playing(page)).toBeVisible();
}
export async function play(page: Page, outcome: 'K' | 'BB' = 'K') {
  await page.bringToFront();
  const before = (await snapshot(page))?.events.length ?? 0;
  const control = button(page, new RegExp(`^${outcome}\\b`, 'u'));
  await control.click();
  await expect.poll(async () => (await snapshot(page))?.events.length).toBe(before + 1);
}
export async function snapshot(page: Page): Promise<{ config: { id: string }; events: Play[] } | null> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('snapshots').objectStore('snapshots').get('active');
      get.onerror = () => { open.result.close(); reject(get.error); };
      get.onsuccess = () => { open.result.close(); resolve(get.result ? JSON.parse(get.result.json) : null); };
    };
  }));
}
export async function gameId(pilot: ScenarioContext) {
  await expect.poll(async () => (await snapshot(pilot.b.page))?.config.id).toBeTruthy();
  const id = (await snapshot(pilot.b.page))!.config.id;
  pilot.track(id);
  return id;
}
export const readGames = (pilot: ScenarioContext, opponent: string) =>
  pilot.a.read<Game>('games', { select: 'id,discarded_at', team_id: `eq.${pilot.teamId}`, opponent: `eq.${opponent}` });
export async function readPlays(pilot: ScenarioContext, id: string): Promise<Play[]> {
  const rows = await pilot.a.read<{ event_id: string; at: string; action: unknown }>('game_events', {
    select: 'event_id,at,action', game_id: `eq.${id}`, seq: 'gt.0', order: 'seq.asc',
  });
  return rows.map(({ event_id: id, at, action }) => ({ id, at, action }));
}

/** Verify the exact prompts before accepting any live mutation. Unexpected dialogs are dismissed. */
export async function confirm(page: Page, action: () => Promise<void>, prompts: Array<RegExp | { text: RegExp; accept: false }>) {
  const seen: boolean[] = [];
  const handle = async (dialog: import('@playwright/test').Dialog) => {
    const next = prompts[seen.length];
    const matches = next instanceof RegExp ? next.test(dialog.message()) : !!next?.text.test(dialog.message());
    seen.push(matches);
    if (matches && next instanceof RegExp) await dialog.accept(); else await dialog.dismiss();
  };
  page.on('dialog', handle);
  try {
    await action();
    await expect.poll(() => seen).toEqual(prompts.map(() => true));
  } finally {
    page.off('dialog', handle);
  }
}

export async function setRole(pilot: ScenarioContext, role: 'scorer' | 'co_captain' | 'viewer') {
  const { a, team, scorer } = pilot;
  await teamSection(a.page, team, 'Access');
  const select = a.page.getByLabel(`Role of ${scorer}`, { exact: true });
  await expect(select).toBeVisible();
  if (await select.inputValue() !== role) {
    await select.selectOption(role);
    await expect(a.page.getByText('Role changed.', { exact: true })).toBeVisible();
  }
  await expect(select).toHaveValue(role);
}
// #110 (check 10): handoff, claim, end game and the evidence reads it needs.
// The app asks again before replacing a different game in the active slot.
export const openGamePrompt = /^Open .+ on this device\? The game open now stays in Stats → Games\.$/iu;
/** Hand off scoring from Account & sync → Games in the cloud. The row must be Cloud Saved with nothing waiting. */
export async function handOff(page: Page, opponent: string) {
  await account(page);
  const entry = gameRow(page, opponent);
  await button(entry, 'Hand off scoring').click();
  await expect(entry.getByRole('status')).toHaveText('Scoring handed off. Another scorer can now score this game.');
}
/** Claim a game nobody scores from Account & sync and open it for scoring on this device. */
export async function claim(page: Page, opponent: string, id: string) {
  await sync(page);
  const active = (await snapshot(page))?.config.id;
  const click = () => button(gameRow(page, opponent), 'Score this game here').click();
  if (active && active !== id) await confirm(page, click, [openGamePrompt]);
  else await click();
  await expect(playing(page)).toBeVisible();
  await expect.poll(async () => (await snapshot(page))?.config.id).toBe(id);
}
/** End the open game with its actual score, as an umpire's decision. */
export async function endGame(page: Page) {
  await page.bringToFront();
  await button(page, 'Game ⋯').click();
  const dialog = page.getByRole('dialog');
  await button(dialog, 'End game').click();
  await dialog.getByRole('button', { name: /^Keep actual score/u }).click();
  await dialog.getByLabel(/Reason \/ umpire decision \(required\)/u).fill('QA time limit');
  await button(dialog, 'End Game').click();
  await expect(page.getByText('Final', { exact: true })).toBeVisible();
}
/** Count this page's append requests for one game (live cloud or simulated cloud). */
export function countAppends(page: Page, id: string) {
  let count = 0;
  const onRequest = (request: import('@playwright/test').Request) => {
    if (request.method() !== 'POST' || !new URL(request.url()).pathname.endsWith('/rest/v1/rpc/append_game_events')) return;
    try { if ((request.postDataJSON() as { p_game_id?: unknown } | null)?.p_game_id === id) count++; } catch { count++; } // unreadable: count it
  };
  page.on('request', onRequest);
  return { count: () => count, stop: () => page.off('request', onRequest) };
}
/** Play IDs in this device's library copy of a game, or null when the device has no copy. */
export async function libraryPlayIds(page: Page, id: string): Promise<string[] | null> {
  return page.evaluate(gameId => new Promise<string[] | null>((resolve, reject) => {
    const open = indexedDB.open('diamond-ledger-v4');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('snapshots').objectStore('snapshots').get(`game:${gameId}`);
      request.onerror = () => { db.close(); reject(request.error); };
      request.onsuccess = () => {
        db.close();
        const json = (request.result as { json?: unknown } | undefined)?.json;
        resolve(typeof json === 'string' ? (JSON.parse(json).events as Array<{ id: string }>).map(e => e.id) : null);
      };
    };
  }), id);
}
