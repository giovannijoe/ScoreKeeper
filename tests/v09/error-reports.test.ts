// v0.9.0 Milestone 5: basic error monitoring sends only short, cleaned messages, a few per page load, and never gets in the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMessage, installErrorReports } from '../../src/sync/errorReports.ts';

test('a report is one short line with emails, web addresses, tokens, keys and long ids removed', () => {
  assert.equal(cleanMessage(new TypeError('x is undefined')), 'TypeError: x is undefined');
  assert.equal(cleanMessage('Failed for ana.b+1@example.co.uk at https://abc.supabase.co/rest/v1/games?id=eq.5\nat stack line'), 'Failed for <email> at <url>');
  assert.equal(cleanMessage('token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln and sb_publishable_AbCd123'), 'token <token> and <key>');
  assert.equal(cleanMessage('game 0123456789abcdef0123456789abcdef0123'), 'game <id>');
  assert.equal(cleanMessage('word '.repeat(200)).length, 300);
  assert.equal(cleanMessage({ code: 42 }), '{"code":42}');
  assert.equal(cleanMessage(''), 'Unknown error');
});

test('errors and rejections are sent once each, at most 5 per page load, a failed send is dropped, and stopping stops', async () => {
  const target = new EventTarget(); const sent: [string, string][] = [];
  let fail = false;
  const stop = installErrorReports(target, async (kind, message) => { sent.push([kind, message]); if (fail) throw new Error('offline'); });
  const error = (message: string) => target.dispatchEvent(Object.assign(new Event('error'), { error: new Error(message) }));
  const rejection = (reason: unknown) => target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
  error('one'); error('one'); rejection('two'); fail = true; error('three');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(sent, [['error', 'Error: one'], ['unhandledrejection', 'two'], ['error', 'Error: three']]);
  error('four'); error('five'); error('six'); error('seven');
  assert.equal(sent.length, 5);
  stop(); const before = sent.length; installErrorReports(new EventTarget(), async () => {}); error('after stop');
  assert.equal(sent.length, before);
});
