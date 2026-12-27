import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { authFailure, diagnosticDetail } from './diagnostics.ts';
import { gmailMailbox } from './mailbox.ts';

test('pilot reports fixed auth diagnostics and drops raw browser errors', () => {
  assert.equal(diagnosticDetail(new Error('Raw assertion with private input')), '');
  assert.match(diagnosticDetail(authFailure('request', 429)), /rate-limited .*HTTP 429/u);
  assert.match(diagnosticDetail(authFailure('verify', 403)), /verifying.*HTTP 403/u);
  assert.match(diagnosticDetail(authFailure('request', undefined)), /No Supabase Auth response/u);
  assert.match(diagnosticDetail(authFailure('request', 200)), /app did not advance/u);
});

test('an expired or revoked Gmail grant yields a safe hint', async t => {
  const previous = { oauth: process.env.PILOT_GMAIL_OAUTH, sender: process.env.PILOT_OTP_SENDER };
  t.after(() => {
    if (previous.oauth === undefined) delete process.env.PILOT_GMAIL_OAUTH;
    else process.env.PILOT_GMAIL_OAUTH = previous.oauth;
    if (previous.sender === undefined) delete process.env.PILOT_OTP_SENDER;
    else process.env.PILOT_OTP_SENDER = previous.sender;
  });
  process.env.PILOT_GMAIL_OAUTH = JSON.stringify({
    client_id: 'placeholder', client_secret: 'placeholder', refresh_token: 'placeholder',
  });
  process.env.PILOT_OTP_SENDER = 'pilot@example.com';
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: 'invalid_grant', error_description: 'private upstream response',
  }, { status: 400 }));

  await assert.rejects(gmailMailbox, error => {
    const message = diagnosticDetail(error);
    assert.match(message, /HTTP 400.*expired or was revoked/u);
    assert.doesNotMatch(message, /private upstream response/u);
    return true;
  });
});
