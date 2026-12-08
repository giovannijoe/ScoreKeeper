import test from 'node:test';
import assert from 'node:assert/strict';
import { GatewayError } from '../../src/sync/gateway.ts';
import { expectInvitationForbidden } from '../../scripts/backup/invitation-check.ts';

const check = (result: Promise<unknown>) => expectInvitationForbidden(result, 'restored-team');

test('backup access check accepts an actual typed forbidden denial', async () => {
  await check(Promise.reject(new GatewayError('forbidden', 'FORBIDDEN', 403)));
});

test('backup access check fails if an outsider can create an invitation', async () => {
  await assert.rejects(check(Promise.resolve({ ok: true, code: 'example' })), /resolved for team restored-team/);
});

test('backup access check fails on a resolved refusal (even FORBIDDEN)', async () => {
  for (const code of ['FORBIDDEN', 'RATE_LIMITED']) {
    await assert.rejects(check(Promise.resolve({ ok: false, code })), /expected a typed forbidden denial/);
  }
});

test('backup access check propagates unrelated and untyped rejections', async () => {
  for (const error of [new GatewayError('unreachable', 'FORBIDDEN', 503), new Error('FORBIDDEN'), { kind: 'forbidden' }]) {
    await assert.rejects(check(Promise.reject(error)), (caught) => caught === error);
  }
});
