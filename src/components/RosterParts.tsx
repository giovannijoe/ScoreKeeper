import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

/** Two-letter team monogram: first letters of the first and last words ("Sunday Sluggers" → "SS"), or the first two letters of a one-word name. */
export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const pick = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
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
    <div className="row-menu-list" onClick={e => { if ((e.target as HTMLElement).closest('button')) close(); }}>{children}</div>
  </details>;
}
