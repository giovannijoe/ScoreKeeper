// v0.9.0 CloudGateway contract. The SAME suite runs against the in-memory FakeCloud (tests/v09/contract-fake.test.ts, every unit run)
// and against a real local Supabase stack (tests/cloud/contract-supabase.test.ts, the CI `database` job), so the fake that the unit
// and multi-device tests rely on provably behaves like the real server. Every test uses fresh users and ids, so runs never collide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame as engineGame } from '../../src/domain/engine.ts';
import { SEED_PROFILES } from '../../src/domain/profiles.ts';
import type { GameState } from '../../src/domain/types.ts';
import { chainHashes, configHash } from '../../src/sync/canonical.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';
import type { CloudGateway, PlayerWrite } from '../../src/sync/gateway.ts';
import { downloadGame, pullTeams, pushTeam, uploadGame } from '../../src/sync/operations.ts';
import { SyncStore } from '../../src/sync/syncStore.ts';
import { exec, makeConfig, play } from '../v05/helpers.ts';
import type { Team } from '../../src/domain/teams.ts';

export interface ContractUser { userId: string; email: string; device(deviceId: string): CloudGateway }
/**
 * `teamAdmin` defaults to true: most tests only need an account that can create a team.
 * v0.9.6: `appAdmin` creates an App Admin (the real helper grants League Admin through that account,
 * never through app_metadata/allowlist state).
 */
export interface ContractEnv { name: string; newUser(label: string, opts?: { teamAdmin?: boolean; appAdmin?: boolean }): Promise<ContractUser> }

