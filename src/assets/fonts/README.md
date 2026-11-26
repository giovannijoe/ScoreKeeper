# Self-hosted fonts (UX Phase 1, v0.7.0)

Bundled by Vite from `src/tokens.css` (`@font-face`) and cached by the offline shell (`vite.config.ts`). No font is loaded from the internet at runtime.

| File | Source package (exact version) | Subset / axes | Bytes | SHA-256 |
|---|---|---|---|---|
| inter-latin-wght-normal.woff2 | @fontsource-variable/inter@5.3.0 `files/inter-latin-wght-normal.woff2` | Latin, wght 100–900 | 48256 | 3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62 |
| barlow-condensed-latin-700-normal.woff2 | @fontsource/barlow-condensed@5.3.0 `files/barlow-condensed-latin-700-normal.woff2` | Latin, 700 | 22444 | 3787a5a419171630e6890cfa47c4da067474d005cd0ff8dc11ec090fdc3ee2b8 |

Licences: SIL Open Font License 1.1 (`LICENSE-Inter.txt`, `LICENSE-BarlowCondensed.txt`). Glyphs outside the Latin subset (◆ ▲ ▼ ✓ ✕ ↶ → ⌂ …) fall back to the system font.
To update: repeat `npm pack` for the new version, replace both files, update this table, and treat the change as a visual change (see docs/ux/design-system.md).
