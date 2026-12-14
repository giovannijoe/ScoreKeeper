// v0.9.5 (B-111): user-facing names for the stat policy. "Custom" alone did not say what changed.
export type StatPolicyLabel = 'strict' | 'custom';
export type SeasonStatLabel = StatPolicyLabel | 'mixed';

/** Game info and exports use the long form; compact cards use the short form. */
export function statPolicyLabel(label: StatPolicyLabel, long = false): string {
  if (label === 'strict') return long ? 'Strict statistics' : 'Strict';
  return long ? 'Includes team scoring choices: RBI on error' : 'Team scoring choices';
}
export function seasonStatsLabel(label: SeasonStatLabel, long = false): string {
  if (label === 'mixed') return long ? 'Mixed strict and team scoring choices' : 'Mixed';
  return statPolicyLabel(label, long);
}