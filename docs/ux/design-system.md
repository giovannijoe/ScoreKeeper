# Scorekeeper design system

Established in UX Phase 1 (release v0.7.0, branch feature/ux-design-system). Presentation only: no engine, storage or workflow changes.

## Files
| File | Holds |
|---|---|
| `src/tokens.css` | All design tokens (CSS custom properties) and the two `@font-face` rules. Imported first by `src/main.tsx`. |
| `src/styles.css` | Every rule. References tokens only (no colour or radius literals except `50%`). Order is significant. |
| `src/assets/fonts/` | Self-hosted Inter (variable, Latin) and Barlow Condensed 700 (Latin), with OFL licences and provenance (`README.md`). |
| `.kiro/steering/design-system.md` | Rules Kiro loads when editing CSS or TSX under `src/` (reference it with `#design-system` for other files). |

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
| Feature (dark, reserved for the v0.7.1 scoreboard) | `--feature --feature-ink --feature-muted --feature-line` |
| Elevation | `--shadow-card --shadow-thumb --shadow-overlay` |
| Radius | `--radius-xs 6 · --radius-sm 10 · --radius-md 12 · --radius-lg 16 · --radius-pill` |
| Spacing | `--space-1 4 · -2 8 · -3 12 · -4 16 · -5 20 · -6 24 · -8 32 · -10 40` |
| Touch | `--tap-min 44 · --tap 48 · --tap-lg 64 · --tap-xl 84` |
| Motion | `--dur-fast 120ms · --dur-base 200ms · --ease-standard` |
| Type | `--font-body --font-display · --text-2xs … --text-2xl · --display-sm … --display-xl · --weight-* · --leading-* · --tracking-*` |

Contrast: ink 18.7:1; muted 8.4:1 on panel, 7.5:1 on bg, 7.2:1 on soft, 7.1:1 on tint (never below 6.4:1 on any surface); accent 11.5:1 with white; unfilled-control borders 3.8:1.

## Primitives
Cards `.panel` (radius 16, card shadow); nested cards (radius 12); buttons `.primary/.secondary/.quiet/.danger` with `.small` (44) / default (48) / `.big` (64) / `.full`; `.file-picker`; inputs (radius 12, 3:1 border); `.seg` option groups; `.tabs` pill segmented control; `.badge`, `.chip`, `.status-chip` pills; `.notice/.info/.error`; `.eyebrow`; `.section-heading`; `.button-row`; `.form-grid`; `.check`; `Dialog` (modal card or full-height sheet).

Typography: body Inter; h1, h2, `.eyebrow` and numeric displays (`.scoreline strong`, `.half-summary .value`, `.big-number`) in Barlow Condensed Bold with tabular numerals.

## Conventions
See `.kiro/steering/design-system.md` (rules 1–8). Inputs keep `font-size: 16px` (iOS zoom); moving to rem is a v0.7.2 decision.

## Screen ownership of remaining literals
Screen-specific spacing and type literals stay until their release: scoring screen and Review sheet (v0.7.1), roster, teams, setup, confirm and navigation (v0.7.2), stats and tables (v0.8.0).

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
