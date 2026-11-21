# Diamond Ledger — Slowpitch Scorekeeper v0.5 (speed + field fixes)

A real, editable React / TypeScript PWA for **one scorekeeper, one browser profile, one device and one active game slot**. v0.5 applies Giovanni's v0.4 field feedback (19 Nov 2026) on top of the v0.4 league-aware build (*Slowpitch Scorekeeper — v0.4 Design Plan*). It is not a managed app, cloud service or league-certified scorebook. No GitHub push, deployment, Supabase connection or remote-machine change was made.

**Start here:** [EVALUATE-v0.5.md](EVALUATE-v0.5.md): install, run, and a 25–30 minute scripted evaluation (one scenario per feedback item).
- Feedback → change → evidence: [docs/v0.5-traceability.md](docs/v0.5-traceability.md)
- Which actions open a confirm screen, and why: [docs/v0.5-confirm-audit.md](docs/v0.5-confirm-audit.md)
- Rulebook research (SPN, NSA, USA Softball, USSSA, MLB scoring): [docs/research/rules-research-2026-11-20.md](docs/research/rules-research-2026-11-20.md)
- Validation commands and results: [docs/validation-v0.5.md](docs/validation-v0.5.md)

## What changed in v0.5

| Area | v0.5 behaviour |
| --- | --- |
| Sacrifice fly | **Derived, not a button.** Fewer than 2 out + an outfield catch + a run that counts = SF (no AB, RBI), even if another runner is thrown out or doubled off on the play. Pop-ups default to an infield catch (no SF). |
| LDP | Removed as a button and a stat. **Fly out / Line out / Pop out** Review offers each runner *Holds / base / Home* or **Thrown out advancing / Doubled off / Left early · appeal**, with third-out timing (time play) when it matters. |
| Confirm screens | **K, BB, HR(F), HR(I) never confirm.** Outs confirm only with a runner on and fewer than two out; hits only with runners on. Review defaults save in one tap (runners pre-marked *on the hit*; forced runners move up on a ground out). Every saved play shows **Edit / Undo**. Full table: [confirm audit](docs/v0.5-confirm-audit.md). |
| Fence HR limit | Enforced for **both** teams (live and Quick Score). The opponent fence HR is one tap with its runs (*Solo / 2-run / 3-run / Grand slam*). An over-limit ball is a batter out, or umpire-allowed with a note. |
| Opponent half | Starts in **live** tracking (+1 Run, +OUT, Fence HR…, +2/+3/+4 runs). Quick Score is one tap at the start. The opponent panel sits **above** a one-line *Due up for us*. |
| Coed | A **Coed game** switch on the lineup card with **M / F** on every player (required). Confirm Game has *Coed / Not coed* plus three rulebook presets for the woman after a walked man: she chooses (NSA/USSSA), two-out choice (USA Softball), must bat (SPN). Her walk = BB, 0 AB. |
| Stats | **2B and 3B** columns added (credited hit bases); LDP column removed. |
| Last inning | **Call last inning** button under the inning label: one tap for *this* or *next* inning; reason optional. |
| Compatibility | Schema 4 / `diamond-v4` in its own database `diamond-ledger-v4`. v0.4 (schema 3) games open **read-only** through a frozen copy of the v0.4 engine; v0.3 games through the frozen v0.3 engine. Older databases are never written. |

Everything else from v0.4 (league profiles and snapshots, ROE switch, HR(F) vs HR(I), RBI policy, lineup slots and absences, timer, mercy, End Game, scorebook, LIFO undo, strict/provisional exports, offline shell) carries forward. See [docs/history/EVALUATE-v0.4.md](docs/history/EVALUATE-v0.4.md) and [docs/v0.4-traceability.md](docs/v0.4-traceability.md).

## Run it (Node 22.13+)

```sh
cd slowpitch-scorekeeper-v0.5
npm install
npm test            # 85 frozen v0.3 + 40 frozen v0.4 + 58 v0.5 tests (183)
npm run typecheck
npm run build
npm run preview     # production build with offline shell
```

