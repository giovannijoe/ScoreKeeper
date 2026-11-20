// Version dispatch: schema 4 → diamond-v4 (writable, v0.5); schema 3 → frozen v0.4 replay (read-only); schema 1/2 → frozen v0.3 replay (read-only).
import { importBackup as importV4 } from './export.ts';
import { importBackup as importV3, backupJson as v3Backup, statsCsv as v3Stats, inningsCsv as v3Innings } from '../frozen/v04/domain/export.ts';
import type { GameState as V3State } from '../frozen/v04/domain/types.ts';
import { importBackup as importFrozen, backupJson as frozenBackup, statsCsv as frozenStats, inningsCsv as frozenInnings } from '../frozen/v03/domain/export.ts';
import type { GameState as FrozenState } from '../frozen/v03/domain/types.ts';
import type { GameState } from './types.ts';

export type Loaded = { kind: 'v4'; state: GameState } | { kind: 'v3'; schema: 3; state: V3State } | { kind: 'legacy'; schema: 1 | 2; state: FrozenState };
export type ReadOnlyLoaded = Exclude<Loaded, { kind: 'v4' }>;
export type LoadResult = { ok: true; loaded: Loaded } | { ok: false; message: string };
export function schemaOf(text: string): number | null {
  try { const data = JSON.parse(text); return typeof data?.schemaVersion === 'number' ? data.schemaVersion : null; } catch { return null; }
}
export function importAny(text: string): LoadResult {
  const schema = schemaOf(text);
  if (schema === 4) { const r = importV4(text); return r.ok ? { ok: true, loaded: { kind: 'v4', state: r.state } } : { ok: false, message: r.error.message }; }
  if (schema === 3) { const r = importV3(text); return r.ok ? { ok: true, loaded: { kind: 'v3', schema: 3, state: r.state } } : { ok: false, message: r.error.message }; }
  if (schema === 1 || schema === 2) { const r = importFrozen(text); return r.ok ? { ok: true, loaded: { kind: 'legacy', schema, state: r.state } } : { ok: false, message: r.error.message }; }
  return { ok: false, message: 'Unknown or missing schema version. Nothing was replaced.' };
}
export const legacyExports = { backupJson: frozenBackup, statsCsv: frozenStats, inningsCsv: frozenInnings };
/** v0.4 (schema 3) games keep their own frozen engine and exports. */
export const v3Exports = { backupJson: v3Backup, statsCsv: v3Stats, inningsCsv: v3Innings };
