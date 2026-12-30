import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/pilot',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/pilot',
  timeout: 28 * 60_000,
  expect: { timeout: 25_000 },
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list', { printSteps: false }]],
  use: { trace: 'off', video: 'off', screenshot: 'off', actionTimeout: 20_000 },
});
