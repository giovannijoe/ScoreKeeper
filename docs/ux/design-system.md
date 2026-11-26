# Scorekeeper design system

Established in UX Phase 1 (release v0.7.0, branch feature/ux-design-system) and extended for live scoring in UX Phase 2 (release v0.7.1, branch feature/ux-scoring). Presentation only: no engine, storage or workflow changes.

## Files
| File | Holds |
|---|---|
| `src/tokens.css` | All design tokens (CSS custom properties) and the two `@font-face` rules. Imported first by `src/main.tsx`. |
| `src/styles.css` | Every rule. References tokens only (no colour or radius literals except `50%`). Order is significant. |
| `src/assets/fonts/` | Self-hosted Inter (variable, Latin) and Barlow Condensed 700 (Latin), with OFL licences and provenance (`README.md`). |
| `.kiro/steering/design-system.md` | Rules Kiro loads when editing CSS or TSX under `src/` (reference it with `#design-system` for other files). |
| `src/components/BottomNav.tsx` | v0.7.1 bottom navigation for the game views (Score, Stats, Scorebook), with inline SVG icons. |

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
| Feature (dark; the live scoreboard only) | `--feature --feature-ink --feature-muted --feature-line --feature-raised --feature-out` |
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

## Conventions
See `.kiro/steering/design-system.md` (rules 1–8). Inputs keep `font-size: 16px` (iOS zoom); moving to rem is a v0.7.2 decision.

## Screen ownership of remaining literals
Screen-specific spacing and type literals stay until their release: Review sheet (v0.7.2, with the lineup work), roster, teams, setup and confirm (v0.7.2), stats and tables (v0.8.0). The scoring screen was done in v0.7.1; its remaining px values are field geometry and compact half-steps, commented in styles.css.

## Dark mode (not implemented)
Add one `:root[data-theme="dark"] { … }` (or `@media (prefers-color-scheme: dark)`) block to `src/tokens.css` that overrides the same names, then change `color-scheme`. No rule in styles.css should need to change.

## UX release plan (target: the approved end-state mock-up)
| Release | Scope | Version rule |
|---|---|---|
| v0.7.0 Look | Design system (UX Phase 1) | presentation only |
| v0.7.1 Scoring | Live scoring (Phase 2) plus the bottom navigation bar | presentation only |
| v0.7.2 Setup and lineup | Teams, lineup and game setup (Phase 3 and the rest of Phase 4) | presentation only |
| v0.8.0 Stats | Statistics (Phase 5) plus a local game library (past games), as in Milestone B of docs/roadmap.md | storage schema change |
| v0.9.0 | First release on real internet infrastructure (Milestone C) | outside the UX plan |

Patch version (0.7.x) = presentation only; minor version (0.8.0) = a storage or data-model change.

## Visual change process (every release)
1. Changes arrive as a pre-verified kit: a git patch series (one commit per change class) plus a two-prompt runbook. The kit author has already run the unit, functional and walkthrough suites on the patched tree and proven that any "parity" commit changes no pixel.
2. Kiro applies the series on a feature branch, runs the standard validation once at the end, opens a Draft PR and prepares the review from the CI diagnostics artifact. CI `visual` stays red on the Draft PR until the baseline commit; `validate` must always be green.
3. Giovanni reviews the CI diagnostics report and approves (or lists screens to change).
4. After approval, Kiro runs *Update visual baselines (manual)*, commits the PNGs alone, once, and both CI jobs turn green.
5. Record the release in `docs/ux/<release>-visual-changes.md`.
