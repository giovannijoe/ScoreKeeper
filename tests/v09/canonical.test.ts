// v0.9.0 hash contract: the client must produce exactly the hashes the database computes (pgTAP test vectors in
// supabase/tests/database/03_games_authority_sync.test.sql use the same fixture).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CanonicalError, canonicalJson, chainHashes, configHash, jsonbTextBytes, payloadHash, sha256Hex } from '../../src/sync/canonical.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { game, play } from '../v05/helpers.ts';
import type { GameConfig, GameEvent } from '../../src/domain/types.ts';

const vectors = JSON.parse(readFileSync(new URL('./hash-vectors.json', import.meta.url), 'utf8')) as { config: GameConfig; h0: string; events: GameEvent[]; chain: string[] };

test('SHA-256 matches Node crypto for ASCII, accented, emoji and multi-block inputs', () => {
  const samples = ['', 'abc', 'é', 'Zed’s “Best” — Été', '⚾🥎 slowpitch', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)];
  for (let n = 0; n < 200; n++) samples.push(Array.from({ length: n }, (_, i) => String.fromCodePoint(32 + ((i * 7919 + n * 31) % 5000))).join(''));
  for (const s of samples) assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'));
});

test('database test vectors: config hash (version 0) and every chain hash', () => {
  assert.equal(configHash(vectors.config), vectors.h0);
  assert.deepEqual(chainHashes(vectors.config, vectors.events), vectors.chain);
});

test('canonical JSON: keys in code point order (integer-like keys too), no whitespace, JSON.stringify escapes', () => {
  assert.equal(canonicalJson({ b: [1, { z: true, a: null }], a: 'x"y é' }), '{"a":"x\\"y é","b":[1,{"a":null,"z":true}]}');
  assert.equal(canonicalJson({ a: 1, 9: 2, 10: 3, B: [true, false, null] }), '{"10":3,"9":2,"B":[true,false,null],"a":1}');
  assert.equal(canonicalJson({ '\u{1F600}': 1, '\uFFFF': 2 }), '{"\uFFFF":2,"\u{1F600}":1}', 'astral keys sort after U+FFFF (code points, not UTF-16 units)');
  assert.equal(canonicalJson({ tab: '\t\n\u0001' }), '{"tab":"\\t\\n\\u0001"}');
  assert.equal(canonicalJson({ a: undefined, b: 1 }), '{"b":1}', 'undefined properties are dropped, as JSON.stringify and the saved game do');
});

test('canonical JSON refuses values the database would change or cannot store', () => {
  for (const bad of [{ x: 1.5 }, { x: -0 }, { x: 2 ** 53 }, { x: NaN }, { x: 'a\u0000b' }, { x: '\uD800' }, { x: new Date(0) }, { x: [undefined] }, { x: () => 1 }]) {
    assert.throws(() => canonicalJson(bad), CanonicalError, JSON.stringify(bad));
  }
});

test('jsonb byte size counts the spaces PostgreSQL prints after ":" and ","', () => {
  assert.equal(jsonbTextBytes({ a: [1, 2], b: 'é' }), Buffer.byteLength('{"a": [1, 2], "b": "é"}'));
});

test('a real game hashes the same before and after the JSON backup round trip the app already uses', () => {
  let s = game();
  for (const o of ['1B', '2B', 'K', 'BB'] as const) s = play(s, o);
  const restored = importBackup(backupJson(s));
  assert.ok(restored.ok);
  assert.deepEqual(chainHashes(restored.state.config, restored.state.events), chainHashes(s.config, s.events));
  assert.equal(payloadHash(s.events[0]), sha256Hex(canonicalJson({ id: s.events[0].id, at: s.events[0].at, action: s.events[0].action })));
});

