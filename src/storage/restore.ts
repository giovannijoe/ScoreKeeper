import { importAny } from '../domain/dispatch.ts';
import type { ReadOnlyLoaded } from '../domain/dispatch.ts';
import type { GameState } from '../domain/types.ts';
import type { OperationLock } from './operationLock.ts';
import { StaleStorageError } from './persistence.ts';

interface RestoreContext {
  lock: OperationLock; isStale: () => boolean; getCurrent: () => GameState | null; confirmReplace: (incoming: GameState) => boolean;
  /** v0.8.0: asked for every game backup before it is saved; false cancels (for example when it would replace newer plays in the game library). */
  confirmLibrary?: (incoming: GameState) => Promise<boolean>;
  accept: (state: GameState) => void; persist: (state: GameState) => Promise<void>; openLegacy: (loaded: ReadOnlyLoaded, json: string) => void | Promise<void>;
  error: (message: string) => void; busy: (value: boolean) => void;
}
/** Schema 4 replaces the active v0.5 slot (after confirmation); schema 1/2/3 open read-only; unknown schemas are rejected. */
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
    if (result.loaded.kind !== 'v4') { context.error(''); await context.openLegacy(result.loaded, text); return; }
    if (context.getCurrent() && !context.confirmReplace(result.loaded.state)) return;
    if (context.confirmLibrary && !(await context.confirmLibrary(result.loaded.state))) return;
    if (!context.lock.owns(token) || context.isStale()) throw new StaleStorageError();
    context.error(''); context.accept(result.loaded.state); await context.persist(result.loaded.state);
  } catch (error) { context.error(error instanceof Error ? error.message : 'Backup could not be read.'); }
  finally { if (context.lock.release(token)) context.busy(false); }
}
