// v0.9.2 test health: the visual spec's masked email must not change width between runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_EMAIL_LENGTH, fixedEmail, visualEmail } from '../browser/fixed-email.ts';

test('fixedEmail: always the same length, always unique, always a valid example.com address', () => {
  const seen = new Set<string>();
  for (const label of ['visual-owner', 'a', 'a-label-longer-than-twelve-characters']) {
    for (let i = 0; i < 300; i++) {
      const address = fixedEmail(label);
      assert.equal(address.length, FIXED_EMAIL_LENGTH, address);
      assert.match(address, /^[a-z0-9-]+@example\.com$/);
      assert.ok(!seen.has(address), `repeated ${address}`); seen.add(address);
    }
  }
  // The visual spec's address draws nothing random: identical on every run, different per screen size.
  assert.equal(visualEmail({ width: 390, height: 844 }), visualEmail({ width: 390, height: 844 }));
  assert.equal(visualEmail({ width: 360, height: 800 }), 'visual-owner-360x800@example.com');
  assert.notEqual(visualEmail({ width: 390, height: 844 }), visualEmail({ width: 360, height: 800 }));
});
