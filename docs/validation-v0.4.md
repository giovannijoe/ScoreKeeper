# v0.4 execution evidence

Built from the v0.3 archive in a separate `slowpitch-scorekeeper-v0.4/` folder against the *Slowpitch Scorekeeper — v0.4 Design Plan* (16 Nov 2026). Original v0.1–v0.3 folders and archives were not edited. No commits, pushes, deployments or cloud connections were made. Results below are what actually ran in the build environment (Linux, Node 24.22.1); they are not production or field certification.

## Toolchain used here (differs from the pinned manifest)

Package installation was not available in the build environment, so typecheck/build used preinstalled tools: **TypeScript 5.8.3, Vite 7.3.5, @vitejs/plugin-react 5.2.0, React/React‑DOM 19.2.5 (+ @types/react 19.2.14)**. `package.json` keeps the project’s pinned versions (React 18.3.1, TypeScript 5.9.3, Vite 7.2.2, plugin‑react 5.1.1). The source uses only APIs common to React 18 and 19, but your `npm install && npm test && npm run typecheck && npm run build` on the pinned set is the confirming run. No lockfile is included; commit the one npm generates.

## Commands and results

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test tests/v03/*.test.ts tests/v04/*.test.ts` (`npm test`) | **125 passed, 0 failed.** v0.3 suites (run against `src/frozen/v03`): legacy-engine 23, restore 5, review-v3 31, scoring-v2 19, storage 7 = **85 (unchanged count)**. v0.4 suites: fence-hr 9, lineup-coed 8, review-control 14, storage-v3 9 = **40**. |
| `tsc --noEmit` (`npm run typecheck`) | **Exit 0, no errors** (strict mode, src + tests + vite config). The v0.2 and v0.3 validation records both report that tsc was unavailable, so this is the first recorded semantic typecheck. It surfaced 3 type-only errors in v0.3 code (2 in the frozen legacy engine, 1 in rules) and 6 in v0.3 tests, fixed with type annotations only. |
| esbuild emit comparison, frozen files vs v0.3 originals | `legacy-engine.ts`, `rules.ts` and the three edited v0.3 test files emit **byte-identical JavaScript** after path normalisation, so the type-only fixes changed no runtime behaviour. |
| `vite build` (`npm run build` second step) | **Built**: `dist/index.html`, `dist/sw.js`, CSS 17.2 kB (4.4 kB gzip), JS 424.8 kB (129.7 kB gzip). |
| `vite preview` + `node scripts/browser-smoke.mjs` (Playwright 1.58.2, Chromium 1208 headless, 390×844 mobile emulation; 360×740 at 200 % root font for layout checks) | **29/29 checks passed** — see `docs/evidence/browser-results.json` and screenshots in `docs/evidence/`. |
| `python3 scripts/package-source.py` | Deterministic archive `slowpitch-scorekeeper-v0.4.zip`, sole root `slowpitch-scorekeeper-v0.4/`. |

## What the browser run proved (real Chromium, production build)

- A seeded v0.3 game in the original `diamond-ledger` database (version 1, revision 7) is detected, opened read-only through the frozen replay, and after a full v0.4 session the original database is **still version 1 with byte-identical JSON and the same revision**. v0.4 data lives in a separate `diamond-ledger-v3` database.
- Confirm Game blocks Start until ROE is chosen; ROE is gray with a reason in play.
- Review blocks Save until runner causes are confirmed; one tap confirms the proposals.
- HR(F) updates the fence ledger; three outs produce the completion panel over a gray grid whose `inert` property is true; no automatic half switch.
- Quick Score requires a fence-count choice; “Not recorded” leaves HR(F) in NEEDS REVIEW while HR(I) stays available.
- Scorebook shows plain-language entries with exactly one undoable unit.
- Reload restores the game; marking the due batter unavailable adds no out and shows the umpire-ruling card; a recorded skip advances without an out.
- Every visible button on the scoring screen measured ≥ 44 × 44 CSS px. No horizontal page overflow at 360 px with 200 % text on Setup, Scoring and Review; Save stays reachable in the Review footer.
- Offline shell cached; offline reload renders the saved game; no uncaught page errors.

## Defects found and fixed during this iteration

| Found by | Defect | Fix |
| --- | --- | --- |
| Real-browser run | Offline reload lost the app: cached module scripts missed because the cache match honoured `Vary` while module requests are CORS-mode. (Same logic exists in the v0.3 worker.) | Service worker matches shell files by URL with `ignoreVary`. |
| Real-browser run | 63 px horizontal overflow at 360 px / 200 % text (two-column forms, brand, grids). | Auto-fitting grids, wrapping flex rows, minimum-zero grid children. |
| Self-review | A recorded skip expired a coed option that the skip-mode rule had looked through. | Skip-mode skips no longer expire it; other absent turns still do. |
| Independent code review | End Game “revert” during a bottom half treated an in-progress half as complete and produced all-zero official stats for a stopped, unconfirmed bottom. | Only a half with a stopping fact counts as complete; its snapshot is written first; a missing snapshot is an error, never zeros. |
| Independent code review | Credit resolved after an inning snapshot did not reach the reverted official projection, so strict CSV could export an imputed zero. | Resolution also updates later inning snapshots and the official projection. |
| Independent code review | Combined coed buttons were offered when the F-rule batter was not the immediately due turn (looked-through absent slot) and failed silently. | Combined routes offered only when she is next due; build errors shown to the scorer. |

Each fix has a regression test in `tests/v04`.

## Not run / not claimed

Real phones (iOS Safari, Android Chrome), install prompt and update-while-unsaved on a device, screen readers, virtual keyboard and safe-area behaviour, measured colour contrast, real two-tab concurrency in a browser (covered only by the native IndexedDB protocol double), and any verification of SNL / MLS rules against an actual league rulebook. The draft profiles encode only the facts you supplied.