let n = 0;
const uniq = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${++n}`;
async function forbidden(p: Promise<unknown>, what: string) {
  await assert.rejects(p, (e: unknown) => isGatewayError(e, 'forbidden'), `${what} must be refused as FORBIDDEN`);
}
async function forbiddenWith(p: Promise<unknown>, what: string, re: RegExp) {
  await assert.rejects(p, (e: unknown) => isGatewayError(e, 'forbidden') && re.test((e as Error).message), `${what} must be refused as FORBIDDEN matching ${re}`);
}
async function invalid(p: Promise<unknown>, what: string, re?: RegExp) {
  await assert.rejects(p, (e: unknown) => isGatewayError(e, 'invalid') && (!re || re.test((e as Error).message)), `${what} must be refused as INVALID`);
}
function realGame(id: string, plays: number): GameState {
  const r = engineGame({ ...makeConfig(), id }); if (!r.ok) throw Error(r.error.message);
  let s = r.state; const outcomes = ['1B', '2B', 'K', 'BB', 'K', 'HR', '1B', 'K'] as const;
  for (let i = 0; i < plays; i++) s = play(s, outcomes[i % outcomes.length]);
  return s;
}
const players = (ids: string[], expected = 0): PlayerWrite[] => ids.map((id, i) => ({ player_id: id, name: `Player ${i}`, number: String(i), category: i % 2 ? 'F' : 'M', active: true, removed: false, expected_row_version: expected }));

export function runContract(env: ContractEnv): void {
  const t = (name: string, fn: () => Promise<void>) => test(`[${env.name}] ${name}`, fn);

  t('template publishing is scoped, immutable, and disabled by League Admin revocation', async () => {
    const admin = (await env.newUser('template-app', { appAdmin: true })).device('a');
    const delegateUser = await env.newUser('template-delegate'), delegate = delegateUser.device('b');
    const id = uniq('template-contract');
    const profile = { ...SEED_PROFILES[0], profileId: id };
    await forbidden(delegate.publishRuleTemplate(profile), 'unassigned publisher');
    await admin.setRuleTemplatePublisher(id, delegateUser.email, true);
    assert.deepEqual((await delegate.ruleTemplateAccess()).template_ids, [id]);
    await forbidden(delegate.publishRuleTemplate({ ...profile, profileId: uniq('template-other') }), 'wrong template scope');
    assert.deepEqual(await delegate.publishRuleTemplate(profile), { ok: true, created: true });
    assert.deepEqual(await delegate.publishRuleTemplate(profile), { ok: true, created: false });
    assert.deepEqual(await delegate.publishRuleTemplate({ ...profile, name: 'Replace prior' }), { ok: false, code: 'PROFILE_VERSION_EXISTS' });
    await admin.adminSetLeagueAdmin(delegateUser.email, false);
    assert.deepEqual((await delegate.ruleTemplateAccess()).template_ids, []);
    await forbidden(delegate.publishRuleTemplate({ ...profile, version: 2 }), 'revoked league admin');
    assert.deepEqual(await admin.publishRuleTemplate({ ...profile, version: 2 }), { ok: true, created: true });
  });

  t('ROE is a versioned team setting that can be cleared and old clients preserve it', async () => {
    const owner = (await env.newUser('roe-owner')).device('a');
    const outsider = (await env.newUser('roe-outsider')).device('b');
    const team = uniq('roe-team');
    assert.ok((await owner.createTeam(team, 'ROE Test')).ok);
    await forbidden(outsider.updateTeam(team, 1, 'ROE Test', [], null, undefined, undefined, true), 'outsider setting ROE');
    assert.ok((await owner.updateTeam(team, 1, 'ROE Test', [], null, undefined, undefined, true)).ok);
    assert.equal((await owner.listTeams()).find(t => t.id === team)?.roe_default, true);
    assert.ok((await owner.updateTeam(team, 2, 'Older client', [], null)).ok);
    assert.equal((await owner.listTeams()).find(t => t.id === team)?.roe_default, true);
    const stale = await owner.updateTeam(team, 2, 'Stale', [], null, undefined, undefined, null);
    assert.equal(stale.ok, false);
    assert.ok((await owner.updateTeam(team, 3, 'ROE Test', [], null, undefined, undefined, null)).ok);
    assert.equal((await owner.listTeams()).find(t => t.id === team)?.roe_default, null);
  });

  t('a signed-in user creates a team and becomes its owner; the id is idempotent for them and taken for anyone else', async () => {
    const a = await env.newUser('owner'), b = await env.newUser('other'); const ga = a.device('a1'), gb = b.device('b1'); const team = uniq('team');
    const created = await ga.createTeam(team, '  Mavericks ');
    assert.ok(created.ok && created.created && created.row_version === 1);
    const again = await ga.createTeam(team, 'Mavericks');
    assert.ok(again.ok && !again.created);
    assert.deepEqual(await gb.createTeam(team, 'Mine now'), { ok: false, code: 'ID_TAKEN' });
    const mine = (await ga.listTeams()).find(x => x.id === team);
    assert.equal(mine?.name, 'Mavericks'); assert.equal(mine?.role, 'owner');
    assert.equal((await gb.listTeams()).some(x => x.id === team), false, 'another user does not even see the team');
  });

  t('an outsider can neither read nor change a team\'s private records', async () => {
    const a = await env.newUser('owner'), x = await env.newUser('outsider'); const ga = a.device('a1'), gx = x.device('x1'); const team = uniq('team');
    assert.ok((await ga.createTeam(team, 'Private')).ok);
    assert.ok((await ga.savePlayers(team, players(['p1', 'p2']))).ok);
    const g = realGame(uniq('game'), 2);
    assert.ok((await ga.createGame(team, g.config)).ok);
    assert.deepEqual(await gx.teamRecords(team), { players: [], presets: [], profiles: [], plans: [] });
    assert.deepEqual(await gx.listGames(team), []);
    assert.equal(await gx.gameConfig(g.config.id), null);
    assert.deepEqual(await gx.gameEvents(g.config.id, 0), []);
    assert.equal(await gx.lastAcceptedPlayAt(g.config.id), null, 'an outsider has no last-play fact, like other game reads');
    await forbidden(gx.savePlayers(team, players(['p9'])), 'outsider roster write');
    await forbidden(gx.updateTeam(team, 1, 'Hacked', [], null), 'outsider team update');
    await forbidden(gx.savePreset(team, 'x', 0, 'X', [], []), 'outsider preset');
    await forbidden(gx.createGame(team, realGame(uniq('game'), 0).config), 'outsider game');
    await forbidden(gx.appendEvents(g.config.id, 0, configHash(g.config), 1, g.events.slice(0, 1), null), 'outsider append');
    await forbidden(gx.takeOverScoring(g.config.id, 1), 'outsider take-over');
    await forbidden(gx.discardGame(g.config.id, 0), 'outsider discard');
    await forbidden(gx.createInvitation(team, x.email, 'owner'), 'outsider inviting themself');
    await forbidden(gx.listMembers(team), 'outsider member list');
    await forbidden(gx.deleteTeam(team), 'outsider delete');
    await forbidden(gx.claimScoring('no-such-game-' + uniq('g'), 1), 'unknown game (same answer as forbidden)');
  });

  t('invitation-only membership: the code works once, only for the invited email; roles limit what members can do', async () => {
    const owner = await env.newUser('owner'), viewer = await env.newUser('viewer'), wrong = await env.newUser('wrong');
    const go = owner.device('o1'), gv = viewer.device('v1'), gw = wrong.device('w1'); const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Invite')).ok);
    const inv = await go.createInvitation(team, viewer.email.toUpperCase(), 'viewer');
    assert.ok(inv.ok); assert.match(inv.code, /^[0-9a-f]{64}$/);
    assert.equal((await gw.acceptInvitation(inv.code)).ok, false, 'someone else cannot use the code');
    assert.deepEqual(await gw.acceptInvitation(inv.code), { ok: false, code: 'INVALID_INVITATION' });
    const accepted = await gv.acceptInvitation(` ${inv.code} `);
    assert.ok(accepted.ok); assert.equal(accepted.team_id, team); assert.equal(accepted.role, 'viewer');
    assert.deepEqual(await gv.acceptInvitation(inv.code), { ok: false, code: 'INVALID_INVITATION' }, 'a used code is dead');
    assert.equal((await gv.listTeams()).find(x => x.id === team)?.role, 'viewer');
    const asViewer = await gv.listMembers(team); assert.equal(asViewer.length, 2); assert.ok(asViewer.every(m => m.email === null), 'viewers do not see emails');
    const asOwner = await go.listMembers(team); assert.ok(asOwner.some(m => m.email === viewer.email.toLowerCase()));
    await forbidden(gv.savePlayers(team, players(['p1'])), 'viewer roster write');
    await forbidden(gv.createGame(team, realGame(uniq('game'), 0).config), 'viewer game');
    await forbidden(gv.createInvitation(team, wrong.email, 'owner'), 'viewer invite');
    const second = await go.createInvitation(team, wrong.email, 'scorer'); assert.ok(second.ok);
    assert.deepEqual(await go.revokeInvitation(second.invitation_id), { ok: true });
    assert.deepEqual(await go.revokeInvitation(second.invitation_id), { ok: false, code: 'NOT_OPEN' });
    assert.deepEqual(await gw.acceptInvitation(second.code), { ok: false, code: 'INVALID_INVITATION' }, 'a revoked code is dead');
    assert.deepEqual(await go.createInvitation(team, viewer.email, 'scorer'), { ok: false, code: 'ALREADY_MEMBER' });
    assert.deepEqual(await go.changeRole(team, viewer.userId, 'scorer'), { ok: true });
    await forbidden(gv.savePlayers(team, players(['p1'])), 'a Scorer roster write (v0.9.4: Co-Captain or Captain only)');
    assert.deepEqual(await go.changeRole(team, viewer.userId, 'co_captain'), { ok: true });
    assert.ok((await gv.savePlayers(team, players(['p1']))).ok, 'promoted to Co-Captain, the teammate can edit the roster');
    // v0.9.6 (Q-17): the accountable Owner's membership is structural, so the Owner cannot leave.
    await forbiddenWith(go.leaveTeam(team), 'the accountable Owner leaving', /OWNER_MEMBERSHIP/);
    assert.deepEqual(await gv.leaveTeam(team), { ok: true });
    assert.equal((await gv.listTeams()).some(x => x.id === team), false);
  });

  t('roster, team and preset writes are version-checked per record; a repeated mutation id is answered once', async () => {
    const a = await env.newUser('owner'); const g = a.device('a1'); const team = uniq('team');
    assert.ok((await g.createTeam(team, 'Versions')).ok);
    const first = await g.savePlayers(team, players(['p1', 'p2']), '11111111-1111-4111-8111-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0'));
    assert.ok(first.ok); assert.deepEqual(first.row_versions, { p1: 1, p2: 1 });
    const stale = await g.savePlayers(team, players(['p1'], 0));
    assert.equal(stale.ok, false); assert.equal(stale.code, 'ROW_VERSION_CONFLICT');
    assert.deepEqual('conflicts' in stale ? stale.conflicts : null, [{ player_id: 'p1', row_version: 1 }]);
    const m = '22222222-2222-4222-8222-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
    const upd = await g.savePlayers(team, players(['p1'], 1), m); assert.ok(upd.ok); assert.equal(upd.row_versions.p1, 2);
    assert.deepEqual(await g.savePlayers(team, players(['p1'], 1), m), upd, 'the same mutation id after a lost response returns the first answer');
    const removed = await g.savePlayers(team, [{ ...players(['p2'], 1)[0], removed: true }]); assert.ok(removed.ok);
    const recs = await g.teamRecords(team);
    assert.equal(recs.players.find(p => p.player_id === 'p1')?.row_version, 2);
    assert.notEqual(recs.players.find(p => p.player_id === 'p2')?.removed_at, null, 'removal is soft');
    const tu = await g.updateTeam(team, 1, 'Versions 2', ['p1'], { lineup: ['p1'], bench: [] });
    assert.ok(tu.ok); assert.equal(tu.row_version, 2);
    const tStale = await g.updateTeam(team, 1, 'Old copy', [], null); assert.equal(tStale.ok, false); assert.equal(tStale.code, 'ROW_VERSION_CONFLICT');
    const p = await g.savePreset(team, 'pr1', 0, 'Lefty day', ['p1'], []); assert.ok(p.ok); assert.equal(p.row_version, 1);
    assert.equal((await g.savePreset(team, 'pr1', 0, 'Other device', [], [])).ok, false);
    const del = await g.savePreset(team, 'pr1', 1, 'Lefty day', ['p1'], [], true); assert.ok(del.ok);
    assert.notEqual((await g.teamRecords(team)).presets[0].deleted_at, null);
    await invalid(g.updateTeam(team, 2, '   ', [], null), 'blank team name');
  });

  t('league profile versions are insert-only: same content is a no-op, different content is refused', async () => {
    const a = await env.newUser('owner'); const g = a.device('a1'); const team = uniq('team');
    assert.ok((await g.createTeam(team, 'Profiles')).ok);
    const profile = { profileId: 'league-1', version: 1, name: 'Thursday', provenance: 'test', status: 'draft' as const, gameplay: {} as never, extraErrorRbi: 'inherit' as const, fieldStatus: {} as never, notes: {} };
    const first = await g.addProfileVersion(team, profile); assert.ok(first.ok && first.created);
    const again = await g.addProfileVersion(team, profile); assert.ok(again.ok && !again.created); assert.equal(again.content_hash, first.content_hash);
    assert.deepEqual(await g.addProfileVersion(team, { ...profile, name: 'Changed' }), { ok: false, code: 'PROFILE_VERSION_EXISTS' });
    assert.equal(first.content_hash, configHash(profile as never), 'the profile hash uses the same canonical JSON');
  });

  t('v0.9.2 team admins: only a team admin creates teams; an invited person joins a team that already exists and sees its name and role first', async () => {
    const admin = await env.newUser('admin'), plain = await env.newUser('plain', { teamAdmin: false }), stranger = await env.newUser('stranger', { teamAdmin: false });
    const ga = admin.device('a1'), gp = plain.device('p1'), gs = stranger.device('s1'); const team = uniq('team');
    assert.deepEqual(await ga.canCreateTeams(), { ok: true, can_create_teams: true });
    assert.deepEqual(await gp.canCreateTeams(), { ok: true, can_create_teams: false });
    const refused = await gp.createTeam(uniq('team'), 'Not allowed'); assert.ok(!refused.ok && refused.code === 'NOT_TEAM_ADMIN');
    assert.ok((await ga.createTeam(team, 'Mavericks')).ok);
    const inv = await ga.createInvitation(team, plain.email, 'scorer'); assert.ok(inv.ok);
    assert.deepEqual(await gs.invitationPreview(inv.code), { ok: false, code: 'INVALID_INVITATION' }, 'a code addressed to someone else shows nothing');
    assert.deepEqual(await gp.invitationPreview('not-a-real-code'), { ok: false, code: 'INVALID_INVITATION' });
    const seen = await gp.invitationPreview(` ${inv.code} `); assert.ok(seen.ok); assert.equal(seen.team_name, 'Mavericks'); assert.equal(seen.role, 'scorer');
    assert.equal((await gp.listTeams()).some(x => x.id === team), false, 'looking at an invitation joins nothing');
    assert.ok((await gp.acceptInvitation(inv.code)).ok);
    assert.deepEqual(await gp.invitationPreview(inv.code), { ok: false, code: 'INVALID_INVITATION' }, 'a used invitation previews as invalid');
    const again = await gp.createTeam(uniq('team'), 'Still not allowed'); assert.ok(!again.ok && again.code === 'NOT_TEAM_ADMIN', 'joining a team does not make anyone a team admin');
    const mine = await ga.createTeam(team, 'Mavericks'); assert.ok(mine.ok && !mine.created, 'the admin\'s own retry stays an idempotent success');
  });

  t('v0.9.2 league profiles: a team owner writes custom profiles; a scorer cannot; a built-in profile id is never written', async () => {
    const o = await env.newUser('owner'), s = await env.newUser('scorer'); const go = o.device('o1'), gs = s.device('s1'); const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Profiles')).ok);
    const inv = await go.createInvitation(team, s.email, 'scorer'); assert.ok(inv.ok); assert.ok((await gs.acceptInvitation(inv.code)).ok);
    const profile = { profileId: 'custom-1', version: 1, name: 'Mine', provenance: 'test', status: 'draft' as const, gameplay: {} as never, extraErrorRbi: 'inherit' as const, fieldStatus: {} as never, notes: '' } as never;
    await forbidden(gs.addProfileVersion(team, profile), 'a scorer adding a league profile');
    assert.ok((await go.addProfileVersion(team, profile)).ok);
    assert.deepEqual(await go.addProfileVersion(team, { ...(profile as object), profileId: 'seed-whitby', version: 9 } as never), { ok: false, code: 'BUILT_IN_PROFILE' });
    assert.equal((await go.teamRecords(team)).profiles.length, 1);
  });

  t('v0.9.2 roster status and team type: stored, returned, and left alone by a write that does not mention them', async () => {
    const o = await env.newUser('owner'); const g = o.device('o1'); const team = uniq('team');
    assert.ok((await g.createTeam(team, 'Statuses')).ok);
    const base = (id: string, name: string, extra: Partial<PlayerWrite> = {}): PlayerWrite => ({ player_id: id, name, number: '', category: null, active: true, removed: false, expected_row_version: 0, ...extra });
    const callUp = { ...base('r1', 'Ann', { roster_status: 'call_up', active: false }), imported_player_ids: ['unconfirmed'] };
    const saved = await g.savePlayers(team, [callUp, base('r2', 'Bo')]); assert.ok(saved.ok);
    let rows = new Map((await g.teamRecords(team)).players.map(p => [p.player_id, p]));
    assert.deepEqual(rows.get('r1')?.imported_player_ids, [], 'a roster write cannot confirm an imported ID');
    assert.equal(rows.get('r1')?.roster_status, 'call_up'); assert.equal(rows.get('r1')?.active, true, 'a call-up is active: the status wins over the flag');
    assert.equal(rows.get('r2')?.roster_status ?? null, null, 'a player saved without a status has none');
    assert.ok((await g.savePlayers(team, [base('r1', 'Ann 2', { expected_row_version: 1 })])).ok);
    rows = new Map((await g.teamRecords(team)).players.map(p => [p.player_id, p]));
    assert.equal(rows.get('r1')?.roster_status, 'call_up', 'a write that only says active keeps the call-up');
    assert.ok((await g.savePlayers(team, [base('r1', 'Ann 2', { active: false, expected_row_version: 2 })])).ok);
    rows = new Map((await g.teamRecords(team)).players.map(p => [p.player_id, p]));
    assert.equal(rows.get('r1')?.roster_status ?? null, null); assert.equal(rows.get('r1')?.active, false);
    assert.ok((await g.savePlayers(team, [base('r2', 'Bo', { roster_status: 'inactive', expected_row_version: 1 })])).ok);
    assert.equal((await g.teamRecords(team)).players.find(p => p.player_id === 'r2')?.active, false, 'inactive sets active to false');
    await invalid(g.savePlayers(team, [base('r2', 'Bo', { roster_status: 'bench' as never, expected_row_version: 2 })]), 'bench is a game-day choice, not a roster status');
    const typed = await g.updateTeam(team, 1, 'Statuses', ['r1', 'r2'], null, undefined, 'coed'); assert.ok(typed.ok); assert.equal(typed.row_version, 2);
    assert.equal((await g.listTeams()).find(x => x.id === team)?.team_type, 'coed');
    const plain = await g.updateTeam(team, 2, 'Statuses', ['r1', 'r2'], null); assert.ok(plain.ok);
    assert.equal((await g.listTeams()).find(x => x.id === team)?.team_type, 'coed', 'an update that does not name a type leaves it');
    await invalid(g.updateTeam(team, 3, 'Statuses', ['r1', 'r2'], null, undefined, 'mixed' as never), 'an unknown team type');
  });

  t('game appends: version-checked, hash-chained, idempotent on retry; reused ids, stale bases and gaps are refused', async () => {
    const a = await env.newUser('scorer'); const g = a.device('dev-a'); const team = uniq('team');
    assert.ok((await g.createTeam(team, 'Games')).ok);
    const s = realGame(uniq('game'), 5), id = s.config.id, h = chainHashes(s.config, s.events);
    const c = await g.createGame(team, s.config);
    assert.ok(c.ok && c.created); assert.equal(c.config_hash, h[0]); assert.equal(c.version, 0); assert.equal(c.authority_epoch, 1);
    assert.equal(c.scorer_user_id, a.userId); assert.equal(c.scorer_device_id, 'dev-a');
    const again = await g.createGame(team, s.config); assert.ok(again.ok && !again.created, 'creating the same game again is a no-op');
    const b1 = await g.appendEvents(id, 0, h[0], 1, s.events.slice(0, 3), null);
    assert.ok(b1.ok); assert.equal(b1.appended, 3); assert.equal(b1.reached_version, 3); assert.equal(b1.reached_hash, h[3]);
    const retry = await g.appendEvents(id, 0, h[0], 1, s.events.slice(0, 3), null);
    assert.ok(retry.ok); assert.equal(retry.appended, 0); assert.equal(retry.skipped, 3); assert.equal(retry.reached_hash, h[3], 'C1: a retry after a lost response changes nothing');
    const overlap = await g.appendEvents(id, 2, h[2], 1, s.events.slice(2, 5), { status: 'active', us: 1, them: 0, result: null });
    assert.ok(overlap.ok); assert.equal(overlap.skipped, 1); assert.equal(overlap.appended, 2); assert.equal(overlap.reached_hash, h[5]);
    const changed = { ...s.events[4], at: '2026-01-01T00:00:00.000Z' };
    const reused = await g.appendEvents(id, 4, h[4], 1, [changed], null); assert.equal(reused.ok, false); assert.equal(reused.code, 'EVENT_ID_REUSED');
    const gap = await g.appendEvents(id, 9, h[0], 1, s.events.slice(0, 1), null); assert.equal(gap.ok, false); assert.equal(gap.code, 'VERSION_CONFLICT');
    const wrongBase = await g.appendEvents(id, 3, h[2], 1, s.events.slice(3, 4), null); assert.equal(wrongBase.ok, false); assert.equal(wrongBase.code, 'DIVERGED');
    const other = realGame(uniq('game'), 6);
    const dup = await g.appendEvents(id, 5, h[5], 1, [{ ...other.events[5], id: s.events[0].id }], null); assert.equal(dup.ok, false); assert.equal(dup.code, 'DUPLICATE');
    await invalid(g.appendEvents(id, 5, h[5], 1, [{ id: uniq('u'), at: '2026-01-01T00:00:00Z', action: { type: 'undo', targetId: s.events[0].id } }], null), 'undo of an older unit', /undo/);
    const rows = await g.gameEvents(id, 0);
    assert.deepEqual(rows.map(r => r.event_id), s.events.map(e => e.id)); assert.deepEqual(rows.map(r => r.chain_hash), h.slice(1));
    const listed = (await g.listGames(team)).find(x => x.id === id); assert.equal(listed?.version, 5); assert.equal(listed?.us, 1);
  });

  t('v0.9.3 courtesy runners: a courtesy-runner play is stored, and a teammate replays the game with the run credited to the player who reached, not the courtesy runner', async () => {
    const owner = await env.newUser('owner'), mate = await env.newUser('viewer');
    const { installed } = await syncStores();
    const teamId = uniq('team'), ctxA = { gateway: owner.device('phone-a'), store: installed('a'), userId: owner.userId };
    assert.ok((await ctxA.gateway.createTeam(teamId, 'Courtesy')).ok);
    const created = engineGame({ ...makeConfig({ gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) }), id: uniq('game') });
    if (!created.ok) throw Error(created.error.message);
    let s = play(created.state, '1B');
    s = exec(s, { type: 'courtesyRunner', runnerId: s.view.bases[1]!.id, playerId: 'p10' });
    s = play(s, 'HR');
    const up = await uploadGame(ctxA, teamId, s); assert.equal(up.kind, 'cloud-saved'); assert.equal(up.kind === 'cloud-saved' && up.version, 3);
    const inv = await ctxA.gateway.createInvitation(teamId, mate.email, 'viewer'); assert.ok(inv.ok);
    const ctxB = { gateway: mate.device('phone-b'), store: installed('b'), userId: mate.userId };
    assert.ok((await ctxB.gateway.acceptInvitation(inv.code)).ok);
    const seen = await downloadGame(ctxB, teamId, s.config.id);
    assert.equal(seen.state.view.stats.p0.R, 1, 'the run is credited to the player who reached'); assert.equal(seen.state.view.stats.p10.R, 0, 'not the courtesy runner');
    assert.deepEqual(seen.state.view.stats, s.view.stats, 'the teammate replays identical statistics');
  });
  t('#45 lineup changes: a moved slot and a late arrival are stored, and a teammate replays the same batting order', async () => {
    const owner = await env.newUser('owner'), mate = await env.newUser('viewer');
    const { installed } = await syncStores();
    const teamId = uniq('team'), ctxA = { gateway: owner.device('phone-a'), store: installed('a'), userId: owner.userId };
    assert.ok((await ctxA.gateway.createTeam(teamId, 'Lineup')).ok);
    const created = engineGame({ ...makeConfig(), id: uniq('game') });
    if (!created.ok) throw Error(created.error.message);
    let s = play(created.state, 'K');
    s = exec(s, { type: 'lineupMove', slotId: 's1', position: 10 });
    s = exec(s, { type: 'lineupAdd', slotId: 'late-p10', playerId: 'p10' });
    s = play(s, 'K');
    const up = await uploadGame(ctxA, teamId, s); assert.equal(up.kind, 'cloud-saved'); assert.equal(up.kind === 'cloud-saved' && up.version, 4);
    const inv = await ctxA.gateway.createInvitation(teamId, mate.email, 'viewer'); assert.ok(inv.ok);
    const ctxB = { gateway: mate.device('phone-b'), store: installed('b'), userId: mate.userId };
    assert.ok((await ctxB.gateway.acceptInvitation(inv.code)).ok);
    const seen = await downloadGame(ctxB, teamId, s.config.id);
    assert.deepEqual(seen.state.view.order, s.view.order, 'the teammate replays the same in-game batting order');
    assert.equal(seen.state.view.cursor, s.view.cursor, 'and the same batter is due');
    assert.deepEqual(seen.state.view.stats, s.view.stats, 'the teammate replays identical statistics');
  });

  t('v1.1 opponent-run correction (B-227): the holder corrects a Final game that stays Final; a teammate replays the corrected score and result', async () => {
    const owner = await env.newUser('owner'), mate = await env.newUser('viewer');
    const { installed } = await syncStores();
    const teamId = uniq('team'), ctxA = { gateway: owner.device('phone-a'), store: installed('a'), userId: owner.userId };
    assert.ok((await ctxA.gateway.createTeam(teamId, 'Correction')).ok);
    const created = engineGame({ ...makeConfig({ innings: 1 }), id: uniq('game') });
    if (!created.ok) throw Error(created.error.message);
    // One inning, we are away: 1 run in the top, then they walk off with 2 in the bottom.
    let s = play(created.state, 'HR'); for (let i = 0; i < 3; i++) s = play(s, 'K');
    s = exec(s, { type: 'endHalf', reason: 'three-outs' });
    if (s.view.opponentMode !== 'live') s = exec(s, { type: 'opponentMode', mode: 'live' });
    s = exec(exec(s, { type: 'opponentRun', amount: 1 }), { type: 'opponentRun', amount: 1 }); s = exec(s, { type: 'endHalf', reason: 'walkoff' });
    assert.equal(s.view.status, 'complete');
    const first = await uploadGame(ctxA, teamId, s); assert.equal(first.kind, 'cloud-saved');
    const fixed = exec(s, { type: 'opponentRunsCorrection', inning: 1, runs: 1, note: 'second run not scored' });
    const up = await uploadGame(ctxA, teamId, fixed); assert.equal(up.kind, 'cloud-saved'); assert.equal(up.kind === 'cloud-saved' && up.version, fixed.events.length);
    const listed = (await ctxA.gateway.listGames(teamId)).find(x => x.id === s.config.id);
    assert.equal(listed?.status, 'complete', 'still Final'); assert.equal(listed?.them, 1);
    const inv = await ctxA.gateway.createInvitation(teamId, mate.email, 'viewer'); assert.ok(inv.ok);
    const ctxB = { gateway: mate.device('phone-b'), store: installed('b'), userId: mate.userId };
    assert.ok((await ctxB.gateway.acceptInvitation(inv.code)).ok);
    const seen = await downloadGame(ctxB, teamId, s.config.id);
    assert.deepEqual(seen.state.view.control.ended?.official, { us: 1, opponent: 1 }, 'the teammate replays the corrected official score');
    assert.equal(seen.state.view.innings[0].opponent, 1);
    assert.deepEqual(seen.state.events.slice(0, s.events.length), s.events, 'the corrected entries are still in the log');
  });
  t('one scoring device per game: take-over, release and claim move the authority; the old device is refused', async () => {
    const owner = await env.newUser('owner'), mate = await env.newUser('scorer'); const team = uniq('team');
    const oa = owner.device('owner-phone'), ob = owner.device('owner-tablet'), m = mate.device('mate-phone');
    assert.ok((await oa.createTeam(team, 'Authority')).ok);
    const inv = await oa.createInvitation(team, mate.email, 'scorer'); assert.ok(inv.ok); assert.ok((await m.acceptInvitation(inv.code)).ok);
    const s = realGame(uniq('game'), 4), id = s.config.id, h = chainHashes(s.config, s.events);
    assert.ok((await oa.createGame(team, s.config)).ok);
    assert.ok((await oa.appendEvents(id, 0, h[0], 1, s.events.slice(0, 2), null)).ok);
    const notHolder = await ob.appendEvents(id, 2, h[2], 1, s.events.slice(2, 3), null); assert.equal(notHolder.ok, false); assert.equal(notHolder.code, 'AUTHORITY');
    assert.deepEqual(await m.claimScoring(id, 1).then(r => r.ok ? 'ok' : r.code), 'AUTHORITY_HELD');
    await forbidden(m.takeOverScoring(id, 1), 'a scorer taking over another user\'s game');
    const took = await ob.takeOverScoring(id, 1); assert.ok(took.ok); assert.equal(took.authority_epoch, 2); assert.equal(took.scorer_device_id, 'owner-tablet');
    const stale = await oa.appendEvents(id, 2, h[2], 1, s.events.slice(2, 3), null); assert.equal(stale.ok, false); assert.equal(stale.code, 'AUTHORITY', 'C4: the old device is refused even with the right version');
    const oldEpoch = await ob.appendEvents(id, 2, h[2], 1, s.events.slice(2, 3), null); assert.equal(oldEpoch.ok, false); assert.equal(oldEpoch.code, 'AUTHORITY', 'the epoch is checked too, not only the device');
    assert.ok((await ob.appendEvents(id, 2, h[2], 2, s.events.slice(2, 3), null)).ok);
    assert.equal((await ob.releaseScoring(id, 2, 2)).ok, false, 'release needs every play uploaded (expected version = cloud version)');
    assert.ok((await ob.releaseScoring(id, 2, 3)).ok);
    const claimed = await m.claimScoring(id, 2); assert.ok(claimed.ok && claimed.claimed); assert.equal(claimed.authority_epoch, 3);
    assert.ok((await m.appendEvents(id, 3, h[3], 3, s.events.slice(3, 4), null)).ok, 'the teammate who claimed it scores next');
    const ownerAgain = await ob.appendEvents(id, 4, h[4], 2, s.events.slice(0, 1), null); assert.equal(ownerAgain.ok, false); assert.equal(ownerAgain.code, 'AUTHORITY');
  });

  t('v0.9.4 roles: a Co-Captain edits the roster, lineups and team; a Scorer only scores; a Co-Captain cannot invite, change roles or share profiles', async () => {
    const o = await env.newUser('captain'), k = await env.newUser('cocaptain'), sc = await env.newUser('scorer'); const team = uniq('team');
    const go = o.device('o1'), gk = k.device('k1'), gs = sc.device('s1');
    assert.ok((await go.createTeam(team, 'Roles')).ok);
    for (const [who, role] of [[k, 'co_captain'], [sc, 'scorer']] as const) {
      const inv = await go.createInvitation(team, who.email, role); assert.ok(inv.ok);
      const joined = await who.device('join').acceptInvitation(inv.code); assert.ok(joined.ok); assert.equal(joined.role, role);
    }
    assert.equal((await gk.listTeams()).find(x => x.id === team)?.role, 'co_captain');
    assert.ok((await gk.savePlayers(team, players(['p1', 'p2']))).ok, 'a Co-Captain saves the roster');
    assert.ok((await gk.savePreset(team, 'pre-1', 0, 'Lefties', ['p1'], ['p2'])).ok, 'a Co-Captain saves a lineup');
    const upd = await gk.updateTeam(team, 1, 'Roles', ['p1', 'p2'], { lineup: ['p2', 'p1'], bench: [] }); assert.ok(upd.ok && upd.row_version === 2, 'a Co-Captain updates the team');
    await forbidden(gs.savePlayers(team, players(['p3'])), 'a Scorer roster write');
    await forbidden(gs.savePreset(team, 'pre-2', 0, 'Mine', ['p1'], []), 'a Scorer lineup write');
    await forbidden(gs.updateTeam(team, 2, 'Renamed', ['p1'], null), 'a Scorer team write');
    assert.ok((await gs.createGame(team, realGame(uniq('game'), 0).config)).ok, 'a Scorer still creates games');
    await forbidden(gk.createInvitation(team, uniq('x') + '@example.com', 'viewer'), 'a Co-Captain invitation');
    await forbidden(gk.changeRole(team, sc.userId, 'viewer'), 'a Co-Captain role change');
    await forbidden(gk.deleteTeam(team), 'a Co-Captain deleting the team');
    assert.ok((await gk.listMembers(team)).every(m => m.email === null), 'a Co-Captain does not see emails');
    const profile = { profileId: uniq('custom'), version: 1, name: 'Mine', provenance: 'test', status: 'draft' as const, gameplay: {} as never, extraErrorRbi: 'inherit' as const, fieldStatus: {} as never, notes: '' } as never;
    await forbidden(gk.addProfileVersion(team, profile), 'a Co-Captain sharing a league profile');
    assert.ok((await go.changeRole(team, sc.userId, 'co_captain')).ok, 'the Captain promotes the Scorer');
    assert.ok((await gs.savePlayers(team, players(['p3']))).ok, 'now a Co-Captain, they edit the roster');
    await invalid(go.changeRole(team, sc.userId, 'captain' as never), 'an unknown role');
  });

  t('v0.9.4 discard and final games: a Co-Captain discards for the team; a Final game is never claimed, taken over or silently reopened; reopening is logged', async () => {
    const o = await env.newUser('captain'), k = await env.newUser('cocaptain'), sc = await env.newUser('scorer'), sc2 = await env.newUser('scorer2'); const team = uniq('team');
    const go = o.device('o1'), gk = k.device('k1'), gs = sc.device('s1'), gs2 = sc2.device('s2');
    assert.ok((await go.createTeam(team, 'Final')).ok);
    for (const [who, role] of [[k, 'co_captain'], [sc, 'scorer'], [sc2, 'scorer']] as const) {
      const inv = await go.createInvitation(team, who.email, role); assert.ok(inv.ok); assert.ok((await who.device('join').acceptInvitation(inv.code)).ok);
    }
    const a = realGame(uniq('game'), 2), b = realGame(uniq('game'), 3); const hb = chainHashes(b.config, b.events);
    assert.ok((await gs.createGame(team, a.config)).ok); assert.ok((await gs.createGame(team, b.config)).ok);
    await forbidden(gs2.discardGame(a.config.id, 0), 'a Scorer who does not hold the game discarding it');
    const gone = await gk.discardGame(a.config.id, 0); assert.ok(gone.ok && gone.discarded, 'a Co-Captain discards it for the team');
    await forbidden(gk.undiscardGame(a.config.id), 'a Co-Captain restoring a game');
    assert.ok((await go.undiscardGame(a.config.id)).ok, 'the Captain restores it');
    // b: finished, then corrected, then an attempt to reopen it through an append.
    assert.ok((await gs.appendEvents(b.config.id, 0, hb[0], 1, b.events.slice(0, 2), { status: 'complete', us: 1, them: 0, result: 'W' })).ok);
    const kept = await gs.appendEvents(b.config.id, 2, hb[2], 1, b.events.slice(2, 3), { status: 'complete', us: 2, them: 0, result: 'W' });
    assert.ok(kept.ok && kept.status === 'complete', 'the holder may append a correction that keeps it Final');
    const reopenByAppend = await gs.appendEvents(b.config.id, 3, hb[3], 1, a.events.slice(0, 1), { status: 'active', us: 2, them: 0, result: null });
    assert.equal(reopenByAppend.ok, false); assert.equal(!reopenByAppend.ok && reopenByAppend.code, 'GAME_COMPLETE', 'an append cannot turn a Final game back to active');
    assert.ok((await gs.releaseScoring(b.config.id, 1, 3)).ok);
    const claim = await gs2.claimScoring(b.config.id, 1); assert.equal(!claim.ok && claim.code, 'GAME_COMPLETE', 'nobody claims a Final game');
    const take = await go.takeOverScoring(b.config.id, 1); assert.equal(!take.ok && take.code, 'GAME_COMPLETE', 'not even the Captain takes it over');
    await forbidden(gs.reopenGame(b.config.id, 3), 'a Scorer reopening a Final game');
    const stale = await gk.reopenGame(b.config.id, 2); assert.equal(!stale.ok && stale.code, 'VERSION_CONFLICT');
    const reopened = await gk.reopenGame(b.config.id, 3); assert.ok(reopened.ok && reopened.reopened && reopened.status === 'active', 'a Co-Captain reopens it');
    assert.ok(reopened.ok && typeof reopened.reopened_at === 'string', 'and the game records when');
    const row = (await go.listGames(team)).find(x => x.id === b.config.id); assert.equal(row?.status, 'active'); assert.equal(typeof row?.reopened_at, 'string');
    const again = await gs2.claimScoring(b.config.id, 1); assert.ok(again.ok && again.claimed, 'once reopened, a Scorer claims it as usual');
  });

  t('discard is soft and version-checked; only an owner restores; appends to a discarded game are refused', async () => {
    const owner = await env.newUser('owner'), viewer = await env.newUser('viewer'); const team = uniq('team');
    const o = owner.device('o1'), v = viewer.device('v1');
    assert.ok((await o.createTeam(team, 'Discard')).ok);
    const inv = await o.createInvitation(team, viewer.email, 'viewer'); assert.ok(inv.ok); assert.ok((await v.acceptInvitation(inv.code)).ok);
    const s = realGame(uniq('game'), 2), id = s.config.id, h = chainHashes(s.config, s.events);
    assert.ok((await o.createGame(team, s.config)).ok); assert.ok((await o.appendEvents(id, 0, h[0], 1, s.events.slice(0, 1), null)).ok);
    assert.equal((await o.discardGame(id, 0)).ok, false, 'discard is version-checked');
    const d = await o.discardGame(id, 1); assert.ok(d.ok); assert.equal(d.discarded, true);
    const blocked = await o.appendEvents(id, 1, h[1], 1, s.events.slice(1, 2), null); assert.equal(blocked.ok, false); assert.equal(blocked.code, 'DISCARDED');
    await forbidden(v.undiscardGame(id), 'viewer restore');
    const u = await o.undiscardGame(id); assert.ok(u.ok); assert.equal(u.discarded, false);
    assert.ok((await o.appendEvents(id, 1, h[1], 1, s.events.slice(1, 2), null)).ok);
  });

  t('v1.3.3 (Requirement 14, D-91 (5)): a Captain reads a team-discarded game\'s row, scorebook and plays for the preview before Restore', async () => {
    const owner = await env.newUser('owner'); const team = uniq('team');
    const o = owner.device('o1');
    assert.ok((await o.createTeam(team, 'Preview')).ok);
    const s = realGame(uniq('game'), 3), id = s.config.id, h = chainHashes(s.config, s.events);
    assert.ok((await o.createGame(team, s.config)).ok);
    assert.ok((await o.appendEvents(id, 0, h[0], 1, s.events.slice(0, 3), { status: 'complete', us: 1, them: 0, result: 'W' })).ok);
    assert.ok((await o.discardGame(id, 3)).ok);
    const row = (await o.listGames(team)).find(r => r.id === id);
    assert.ok(row?.discarded_at, 'the team list still holds the discarded row');
    const head = await o.gameDisposition(team, id);
    assert.ok(head?.discarded_at, 'its disposition says discarded'); assert.equal(head?.version, 3);
    assert.equal((await o.gameConfig(id))?.id, id, 'the Captain reads its scorebook');
    const plays = await o.gameEvents(id, 0);
    assert.deepEqual(plays.map(p => p.seq), [1, 2, 3], 'and every play, in order');
    assert.deepEqual(plays.map(p => p.chain_hash), h.slice(1, 4), 'with the chain the Server accepted');
  });

  t('the last accepted play time is the newest game_events.received_at and an authority change does not alter it', async () => {
    const owner = await env.newUser('last-play-owner');
    const go = owner.device('last-play-phone');
    const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Last Play')).ok);
    const s = realGame(uniq('game'), 2), id = s.config.id, h = chainHashes(s.config, s.events);
    assert.ok((await go.createGame(team, s.config)).ok);
    assert.equal(await go.lastAcceptedPlayAt(id), null, 'a game with no accepted events has no time');
    assert.ok((await go.appendEvents(id, 0, h[0], 1, s.events, null)).ok);
    const rows = await go.gameEvents(id, 0);
    assert.ok(rows.length > 0);
    const lastPlay = await go.lastAcceptedPlayAt(id);
    assert.equal(lastPlay, rows[rows.length - 1].received_at);
    const took = await go.takeOverScoring(id, 1);
    assert.ok(took.ok);
    assert.equal(await go.lastAcceptedPlayAt(id), lastPlay, 'the authority action changed the game row, not the accepted event');
  });

  t('definition of done 1, 2, 3, 5 and 6: a roster and a scored game reach an authorized teammate intact; an outsider sees nothing', async () => {
    const owner = await env.newUser('owner'), mate = await env.newUser('viewer'), outsider = await env.newUser('outsider');
    const { installed } = await syncStores();
    const teamId = uniq('team');
    const ctxA = { gateway: owner.device('phone-a'), store: installed('a'), userId: owner.userId };
    const team: Team = { teamId, name: 'Mavericks', createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
      players: [{ id: 'p0', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'p1', name: 'Bob', number: '12', active: true }, { id: 'p2', name: 'Cy', number: '', active: false }],
      defaultLineup: { lineup: ['p1', 'p0'], bench: [] }, presets: [{ id: 'pre-1', name: 'Playoffs', lineup: ['p0', 'p1'], bench: [] }] };
    const pushed = await pushTeam(ctxA, team); assert.equal(pushed.kind, 'cloud-saved');
    assert.deepEqual(await pushTeam(ctxA, team), { kind: 'cloud-saved', sent: 0 }, 'nothing unchanged is re-sent');
    const inv = await ctxA.gateway.createInvitation(teamId, mate.email, 'viewer'); assert.ok(inv.ok);
    const ctxB = { gateway: mate.device('phone-b'), store: installed('b'), userId: mate.userId };
    assert.ok((await ctxB.gateway.acceptInvitation(inv.code)).ok);
    const pulled = (await pullTeams(ctxB)).find(x => x.team.teamId === teamId);
    assert.ok(pulled); assert.equal(pulled.role, 'viewer');
    assert.deepEqual({ ...pulled.team, createdAt: '', updatedAt: '' }, { ...team, createdAt: '', updatedAt: '' }, 'the roster is identical on the other device');
    const s = realGame(uniq('game'), 8);
    const up = await uploadGame(ctxA, teamId, s); assert.equal(up.kind, 'cloud-saved'); assert.equal(up.kind === 'cloud-saved' && up.version, 8);
    const seen = await downloadGame(ctxB, teamId, s.config.id);
    assert.deepEqual(seen.state.view.stats, s.view.stats, 'the teammate replays identical statistics');
    assert.deepEqual(seen.state.view.score, s.view.score);
    const ctxX = { gateway: outsider.device('phone-x'), store: installed('x'), userId: outsider.userId };
    assert.equal((await pullTeams(ctxX)).some(x => x.team.teamId === teamId), false);
    await assert.rejects(downloadGame(ctxX, teamId, s.config.id), (e: unknown) => isGatewayError(e, 'forbidden'));
  });

  t('v0.9.5 scheduled games: Co-Captain prepares, Scorer starts once, and the plan records the game', async () => {
    const owner = await env.newUser('owner'), scorer = await env.newUser('scorer');
    const go = owner.device('o1'), gs = scorer.device('s1'); const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Scheduled')).ok);
    const inv = await go.createInvitation(team, scorer.email, 'scorer'); assert.ok(inv.ok); assert.ok((await gs.acceptInvitation(inv.code)).ok);
    const plan = { opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: ['p2'], notAttending: ['p3'] };
    const saved = await go.saveScheduledGame(team, 'plan-1', 0, plan);
    assert.ok(saved.ok); assert.equal(saved.row_version, 1);
    let row = (await go.teamRecords(team)).plans[0];
    assert.equal(row.opponent, 'Owls'); assert.equal(row.game_time, '18:30'); assert.deepEqual(row.lineup, ['p1']); assert.deepEqual(row.not_attending, ['p3']);
    await forbidden(gs.saveScheduledGame(team, 'plan-2', 0, plan), 'a Scorer creating a scheduled game');
    const base = realGame(uniq('game'), 1).config;
    const config = { ...base, id: uniq('game'), opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
    const started = await gs.startScheduledGame(team, 'plan-1', 'dev-s', config);
    assert.ok(started.ok); assert.equal(started.plan_row_version, 2);
    const retry = await gs.startScheduledGame(team, 'plan-1', 'dev-s', config);
    assert.ok(retry.ok && retry.already_started);
    assert.equal(retry.ok && retry.created, false);
    assert.ok(retry.ok && retry.config_hash);
    const mismatched = await gs.startScheduledGame(team, 'plan-1', 'dev-s', { ...config, teamName: 'Different config, same id' });
    assert.equal(mismatched.ok, false);
    assert.equal(mismatched.ok === false && mismatched.code, 'ID_TAKEN', 'a same-id retry with a different config is refused, not a false success');
    const other = await gs.startScheduledGame(team, 'plan-1', 'dev-s', { ...config, id: uniq('game') });
    assert.equal(other.ok, false); assert.equal(other.code, 'PLAN_ALREADY_STARTED');
    assert.equal(other.ok === false && 'started_game_id' in other && other.started_game_id, config.id);
    row = (await go.teamRecords(team)).plans[0];
    assert.equal(row.status, 'started'); assert.equal(row.started_game_id, config.id);
    const edit = await go.saveScheduledGame(team, 'plan-1', 2, plan);
    assert.equal(edit.ok, false); assert.equal(edit.code, 'ALREADY_STARTED');
  });

  t('v1.3.4 (#147, Requirement 35): the 200-per-team schedule limit counts only live, unstarted scheduled games', async () => {
    const owner = await env.newUser('owner'); const go = owner.device('o1'); const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Schedule limit')).ok);
    const plan = { opponent: 'Owls', date: '2026-06-01', time: '', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
    const ids = Array.from({ length: 200 }, (_, i) => `limit-${i}`);
    for (const id of ids) assert.ok((await go.saveScheduledGame(team, id, 0, plan)).ok, `${id} is accepted`);
    const refused = await go.saveScheduledGame(team, 'limit-extra', 0, plan);
    assert.equal(refused.ok, false); assert.equal(refused.ok === false && refused.code, 'QUOTA', '200 live rows refuse a 201st');
    const edit = await go.saveScheduledGame(team, ids[0], 1, { ...plan, opponent: 'Edited' });
    assert.ok(edit.ok, 'editing an existing scheduled game at the limit is unaffected');
    assert.ok((await go.saveScheduledGame(team, ids[1], 1, plan, true)).ok, 'cancelling at the limit is unaffected');
    assert.ok((await go.saveScheduledGame(team, 'limit-extra', 0, plan)).ok, 'a cancelled row no longer counts');
    const again = await go.saveScheduledGame(team, 'limit-extra-2', 0, plan);
    assert.equal(again.ok === false && again.code, 'QUOTA', 'the limit applies again at 200 live rows');
    const base = realGame(uniq('game'), 1).config;
    const started = await go.startScheduledGame(team, ids[2], 'dev-o', { ...base, id: uniq('game'), opponent: 'Owls', date: '2026-06-01', side: 'away' as const });
    assert.ok(started.ok, 'the owner starts one scheduled game');
    assert.ok((await go.saveScheduledGame(team, 'limit-extra-2', 0, plan)).ok, 'a Started row no longer counts');
    const last = await go.saveScheduledGame(team, 'limit-extra-3', 0, plan);
    assert.equal(last.ok === false && last.code, 'QUOTA');
  });

  t('v1.3.4 (#125, Requirement 36): a Co-Captain+ removes or repoints a started scheduled game through one audited, retry-safe action', async () => {
    const owner = await env.newUser('owner'), co = await env.newUser('co-captain'), scorer = await env.newUser('scorer'),
      viewer = await env.newUser('viewer'), outsider = await env.newUser('outsider');
    const go = owner.device('o1'), gc = co.device('c1'), gs = scorer.device('s1'), gv = viewer.device('v1'), gx = outsider.device('x1');
    const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Started schedule')).ok);
    for (const [who, role] of [[co, 'co_captain'], [scorer, 'scorer'], [viewer, 'viewer']] as const) {
      const inv = await go.createInvitation(team, who.email, role); assert.ok(inv.ok);
      const joined = await who.device('join').acceptInvitation(inv.code); assert.ok(joined.ok); assert.equal(joined.role, role);
    }
    const plan = { opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] };
    const startPlan = async (planId: string, gameId: string) => {
      assert.ok((await gc.saveScheduledGame(team, planId, 0, plan)).ok, `${planId} is saved`);
      const config = { ...realGame(gameId, 1).config, id: gameId, opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
      const started = await gc.startScheduledGame(team, planId, 'dev-co', config);
      assert.ok(started.ok, `${planId} is started`);
      return config;
    };
    const newTarget = async (id: string) => {
      const config = { ...realGame(id, 2).config, id, opponent: 'Target', date: '2026-06-01', side: 'away' as const };
      assert.ok((await go.createGame(team, config)).ok, `${id} is created`);
      return config;
    };
    const removeGame = uniq('game'), oldGame = uniq('game'), otherGame = uniq('game'), cancelledGame = uniq('game');
    await startPlan('plan-remove', removeGame);
    await startPlan('plan-repoint', oldGame);
    await startPlan('plan-other', otherGame);
    await startPlan('plan-cancelled', cancelledGame);
    assert.ok((await gc.saveScheduledGame(team, 'plan-open', 0, plan)).ok);
    const target = await newTarget(uniq('game'));
    const discarded = await newTarget(uniq('game'));
    assert.ok((await gc.discardGame(discarded.id, 0)).ok, 'the discarded target is discarded for the team');
    const otherOwner = await env.newUser('other-owner'), otherGw = otherOwner.device('other'), otherTeam = uniq('team');
    const foreign = { ...realGame(uniq('game'), 0).config, id: uniq('game') };
    assert.ok((await otherGw.createTeam(otherTeam, 'Other')).ok);
    assert.ok((await otherGw.createGame(otherTeam, foreign)).ok);

    await forbidden(gs.manageStartedScheduledGame(team, 'plan-remove', 2, 'remove', null), 'a Scorer removing a started scheduled game');
    await forbidden(gv.manageStartedScheduledGame(team, 'plan-remove', 2, 'remove', null), 'a Viewer removing a started scheduled game');
    await forbidden(gx.manageStartedScheduledGame(team, 'plan-remove', 2, 'remove', null), 'a non-member removing a started scheduled game');

    const stale = await gc.manageStartedScheduledGame(team, 'plan-remove', 1, 'remove', null);
    assert.equal(stale.ok === false && stale.code, 'ROW_VERSION_CONFLICT', 'a stale row version is refused');
    const open = await gc.manageStartedScheduledGame(team, 'plan-open', 1, 'remove', null);
    assert.equal(open.ok === false && open.code, 'NOT_STARTED', 'an unstarted scheduled row is not removable');
    const missing = await gc.manageStartedScheduledGame(team, 'plan-missing', 0, 'remove', null);
    assert.equal(missing.ok === false && missing.code, 'NOT_FOUND', 'an unknown plan is refused');

    const gamesBefore = await go.listGames(team);
    const oldEventsBefore = await go.gameEvents(oldGame, 0);
    const targetEventsBefore = await go.gameEvents(target.id, 0);
    const configsBefore = await Promise.all([removeGame, oldGame, target.id].map(async id => [id, await go.gameConfig(id)] as const));

    const removeMutation = '12500000-0000-4000-8000-0000000000a1';
    const removed = await gc.manageStartedScheduledGame(team, 'plan-remove', 2, 'remove', null, removeMutation);
    assert.ok(removed.ok && removed.row_version === 3 && removed.status === 'started', 'a Co-Captain removes the started row');
    assert.equal(removed.ok && removed.started_game_id, removeGame, 'the result names the old game');
    assert.ok(removed.ok && removed.deleted_at, 'the row is soft-deleted');
    assert.deepEqual(await gc.manageStartedScheduledGame(team, 'plan-remove', 2, 'remove', null, removeMutation), removed,
      'the same mutation id returns its original result after the row changed');
    const removedRow = (await go.teamRecords(team)).plans.find(p => p.plan_id === 'plan-remove');
    assert.equal(removedRow?.row_version, 3, 'the retry made no second write');
    assert.ok(removedRow?.deleted_at, 'the soft delete is stored');
    assert.equal(removedRow?.started_game_id, removeGame, 'the game link stays on the soft-deleted row');
    const removedAgain = await gc.manageStartedScheduledGame(team, 'plan-remove', 3, 'remove', null);
    assert.equal(removedAgain.ok === false && removedAgain.code, 'ALREADY_REMOVED', 'a different mutation cannot remove it twice');

    for (const [targetGameId, what] of [
      [oldGame, 'the same game'],
      [foreign.id, "another team's game"],
      [discarded.id, 'a discarded game'],
      [otherGame, 'another live scheduled game\'s started game'],
      [uniq('missing'), 'a missing game'],
    ] as const) {
      const refused = await gc.manageStartedScheduledGame(team, 'plan-repoint', 2, 'repoint', targetGameId);
      assert.equal(refused.ok === false && refused.code, 'INVALID_TARGET', `repoint refuses ${what}`);
    }
    const stillOld = (await go.teamRecords(team)).plans.find(p => p.plan_id === 'plan-repoint');
    assert.equal(stillOld?.started_game_id, oldGame, 'refused targets changed nothing');
    assert.equal(stillOld?.row_version, 2);

    const cancelledRemoval = await gc.manageStartedScheduledGame(team, 'plan-cancelled', 2, 'remove', null);
    assert.ok(cancelledRemoval.ok, 'the cancelled fixture is removed');
    const firstRepointMutation = '12500000-0000-4000-8000-0000000000b1';
    const firstRepoint = await gc.manageStartedScheduledGame(team, 'plan-repoint', 2, 'repoint', cancelledGame, firstRepointMutation);
    assert.ok(firstRepoint.ok && firstRepoint.started_game_id === cancelledGame, 'a cancelled row does not make its old game a live target');
    assert.deepEqual(await gc.manageStartedScheduledGame(team, 'plan-repoint', 2, 'repoint', cancelledGame, firstRepointMutation), firstRepoint,
      'a repoint retry returns its original result');
    const secondRepointMutation = '12500000-0000-4000-8000-0000000000b2';
    const repointed = await gc.manageStartedScheduledGame(team, 'plan-repoint', 3, 'repoint', target.id, secondRepointMutation);
    assert.ok(repointed.ok && repointed.row_version === 4 && repointed.started_game_id === target.id, 'a Co-Captain repoints the row');
    const repointedRow = (await go.teamRecords(team)).plans.find(p => p.plan_id === 'plan-repoint');
    assert.equal(repointedRow?.started_game_id, target.id);
    assert.equal(repointedRow?.row_version, 4);
    assert.equal((await go.teamRecords(team)).plans.find(p => p.plan_id === 'plan-other')?.started_game_id, otherGame,
      'the other live scheduled row keeps its own game');

    assert.deepEqual(await go.listGames(team), gamesBefore, 'games are untouched');
    assert.deepEqual(await go.gameEvents(oldGame, 0), oldEventsBefore, 'the old game keeps its plays');
    assert.deepEqual(await go.gameEvents(target.id, 0), targetEventsBefore, 'the target game keeps its plays');
    for (const [id, config] of configsBefore) assert.deepEqual(await go.gameConfig(id), config, `${id} config is untouched`);
  });

  // ---- v0.9.6 (B-205): account status, League Admin requests, quotas and accountable ownership ----

  t('v0.9.6 account_status and League Admin request/approval: a Standard User requests, an App Admin approves, quota counts owned teams', async () => {
    const appAdmin = await env.newUser('app-admin', { appAdmin: true, teamAdmin: false });
    const standard = await env.newUser('standard', { teamAdmin: false });
    const ga = appAdmin.device('a1'), gs = standard.device('s1');

    const before = await gs.accountStatus();
    assert.equal(before.is_app_admin, false);
    assert.equal(before.league_admin, null, 'a Standard User has no League Admin row');
    assert.equal(before.request, null);
    assert.equal((await ga.accountStatus()).is_app_admin, true, 'the App Admin account sees its own flag');

    const first = await gs.requestLeagueAdmin('please');
    assert.ok(first.ok); assert.equal(first.status, 'pending');
    assert.equal(typeof first.request_id, 'number'); assert.equal(typeof first.created_at, 'string');
    const again = await gs.requestLeagueAdmin('a different note');
    assert.deepEqual(again, first, 'a pending request is idempotent');

    const requests = await ga.adminListLeagueAdminRequests();
    const row = requests.find(r => r.email === standard.email.toLowerCase());
    assert.ok(row); assert.equal(row.request_id, first.request_id); assert.equal(row.status, 'pending'); assert.equal(row.is_league_admin, false);

    const decided = await ga.adminDecideLeagueAdminRequest(first.request_id!, true);
    assert.deepEqual(decided, { ok: true, request_id: first.request_id, status: 'approved', is_league_admin: true });

    const active = await gs.accountStatus();
    assert.deepEqual(active.league_admin, { active: true, team_quota: 5, owned_count: 0 });
    assert.equal(active.request?.status, 'approved');

    const team = uniq('team');
    assert.ok((await gs.createTeam(team, 'Counted')).ok);
    assert.equal((await gs.accountStatus()).league_admin?.owned_count, 1, 'a created team counts against the quota');

    const quota = await ga.adminSetTeamQuota(standard.email, 0);
    assert.deepEqual(quota, { ok: true, team_quota: 0, owned_count: 1 });
    const blocked = await gs.createTeam(uniq('team'), 'Over quota');
    assert.equal(blocked.ok, false); assert.equal(blocked.code, 'QUOTA');

    const admins = await ga.adminListLeagueAdmins();
    const mine = admins.find(a => a.email === standard.email.toLowerCase());
    assert.deepEqual({ active: mine?.active, team_quota: mine?.team_quota, owned_count: mine?.owned_count }, { active: true, team_quota: 0, owned_count: 1 });
    const ownership = await ga.adminListTeamOwnership();
    // Q-24: quota 0 with one owned team is over quota; the Owner keeps the team and is flagged for review.
    assert.deepEqual(ownership.find(o => o.team_id === team), {
      team_id: team, name: 'Counted', owner_email: standard.email.toLowerCase(), owner_is_league_admin: true, member_count: 1, needs_review: true,
    });
  });

  t('v0.9.6 App Admin methods and v0.9.5 wrappers keep their result keys and behavior; non-admins are forbidden', async () => {
    const appAdmin = await env.newUser('app-admin', { appAdmin: true, teamAdmin: false });
    const standard = await env.newUser('standard', { teamAdmin: false });
    const leagueAdmin = await env.newUser('league-admin');
    const ga = appAdmin.device('a1'), gs = standard.device('s1'), gl = leagueAdmin.device('l1');

    await forbidden(gs.adminListLeagueAdminRequests(), 'a Standard User listing League Admin requests');
    await forbidden(gs.adminDecideLeagueAdminRequest(1, true), 'a Standard User deciding a League Admin request');
    await forbidden(gs.adminSetLeagueAdmin(leagueAdmin.email, true), 'a Standard User granting League Admin');
    await forbidden(gs.adminSetTeamQuota(leagueAdmin.email, 5), 'a Standard User setting a quota');
    await forbidden(gs.adminListLeagueAdmins(), 'a Standard User listing League Admins');
    await forbidden(gs.adminListTeamOwnership(), 'a Standard User listing ownership');
    await forbidden(gs.adminReassignTeamOwner(uniq('team'), leagueAdmin.email), 'a Standard User reassigning ownership');
    await forbidden(gl.adminListLeagueAdmins(), 'a League Admin is not an App Admin');

    const granted = await ga.adminSetLeagueAdmin(standard.email, true);
    assert.deepEqual(granted, { ok: true, user_id: standard.userId, email: standard.email.toLowerCase(), is_league_admin: true });
    const quota = await ga.adminSetTeamQuota(standard.email, 7);
    assert.deepEqual(quota, { ok: true, team_quota: 7, owned_count: 0 });

    const team = uniq('team');
    assert.ok((await gs.createTeam(team, 'Admin methods')).ok);
    const ownership = await ga.adminListTeamOwnership();
    assert.deepEqual(ownership.find(o => o.team_id === team), {
      team_id: team, name: 'Admin methods', owner_email: standard.email.toLowerCase(), owner_is_league_admin: true, member_count: 1, needs_review: false,
    });
    assert.ok(Array.isArray(await ga.adminListLeagueAdminRequests()));
    const reassigned = await ga.adminReassignTeamOwner(team, leagueAdmin.email);
    assert.ok(reassigned.ok); assert.equal(reassigned.owned_by_email, leagueAdmin.email.toLowerCase());

    // v0.9.5 compatibility wrappers: exact old result keys and behavior.
    const old = await env.newUser('old-client', { teamAdmin: false });
    const go = old.device('old');
    const first = await go.requestCaptainAccount('please');
    assert.ok(first.ok); assert.equal(first.status, 'pending');
    assert.equal(typeof first.request_id, 'number'); assert.equal(typeof first.created_at, 'string');
    assert.equal('already_captain_account' in first, false);
    assert.deepEqual(await go.requestCaptainAccount('a different note'), first, 'the old request is idempotent too');

    let status = await go.captainAccountRequestStatus();
    assert.equal(status.ok, true); assert.equal(status.status, 'pending'); assert.equal(status.request_id, first.request_id);
    assert.equal(status.note, 'please'); assert.equal(status.is_captain_account, false); assert.equal(status.is_app_admin, false);

    const requests = await ga.adminListCaptainAccountRequests();
    const row = requests.find(r => r.email === old.email.toLowerCase());
    assert.ok(row); assert.equal(row.request_id, first.request_id); assert.equal(row.status, 'pending');
    assert.equal(row.is_captain_account, false); assert.equal('is_league_admin' in row, false);

    const decided = await ga.adminDecideCaptainAccountRequest(first.request_id!, true);
    assert.deepEqual(decided, { ok: true, request_id: first.request_id, status: 'approved', is_captain_account: true });
    status = await go.captainAccountRequestStatus();
    assert.equal(status.status, 'approved'); assert.equal(status.is_captain_account, true);

    const revoked = await ga.adminSetCaptainAccount(old.email, false);
    assert.deepEqual(revoked, { ok: true, user_id: old.userId, email: old.email.toLowerCase(), is_captain_account: false });
    status = await go.captainAccountRequestStatus();
    assert.equal(status.is_captain_account, false);
    const regranted = await ga.adminSetCaptainAccount(old.email, true);
    assert.deepEqual(regranted, { ok: true, user_id: old.userId, email: old.email.toLowerCase(), is_captain_account: true });
    assert.deepEqual(await go.requestCaptainAccount(), { ok: true, status: 'approved', already_captain_account: true });
  });

  t('v0.9.6 ownership transfer preserves the team, records, games and events; the previous Owner stays a Captain and created_by is unchanged', async () => {
    const owner = await env.newUser('transfer-owner');
    const target = await env.newUser('transfer-target');
    const captain = await env.newUser('non-owner-captain', { teamAdmin: false });
    const standard = await env.newUser('standard-target', { teamAdmin: false });
    const appAdmin = await env.newUser('transfer-app-admin', { appAdmin: true, teamAdmin: false });
    const go = owner.device('o1'), gt = target.device('t1'), gc = captain.device('c1'), ga = appAdmin.device('a1');
    const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Preserved')).ok);

    // Seed every kind of team record, a scheduled game and a scored game.
    assert.ok((await go.savePlayers(team, players(['p1', 'p2']))).ok);
    assert.ok((await go.savePreset(team, 'pre-1', 0, 'Lineup', ['p1'], ['p2'])).ok);
    const profile = { profileId: uniq('custom'), version: 1, name: 'Mine', provenance: 'test', status: 'draft' as const, gameplay: {} as never, extraErrorRbi: 'inherit' as const, fieldStatus: {} as never, notes: '' } as never;
    assert.ok((await go.addProfileVersion(team, profile)).ok);
    const plan = { opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: ['p2'], notAttending: [] };
    assert.ok((await go.saveScheduledGame(team, 'plan-1', 0, plan)).ok);
    const game = realGame(uniq('game'), 4), h = chainHashes(game.config, game.events);
    assert.ok((await go.createGame(team, game.config)).ok);
    assert.ok((await go.appendEvents(game.config.id, 0, h[0], 1, game.events.slice(0, 4), null)).ok);

    const inv = await go.createInvitation(team, captain.email, 'owner'); assert.ok(inv.ok);
    assert.ok((await gc.acceptInvitation(inv.code)).ok);

    // Refusals: a non-Owner Captain, a Standard User target, a zero-quota target and an unknown email.
    await forbidden(gc.transferTeamOwnership(team, target.email), 'a non-Owner Captain transferring ownership');
    const ineligible = await go.transferTeamOwnership(team, standard.email);
    assert.equal(ineligible.ok, false); assert.equal(ineligible.code, 'NOT_ELIGIBLE');
    const quotaTarget = await env.newUser('quota-target');
    assert.ok((await ga.adminSetTeamQuota(quotaTarget.email, 0)).ok);
    const overQuota = await go.transferTeamOwnership(team, quotaTarget.email);
    assert.equal(overQuota.ok, false); assert.equal(overQuota.code, 'QUOTA');
    assert.deepEqual(await go.transferTeamOwnership(team, `${uniq('nobody')}@example.com`), { ok: false, code: 'NOT_FOUND' });

    const recordsBefore = await go.teamRecords(team);
    const gamesBefore = await go.listGames(team);
    const configBefore = await go.gameConfig(game.config.id);
    const eventsBefore = await go.gameEvents(game.config.id, 0);
    const before = (await go.listTeams()).find(x => x.id === team);
    assert.equal(before?.owned_by, owner.userId); assert.equal(before?.role, 'owner');

    const moved = await go.transferTeamOwnership(team, target.email);
    assert.ok(moved.ok);
    assert.equal(moved.owned_by_email, target.email.toLowerCase());
    assert.equal(moved.previous_owner, owner.userId);
    assert.equal(moved.new_owner, target.userId);
    assert.equal(moved.prior_role, null);

    const ownerView = (await go.listTeams()).find(x => x.id === team);
    assert.equal(ownerView?.owned_by, target.userId); assert.equal(ownerView?.role, 'owner');
    const targetView = (await gt.listTeams()).find(x => x.id === team);
    assert.equal(targetView?.owned_by, target.userId); assert.equal(targetView?.role, 'owner');
    const members = await go.listMembers(team);
    assert.equal(members.find(m => m.user_id === owner.userId)?.role, 'owner', 'the previous Owner stays a Captain');

    // created_by is not exposed; behavior proves it: the creator's retry is still idempotent, the new Owner is not the creator.
    const retry = await go.createTeam(team, 'Preserved');
    assert.ok(retry.ok && retry.created === false);
    assert.deepEqual(await gt.createTeam(team, 'Not the creator'), { ok: false, code: 'ID_TAKEN' });

    assert.deepEqual(await go.teamRecords(team), recordsBefore, 'roster, presets, profiles and scheduled games are unchanged');
    assert.deepEqual(await go.listGames(team), gamesBefore, 'games are unchanged');
    assert.deepEqual(await go.gameConfig(game.config.id), configBefore);
    assert.deepEqual(await go.gameEvents(game.config.id, 0), eventsBefore, 'events are unchanged');
    assert.equal((await go.listTeams()).find(x => x.id === team)?.name, 'Preserved');
  });

  t('v0.9.6 carrgiancarlog: a Standard User invited as Captain keeps Captain powers but cannot create, delete, transfer or manage Captains', async () => {
    const owner = await env.newUser('owner');
    const carr = await env.newUser('carr', { teamAdmin: false });
    const captain = await env.newUser('captain', { teamAdmin: false });
    const co = await env.newUser('co-captain', { teamAdmin: false });
    const scorer = await env.newUser('scorer', { teamAdmin: false });
    const viewer = await env.newUser('viewer', { teamAdmin: false });
    const go = owner.device('o1'), gc = carr.device('carr-device');
    const team = uniq('team');
    assert.ok((await go.createTeam(team, 'Carr team')).ok);
    for (const [who, role] of [[carr, 'owner'], [captain, 'owner'], [co, 'co_captain'], [scorer, 'scorer'], [viewer, 'viewer']] as const) {
      const inv = await go.createInvitation(team, who.email, role); assert.ok(inv.ok);
      const joined = await who.device('join').acceptInvitation(inv.code); assert.ok(joined.ok); assert.equal(joined.role, role);
    }

    // Co-Captain, Scorer and Viewer stay below Captain-level account and membership powers.
    for (const [who, label] of [[co, 'Co-Captain'], [scorer, 'Scorer'], [viewer, 'Viewer']] as const) {
      const created = await who.device(`${label}-create`).createTeam(uniq('team'), 'Not allowed');
      assert.equal(created.ok, false); assert.equal(created.code, 'NOT_TEAM_ADMIN', `${label} has no League Admin capability`);
    }
    assert.ok((await co.device('co').savePlayers(team, players(['cp1']))).ok, 'a Co-Captain still edits the roster');
    await forbidden(co.device('co').deleteTeam(team), 'a Co-Captain deleting the team');
    await forbidden(co.device('co').transferTeamOwnership(team, owner.email), 'a Co-Captain transferring ownership');
    await forbidden(co.device('co').createInvitation(team, `${uniq('x')}@example.com`, 'owner'), 'a Co-Captain inviting a Captain');
    await forbidden(co.device('co').changeRole(team, captain.userId, 'scorer'), 'a Co-Captain demoting a Captain');
    await forbidden(co.device('co').removeMember(team, captain.userId), 'a Co-Captain removing a Captain');
    await forbidden(scorer.device('s').savePlayers(team, players(['sp1'])), 'a Scorer roster write');
    await forbidden(scorer.device('s').saveScheduledGame(team, uniq('plan'), 0, { opponent: 'X', date: '2026-06-01', time: '', side: 'away', profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [] }), 'a Scorer scheduling');
    await forbidden(scorer.device('s').updateTeam(team, 1, 'Nope', [], null), 'a Scorer team write');
    await forbidden(scorer.device('s').createInvitation(team, `${uniq('x')}@example.com`, 'owner'), 'a Scorer inviting a Captain');
    await forbidden(scorer.device('s').changeRole(team, captain.userId, 'scorer'), 'a Scorer changing a Captain');
    await forbidden(scorer.device('s').removeMember(team, captain.userId), 'a Scorer removing a Captain');
    await forbidden(viewer.device('v').createGame(team, realGame(uniq('game'), 0).config), 'a Viewer creating a game');
    await forbidden(viewer.device('v').savePlayers(team, players(['vp1'])), 'a Viewer roster write');
    await forbidden(viewer.device('v').createInvitation(team, `${uniq('x')}@example.com`, 'owner'), 'a Viewer inviting a Captain');
    await forbidden(viewer.device('v').changeRole(team, captain.userId, 'scorer'), 'a Viewer changing a Captain');
    await forbidden(viewer.device('v').removeMember(team, captain.userId), 'a Viewer removing a Captain');

    // Captain-level powers that are not Owner-only: roster, team, scheduling, scoring and non-Captain members.
    assert.ok((await gc.savePlayers(team, players(['cp2', 'cp3']))).ok, 'carrgiancarlog saves the roster');
    const updated = await gc.updateTeam(team, 1, 'Carr team', ['cp2', 'cp3'], null);
    assert.ok(updated.ok); assert.equal(updated.row_version, 2);
    const plan = { opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away' as const, profileId: 'seed-generic', profileVersion: 1, lineup: ['cp2'], bench: ['cp3'], notAttending: [] };
    assert.ok((await gc.saveScheduledGame(team, 'carr-plan', 0, plan)).ok, 'carrgiancarlog schedules a game');
    const base = realGame(uniq('game'), 1).config;
    const config = { ...base, id: uniq('game'), opponent: 'Owls', date: '2026-06-01', side: 'away' as const };
    const started = await gc.startScheduledGame(team, 'carr-plan', 'carr-device', config);
    assert.ok(started.ok, 'carrgiancarlog starts the scheduled game');
    const game = realGame(uniq('game'), 2), h = chainHashes(game.config, game.events);
    assert.ok((await gc.createGame(team, game.config)).ok, 'carrgiancarlog creates a game');
    assert.ok((await gc.appendEvents(game.config.id, 0, h[0], 1, game.events.slice(0, 2), null)).ok, 'carrgiancarlog records plays');
    const viewerInvite = await gc.createInvitation(team, `${uniq('viewer')}@example.com`, 'viewer');
    assert.ok(viewerInvite.ok, 'carrgiancarlog invites a Viewer');
    assert.deepEqual(await gc.changeRole(team, scorer.userId, 'co_captain'), { ok: true }, 'carrgiancarlog promotes a Scorer to Co-Captain');
    assert.deepEqual(await gc.removeMember(team, viewer.userId), { ok: true }, 'carrgiancarlog removes a Viewer');

    // Owner-only powers remain refused.
    const created = await gc.createTeam(uniq('team'), 'Not allowed');
    assert.equal(created.ok, false); assert.equal(created.code, 'NOT_TEAM_ADMIN');
    await forbidden(gc.deleteTeam(team), 'carrgiancarlog deleting the team');
    await forbidden(gc.transferTeamOwnership(team, owner.email), 'carrgiancarlog transferring ownership');
    await forbidden(gc.createInvitation(team, `${uniq('x')}@example.com`, 'owner'), 'carrgiancarlog inviting a Captain');
    await forbidden(gc.changeRole(team, captain.userId, 'scorer'), 'carrgiancarlog demoting a Captain');
    await forbidden(gc.changeRole(team, scorer.userId, 'owner'), 'carrgiancarlog promoting to Captain');
    await forbidden(gc.removeMember(team, captain.userId), 'carrgiancarlog removing a Captain');
  });
}

/** Separate sync stores per simulated device (each its own IndexedDB database name). */
async function syncStores() {
  const { installFakeIndexedDb } = await import('./fakeIndexedDb.ts');
  if (!(globalThis as { indexedDB?: unknown }).indexedDB) installFakeIndexedDb();
  return { installed: (device: string) => new SyncStore(`diamond-ledger-sync-1-${uniq(device)}`) };
}
