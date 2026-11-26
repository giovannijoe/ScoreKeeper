import type { ReactElement } from 'react';

/** v0.7.1 bottom navigation for the game views (replaces the in-page Score / Stats / Scorebook tabs). Same names and states as before. */
export type GameView = 'score' | 'stats' | 'book';
const ICONS: Record<GameView, ReactElement> = {
  score: <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />,
  stats: <path d="M6 19V11M12 19V5M18 19v-5" />,
  book: <path d="M5 4.5h11.5a2 2 0 0 1 2 2V19.5H7a2 2 0 0 1-2-2ZM5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h6" />,
};
const VIEWS: [GameView, string][] = [['score', 'Score'], ['stats', 'Stats'], ['book', 'Scorebook']];
export function BottomNav({ tab, onChange }: { tab: GameView; onChange: (view: GameView) => void }) {
  return <nav className="bottom-nav" aria-label="Game views">{VIEWS.map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => onChange(key)}>
    <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">{ICONS[key]}</svg></span>
    <span className="nav-label">{label}</span></button>)}</nav>;
}
