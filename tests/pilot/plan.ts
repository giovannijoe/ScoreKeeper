import { prepared } from './scenarios/prepared.ts';
import { setup } from './scenarios/setup.ts';
import { conflict } from './scenarios/conflict.ts';
import { discardCases } from './scenarios/discard.ts';
import { handoff } from './scenarios/handoff.ts';
import { lineupCases } from './scenarios/lineup.ts';
import { seasonCases } from './scenarios/season.ts';

// The catalog sets execution order. Revoke membership last so cleanup
// cannot interrupt checks that still need the original Scorer role.
const catalog = [...prepared, ...setup.filter(test => test.check !== 6), conflict, ...discardCases, handoff, ...lineupCases, ...seasonCases, ...setup.filter(test => test.check === 6)];
const groups = new Map<string, number[]>([
  ['smoke', [1]],
  ['prepared', [1, 2]],
  ['access', [3, 4]],
  ['setup', [5, 6]],
  ['conflict', [7]],
  ['discard', [8, 9]],
  ['handoff', [10]],
  ['lineup', [11]],
  ['season', [12]],
]);

// Keep historical release membership explicit when adding new checks.
const release = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);
export const plans = {
  'v1.2.3': catalog.filter(scenario => release.has(scenario.check)),
  regression: catalog,
};

export function selectScenarios(plan: string, checks: string) {
  if (!Object.hasOwn(plans, plan)) throw new Error('Unknown pilot plan.');
  const scenarios = plans[plan as keyof typeof plans];
  const ids = new Set(scenarios.map(s => s.check));
  if (!ids.size || ids.size !== scenarios.length || (plan === 'v1.2.3' && ids.size !== release.size)) {
    throw new Error('Pilot plan has duplicate or missing checks.');
  }
  if (checks.trim() === 'all') return scenarios;
  const selected = new Set<number>();
  for (const part of checks.split(',')) {
    const key = part.trim();
    const members = groups.get(key) ?? (/^[1-9]\d*$/u.test(key) ? [Number(key)] : []);
    if (!members.length || members.some(id => !ids.has(id))) throw new Error('Unknown check number or group in pilot selection.');
    for (const id of members) selected.add(id);
  }
  return scenarios.filter(scenario => selected.has(scenario.check));
}
