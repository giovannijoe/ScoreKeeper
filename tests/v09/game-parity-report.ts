// #99: prints the parity report for the WP-3a fixtures as Markdown (read-only).
// Run: node --experimental-strip-types tests/v09/game-parity-report.ts
import { formatParityReport, parityReport } from '../../src/sync/gameParity.ts';
import { PARITY_FIXTURE } from './gameParityFixtures.ts';
console.log(formatParityReport(parityReport(PARITY_FIXTURE)));
