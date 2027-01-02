// v0.9.0 SupabaseGateway request and error handling, against a scripted stand-in for Supabase's Data API.
// (The real server is exercised by the same contract suite in CI: tests/cloud/contract-supabase.test.ts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, memorySessionStorage } from '../../src/sync/auth.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';
import { SupabaseGateway } from '../../src/sync/supabaseGateway.ts';

const T0 = 1_800_000_000_000;
type Answer = { status: number; body?: unknown } | 'network-error';
function setup(answer: (url: string, init: RequestInit) => Answer) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init }); const a = answer(url, init);
    if (a === 'network-error') throw new TypeError('Failed to fetch');
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  };
  const store = memorySessionStorage({ accessToken: 'tok-1', refreshToken: 'ref-1', expiresAt: T0 + 3600_000, userId: 'user-1', email: 'a@example.com' });
  const auth = new AuthClient({ url: 'https://ref.supabase.co', key: 'sb_publishable_x' }, store, fetchFn, () => T0);
  return { calls, gw: new SupabaseGateway(auth, 'device-1', fetchFn), store };
}

test('writes are one server function call with the user token, the publishable key and canonical JSON', async () => {
  const { calls, gw } = setup(() => ({ status: 200, body: { ok: true, created: true, team_id: 't', row_version: 1 } }));
  await gw.createTeam('t', 'Mavs');
  assert.equal(calls[0].url, 'https://ref.supabase.co/rest/v1/rpc/create_team');
  assert.equal(calls[0].init.method, 'POST');
  const h = calls[0].init.headers as Record<string, string>;
  assert.equal(h.apikey, 'sb_publishable_x'); assert.equal(h.Authorization, 'Bearer tok-1');
  assert.equal(calls[0].init.body, '{"p_name":"Mavs","p_team_id":"t"}');
  await gw.appendEvents('g', 0, 'h0', 1, [{ id: 'e1', at: '2026-01-01T00:00:00.000Z', action: { type: 'opponentRun', amount: 1 } }], null);
  assert.equal(calls[1].init.body, '{"p_authority_epoch":1,"p_base_hash":"h0","p_device_id":"device-1","p_events":[{"action":{"amount":1,"type":"opponentRun"},"at":"2026-01-01T00:00:00.000Z","id":"e1"}],"p_expected_version":0,"p_game_id":"g","p_summary":null}');
});

test('server refusals map to forbidden, invalid and unreachable; nothing is guessed', async () => {
  const cases: [Answer, string][] = [
    [{ status: 403, body: { code: '42501', message: 'FORBIDDEN' } }, 'forbidden'],
    [{ status: 400, body: { code: '22023', message: 'INVALID: team name' } }, 'invalid'],
    [{ status: 400, body: { code: '55000', message: 'LAST_OWNER: a team needs at least one owner' } }, 'invalid'],
    [{ status: 503, body: { message: 'paused' } }, 'unreachable'],
    [{ status: 502 }, 'unreachable'],
    ['network-error', 'unreachable'],
    [{ status: 418, body: { message: 'odd' } }, 'server'],
  ];
  for (const [answer, kind] of cases) {
    const { gw } = setup(() => answer);
    await assert.rejects(gw.deleteTeam('t'), (e: unknown) => isGatewayError(e, kind as never), `${JSON.stringify(answer)} -> ${kind}`);
  }
});

test('an expired token is refreshed once and the call retried; a revoked session reports signed-out', async () => {
  let n = 0;
  const { calls, gw } = setup(url => {
    if (url.includes('/auth/v1/token')) return { status: 200, body: { access_token: 'tok-2', refresh_token: 'ref-2', expires_in: 3600, user: { id: 'user-1', email: 'a@example.com' } } };
    return ++n === 1 ? { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } } : { status: 200, body: { ok: true } };
  });
  assert.deepEqual(await gw.deleteTeam('t'), { ok: true });
  assert.equal((calls[2].init.headers as Record<string, string>).Authorization, 'Bearer tok-2');
  const revoked = setup(url => url.includes('/auth/v1/token') ? { status: 400, body: { error: 'invalid_grant' } } : { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } });
  await assert.rejects(revoked.gw.deleteTeam('t'), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.equal(revoked.store.load(), null);
});

