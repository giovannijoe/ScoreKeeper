import { importBackup } from '../domain/export.ts';
import type { GameState } from '../domain/types.ts';
import type { OperationLock } from './operationLock.ts';
import { StaleStorageError } from './persistence.ts';

interface RestoreContext {
  lock: OperationLock;
  isStale: () => boolean;
  getCurrent: () => GameState | null;
  confirmReplace: () => boolean;
  accept: (state: GameState) => void;
  persist: (state: GameState) => Promise<void>;
  error: (message: string) => void;
  busy: (value: boolean) => void;
}
export async function restoreFile(file: { size: number; text: () => Promise<string> } | undefined, context: RestoreContext): Promise<void> {
  if (!file || context.isStale()) return;
  const token = context.lock.acquire(); if (!token) return;
  context.busy(true);
  try {
    if (file.size > 20_000_000) throw new Error('Backup exceeds 20 MB.');
    const text = await file.text();
    if (!context.lock.owns(token) || context.isStale()) throw new StaleStorageError();
    const result = importBackup(text);
    if (!result.ok) throw new Error(`Backup rejected without changing game: ${result.error.message}`);
    if (context.getCurrent() && !context.confirmReplace()) return;
    if (!context.lock.owns(token) || context.isStale()) throw new StaleStorageError();
    context.error(''); context.accept(result.state); await context.persist(result.state);
  } catch (error) { context.error(error instanceof Error ? error.message : 'Backup could not be read.'); }
  finally { if (context.lock.release(token)) context.busy(false); }
}
