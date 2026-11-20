import { transition } from '../domain/engine.ts';
import type { Action, GameState } from '../domain/types.ts';
import type { OperationLock } from './operationLock.ts';

interface SaveContext {
  lock: OperationLock; getCurrent: () => GameState | null; isStale: () => boolean;
  accept: (state: GameState) => void; persist: (state: GameState) => Promise<boolean>; error: (message: string) => void; busy: (value: boolean) => void;
}
export interface AcceptedSave { eventId: string; before: GameState; state: GameState }
/** Owns accepted-but-unsaved state; retry never re-applies its event or regenerates group children. */
export class SaveController {
  pending: AcceptedSave | null = null;
  private completed = new Set<string>();
  async submit(context: SaveContext, action: Action, eventId: string, expectedVersion: number, at: string): Promise<boolean> {
    const current = context.getCurrent();
    if (context.isStale() || !current || context.lock.locked) return false;
    if (this.completed.has(eventId)) return false;
    if (this.pending) { context.error('The accepted event is not saved. Retry that exact state or export a backup before proceeding.'); return false; }
    const token = context.lock.acquire(); if (!token) return false;
    context.busy(true); context.error('');
    try {
      const result = transition(current, { ...action, eventId, expectedVersion, at });
      if (!result.ok) { context.error(result.error.message); return false; }
      this.pending = { eventId, before: current, state: result.state };
      context.accept(result.state);
      return await this.commit(context);
    } finally { if (context.lock.release(token)) context.busy(false); }
  }
  /** Several events applied in memory and saved ONCE (v0.5 Edit = undo + replacement play). The accepted id is the last step's id, so Review's retry path covers the whole unit. */
  async submitMany(context: SaveContext, steps: readonly { action: Action; eventId: string }[], expectedVersion: number, at: string): Promise<boolean> {
    const current = context.getCurrent();
    if (context.isStale() || !current || context.lock.locked || !steps.length) return false;
    if (steps.some(s => this.completed.has(s.eventId))) return false;
    if (this.pending) { context.error('The accepted event is not saved. Retry that exact state or export a backup before proceeding.'); return false; }
    const token = context.lock.acquire(); if (!token) return false;
    context.busy(true); context.error('');
    try {
      let state = current, version = expectedVersion;
      for (const step of steps) {
        const result = transition(state, { ...step.action, eventId: step.eventId, expectedVersion: version, at });
        if (!result.ok) { context.error(result.error.message); return false; }
        state = result.state; version = state.version;
      }
      this.pending = { eventId: steps.at(-1)!.eventId, before: current, state };
      context.accept(state);
      return await this.commit(context);
    } finally { if (context.lock.release(token)) context.busy(false); }
  }
  async retry(context: SaveContext): Promise<boolean> {
    if (!this.pending || context.isStale()) return false;
    const token = context.lock.acquire(); if (!token) return false;
    context.busy(true); context.error('');
    try { return await this.commit(context); } finally { if (context.lock.release(token)) context.busy(false); }
  }
  private async commit(context: SaveContext): Promise<boolean> {
    const accepted = this.pending!;
    if (context.isStale() || context.getCurrent() !== accepted.state) { context.error('The game changed while a save was pending. Export the backup; reload the latest durable state before scoring.'); return false; }
    try {
      if (!await context.persist(accepted.state)) return false;
      this.completed.add(accepted.eventId); this.pending = null; return true;
    } catch (error) { context.error(error instanceof Error ? error.message : 'Game not saved. Retry or export a backup.'); return false; }
  }
}
