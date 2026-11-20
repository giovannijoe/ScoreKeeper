import { importAny } from '../domain/dispatch.ts';
import type { Loaded } from '../domain/dispatch.ts';
import type { GameState } from '../domain/types.ts';
import type { OperationLock } from './operationLock.ts';
import { StaleStorageError } from './persistence.ts';

interface RestoreContext {
  lock: OperationLock; isStale: () => boolean; getCurrent: () => GameState | null; confirmReplace: () => boolean;
  accept: (state: GameState) => void; persist: (state: GameState) => Promise<void>; openLegacy: (loaded: Extract<Loaded, { kind: 'legacy' }>, json: string) => void | Promise<void>;
  error: (message: string) => void; busy: (value: boolean) => void;
}
/** Schema 3 replaces the active v3 slot (after confirmation); schema 1/2 open read-only; unknown schemas are rejected. */
export async function restoreFile(file: { size: number; text: () => Promise<string> } | undefined, context: RestoreContext): Promise<void> {
  if (!file || context.isStale()) return;
  const token = context.lock.acquire(); if (!token) return;
  context.busy(true);
  try {
    if (file.size > 20_000_000) throw new Error('Backup exceeds 20 MB.');
    const text = await file.text();
    if (!context.lock.owns(token) || context.isStale()) throw new StaleStorageError();
    const result = importAny(text);
    if (!result.ok) throw new Error(`Backup rejected without changing game: ${result.message}`);
    if (result.loaded.kind === 'legacy') { context.error(''); await context.openLegacy(result.loaded, text); return; }
    if (context.getCurrent() && !context.confirmReplace()) return;
    if (!context.lock.owns(token) || context.isStale()) throw new StaleStorageError();
    context.error(''); context.accept(result.loaded.state); await context.persist(result.loaded.state);
  } catch (error) { context.error(error instanceof Error ? error.message : 'Backup could not be read.'); }
  finally { if (context.lock.release(token)) context.busy(false); }
}
