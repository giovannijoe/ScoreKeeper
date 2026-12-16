// v0.9.5 (B-109): the Captain-account request flow and App Admin decisions in the fake cloud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';

const forbidden = async (p: Promise<unknown>) => assert.rejects(p, (e: unknown) => isGatewayError(e, 'forbidden'));

test('a signed-in account requests a Captain account; only an App Admin can decide', async () => {
  const cloud = new FakeCloud();
  const applicant = cloud.addUser('applicant@example.com', { teamAdmin: false });
  const admin = cloud.addUser('admin@example.com', { appAdmin: true, teamAdmin: false });
  const stranger = cloud.addUser('stranger@example.com', { teamAdmin: false });
  const ga = cloud.gateway(applicant.id, 'a1'), gd = cloud.gateway(admin.id, 'd1'), gx = cloud.gateway(stranger.id, 'x1');

  assert.deepEqual(await ga.canCreateTeams(), { ok: true, can_create_teams: false });
  assert.equal((await ga.captainAccountRequestStatus()).status, 'none');
  const first = await ga.requestCaptainAccount('Please');
  assert.ok(first.ok && first.status === 'pending');
  const again = await ga.requestCaptainAccount('Again');
  assert.ok(again.ok && again.request_id === first.request_id, 'one pending request per account');
  await forbidden(gx.adminListCaptainAccountRequests());
  await forbidden(gx.adminSetCaptainAccount(applicant.email, true));
  await forbidden(gx.adminDecideCaptainAccountRequest(first.request_id!, true));

  const list = await gd.adminListCaptainAccountRequests();
  assert.equal(list.length, 1);
  assert.equal(list[0].email, applicant.email);
  assert.equal(list[0].note, 'Please');
  const approved = await gd.adminDecideCaptainAccountRequest(first.request_id!, true);
  assert.ok(approved.ok && approved.is_captain_account);
  assert.deepEqual(await ga.canCreateTeams(), { ok: true, can_create_teams: true });
  const twice = await gd.adminDecideCaptainAccountRequest(first.request_id!, false);
  assert.equal(twice.ok, false); assert.equal(twice.code, 'ALREADY_DECIDED');

  const revoked = await gd.adminSetCaptainAccount(applicant.email, false);
  assert.ok(revoked.ok && !revoked.is_captain_account);
  assert.deepEqual(await ga.canCreateTeams(), { ok: true, can_create_teams: false });
  const missing = await gd.adminSetCaptainAccount('nobody@example.com', true);
  assert.equal(missing.ok, false); assert.equal(missing.code, 'NOT_FOUND');
});

test('a declined request can be made again and an existing Captain account needs no request', async () => {
  const cloud = new FakeCloud();
  const applicant = cloud.addUser('applicant@example.com', { teamAdmin: false });
  const admin = cloud.addUser('admin@example.com', { appAdmin: true, teamAdmin: false });
  const ga = cloud.gateway(applicant.id, 'a1'), gd = cloud.gateway(admin.id, 'd1');
  const first = await ga.requestCaptainAccount();
  assert.ok(first.ok);
  assert.ok((await gd.adminDecideCaptainAccountRequest(first.request_id!, false)).ok);
  const second = await ga.requestCaptainAccount('Second try');
  assert.ok(second.ok && second.status === 'pending' && second.request_id !== first.request_id);
  assert.ok((await gd.adminDecideCaptainAccountRequest(second.request_id!, true)).ok);
  const third = await ga.requestCaptainAccount();
  assert.ok(third.ok && third.status === 'approved' && third.already_captain_account);
});

test('an independently granted Captain account survives a later request decision; only explicit revocation removes it', async () => {
  const cloud = new FakeCloud();
  const applicant = cloud.addUser('applicant@example.com', { teamAdmin: false });
  const admin = cloud.addUser('admin@example.com', { appAdmin: true, teamAdmin: false });
  const ga = cloud.gateway(applicant.id, 'a1'), gd = cloud.gateway(admin.id, 'd1');
  const first = await ga.requestCaptainAccount('Please');
  assert.ok(first.ok);
  // An independent grant through the App Admin API (v0.9.6: this also decides the pending request).
  const granted = await gd.adminSetLeagueAdmin(applicant.email, true);
  assert.ok(granted.ok && granted.is_league_admin, 'the independent grant is active');
  const declined = await gd.adminDecideCaptainAccountRequest(first.request_id!, false);
  assert.equal(declined.ok, false);
  assert.equal(declined.code, 'ALREADY_DECIDED', 'the grant already decided the request');
  assert.deepEqual(await ga.canCreateTeams(), { ok: true, can_create_teams: true }, 'the refused decision does not undo the independent grant');
  const revoked = await gd.adminSetCaptainAccount(applicant.email, false);
  assert.ok(revoked.ok && !revoked.is_captain_account, 'explicit revocation removes the capability');
});