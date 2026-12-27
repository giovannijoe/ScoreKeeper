import { prepared } from './scenarios/prepared.ts';
import { setup } from './scenarios/setup.ts';
import { conflict } from './scenarios/conflict.ts';
import { discardCases } from './scenarios/discard.ts';

// Put permission-revocation last so a failure restoring the invitation
// cannot interrupt checks that need the original membership.
const cases = [...prepared, ...setup.filter(test => test.check !== 6), conflict, ...discardCases, ...setup.filter(test => test.check === 6)];
export const plans = { 'v1.2.3': cases } as const;

export function selectScenarios(plan: string, checks: string) {
  if (!Object.hasOwn(plans, plan)) throw new Error('Unknown pilot plan.');
  const scenarios = plans[plan as keyof typeof plans];
  if (!checks.trim() || checks.trim() === 'all') return scenarios;
  const ids = checks.split(',').map(check => check.trim());
  if (ids.some(id => !scenarios.some(test => String(test.check) === id))) throw new Error('Unknown check number in pilot selection.');
  return scenarios.filter(test => ids.includes(String(test.check)));
}
