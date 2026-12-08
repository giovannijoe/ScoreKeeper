// v0.9.0 cloud hash contract (docs/cloud/database.md). The database computes the same hashes in SQL
// (private.canonical_json + sha256) and checks them on every write, so these functions must match it exactly.
// Pure and synchronous: no network, no Web Crypto (works in insecure contexts and in Node tests).
import type { GameConfig, GameEvent } from '../domain/types.ts';

export class CanonicalError extends Error {}

const cmpCodePoints = (a: string, b: string): number => {
  // Unicode code point order (PostgreSQL COLLATE "C" on UTF-8), not JavaScript's UTF-16 code unit order.
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
};

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
function checkString(s: string, path: string): void {
  if (s.includes('\u0000')) throw new CanonicalError(`${path} contains a NUL character, which the cloud database cannot store.`);
  if (LONE_SURROGATE.test(s)) throw new CanonicalError(`${path} contains an unpaired surrogate.`);
}

function write(value: unknown, path: string, sep: { colon: string; comma: string }): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean': return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) throw new CanonicalError(`${path} is not a whole number the cloud can store exactly.`);
      return String(value);
    case 'string': checkString(value, path); return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return '[' + value.map((v, i) => {
          if (v === undefined || typeof v === 'function' || typeof v === 'symbol') throw new CanonicalError(`${path}[${i}] is not a JSON value.`);
          return write(v, `${path}[${i}]`, sep);
        }).join(sep.comma) + ']';
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new CanonicalError(`${path} is not a plain object.`);
      const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined); // as JSON.stringify
      entries.sort(([a], [b]) => cmpCodePoints(a, b));
      return '{' + entries.map(([k, v]) => {
        checkString(k, `${path} key`);
        if (typeof v === 'function' || typeof v === 'symbol') throw new CanonicalError(`${path}.${k} is not a JSON value.`);
        return JSON.stringify(k) + sep.colon + write(v, `${path}.${k}`, sep);
      }).join(sep.comma) + '}';
    }
    default: throw new CanonicalError(`${path} is not a JSON value.`);
  }
}

/** Canonical JSON: keys in code point order, no whitespace, JSON.stringify string escapes, safe integers only. */
export const canonicalJson = (value: unknown): string => write(value, 'value', { colon: ':', comma: ',' });

/** Byte length of the value as PostgreSQL prints a jsonb (", " and ": " separators). The database's 16 KB event limit is measured on it. */
export const jsonbTextBytes = (value: unknown): number => utf8(write(value, 'value', { colon: ': ', comma: ', ' })).length;

// ---- SHA-256 (FIPS 180-4), synchronous ----
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

export function sha256Hex(text: string): string {
  const msg = utf8(text), bitLen = msg.length * 8;
  const total = Math.ceil((msg.length + 9) / 64) * 64, buf = new Uint8Array(total);
  buf.set(msg); buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000)); view.setUint32(total - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      k = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
  }
  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('');
}

/** The event exactly as it is sent and stored: {id, at, action}. */
export const eventPayload = (e: GameEvent): { id: string; at: string; action: GameEvent['action'] } => ({ id: e.id, at: e.at, action: e.action });
export const configHash = (config: GameConfig): string => sha256Hex(canonicalJson(config));
export const payloadHash = (e: GameEvent): string => sha256Hex(canonicalJson(eventPayload(e)));
export const nextChainHash = (previous: string, payload: string): string => sha256Hex(`${previous}:${payload}`);
/** Chain hashes for versions 0..n: [config hash, after event 1, ..., after event n]. */
export function chainHashes(config: GameConfig, events: readonly GameEvent[]): string[] {
  const out = [configHash(config)];
  for (const e of events) out.push(nextChainHash(out[out.length - 1], payloadHash(e)));
  return out;
}
/** Content hash used to tell whether a team, player, preset or profile changed since it was last synced. */
export const contentHash = (value: unknown): string => sha256Hex(canonicalJson(value));
