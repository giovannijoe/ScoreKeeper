import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Dialog({ title, children, onClose, sheet = false, screen = false }: { title: string; children: ReactNode; onClose: () => void; sheet?: boolean; screen?: boolean }) {
  const backdrop = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const background = Array.from(document.body.children).filter(e => e !== backdrop.current) as HTMLElement[];
    const originals = background.map(e => e.inert);
    background.forEach(e => { e.inert = true; }); document.body.style.overflow = 'hidden';
    const focusables = () => Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]') ?? []).filter(e => e.getClientRects().length > 0);
    (focusables()[0] ?? dialog.current)?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key === 'Tab') {
        const all = focusables(), first = all[0], last = all.at(-1);
        if (!first) { e.preventDefault(); dialog.current?.focus(); }
        else if (e.shiftKey && (document.activeElement === first || !dialog.current?.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !dialog.current?.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    };
    const containFocus = (e: FocusEvent) => { if (!dialog.current?.contains(e.target as Node)) (focusables()[0] ?? dialog.current)?.focus(); };
    document.addEventListener('keydown', keydown); document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('keydown', keydown); document.removeEventListener('focusin', containFocus);
      background.forEach((e, i) => { e.inert = originals[i]; }); document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(<div ref={backdrop} className={screen ? 'dialog-screen' : `modal-backdrop${sheet ? ' review-backdrop' : ''}`}><div ref={dialog} className={screen ? 'dialog-page' : sheet ? 'review-sheet' : 'modal panel'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
    {!sheet && !screen && <div className="section-heading"><h2>{title}</h2><button className="quiet" aria-label="Cancel and close" onClick={onClose}>✕</button></div>}{children}
  </div></div>, document.body);
}
