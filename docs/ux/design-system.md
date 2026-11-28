# Scorekeeper design system

Established in UX Phase 1 (release v0.7.0, branch feature/ux-design-system), extended for live scoring in UX Phase 2 (release v0.7.1, branch feature/ux-scoring) and for setup, teams and lineups in UX Phases 3–4 (release v0.7.2, branch feature/ux-setup). Presentation only: no engine, storage or workflow changes.

## Files
| File | Holds |
|---|---|
| `src/tokens.css` | All design tokens (CSS custom properties) and the two `@font-face` rules. Imported first by `src/main.tsx`. |
| `src/styles.css` | Every rule. References tokens only (no colour or radius literals except `50%`). Order is significant. |
| `src/assets/fonts/` | Self-hosted Inter (variable, Latin) and Barlow Condensed 700 (Latin), with OFL licences and provenance (`README.md`). |
| `.kiro/steering/design-system.md` | Rules Kiro loads when editing CSS or TSX under `src/` (reference it with `#design-system` for other files). |
| `src/components/BottomNav.tsx` | Bottom navigation for the game views, with inline SVG icons: Score, Stats, Scorebook (v0.7.1), Teams and More (v0.7.2). |
| `src/components/SetupParts.tsx` | v0.7.2 `StepBar` (setup progress), `Stepper` (number field with −/+), `SidePicker` (Away / Home pill). |
| `src/components/RosterParts.tsx` | v0.7.2 `RowMenu` (⋮ row menu on a `<details>`) and `Monogram` (two-letter team mark, `initials()`). |
| `src/components/StatsViews.tsx` | v0.8.0 `StatsScreen`: This game (the existing box score), Season and Games, plus a past game's detail. Pure figures come from `src/domain/library.ts`. |

## Tokens
| Group | Names |
|---|---|
| Surfaces | `--bg --panel --soft --sunken --tint --accent-soft --highlight --panel-alt --control-bg --scrim` |
| Text | `--ink --muted --ink-faint --on-fill` |
| Lines | `--line --line-strong --line-accent` |
| Accent | `--accent --accent-2` |
| Status | `--out --out-bg --out-line · --safe --safe-ink --safe-bg --safe-line · --amber --amber-ink --amber-bg --amber-line --amber-soft` |
| Focus / disabled | `--focus · --disabled-bg --disabled-ink --disabled-line` |
| Coed tag | `--cat-f-bg --cat-f-line --cat-f-ink` |
| Feature (dark; the live scoreboard and, from v0.8.0, the season summary) | `--feature --feature-ink --feature-muted --feature-line --feature-raised --feature-out` |
| Elevation | `--shadow-card --shadow-thumb --shadow-overlay --shadow-nav` |
| Radius | `--radius-xs 6 · --radius-sm 10 · --radius-md 12 · --radius-lg 16 · --radius-pill` |
| Spacing | `--space-1 4 · -2 8 · -3 12 · -4 16 · -5 20 · -6 24 · -8 32 · -10 40` |
| Touch | `--tap-min 44 · --tap 48 · --tap-lg 64 · --tap-xl 84` |
| Motion | `--dur-fast 120ms · --dur-base 200ms · --ease-standard` |
| Type | `--font-body --font-display · --text-3xs (scoreboard tile labels only) --text-2xs … --text-2xl · --display-sm … --display-xl · --weight-* · --leading-* · --tracking-*` |

Contrast: ink 18.7:1; muted 8.4:1 on panel, 7.5:1 on bg, 7.2:1 on soft, 7.1:1 on tint (never below 6.4:1 on any surface); accent 11.5:1 with white; unfilled-control borders 3.8:1. Scoreboard: feature-ink 17.8:1 and feature-muted 9.1:1 on --feature (15.1:1 and 7.8:1 on the --feature-raised tiles); outs marks (--feature-out) 6.4:1 and 5.4:1.

## Primitives
Cards `.panel` (radius 16, card shadow); nested cards (radius 12); buttons `.primary/.secondary/.quiet/.danger` with `.small` (44) / default (48) / `.big` (64) / `.full`; `.file-picker`; inputs (radius 12, 3:1 border); `.seg` option groups; `.tabs` pill segmented control; `.badge`, `.chip`, `.status-chip` pills; `.notice/.info/.error`; `.eyebrow`; `.section-heading`; `.button-row`; `.form-grid`; `.check`; `Dialog` (modal card or full-height sheet).

Typography: body Inter; h1, h2, `.eyebrow` and numeric displays (`.scoreline strong`, `.half-summary .value`, `.big-number`) in Barlow Condensed Bold with tabular numerals.

