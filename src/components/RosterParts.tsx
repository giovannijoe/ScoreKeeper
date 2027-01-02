import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';

/** Two-letter team monogram: first letters of the first and last words ("Sunday Sluggers" → "SS"), or the first two letters of a one-word name. */
export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = (w: string) => Array.from(w)[0] ?? ''; // whole characters, so an emoji is never cut in half
  const pick = words.length > 1 ? first(words[0]) + first(words[words.length - 1]) : Array.from(words[0]).slice(0, 2).join('');
  return pick.toUpperCase();
};
/** Team identity mark (decorative: the team name is always written next to it). */
export function Monogram({ name }: { name: string }) {
  return <span className="monogram" aria-hidden="true">{initials(name)}</span>;
}

/**
 * v0.7.2 row menu (⋮): the less frequent row actions (move up / down, bench, remove) behind one control, so a roster row fits one line.
 * A <details> disclosure: works with keyboard and screen readers without script. Opening one closes any other; choosing an action,
 * Escape, or a tap outside closes it. Each action keeps its own accessible name (for example "Move Mike up").
 */
export function RowMenu({ label, children, icon = '⋮' }: { label: string; children: ReactNode; icon?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => { if (ref.current) ref.current.open = false; };
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const onToggle = () => {
    const el = ref.current; if (!el) return;
    setOpen(el.open);
    if (el.open) document.querySelectorAll<HTMLDetailsElement>('details.row-menu[open]').forEach(d => { if (d !== el) d.open = false; });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDetailsElement>) => {
    if (e.key === 'Escape' && ref.current?.open) { e.stopPropagation(); close(); ref.current.querySelector('summary')?.focus(); }
  };
  return <details ref={ref} className="row-menu" onToggle={onToggle} onKeyDown={onKeyDown}>
    <summary aria-label={label}><span aria-hidden="true">{icon}</span></summary>
    <div className="row-menu-list" onClick={e => {
      if (!(e.target as HTMLElement).closest('button')) return;
      const before = document.activeElement; // where focus is as the action is chosen
      close();
      // Keyboard and screen-reader focus returns to this row's menu summary (it stays with the row); after Remove the row is gone. Only while focus has not been moved
      // on since the action was chosen: still where it was (or on the menu's own, now hidden, button), or dropped to the page. A person who has already reached
      // another control, for example a row's drag grip, keeps focus there.
      requestAnimationFrame(() => {
        const el = ref.current, now = document.activeElement;
        if (el?.isConnected && (!now || now === document.body || now === before || el.contains(now))) el.querySelector('summary')?.focus();
      });
    }}>{children}</div>
  </details>;
}

/** Moves one item to a new position (the index it ends up at). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]; const [item] = next.splice(from, 1); next.splice(Math.max(0, Math.min(to, next.length)), 0, item); return next;
}
/**
 * v0.8.1 drag to reorder. Each row has a grip button: drag it with a finger or a mouse (pointer events, so it works on iPhone Safari),
 * or focus it and use the arrow keys. While dragging, the row being moved and the place it will land are marked.
 */
export function useDragReorder(count: number, onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  /** The index the dragged row would take: the number of OTHER rows whose middle is above the pointer. */
  const target = (from: number, y: number) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    return rows.filter((row, i) => i !== from && y > row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2).length;
  };
  const handle = (i: number, name: string) => ({
    type: 'button' as const, className: 'drag-handle', 'aria-label': `Drag ${name} to reorder (arrow keys also move it)`,
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ from: i, to: i }); },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => { if (drag) { const to = target(drag.from, e.clientY); if (to !== drag.to) setDrag({ ...drag, to }); } },
    onPointerUp: () => { if (drag) { if (drag.to !== drag.from) onMove(drag.from, drag.to); setDrag(null); } },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onMove(i, i - 1); }
      if (e.key === 'ArrowDown' && i < count - 1) { e.preventDefault(); onMove(i, i + 1); }
    },
  });
  const rowClass = (i: number) => !drag || drag.from === drag.to ? (drag?.from === i ? ' dragging' : '') : i === drag.from ? ' dragging' : i === drag.to ? (drag.to < drag.from ? ' drop-before' : ' drop-after') : '';
  return { listRef, handle, rowClass };
}

/** A row's place while dragging between lists: which list, and the index it would take there. */
export interface DragPos { list: string; index: number }
export interface DragBinding {
  listRef: (el: HTMLOListElement | null) => void; listClass: string;
  handle: (i: number, name: string) => ReturnType<ReturnType<typeof useDragReorder>['handle']>; rowClass: (i: number) => string;
}
/**
 * v0.9.3 (F4) drag between lists: the same grip as useDragReorder, but a row can also be dropped on ANOTHER list (bench into the batting
 * order and back). The list under the finger (or the nearest one) receives the row at the place marked. Arrow keys still reorder within a
 * list, and the ⋮ menu keeps "Move … to batting order / to bench", so nothing depends on dragging.
 */
export function useDragLists(counts: Readonly<Record<string, number>>, onMove: (from: DragPos, to: DragPos) => void): (list: string) => DragBinding {
  const lists = useRef(new Map<string, HTMLOListElement>());
  const [drag, setDrag] = useState<{ from: DragPos; to: DragPos } | null>(null);
  const locate = (from: DragPos, y: number): DragPos => {
    let best: { list: string; el: HTMLOListElement; d: number } | null = null;
    for (const [list, el] of lists.current) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect(), d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (!best || d < best.d) best = { list, el, d };
    }
    if (!best) return from;
    const target = best, rows = [...target.el.children] as HTMLElement[];
    return { list: target.list, index: rows.filter((row, i) => !(target.list === from.list && i === from.index) && y > row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2).length };
  };
  const same = (a: DragPos, b: DragPos) => a.list === b.list && a.index === b.index;
  return (list: string): DragBinding => {
    const count = counts[list] ?? 0;
    const across = !!drag && drag.to.list !== drag.from.list;
    return {
      listRef: el => { if (el) lists.current.set(list, el); else lists.current.delete(list); },
      listClass: `${drag ? ' drag-active' : ''}${across && drag?.to.list === list ? ' drop-target' : ''}`,
      handle: (i: number, name: string) => ({
        type: 'button' as const, className: 'drag-handle', 'aria-label': `Drag ${name} to reorder (arrow keys also move it)`,
        onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ from: { list, index: i }, to: { list, index: i } }); },
        onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => { if (drag) { const to = locate(drag.from, e.clientY); if (!same(to, drag.to)) setDrag({ ...drag, to }); } },
        onPointerUp: () => { if (drag) { if (!same(drag.to, drag.from)) onMove(drag.from, drag.to); setDrag(null); } },
        onPointerCancel: () => setDrag(null),
        onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
          if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onMove({ list, index: i }, { list, index: i - 1 }); }
          if (e.key === 'ArrowDown' && i < count - 1) { e.preventDefault(); onMove({ list, index: i }, { list, index: i + 1 }); }
        },
      }),
      rowClass: (i: number) => {
        if (!drag) return '';
        if (drag.from.list === list && drag.from.index === i) return ' dragging';
        if (drag.to.list !== list || same(drag.to, drag.from)) return '';
        if (drag.from.list === list) return i === drag.to.index ? (drag.to.index < drag.from.index ? ' drop-before' : ' drop-after') : '';
        return i === drag.to.index ? ' drop-before' : i === count - 1 && drag.to.index === count ? ' drop-after' : '';
      },
    };
  };
}
