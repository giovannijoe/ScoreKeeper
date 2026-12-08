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
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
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
    <summary aria-label={label}><span aria-hidden="true">⋮</span></summary>
    <div className="row-menu-list" onClick={e => {
      if (!(e.target as HTMLElement).closest('button')) return;
      const before = document.activeElement; // where focus is as the action is chosen
      close();
      // Keyboard and screen-reader focus returns to this row's ⋮ (it stays on the moved player); after Remove the row is gone. Only while focus has not been moved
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
