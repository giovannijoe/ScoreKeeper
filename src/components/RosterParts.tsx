import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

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
      close();
      // Keyboard and screen-reader focus returns to this row's ⋮ (it stays on the moved player); after Remove the row is gone.
      requestAnimationFrame(() => { if (ref.current?.isConnected) ref.current.querySelector('summary')?.focus(); });
    }}>{children}</div>
  </details>;
}