### Browser regression suite (51 checks)
Runs the real-browser walkthrough (phone viewport, Chromium) against the production preview. CI runs it on every push and pull request; if any check fails, the job fails and `browser-regression-diagnostics` (screenshots, `results.json`, logs) is attached to the run.
```sh
npm ci
npx playwright install chromium     # once per machine (Linux CI uses --with-deps)
npm run build
npx vite preview --host 127.0.0.1 --port 4173 --strictPort &
SHOTS=browser-evidence \
LEGACY_JSON=tests/fixtures/legacy-v03-schema2.json \
V04_JSON=tests/fixtures/v04-schema3.json \
node scripts/browser-smoke.mjs      # expect "51/51 browser checks passed"; exit code 1 on any failure
kill %1                             # stop the preview server
```
Pass both fixture variables: the older-database checks only run when they are set, so the full 51 need them. Screenshots and `results.json` go to `$SHOTS` (default `browser-evidence/`, git-ignored). `APP_URL`, `CHROMIUM` and `PLAYWRIGHT_MODULE` override the URL, browser binary and Playwright location.

Expanded browser coverage (functional workflows, dialog accessibility and visual regression) is documented in [tests/browser/README.md](tests/browser/README.md): `npm run test:e2e` and, in the pinned CI image, `npm run test:visual`.

See [EVALUATE-v0.5.md](EVALUATE-v0.5.md) for the origin/port rule that keeps your older games visible (read-only), the optional browser smoke test, and the rule decisions still to confirm.

## Architecture

```text
src/domain/types.ts       Schema-4 contracts (snapshots, slots, groups, knowledge, events)
src/domain/profiles.ts    Draft seed profiles, field status, snapshot resolution + fingerprints
src/domain/fence.ts       Fence budget predicate, gate and headroom for BOTH teams
src/domain/lineup.ts      Stable slots, availability, Now/On-deck/In-hole, next eligible turn
src/domain/coed.ts        BB2 trigger and durable coed entitlement
src/domain/rules.ts       Shared legality, award resolver, causes, RBI defaults, validation
src/domain/engine.ts      diamond-v4 transition / replay, needsConfirmation, derived SF, game control, narrative
src/domain/review.ts      Pure Review-play edits, caught-ball runner outs, inline causes, exact preview
src/domain/export.ts      Strict/provisional stats, activity, play-by-play, innings, raw JSON
src/domain/dispatch.ts    Schema dispatch: 4 → v0.5; 3 → frozen v0.4; 1/2 → frozen v0.3 (both read-only)
src/frozen/v03/           Frozen v0.3 domain + storage (type-only annotations; emitted JS identical)
src/frozen/v04/           Frozen v0.4 domain + storage (verbatim; one import path adjusted)
src/storage/              v4 database, read-only readers for the v0.4 and v0.3 databases, save controller, restore
src/components/           Setup + Confirm Game, scoring screen, Review play, panels, dialog
tests/v03/                Original 85 v0.3 tests, run against the frozen copy
tests/v04/                v0.4 acceptance tests, run against the frozen v0.4 copy
tests/v05/                v0.5 feedback + confirm-audit tests, and the v0.4 suites retargeted at v0.5 (reg-*)
scripts/browser-smoke.mjs Optional real-browser smoke test (Playwright + Chromium)
```

## Bounded scope

Local‑first only: no Supabase, sync, collaboration, courtesy runners, positional error stats, arbitrary historical edits, redo or extras/tie‑breaker engine. Interference, obstruction, missed‑base / fourth‑out appeals and dropped‑fly sacrifice variants remain unsupported and must not be disguised as a supported hit or out. League profiles are drafts built from your feedback, not verified rulebooks. **No licence has been selected.** Older documents in `docs/` (v0.1–v0.4) are historical.

`python3 scripts/package-source.py` rebuilds `../slowpitch-scorekeeper-v0.5.zip` (sole root `slowpitch-scorekeeper-v0.5/`, deterministic metadata, no dependencies/build output/secrets).
