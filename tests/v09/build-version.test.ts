// v0.9.6: the About panel and the sync engine report BUILD; it must match the package version (v0.9.6 shipped with v0.9.5).
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
test('BUILD in App.tsx matches the package.json version', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
  const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  const build = /export const BUILD = '([^']+)';/.exec(app)?.[1];
  assert.equal(build, `v${pkg.version}`);
});
