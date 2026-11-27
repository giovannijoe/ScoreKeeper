import type { ReactElement } from 'react';

/** Bottom navigation for the game views. v0.7.1: Score, Stats, Scorebook. v0.7.2: Teams and More (exports, new game, restore) join them. */
export type GameView = 'score' | 'stats' | 'book' | 'teams' | 'more';
const ICONS: Record<GameView, ReactElement> = {
  score: <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />,
  stats: <path d="M6 19V11M12 19V5M18 19v-5" />,
  book: <path d="M5 4.5h11.5a2 2 0 0 1 2 2V19.5H7a2 2 0 0 1-2-2ZM5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h6" />,
  teams: <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18.3 14.9c1.7.8 2.9 2.5 3.2 5.1" />,
  more: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3.2" />,
};
const VIEWS: [GameView, string][] = [['score', 'Score'], ['stats', 'Stats'], ['book', 'Scorebook'], ['teams', 'Teams'], ['more', 'More']];
export function BottomNav({ tab, onChange }: { tab: GameView; onChange: (view: GameView) => void }) {
  return <nav className="bottom-nav" aria-label="Game views">{VIEWS.map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => onChange(key)}>
    <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">{ICONS[key]}</svg></span>
    <span className="nav-label">{label}</span></button>)}</nav>;
}