test('reads: teams carry the caller\'s own role; ids are URL-encoded; long logs are paged in order', async () => {
  const { calls, gw } = setup(url => {
    if (url.includes('/teams?')) return { status: 200, body: [{ id: 't 1&x', name: 'A' }, { id: 't2', name: 'B' }] };
    if (url.includes('/team_members?')) return { status: 200, body: [{ team_id: 't 1&x', role: 'scorer' }] };
    if (url.includes('/game_events?')) { const after = Number(/seq=gt\.(\d+)/.exec(url)![1]); const n = Math.max(0, Math.min(1000, 1500 - after)); return { status: 200, body: Array.from({ length: n }, (_, i) => ({ seq: after + i + 1 })) }; }
    return { status: 200, body: [] };
  });
  assert.deepEqual((await gw.listTeams()).map(t => [t.id, t.role]), [['t 1&x', 'scorer']]);
  assert.match(calls.find(c => c.url.includes('/team_members?'))!.url, /user_id=eq\.user-1/);
  await gw.teamRecords('t 1&x');
  assert.ok(calls.some(c => c.url.includes('team_id=eq.t%201%26x')));
  const events = await gw.gameEvents('g', 0);
  assert.equal(events.length, 1500); assert.deepEqual(events.slice(998, 1002).map(e => e.seq), [999, 1000, 1001, 1002]);
  assert.match(calls.find(c => c.url.includes('/game_events?'))!.url, /select=seq,event_id,at,action,payload_hash,chain_hash,received_at/);
});

test('the last accepted play time reads the newest game_events row by seq with received_at only', async () => {
  const receivedAt = '2026-12-31T18:05:00.000Z';
  const { calls, gw } = setup(url => ({ status: 200, body: url.includes('/game_events?') ? [{ received_at: receivedAt }] : [] }));
  assert.equal(await gw.lastAcceptedPlayAt('g 1'), receivedAt);
  assert.equal(calls[0].url, 'https://ref.supabase.co/rest/v1/game_events?select=received_at&game_id=eq.g%201&order=seq.desc&limit=1');
  const empty = setup(() => ({ status: 200, body: [] }));
  assert.equal(await empty.gw.lastAcceptedPlayAt('g'), null);
});

test('#48: disposition reads only one game in the team and bypasses the HTTP cache', async () => {
  const disposition = { discarded_at: '2026-12-26T12:00:00Z', version: 2, head_hash: 'h2' };
  const { calls, gw } = setup(url => ({ status: 200, body: url.includes('eq.missing') ? [] : [disposition] }));
  assert.deepEqual(await gw.gameDisposition('team & one', 'game #1'), disposition);
  assert.equal(calls[0].url, 'https://ref.supabase.co/rest/v1/games?select=discarded_at,version,head_hash&team_id=eq.team%20%26%20one&id=eq.game%20%231');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(await gw.gameDisposition('team & one', 'missing'), null);
});