Live game (v0.7.1):
- `BottomNav` (`.bottom-nav`): fixed to the bottom edge while a game is open; `.app.has-nav` reserves its height so nothing ends underneath. Buttons keep the `Game views` navigation name and `aria-pressed`. Visual tests capture it at the end of full-page screenshots (`tests/browser/visual-fullpage.css`).
- `.scoreboard`: the Score region on the dark feature surface, laid out as one grid (us · inning line and Call last inning · them, then the tiles, then the fence line and Line score). The DOM order is unchanged; `.scoreline` is `display: contents` inside it. The dark surface is used for this card only.
- `.scoring`: the scoring panel. `.play-group` + `.play-group-label` label the three groups of play buttons (Hits & walks, Outs, Other plays); `.play-grid` is three columns.
- Large text: `.scoreboard` and `.scoring` are size containers. `@container … (max-width: 18em)` (em = the container's own text size) stacks the teams, moves the diamond above the batter strip and uses two columns of play buttons once text is large. Rows of buttons size their columns in rem. Buttons never hyphenate (`hyphens: manual`).

Setup, teams and lineups (v0.7.2):
- `BottomNav` has five views: Score, Stats, Scorebook, Teams, More. `.bottom-nav` is a size container (`nav`): below 28em of its own text (large text) the labels are visually hidden and stay the buttons' accessible names.
- More (`tab === 'more'`) holds *Keep your scorebook* (exports, Undo latest unit, read-only earlier games) and *New game or backup file* (Set up a new game, Restore). Teams (`tab === 'teams'`) shows the `Teams` screen in a game (`inGame`, `backLabel`); the game keeps its own roster copy.
- `.status-pill` (`.is-ok`, `.is-warn`, `.status-bad`): the save and offline status as two chips in the header; same words as before.
- Setup: `.steps` (three stages, no numbers; `.here` = on this screen, `aria-current="step"`), `.panel.setup-form` (transparent) with `.setup-card` stages (`.card-label` heading), `.stepper-grid` / `.stepper`, `.seg.side-pill` (white thumb on a sunken track), `.check.switch` (styled checkbox, text first), `.sticky-actions` (sticky Next / Start; full-page screenshots place it at the end of the form via `visual-fullpage.css`).
- Rosters: `.roster-row` (slot, `.jersey` badge, `.player-name`, `RowMenu`; `.row-extra` second line for M / F and Active), `.row-menu` / `.row-menu-list` (`.menu-danger` for Remove). One menu open at a time; Escape or a tap outside closes it.
- Identity: `.monogram`, `.team-identity` (beside Our team), `.team-card` (saved team, Teams list), `.team-heading` (quick setup summary).
- Large text: `.section-heading:has(> button)` wraps; `.rule-summary` is a size container (status chips move under their value below 16em). Row menus sit above the sticky bar and the bottom bar (z-index 11); `html:has(.sticky-actions)` sets `scroll-padding-bottom`.

Stats and the game library (v0.8.0):
- `StatsScreen` opens on **This game** (the unchanged `StatsView`, heading *Batting statistics*); `.seg.side-pill.stats-tabs` (group *Stats views*) switches to **Season** and **Games**. From Setup (no game in progress) only Season and Games are shown, under a *Season stats and past games* panel with ← Back to setup.
- `.season-card`: the season summary on the dark feature surface (team · year, stat label, four KPIs in a `dl.season-kpis`, runs line). This and `.scoreboard` are the only dark cards.
- `.search-field` (label + search input), `.chip-row` of `.chip` toggles (`aria-pressed`), `.metric-chips` for the leader measure.
- `.leader-list` (rank, `.jersey-badge`, name, decorative `.leader-bar`, value). It is a size container: below 17em the bar moves under the name and the badge is dropped.
- `.game-list` of `.game-row` buttons (`.result-mark` W / L / T / •, matchup, date and detail, score). Below 16em of its own text the score moves under the matchup. `.game-detail-line`, `table.line-score` and `table.season-table` reuse the table primitives.

## Conventions
See `.kiro/steering/design-system.md` (rules 1–11). Inputs keep `font-size: 16px` (iOS zoom).

## Screen ownership of remaining literals
v0.7.2 converted the Review sheet's spacing and type values that equal a token (19 values, no visual change) and wrote every new setup, roster, teams and More rule with tokens. Older Setup / Confirm rules keep a few px values without an exact token (6, 10, 14 px). v0.8.0 wrote every Stats rule with tokens; the shared table rules keep their v0.6 px padding. The scoring screen was done in v0.7.1; its remaining px values are field geometry and compact half-steps, commented in styles.css. v0.8.1 wrote the drag grip, Setup pages and Export rules with tokens.

## Dark mode (not implemented)
Add one `:root[data-theme="dark"] { … }` (or `@media (prefers-color-scheme: dark)`) block to `src/tokens.css` that overrides the same names, then change `color-scheme`. No rule in styles.css should need to change.

## UX release plan (target: the approved end-state mock-up)
| Release | Scope | Version rule |
|---|---|---|
| v0.7.0 Look | Design system (UX Phase 1) | presentation only |
| v0.7.1 Scoring | Live scoring (Phase 2) plus the bottom navigation bar | presentation only |
| v0.7.2 Setup and lineup | Teams, lineup and game setup (Phase 3 and the rest of Phase 4); Teams and More in the bottom bar | presentation only |
| v0.8.0 Stats | Statistics (Phase 5) plus a local game library (past games), as in Milestone B of docs/roadmap.md | storage change: new library records (no database upgrade) |
| v0.8.1 Field feedback | Leagues based on an association; HR never locked; smaller play grid; Discard; all-games backup; Game and Lineup pages with drag to reorder; Export view; plain-language text | optional rule fields (no database upgrade) |
| v0.9.0 | First release on real internet infrastructure (Milestone C) | outside the UX plan |

Patch version (0.7.x) = presentation only; minor version (0.8.0) = a storage or data-model change. v0.8.1 adds only optional fields and stays in 0.8.x, because v0.9 is reserved for internet infrastructure.

## Visual change process (every release)
1. Changes arrive as a pre-verified release kit: a git patch series (one commit per change class), exact expectations (base commit, tree hash, changed paths, test counts, which screenshots must / may / must not change) and scripts (`release.sh preflight | apply | test | publish | approve | merge`). The kit author has already run the unit, functional and walkthrough suites on the patched tree.
2. The scripts apply the series on a feature branch, run the regression gates, open a Draft PR and check the CI screenshot differences against the plan. CI `visual` stays red on the Draft PR until the baseline commit; `validate` must always be green.
3. Giovanni reviews the CI diagnostics report and approves by typing the approval phrase (or lists screens to change).
4. After approval, the script runs *Update visual baselines (manual)*, verifies the new baselines change exactly the reviewed screens, commits the PNGs alone, once, and both CI jobs turn green.
5. Record the release in `docs/ux/<release>-visual-changes.md`.
