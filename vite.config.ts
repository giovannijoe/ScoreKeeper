import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function offlineShell(): Plugin {
  return {
    name: 'diamond-ledger-offline-shell', apply: 'build', enforce: 'post',
    generateBundle(_options, bundle) {
      const files = ['index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
        ...Object.keys(bundle).filter(name => /\.(js|css|woff2)$/.test(name))];
      const source = readFileSync(new URL('./src/sw.template.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(source).update(JSON.stringify(files));
      for (const item of Object.values(bundle)) hash.update(item.type === 'chunk' ? item.code : item.source);
      for (const file of ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) hash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: source.replace('__CACHE_NAME__', `diamond-ledger-shell-${hash.digest('hex').slice(0, 16)}`).replace('__SHELL_FILES__', JSON.stringify(files)) });
    },
  };
}
/** v1.2.1 (#91): the short commit shown next to the version in About and Sync details. CI and deploys set GITHUB_SHA; a local build
 *  asks git; a build outside a checkout shows the version alone. */
function buildCommit(): string {
  const ci = process.env.GITHUB_SHA?.trim();
  if (ci) return ci.slice(0, 7);
  try { return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
}
export default defineConfig({ plugins: [react(), offlineShell()], base: './', define: { __BUILD_COMMIT__: JSON.stringify(buildCommit()) } });
