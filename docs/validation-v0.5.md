# v0.5 validation (20 Nov 2026)

All results below were produced in the build environment from this exact source tree.

## Commands and results

| Gate | Command | Result |
| --- | --- | --- |
| Unit / engine / storage tests | `npm test` | **183 / 183 pass**: 85 frozen v0.3 · 40 frozen v0.4 · 58 v0.5 (feedback 12, confirm audit 4, storage / save / restore 11, and the three v0.4 engine suites retargeted at v0.5: 31) |
| Typecheck | `npm run typecheck` | clean (TypeScript 5.8.3 in the build environment) |
| Production build | `vite build` | OK: JS ≈ 503 kB (154 kB gzip), CSS ≈ 19 kB, `sw.js` generated |
| Real-browser walkthrough | `node scripts/browser-smoke.mjs` (Playwright 1.58 + Chromium, 390×844 phone profile, production preview) | **51 / 51 checks pass**: see `docs/evidence/browser-results.json` and screenshots |
| Independent code review | separate reviewer over the v0.4 → v0.5 diff | 5 findings (Edit dropped recorded facts; Edit was two saves; override flag could stick; opponent +runs ignored the walk-off limit; Back wiped setup). **All fixed with tests** and re-verified. |

Browser run environment: `PLAYWRIGHT_MODULE=… CHROMIUM=… LEGACY_JSON=tests/fixtures/legacy-v03-schema2.json V04_JSON=tests/fixtures/v04-schema3.json`. Both older databases were seeded first; the run confirms they are byte-identical afterwards.

## What the browser walkthrough proves (in order)

1. A v0.4 game in `diamond-ledger-v3` is found, opened read-only through the frozen v0.4 replay, and left byte-identical. The same holds for the v0.3 game in `diamond-ledger`.
2. Coed: the M/F toggles appear only after *Coed game* is ticked. Next is blocked until every player is marked. Back from Confirm Game keeps everything entered. Confirm Game shows a single Coed choice and three rulebook presets.
3. BB (coed two-base walk) and K with runners on save with **no confirm screen**. Her choice is a one-tap card. A single with a runner on saves in one tap (the cause is pre-marked).
4. Line out, 1st & 3rd, one out: runner from 3rd **Home**, runner from 1st **Thrown out advancing**, then the timing question (*Before out*). The footer reads *SACRIFICE FLY (no AB) · RBI 1*. Stats show PA 1 / AB 0 / SF 1 / RBI 1, and the scorebook uses the same terms.
5. The opponent half opens **live** with their panel above *Due up for us*. Solo and 2-run fence HRs add 1 and 2 runs. At 2–0 the HR choices disappear and *Over-limit HR → batter OUT* is offered.
6. Ground out with the bases empty saves at once. **Edit → Cancel** keeps it; **Edit → Save** replaces it (still 1 out).
7. Our two fence HRs (no confirm) make it 2–2. **Call last inning** works from the header in one tap. The opponent may go to 3–2 and is **blocked at 4–2** with the lead-limit reason.
8. The stats sheet has 2B / 3B and no LDP. Reload restores the game from `diamond-ledger-v4`. Visible buttons are at least 40 px, and there is no horizontal overflow at 360 px with 200 % text (setup, Review, opponent half). The offline shell is cached and the offline reload renders the game. There are no uncaught page errors.

## Not verified here

- Your pinned toolchain (React 18.3.1 / TypeScript 5.9.3 / Vite 7.2.2): `npm install` was blocked in the build environment. Your `npm install && npm test && npm run build` is the confirming run.
- Real phones, Safari/iOS, and screen readers.
- The informational console message during the browser run is a `404` for the browser's automatic `favicon.ico` request on the first page load, before the app opens.
