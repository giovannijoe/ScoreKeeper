// Browser functional + visual suites (Playwright Test). The original 51-check walkthrough (scripts/browser-smoke.mjs) is unchanged and still runs separately.
// Functional specs run on every platform. Visual specs compare against baselines generated in the pinned CI container image only (see tests/browser/README.md).
import { defineConfig } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
// v0.9.0 cloud specs (tests/browser/cloud*.spec.ts): a second build of the same app, configured for the simulated cloud
// (tests/cloud-sim/server.ts: the in-memory server with the database's rules behind Supabase's HTTP endpoints). The default build
// above has no cloud settings, so every existing spec and screenshot runs the app exactly as v0.8.1.
const SIM_URL = 'http://127.0.0.1:54399';
const CLOUD_URL = 'http://127.0.0.1:4174';
const CI = !!process.env.CI;
const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } as const;

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'test-results',
  // Baselines are committed, one folder per visual project, with no OS suffix: they are only valid for the pinned Linux image.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: CI,
  updateSnapshots: 'none', // baselines change only through an explicit --update-snapshots run (see the manual "Update visual baselines" workflow)
  retries: 0, // a retry would hide a flaky test; fix the test instead
  workers: CI ? 2 : undefined,
  reporter: CI ? [['list'], ['json', { outputFile: 'test-results/results.json' }], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  expect: {
    toHaveScreenshot: {
      // Conservative tolerance (documented in tests/browser/README.md): same container image => output should be identical, so only
      // sub-pixel anti-aliasing noise is allowed. 0.1% of a 390x844 page is about 330 pixels: a changed word or icon still fails.
      threshold: 0.1,
      maxDiffPixelRatio: 0.001,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  use: { baseURL: BASE_URL, serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US', colorScheme: 'light', reducedMotion: 'reduce', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`, url: BASE_URL, reuseExistingServer: true, timeout: 60_000 },
    { command: 'node --experimental-strip-types tests/cloud-sim/server.ts', url: `${SIM_URL}/__sim/health`, reuseExistingServer: true, timeout: 60_000 },
    {
      command: 'npx vite build --outDir dist-cloud --emptyOutDir --logLevel warn && npx vite preview --outDir dist-cloud --host 127.0.0.1 --port 4174 --strictPort',
      url: CLOUD_URL, reuseExistingServer: true, timeout: 240_000,
      env: { VITE_SK_CLOUD_URL: SIM_URL, VITE_SK_CLOUD_KEY: 'sb_publishable_simulated-cloud' },
    },
  ],
  projects: [
    { name: 'functional', testIgnore: /visual\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, ...phone } },
    { name: 'visual-390x844', testMatch: /visual\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, ...phone } },
    { name: 'visual-360x800', testMatch: /visual\.spec\.ts/, use: { viewport: { width: 360, height: 800 }, ...phone } },
  ],
});
