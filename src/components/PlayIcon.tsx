/** Decorative marks accompanying a named batter or runner. */
export function PlayIcon({ batter = false }: { batter?: boolean }) {
  return <svg className="play-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
    {batter ? <><path d="M4 20l6-6 7-10a2.2 2.2 0 0 1 3 3l-10 7M3 19l2 2" /></> : <>
      <circle cx="16" cy="4" r="2" fill="currentColor" stroke="none" />
      <path d="m5 10 3-4 5 1-4 7 6 2-1 6M13 7l3 5h4M9 14l-3 5H2" />
    </>}
  </svg>;
}