test('not signed in: no request is made at all', async () => {
  const calls: string[] = [];
  const auth = new AuthClient({ url: 'https://ref.supabase.co', key: 'k' }, memorySessionStorage(), async u => { calls.push(u); return new Response('{}'); });
  const gw = new SupabaseGateway(auth, 'd', async u => { calls.push(u); return new Response('{}'); });
  assert.equal(gw.userId, null);
  await assert.rejects(gw.listGames('t'), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.deepEqual(calls, []);
});


test('account switch stops old team requests and a delayed refresh cannot replace the new session', async () => {
  const initial = { accessToken: 'one', refreshToken: 'one-refresh', expiresAt: T0, userId: 'a', email: 'a@example.test' };
  const next = { accessToken: 'two', refreshToken: 'two-refresh', expiresAt: T0 + 3600_000, userId: 'b', email: 'b@example.test' };
  const store = memorySessionStorage(initial), calls: string[] = [];
  let finish!: (answer: Response) => void;
  const answer = new Promise<Response>(resolve => { finish = resolve; });
  const mock = async (url: string) => { calls.push(url); return answer; };
  const auth = new AuthClient({ url: 'https://cloud.example.test', key: 'public' }, store, mock, () => T0);
  const old = new SupabaseGateway(auth, 'device-1', mock);
  const delayed = old.createTeam('first-account-team', 'Old account');
  store.save(next);
  const rejected = assert.rejects(delayed, (e: unknown) => isGatewayError(e, 'signed-out'));
  finish(new Response(JSON.stringify({ access_token: 'new-a', refresh_token: 'new-a-refresh', user: { id: 'a' } }), { status: 200 }));
  await rejected;
  await assert.rejects(old.createTeam('queued', 'Queued'), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.deepEqual(store.load(), next);
  assert.deepEqual(calls, ['https://cloud.example.test/auth/v1/token?grant_type=refresh_token']);
});

test('v0.9.2: a server that has not had the v0.9.2 migration answers 400 for the new columns; teams and players are read without them', async () => {
  const seen: string[] = [];
  const { gw } = setup(url => {
    seen.push(url);
    if (/select=[^&]*team_type/.test(url)) return { status: 400, body: { code: '42703', message: 'column teams.team_type does not exist' } };
    if (/select=[^&]*roster_status/.test(url)) return { status: 400, body: { code: '42703', message: 'column team_players.roster_status does not exist' } };
    if (url.includes('/teams?')) return { status: 200, body: [{ id: 't1', name: 'Mavs', player_order: [], default_lineup: null, row_version: 1, created_at: 'x', updated_at: 'x' }] };
    if (url.includes('/team_members?')) return { status: 200, body: [{ team_id: 't1', role: 'owner' }] };
    return { status: 200, body: [] };
  });
  const teams = await gw.listTeams(); assert.equal(teams.length, 1); assert.equal(teams[0].team_type, undefined);
  const rec = await gw.teamRecords('t1'); assert.deepEqual(rec.players, []);
  assert.ok(seen.some(u => /select=[^&]*team_type/.test(u)) && seen.some(u => /select=id,name,player_order,default_lineup,row_version/.test(u)));
});

test('v0.9.2: any other 400 is still an error, not silently retried', async () => {
  const { gw } = setup(() => ({ status: 400, body: { code: 'PGRST100', message: 'bad filter' } }));
  await assert.rejects(gw.listTeams(), (e: unknown) => isGatewayError(e, 'server'));
});

test('v0.9.6: League Admin and ownership calls use the SQL function names and exact parameter names', async () => {
  const { calls, gw } = setup(() => ({ status: 200, body: { ok: true } }));
  await gw.transferTeamOwnership('t 1', 'new@example.com');
  assert.equal(calls[0].url, 'https://ref.supabase.co/rest/v1/rpc/transfer_team_ownership');
  assert.equal(calls[0].init.body, '{"p_email":"new@example.com","p_team_id":"t 1"}');
  await gw.adminSetTeamQuota('new@example.com', 7);
  assert.equal(calls[1].url, 'https://ref.supabase.co/rest/v1/rpc/admin_set_team_quota');
  assert.equal(calls[1].init.body, '{"p_email":"new@example.com","p_quota":7}');
  await gw.requestLeagueAdmin('Please');
  assert.equal(calls[2].url, 'https://ref.supabase.co/rest/v1/rpc/request_league_admin');
  assert.equal(calls[2].init.body, '{"p_note":"Please"}');
  await gw.accountStatus();
  assert.equal(calls[3].url, 'https://ref.supabase.co/rest/v1/rpc/account_status');
  assert.equal(calls[3].init.body, '{}');
  await gw.adminReassignTeamOwner('t1', 'other@example.com');
  assert.equal(calls[4].url, 'https://ref.supabase.co/rest/v1/rpc/admin_reassign_team_owner');
  assert.equal(calls[4].init.body, '{"p_email":"other@example.com","p_team_id":"t1"}');
  await gw.adminDecideLeagueAdminRequest(3, true);
  assert.equal(calls[5].url, 'https://ref.supabase.co/rest/v1/rpc/admin_decide_league_admin_request');
  assert.equal(calls[5].init.body, '{"p_approve":true,"p_request_id":3}');
});

test('v0.9.5: a server without owned_by still returns teams with team_type and owned_by undefined', async () => {
  const seen: string[] = [];
  const { gw } = setup(url => {
    seen.push(url);
    if (/select=[^&]*owned_by/.test(url)) return { status: 400, body: { code: '42703', message: 'column teams.owned_by does not exist' } };
    if (url.includes('/teams?')) return { status: 200, body: [{ id: 't1', name: 'Mavs', player_order: [], default_lineup: null, team_type: 'mens', row_version: 1, created_at: 'x', updated_at: 'x' }] };
    if (url.includes('/team_members?')) return { status: 200, body: [{ team_id: 't1', role: 'owner' }] };
    return { status: 200, body: [] };
  });
  const teams = await gw.listTeams();
  assert.equal(teams.length, 1);
  assert.equal(teams[0].team_type, 'mens');
  assert.equal(teams[0].owned_by, undefined);
  const teamReads = seen.filter(u => u.includes('/teams?'));
  assert.ok(teamReads.some(u => /select=[^&]*owned_by/.test(u)), 'the current v0.9.6 shape is tried first');
  assert.ok(teamReads.some(u => /select=[^&]*team_type/.test(u) && !/select=[^&]*owned_by/.test(u)), 'the v0.9.5 shape is retried without owned_by');
});
