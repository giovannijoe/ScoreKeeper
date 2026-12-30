import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { extractCode } from './mailbox.ts';

const address = 'pilot+scorer@example.com';
const from = 'scorekeeper@example.com';
const message = {
  id: 'message', internalDate: '1000', snippet: 'Your ScoreKeeper sign-in code is 001234. It expires in 10 minutes.',
  payload: { headers: [{ name: 'From', value: `ScoreKeeper <${from}>` }, { name: 'To', value: address }] },
};

test('matches the sender and exact alias and preserves leading zeroes', () => {
  assert.equal(extractCode(message, from, address, 999), '001234');
  assert.equal(extractCode(message, from, 'pilot+third@example.com', 999), null);
  assert.equal(extractCode(message, 'other@example.com', address, 999), null);
});

test('rejects stale, ambiguous and malformed messages', () => {
  assert.equal(extractCode(message, from, address, 1001), null);
  assert.equal(extractCode({ ...message, snippet: '001234 or 555555' }, from, address, 999), null);
  assert.equal(extractCode({ ...message, internalDate: 'invalid' }, from, address, 999), null);
});
