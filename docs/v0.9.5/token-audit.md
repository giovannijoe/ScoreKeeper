# v0.9.5 · CSS token audit

Measured with `node scripts/token-audit.mjs` on the v0.9.5 branch. The script is read-only unless `--fix` is passed.
`src/styles.css` holds no colour literals; all colours already use the tokens in `src/tokens.css`.

## Counts

| Measure | v0.9.3 starting point (assessment §8) | Before this release's cleanup | After |
|---|---:|---:|---:|
| Colour literals in `styles.css` | 0 | 0 | 0 |
| Literal `font-size` values | 33 | 34 | 29 |
| Numeric `font-weight` values | 23 | 23 | 1 |
| Literal `border-radius` values | 4 | 4 | 4 |
| `px` values | 378 | 380 | 379 |
| Inline `style={{…}}` in TSX | 6 | 6 | 6 |

The small increase in px values since v0.9.3 is from the new layout work. The cleanup is deliberately narrow.

## Neutral substitutions applied

Only values with an exact token equivalent were changed. Each token's computed value equals the literal it replaced, so these
are not visual changes:

| Literal | Token |
|---|---|
| `16px`, `1rem` | `var(--text-md)` |
| `.75rem` | `var(--text-xs)` |
| `400` | `var(--weight-regular)` |
| `500` | `var(--weight-medium)` |
| `600` | `var(--weight-semibold)` |
| `700` | `var(--weight-bold)` |
| `800` | `var(--weight-heavy)` |
| inline `gap: 4`, `minHeight: 44`, `padding: 4px 8px` | `var(--space-1)`, `var(--tap-min)`, `var(--space-1) var(--space-2)` |
| inline `fontWeight: 700` | `var(--weight-bold)` |

Result: font sizes 34 → 29 and numeric weights 23 → 1 (the remaining `850` is supported by the variable font but has no
semantic token yet). The inline style count is unchanged because these are style objects, not classes; their literal values
were what mattered.

## Remaining literals (blockers, not silently fixed)

- **Font sizes (29):** `.9rem`, `clamp(var(--display-sm), 9vw, var(--display-lg))`, `1.7rem`, `.8rem`, `.78rem`, `.85rem`,
  `.7rem`, `.62rem`, `1.6rem`, `.68rem`, `1.05rem`, `1.3rem`, `1.15rem`, `.66rem`, `1.4rem`, `1.2rem`, `.95rem`.
  These are tuned sizes, not exact steps on the current type scale. Mapping them to the nearest token would resize text and
  needs design review. The `clamp()` is intentional responsive scoreboard sizing.
- **Font weight (1):** `850`. The Inter variable font supports it; the token scale currently stops at 800.
- **Radii (4):** `50%` (circular markers), `0` (reset), and `0 0 var(--radius-lg) var(--radius-lg)` (already tokenised).
- **px values (379):** mostly 1 px borders, touch-target hit areas and small layout adjustments. Converting them wholesale
  would change layout or require new spacing tokens; each group needs review.
- **Inline styles (6):**
  - `StatsViews.tsx`: the dynamic leader-bar width (data-driven, appropriate inline).
  - `Panels.tsx`: `gap: 6` (no exact spacing token).
  - `Setup.tsx`: `display: flex`, `width: auto` (layout keywords, not literals).
  - `ReviewPlay.tsx`: tokenised colour and weight; no remaining literal.

## Recommendation for the redesign agent

1. Decide whether the one-off font sizes above should become new tokens or move to the nearest existing step, with a
   reviewed visual diff.
2. Add a token for weight 850 if the redesigned type scale needs it.
3. Leave 1 px borders and hit-area offsets alone; they are deliberate and not part of the token problem.
4. Re-run `node scripts/token-audit.mjs` after each visual change.
