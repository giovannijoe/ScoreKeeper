// newId fallback tiers: randomUUID, getRandomValues, Math.random/counter (insecure contexts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newId } from '../../src/newId.ts';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const realCrypto = globalThis.crypto;

function withCrypto<T>(stub: unknown, fn: () => T): T {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: stub, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    if (desc) Object.defineProperty(globalThis, 'crypto', desc);
    else delete (globalThis as { crypto?: unknown }).crypto;
  }
}

const tier2 = { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) };

function assertUnique(gen: () => string): void {
  const seen = new Set<string>();
  for (let i = 0; i < 10_000; i++) {
    const id = gen();
    assert.ok(typeof id === 'string' && id.length > 0);
    seen.add(id);
  }
  assert.equal(seen.size, 10_000);
}

test('tier 1: returns crypto.randomUUID result', () => {
  withCrypto({ randomUUID: () => 'sentinel-id', getRandomValues: tier2.getRandomValues }, () => {
    assert.equal(newId(), 'sentinel-id');
  });
});

test('tier 2: getRandomValues without randomUUID yields v4 UUID', () => {
  withCrypto(tier2, () => {
    for (let i = 0; i < 100; i++) assert.match(newId(), V4);
  });
});

test('tier 3: both missing yields non-empty string', () => {
  withCrypto({}, () => assert.ok(newId().length > 0));
});

test('tier 3: crypto undefined yields non-empty string', () => {
  withCrypto(undefined, () => assert.ok(newId().length > 0));
});

test('10,000 ids are non-empty and unique per tier', () => {
  assertUnique(() => newId());
  withCrypto(tier2, () => assertUnique(() => newId()));
  withCrypto(undefined, () => assertUnique(() => newId()));
});

test('crypto is restored after stubbing', () => {
  withCrypto(undefined, () => {});
  assert.equal(globalThis.crypto, realCrypto);
});
