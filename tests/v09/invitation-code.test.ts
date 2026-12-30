// #74 (WP-5a): pasted whitespace is removed on this device before preview and accept; the fake keeps the Server's btrim semantics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
installFakeIndexedDb();
const { FakeCloud } = await import('../../src/sync/fakeGateway.ts');
const { normalizeInvitationCode } = await import('../../src/sync/invitations.ts');

test('#74: normalizeInvitationCode removes a trailing newline, a non-breaking space and an internal space', () => {
  assert.equal(normalizeInvitationCode('abc123\n'), 'abc123');
  assert.equal(normalizeInvitationCode('abc 123'), 'abc123');
  assert.equal(normalizeInvitationCode('abc 123'), 'abc123');
  assert.equal(normalizeInvitationCode('  abc\t123\r\n'), 'abc123');
});
test('#74: preview and accept succeed for a code pasted with those whitespace characters', async () => {
  const cloud = new FakeCloud();
  const owner = cloud.addUser('owner@example.com'), mate = cloud.addUser('mate@example.com');
  const og = cloud.gateway(owner.id, 'owner-device'), mg = cloud.gateway(mate.id, 'mate-device');
  const created = await og.createTeam('team-74', 'Owls'); assert.ok(created.ok);
  const inv = await og.createInvitation('team-74', mate.email, 'scorer'); assert.ok(inv.ok);
  for (const pasted of [`${inv.code}\n`, ` ${inv.code} `, `${inv.code.slice(0, 4)} ${inv.code.slice(4)}`]) {
    const code = normalizeInvitationCode(pasted);
    const preview = await mg.invitationPreview(code);
    assert.ok(preview.ok, `preview: ${JSON.stringify(pasted)}`);
    assert.equal(preview.team_name, 'Owls');
  }
  const accepted = await mg.acceptInvitation(normalizeInvitationCode(`${inv.code}\n`));
  assert.ok(accepted.ok);
  // The fake keeps the Server's btrim: only ASCII spaces at the ends, so a raw newline is still refused (the app strips it first).
  const third = cloud.addUser('third@example.com');
  const second = await og.createInvitation('team-74', third.email, 'viewer'); assert.ok(second.ok);
  const raw = await cloud.gateway(third.id, 'third').invitationPreview(` ${second.code}\n`);
  assert.deepEqual(raw, { ok: false, code: 'INVALID_INVITATION' });
  assert.ok((await cloud.gateway(third.id, 'third').invitationPreview(` ${second.code} `)).ok, 'the Server does trim plain spaces');
});
