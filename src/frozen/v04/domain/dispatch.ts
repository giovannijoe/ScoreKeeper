// Version dispatch: schema 3 → diamond-v3 (writable); schema 1/2 → frozen v0.3 replay (read-only in v0.4).
import { importBackup as importV3 } from './export.ts';
import { importBackup as importFrozen, backupJson as frozenBackup, statsCsv as frozenStats, inningsCsv as frozenInnings } from '../../v03/domain/export.ts';
import type { GameState as FrozenState } from '../../v03/domain/types.ts';
import type { GameState } from './types.ts';

export type Loaded = { kind: 'v3'; state: GameState } | { kind: 'legacy'; schema: 1 | 2; state: FrozenState };
export type LoadResult = { ok: true; loaded: Loaded } | { ok: false; message: string };
export function schemaOf(text: string): number | null {
  try { const data = JSON.parse(text); return typeof data?.schemaVersion === 'number' ? data.schemaVersion : null; } catch { return null; }
}
export function importAny(text: string): LoadResult {
  const schema = schemaOf(text);
  if (schema === 3) { const r = importV3(text); return r.ok ? { ok: true, loaded: { kind: 'v3', state: r.state } } : { ok: false, message: r.error.message }; }
  if (schema === 1 || schema === 2) { const r = importFrozen(text); return r.ok ? { ok: true, loaded: { kind: 'legacy', schema, state: r.state } } : { ok: false, message: r.error.message }; }
  return { ok: false, message: 'Unknown or missing schema version. Nothing was replaced.' };
}
export const legacyExports = { backupJson: frozenBackup, statsCsv: frozenStats, inningsCsv: frozenInnings };
