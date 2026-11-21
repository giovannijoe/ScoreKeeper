// CI guard: fail if any Playwright test failed, was skipped, or only passed on retry. Prints the counts for the job log.
import { readFileSync } from 'node:fs';
const file = process.argv[2] ?? 'test-results/results.json';
const { stats } = JSON.parse(readFileSync(file, 'utf8'));
console.log(`Playwright: ${stats.expected} passed, ${stats.unexpected} failed, ${stats.flaky} flaky, ${stats.skipped} skipped`);
if (stats.unexpected || stats.flaky || stats.skipped || !stats.expected) process.exit(1);
