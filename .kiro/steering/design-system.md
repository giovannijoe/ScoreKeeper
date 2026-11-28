---
inclusion: fileMatch
fileMatchPattern: "src/**/*.{css,tsx}"
---
# Design system (UX modernization)

Scorekeeper's look is defined by tokens in `src/tokens.css` and the CSS primitives in `src/styles.css`. Details: `docs/ux/design-system.md`.

#[[file:src/tokens.css]]

1. Use tokens. Never add colour, radius, shadow, font-size or font-family literals to styles.css or TSX. Use a spacing literal only where no `--space-*` step fits, with a comment.
2. Reuse primitives before adding a class or component: .panel, .primary/.secondary/.quiet/.danger, .small/.big/.full, .badge, .chip, .seg, .tabs, .notice/.info/.error, .eyebrow, .section-heading, .button-row, .form-grid, .check (.switch), .status-chip, .status-pill, .file-picker, .play-group, .setup-card, .stepper, .side-pill, .sticky-actions, .roster-row, .monogram, and the Dialog, BottomNav, StepBar, Stepper, SidePicker, RowMenu and Monogram components. The dark feature surface (--feature*) is for the live scoreboard and the season summary (.season-card) only.
3. Rule order in styles.css is significant: never move rules; add screen styles to that screen's section.
4. Never rename or remove classes, ids or aria names used by tests. Never add text-transform (tests read innerText).
5. Touch targets: 48px default (`--tap`), 44px minimum (`--tap-min`; the play buttons use it since v0.8.1), at least 8px between scoring targets; keep the invisible ::after hit-area extensions.
6. Colour meaning: red = OUT or destructive, green = safe, amber = warning or unconfirmed, navy accent = primary or selected. Colour is never the only signal.
7. Hover only inside @media (hover: hover). Transitions only inside @media (prefers-reduced-motion: no-preference), and only for colour, border and shadow.
8. Visual changes follow docs/ux/design-system.md "Visual change process": committed screenshot baselines are updated once per release, only after Giovanni approves the CI diagnostics report. Never update baselines or thresholds on your own.
9. Large text (200 %) must never break a word or scroll sideways: size columns and flex bases in rem (not px), or use the `scoreboard` / `scoring` container queries in em; never rely on hyphenation. `tests/browser/scoring-layout.spec.ts` checks this on the scoring screens, and that all 14 play buttons fit above the bottom bar at 390 x 844, also after a play.
10. Roster rows keep their row actions (move to the top / up / down / to the bottom, bench, remove) in the ⋮ RowMenu with the same accessible names ("Move Mike up"), and start with a drag grip (`useDragReorder` in RosterParts.tsx: pointer events and arrow keys). Setup is two pages in one form (Game, Lineup); tests move between them with `toLineup()` / `coedOn()` in tests/browser/setup-helpers.ts and reach row actions with `rowAction()` in tests/browser/support.ts. During a game, exports, Set up a new game and Restore live in the More view; Teams is a bottom-bar view. `tests/browser/setup-layout.spec.ts` checks setup, rows, the bar and 200 % text on setup screens.
11. Stats (v0.8.0) opens on This game, whose table keeps the heading "Batting statistics" (tests read it with `statsRow()`). Season and Games read the game library: figures come from `src/domain/library.ts` (pure, unit-tested in tests/v08), never from screen code. Library records live in the 'snapshots' store under `game:<id>` keys and are written only by `saveGame` (in the same transaction as the active slot) and deleted only by `removeFromLibrary`. A season player is one name + jersey number (ids are reused by Setup's sample rows). `tests/browser/stats-library.spec.ts` checks the views, the sums and 200 % text.
12. v0.8.1: HR(F) is never locked by the fence limit; what a tap records over the limit comes from `src/domain/overLimit.ts` (unit-tested), never from screen code. League profiles may name the association they are based on (`applyAssociation` in profiles.ts sets only the coed option, the over-limit penalty and `sacFly`); a game without `sacFly` keeps the outfield-only rule. The scoreboard is drawn on the Score view only. Discard goes through `discardGame` and all-games import through `importLibrary` (never the active slot).
