// v0.9.1: a small static host that behaves like Cloudflare Pages for the one thing that broke the offline shell:
// /index.html answers with a redirect to / (Pages removes ".html"). It serves the production build in dist/ and lets a test
// choose which worker file is published, so a device that holds an older worker can be updated the way a real deploy does it.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
export interface PagesHost { origin: string; publishWorker(source: string | null): void; close(): Promise<void> }
export async function startPagesHost(dist = join(process.cwd(), 'dist')): Promise<PagesHost> {
  let worker: string | null = null; // null: serve the worker from the build
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://host');
    if (url.pathname === '/index.html') { response.writeHead(308, { Location: '/' }); response.end(); return; }
    const name = url.pathname === '/' ? 'index.html' : normalize(url.pathname).replace(/^([/\\])+/, '');
    if (name.includes('..')) { response.writeHead(400); response.end(); return; }
    try {
      const body = name === 'sw.js' && worker !== null ? Buffer.from(worker) : readFileSync(join(dist, name));
      const cache = name === 'index.html' || name === 'sw.js' ? 'no-cache' : 'public, max-age=3600';
      response.writeHead(200, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream', 'Cache-Control': cache });
      response.end(body);
    } catch { response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not found'); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The test host did not start.');
  return { origin: `http://127.0.0.1:${address.port}`, publishWorker: source => { worker = source; }, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
/** The v0.9.0 worker, filled in with the same cache name and file list as the current build (tests/fixtures/sw-v0.9.0.template.js). */
export function oldWorkerFor(current: string, template: string): string {
  const files = /const FILES = (\[[^\]]*\]);/.exec(current)?.[1];
  if (!files) throw new Error('The built worker has no file list.');
  return template.replace('__CACHE_NAME__', 'diamond-ledger-shell-v090-fixture').replace('__SHELL_FILES__', files);
}
