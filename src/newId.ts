let counter = 0;

const hex = (n: number): string => n.toString(16).padStart(2, '0');

/** UUID-shaped id. Works in insecure contexts where crypto.randomUUID is unavailable. */
export function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  if (c && typeof c.getRandomValues === 'function') {
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, hex);
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
  }
  counter = (counter + 1) >>> 0;
  const t = Date.now().toString(16).padStart(12, '0').slice(-12);
  const r = (n: number): string => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  const k = counter.toString(16).padStart(4, '0').slice(-4);
  return `${t.slice(0, 8)}-${t.slice(8, 12)}-4${r(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${r(3)}-${k}${r(8)}`;
}
