# Diamond Ledger: Slowpitch Scorekeeper

A phone-first web app for scoring slowpitch softball games. It is built for one scorekeeper on one device and works offline. Built with React, TypeScript and Vite, it installs as a Progressive Web App (PWA).

**Current release: v0.9.6.** Still offline-first and complete on one device. New in v0.9.0: optional cloud sign-in for invited teammates, so teams, rosters and games are shared across devices, with one official scorer per game. A build without cloud settings works exactly as v0.8.1. No licence has been chosen yet ([see Licence](#licence)).

## What it does

- **Set up a game** on three pages: Game, Lineup and League rules. Pick which saved team you are playing for first; drag players to reorder the lineup.
- **Score each plate appearance** in one or two taps. The app moves the runners and counts the outs, runs and RBIs. It asks you to confirm only when a play could go more than one way. With runners on first and second and fewer than two outs, choose **Third to first** in Ground out or GIDP Review to force the runner at third, retire the batter at first, and advance the runner from first to second.
- **Apply league rules:** each league is based on an association (NSA, SPN or USSSA) and adds its own limits: run caps, fence home-run limits for both teams (an over-limit home run is recorded as an out in one tap), mercy, time limits, last inning, coed walk rules and the sacrifice-fly rule.
- **Track the opponent** play by play, or as one quick score per inning.
- **Review the game** in the stats, the scorebook and the undo for the latest play.
- **Look back over the season.** Every game is kept in a library on the device. Stats shows season totals, leaders and a searchable list of past games.
- **Export** a game's stats, play-by-play or innings, or a season's stats, as CSV. Save a game as a file from the Game menu, back up every game as one file, and restore or import them later. A throwaway game can be discarded.

## Quick start

You need Node 22.13 or later.

```sh
npm ci
npm run dev        # development server; open the address it prints
npm test           # engine and storage tests
npm run build      # typecheck, then a production build in dist/
npm run preview    # the production build with offline support, at http://localhost:4173
```

> **Your games live in this browser, at this exact address.** The browser keeps them separately for each host and port. Clearing site data deletes them, including the game library. Before you clear data, switch browsers or change the address, back up every game as one file from **More → Export** or **Stats → Games**.

Click the **Diamond Ledger** brand to go Home without closing your saved game. **Resume game** returns to that game's score. Browser Back and Forward follow Setup, Teams, the game tabs and Account & sync. Refreshing an explicit screen returns to that screen where possible; a fresh rules-confirmation link returns to Setup so you can review a new configuration before starting.

In **Teams & rosters**, unfinished edits are saved as a draft on this browser only. Leave the editor, return and select **Resume draft** to recover unfinished fields and player order. Only **Save team** commits changes to the roster; drafts are never sent to the cloud or included in team exports. If the saved team changed elsewhere, the old draft remains available to review but cannot overwrite it.

## How it works

```mermaid
flowchart LR
  UI["Screens<br/>src/components"] -- "each tap is an event" --> ENG["Scoring engine<br/>src/domain"]
  ENG -- "score, bases, outs, stats" --> UI
  UI --> SAVE["Save controller<br/>src/storage"]
  SAVE --> DB[("Browser database<br/>diamond-ledger-v4<br/>active game + game library")]
  DB -- "past games, replayed" --> LIB["Season figures<br/>src/domain/library.ts"]
  LIB --> UI
  OLD[("Databases from older versions")] -- "read-only" --> FROZEN["Frozen older engines<br/>src/frozen"]
  FROZEN --> UI
  SW["Service worker"] -. "caches the app for offline use" .-> UI
```

The design rests on seven ideas:

1. **A game is a list of events.** Each tap adds an event, such as "single, runner from first to third". The engine replays the list to work out the score, bases, outs and stats. Undo removes the latest event, and nothing is changed in place. Every number can therefore be traced back to the plays that produced it.
2. **The rules are plain code.** `src/domain/` contains no screen or storage code, so the rules are tested quickly in Node without a browser.
3. **Each game keeps the rules it started with.** League settings are copied into the game when it starts, so a later profile change never rewrites a finished game.
4. **Old games stay readable.** A change to the saved format gets a new database. The previous engine is kept, unchanged, in `src/frozen/`. Older games open read-only, and older databases are never written to.
5. **Season figures are never stored.** Each save also refreshes the game's copy in the library, in the same database transaction. Season totals and leaders are recomputed by replaying those games, so they can never drift from the box scores.
6. **Offline first.** The service worker caches the app and its self-hosted fonts, and the app makes no network calls.
7. **The look is defined once.** Colours, type, spacing, corner radius and touch sizes are design tokens in `src/tokens.css`. `src/styles.css` holds no colour literals; new rules use tokens, and the remaining older size and spacing literals are listed in [docs/ux/design-system.md](docs/ux/design-system.md).

### Where things are

| Path | Contents |
| --- | --- |
| `src/domain/` | Rules and engine: types, engine, rules, review, lineup, coed, fence, profiles, teams, export, library (season figures). `dispatch.ts` picks the engine for each saved game. |
| `src/storage/` | Browser database, saving (with a guard against two open tabs), the game library, restore, and read-only readers for older databases |
| `src/components/` | Screens: Setup, Scoring, Review play, Stats (This game, Season, Games), Scorebook, Teams, dialogs, bottom bar |
| `src/frozen/v03`, `src/frozen/v04` | Engines from older versions. **Do not edit.** |
| `src/tokens.css`, `src/styles.css`, `src/assets/fonts/` | Design tokens, styles, and self-hosted Inter and Barlow Condensed |
| `src/sw.template.js`, `src/offline.ts` | Offline support (service worker) |
| `src/sync/` | v0.9 cloud client: sign-in, the Supabase gateway, the sync engine, conflict handling, error reports ([docs](docs/cloud/sync.md)) |
| `supabase/` | Database migrations (schema, Row Level Security, write functions, sign-up hook) and pgTAP permission tests ([docs](docs/cloud/database.md)) |
| `tests/v03` … `tests/v09` | Unit tests (Node's built-in test runner) |
| `tests/browser/` | Playwright functional and visual tests, plus screenshot baselines ([README](tests/browser/README.md)) |
| `scripts/browser-smoke.mjs` | 51-step browser walkthrough |
| `scripts/deploy/`, `scripts/backup/`, `scripts/ops/` | Cloudflare Pages preparation and live check; encrypted, restore-tested backups; the Mac's backup copy and recovery drill ([runbook](docs/cloud/runbook.md)) |
| `.github/workflows/` | CI (`ci.yml`), the manual screenshot-baseline workflow, deploys (`deploy.yml`) and backups (`backup.yml`) |
| `docs/` | Scoring audit, rule research, design system, and visual change notes for each release. Older material is in `docs/history/`. |
| `.kiro/steering/` | Rules for AI coding assistants: scope control, domain rules, authorization, the design system, delivery and release process |

## Quality gates

GitHub Actions (`ci.yml`) runs every gate below. A test that is skipped or flaky counts as a failure.

### When CI runs
CI runs only when a change is ready to be judged, so pushing work in progress costs nothing.

| Event | CI |
| --- | --- |
| Push to any branch, including `main` | No run |
| Draft pull request to `main` | A run appears, but every job is skipped |
| Pull request to `main` marked **Ready for review** | Full run, then again on every push to it |
| Another push to the same pull request | The older, unfinished run is cancelled |
| Pull request that changes only `docs/**`, `.kiro/**`, `.agents/**` or `*.md` files | No run |
| **Actions → Validate scorekeeper → Run workflow** (`gh workflow run ci.yml --ref <branch>`) | Full run on that branch |

How to control it:
- **Pause CI:** open the pull request as a draft, or convert it back to draft. Push as often as you like.
- **Run CI:** select **Ready for review** (`gh pr ready <number>`). To test a branch without a pull request, or a docs-only change, run the workflow by hand.
- **Do not use `[skip ci]`:** GitHub then skips every workflow for that push, including deploys.

Merging to `main` does not run CI again. `scripts/ops/merge-release.sh` merges only a pull request that already contains the current `main`, and it checks that the merged tree is identical to the pull-request head that passed CI. Before merging any other pull request by hand, update it with `main` so CI has judged the result.

### Deploying the pilot site
`deploy/development` hosts the site the pilot teams use, so treat it as production until a separate production instance exists. It has no CI trigger of its own. Deploy only with `scripts/ops/deploy-dev.sh`, never by pushing to the branch yourself. The script deploys a commit only if its newest CI run passed with every job, so a draft's skipped run does not count. `deploy.yml` then runs the unit tests and build again, applies the database migrations and checks the live site.

| Gate | Command | v0.9.5 count | Where it runs |
| --- | --- | --- | --- |
| Typecheck and build | `npm run build` | – | Anywhere |
| Unit tests | `npm test` | 470 | Anywhere |
| Browser walkthrough | `node scripts/browser-smoke.mjs` | 51 | Anywhere ([how](tests/browser/README.md)) |
| Functional tests | `npm run test:e2e` | 391 (incl. two-device sync on a simulated cloud) | Anywhere |
| Visual tests | `npm run test:visual` | 18 tests, 26 screenshots (13 screens × 2 phone sizes) | **CI container only** |
| Database permissions | `supabase test db` | 9 files, 371 pgTAP assertions, incl. every role and cross-team attacks | CI (`database` job), or locally with Docker |
| Cloud contract | `node --experimental-strip-types --test tests/cloud/*.test.ts` | 18, against a real local Supabase | CI (`database` job) |
| Backup and recovery | `scripts/backup/backup.sh local ci <dir>` | dump, restore, compare, sign in, encrypt, recover | CI (`backup` job) |

**Why visual tests run only in CI:** text renders slightly differently on each operating system, so the screenshots are compared only inside one pinned container (`mcr.microsoft.com/playwright:v1.65.1-noble`). They cover two phone sizes (390×844 and 360×800) and 200% text size. To update them, run the **Update visual baselines (manual)** workflow, or push a branch named `baseline/<anything>`. Either way it produces the images but never commits them: review each image, then commit only the ones you meant to change.

## How changes ship

- **Small releases.** Each release has its own branch and pull request, is merged with a merge commit and is tagged `vX.Y.Z`. Squash merges and force-pushes are not used. Every commit can therefore be reverted on its own.
- **Version numbers carry meaning.** A patch release (such as 0.7.2) changes only presentation. A minor release (such as 0.8.0) changes what is saved. v0.8.1 adds only optional saved fields; 0.9 is kept for the first release on real internet infrastructure.
- **A person signs off twice.** First, the screenshot differences are reviewed and approved before any baseline is updated. Then the merge is approved separately.
- **Maintainer tooling:** the owner prepares each release as a tested patch series, applied by a script that checks the exact starting commit, runs every gate and waits for both approvals. That tooling lives outside this repository. Forks do not need it: a pull request with green CI is enough.

## Project timeline

| State | Version | What it delivered |
| --- | --- | --- |
| Prior | v0.1–v0.3 | Prototype: replayable engine, undo, offline support, exports |
| Prior | v0.4 | League rules: profiles, run caps, fence home-run limits, lineup slots, timer, mercy |
| Prior | v0.5 | Field-test fixes: derived sacrifice fly, fewer confirm screens, coed rules, live opponent scoring |
| Prior | v0.6 | Saved teams and rosters, quick setup, browser test suites in CI |
| Prior | v0.7.0–v0.7.2 | A modern look, presentation only: design system and fonts (0.7.0); dark scoreboard and bottom bar (0.7.1); three-stage setup, compact roster rows, Teams and More (0.7.2) |
| Prior | v0.8.0 | Stats and a game library: This game, Season and Games. Every game is kept on the device, not just the active one. |
| Prior | v0.8.1 | Field feedback: leagues based on NSA / SPN / USSSA (your leagues built in); HR never locked; a smaller play grid with the scoreboard on Score only; Discard; one-file backup of every game; Game and Lineup pages with drag to reorder; an Export view; plain-language text |
| Prior | v0.9.0–v0.9.4 | **First release on real internet infrastructure, at US$0 a month:** Cloudflare Pages hosting; Supabase database and invitation-only email-code sign-in; teams, rosters and games shared between teammates' devices; offline-first sync with Local Saved / Syncing / Cloud Saved / Conflict and one official scorer per game; encrypted, restore-tested backups, followed by field fixes through v0.9.4 ([docs/cloud](docs/cloud/runbook.md)) |
| **Current** | **v0.9.6** | **Accounts and navigation:** League Admins with team allocations replace Captain accounts; one accountable Owner per team, with ownership transfer and App Admin oversight; a Home dashboard, app navigation and team dashboards for signed-in users |
| Prior | v0.9.5 | Scheduling, account administration and scoring feedback: prepared games with their own lineups and offline-start linking; App Admin approval for Captain accounts; Captain-reviewed team rule copies; Team scoring choices; OBP/OPS leaders; a calm fixed-size save status; Keep my game as a new cloud game; and an approved update-now control |
| Next | v0.9.x | Pilot feedback |

## Forking this repository

**Read first**

- No licence has been chosen, so all rights are reserved by default. Ask the owner before you reuse, modify or publish this code. The bundled fonts are under the SIL Open Font License (`src/assets/fonts/`).
- The league profiles are drafts based on one league's feedback, not verified rulebooks. Do not use this app for official league records.

**If you forked an earlier version (prior state)**

- Before you upgrade, export a JSON backup and keep the same address. Games from v0.5 onward use the current format and open normally. Games from v0.3 and v0.4 open read-only; nothing is converted or lost.
- v0.8.0 adds the game library without a database upgrade. It starts with the game in the active slot; earlier games join it when you restore their backups. Going back to v0.7.2 is safe: it ignores the library.
- From v0.7.2 on, the exports, **Set up a new game** and **Restore** controls are under **More**, and **Teams** is in the bottom bar. If your fork has its own browser tests, update their navigation. The helpers in `tests/browser/support.ts` show how.
- v0.8.1 replaces the built-in league profiles and adds two optional fields (a profile's association, a game's sacrifice-fly rule). Saved games replay exactly as before. Your own saved profiles stay; they show "No association" until you pick one under Edit rules.
- Setup is now a Game page and a Lineup page in one form. If your fork has browser tests, use `toLineup()` and `coedOn()` from `tests/browser/setup-helpers.ts`; the scoreboard is on the Score view only, and `score()` in `support.ts` opens it.
- Catch up one tag at a time: `v0.6.0` → `v0.7.0` → `v0.7.1` → `v0.7.2` → `v0.8.0` → `v0.8.1`. If you changed the look, regenerate the screenshot baselines through the workflow rather than merging PNG files by hand.

**If you build on the current state**

- Keep every gate green. After a deliberate visual change the visual job fails as expected; regenerate the baselines and commit only the screens you meant to change.
- Never edit `src/frozen/`, and never write to an older database.
- Put rule changes in `src/domain/` with unit tests, and keep presentation changes out of the engine.
- Use the design tokens; colours, sizes and spacing are never hard-coded.
- Season figures belong in `src/domain/library.ts` (pure and unit-tested). Library records are written by `saveGame` (in the same transaction as the active slot) and `importLibrary`, and deleted by `discardGame`.
- What an association implies lives in `ASSOCIATIONS` / `applyAssociation` (`src/domain/profiles.ts`); what a tap on HR(F) over the limit records lives in `src/domain/overLimit.ts`.
- To change the shape of saved games, follow the existing pattern: a new schema number and a new database, with the previous engine frozen as read-only behind `dispatch.ts`, plus a fixture of the old format and tests for it.
- To host it, serve `dist/` from any static host over HTTPS; offline support needs HTTPS or localhost. Each device keeps its own games, because nothing syncs.

**If you plan for the future state**

- Cloud features need your own free Supabase project and Cloudflare Pages project ([runbook](docs/cloud/runbook.md), steps S1–S4). Without them the app builds and runs exactly as a local-only scorebook. Keep network code out of `src/domain/`: the engine stays pure and the sync layer (`src/sync/`) sits beside `src/storage/`.

## Known limits

- One game in progress per device. Without signing in, nothing is shared. Signed in, a teammate's device shows new plays within about 30 seconds while the app is open (no push); one device scores each game
- Drag to reorder is for the lineup before a game; during a game, substitutions go through Manage lineup
- The NSA sacrifice-fly rule is set to an outfielder's catch until it is checked against the NSA rulebook
- Not supported: interference, obstruction, missed-base appeals, fielding-error stats, tie-breaker extra innings, and editing any play except the latest (by undo)
- Courtesy runners (v0.9.3) are recorded only when a game's league rules allow them. League limits (once per player, last out, never twice for the same player) are tracked and noted, not enforced. A device on v0.9.2 or older cannot open a game that contains a courtesy runner; update it first
- CI tests in Chromium only; Safari on iPhone is checked by hand

## Licence

No licence has been selected, so all rights are reserved. Inter and Barlow Condensed are under the SIL Open Font License 1.1; see `src/assets/fonts/`.
