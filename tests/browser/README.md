# Browser tests (Playwright Test)

Two suites run against the **production build** served by `vite preview` (port 4173). The original 51-check walkthrough in `scripts/browser-smoke.mjs` is unchanged and still runs separately.

| Suite | Command | Project(s) | Where it must run |
| --- | --- | --- | --- |
| Functional workflows | `npm run test:e2e` | `functional` (390 × 844, touch) | Anywhere |
| Visual regression | `npm run test:visual` | `visual-390x844`, `visual-360x800` | Only in the pinned CI container (see below) |

```bash
npm run build                 # tests use the preview server of dist/
npm run test:e2e              # starts (or reuses) `vite preview` automatically
npx playwright test --project=functional review-play     # one spec file
```

## Functional specs (`*.spec.ts`)

`setup-helpers.ts` holds the Setup / Confirm screen helpers shared by the setup and confirm-game specs; `support.ts › storedGame / storedProfiles` read the saved game and saved profiles back out of IndexedDB (replayed with the real engine) so tests assert persisted outcomes.

Each spec builds a deterministic game with the real engine (`fixtures.ts`, fixed ids and timestamps), loads it through the app's own **Restore / open JSON backup** control (`support.ts › openGame`), then drives the UI and asserts observable results: score, outs, bases, statistics, scorebook text, downloaded file contents and what was saved in IndexedDB. Timer tests install a paused Playwright clock before the page loads so every reading is exact.

| Spec | Workflow |
| --- | --- |
| `quick-score` | Opponent Quick Score, run caps, fence-count limits, inning/game completion |
| `lineup` | Manage Lineup: substitutions, re-entry rules, unavailable batters, skip / auto-out |
| `game-controls` | Last inning, timer (start / pause / resume / adjust / expiry), End Game (actual, revert, mercy), rules summary |
| `end-half-early` | End Half Early dialog and its effects |
| `review-play` | Compact review and expanded runner editing, fielder’s choice, double plays and out sequencing, runner movement, RBI and hit credit |
| `scorebook` | Last-in-first-out undo, UNDONE history, resolving pending statistical credit |
| `scoring-v081` | v0.8.1: HR(F) never locked (automatic out, or the umpire ruling), the regrouped play buttons, the scoreboard on the Score view only, opponent fence HR in the Scorebook |
| `league-association` | v0.8.1: leagues based on NSA / SPN / USSSA and the rules they inherit; a new league saved from one |
| `lineup-moves` | v0.8.1: Move to the top / bottom, drag to reorder (mouse and arrow keys), Playing for on the Game page, the team editor's moves |
| `discard-backup` | v0.8.1: Discard (in progress and finished), all-games backup and import, the Export view, Save game file in the Game menu, the Team and season picker |
| `stats-library` | Compact batting at 360px and 390px, help and column expansion, live and final Box Score, Season / Games, history without changing the active game, season sums against each game's box score, leaders, filters, the game library (kept on new game and restore, remove, download), 200 % text. Since D-87 (v1.3.2) the Season tests run signed in, on a cloud team whose record holds the games (`teamWithGames` and `openCloudSeason` in `v13x-support.ts`); a guest sees Games and the sentence instead |
| `v13x-team-season` | v1.3.2 WP-4: a cloud team's season by team ID on two devices, no season signed out or for a Device_Team, the offline "As of <time>, last sync" label, "On this device only" labels and the confirmed "Add this game to <team>" |
| `export-restore` | Every CSV and the JSON backup (compared with the engine's own output), restore, replace confirmation, rejected files, read-only older backups |
| `team-mobile` | v0.9.9 player expansion, focus and identity after reordering, plus a same-day doubleheader with independent times, rules and lineups |
| `teams` | v0.6 Team Management: team and roster CRUD, persistence across reload, saved team into game setup (player ids, no slot ids on screen), JSON export / import between browsers, touch sizes, v0.5 database upgrade |
| `lineups` | v0.6 reusable lineups: team selection, reorder, batting order / bench moves, default lineup and named presets, roster changes after saving, substitutions, active game unchanged when the team changes |
| `profile-ux` | v0.6 compact Confirm Game, game-only rule edits, team ROE defaults, unresolved-rule list, frozen snapshots |
| `quick-setup` | v0.6 quick game setup for a returning user: remembered team / lineup / profile, summary, game-only adjustments, changing selections, full validation, same game as the rules screen, original screen when it does not apply |
| `dialog-a11y` | Escape, focus trap, inert background, scroll lock and focus restoration for every dialog |
| `setup` | Setup screen (created through the real Setup → Confirm → Start flow, not a backup): roster reorder, remove, add batter / bench, coed M/F marks, Back keeps edits; checks the saved lineup and player ids |
| `rule-templates` | App Admin publication, latest-only guest picker, and pinned scheduled games |
| `confirm-game` | Confirm Game: template selection and game-only overrides; run cap, open final inning, mercy, time and absence rules; Start gating; the saved game's frozen rules |
| `coed` | Coed walk: two-base walk before a woman, she takes first base or bats, forced runs, Undo, saved statistics and bases |
| `more-drawer` | More drawer: declared infield fly, umpire-confirmed legal fence HR, runner tagged out between plays |
| `fence-reconcile` | Game controls → Fence counts: reconciling an unknown count, validation, effect on the matching rule, Undo |
| `review-play-details` | Review Play: error details, scorer note, over-limit fence ruling (every count effect, pending credit, dead-ball-out profile) and the opponent's over-limit HR |
| `scoring-layout` | v0.9.8 live scoring layout: at 360×800 and 390×844 all 14 play buttons sit above the bottom bar without scrolling, including after a saved play (Undo bar showing); at 360×800 with 200 % text no word is broken across lines and nothing scrolls sideways on 13 scoring screens and dialogs |
| `setup-layout` | v0.7.2 setup and lineup layout (16 tests): progress bar, Away / Home pill, clamped steppers and coed switch start a real game; sticky Next stays on screen; roster ⋮ menus (actions, focus back on ⋮, one open at a time, Escape / tap outside); five-view bottom bar with exports, new game and restore in More, and a link to More from a finished game; Teams during a game never changes the game; no broken word or sideways scroll at 200 % text on 7 setup, teams and More screens |
| `touch-targets` | Mobile touch targets at 360×800, 390×844 and 412×915: probes `elementFromPoint` to measure the real tappable area (about 44 × 44) of every control on the Score, Opponent, Review, dialog and Setup screens, and that no control is overlapped. v0.9.6 adds Home, Team Overview and App_Nav structure, AA text contrast and first-screen Primary_Action checks at 360×800 and 390×844 |

* **v0.9.6 navigation in tests:** two bottom bars. Game_Nav (`Game views`, buttons with `aria-pressed`: Score, Box Score, Scorebook, Teams, More) on every `game/*` route; App_Nav (`App views`, links with `aria-current`: HOME, TEAMS, STATS, ACCOUNT) for a signed-in account outside a game; none on Setup, Lineup and Confirm Game. App-level STATS and `openGameStats()` via More open Season and Games (D-61). Use `gameTab(page, 'Box Score')` for the current game (`v096-navigation`). Home, Team Overview and App_Nav get touch, contrast and structural checks at normal text size in `touch-targets`; a 200 % check for them is deferred (B-207, D-58).
* **v0.8.1 navigation in tests:** Setup has a Game page and a Lineup page in one form; `toLineup()` and `coedOn()` (setup-helpers.ts) move between them and `rowAction()` opens the Lineup page first. The scoreboard is on the Score view only: `score()` (support.ts) opens it. The game file is saved from Game ⋯ (*Save game file*); CSVs are under More → Export.

The game box score starts with AB, R, H, RBI, BB and SO. Season starts with GP, H, R, RBI, OBP and OPS. The shared `statsRow` helper opens More columns and the PA, BB2 and home run breakdown for full game assertions.

The v0.9.9 team roster mounts fields only for the expanded player. Use the Edit player button before reading or changing existing fields. Add player opens the new row. Team settings contains the name and type. Reordering assertions use the visible player summary so focus can stay on the grip or menu.

The v0.9.8 review is a bottom sheet sized to its content. The touch suite checks its bottom edge, compact height and fully visible Cancel and Save actions. Tests that change destinations, causes or out order first open **Edit runners & outs**. The same workflow and saved-state assertions apply.

## Visual regression (`visual.spec.ts`)

* Approved images are committed in `tests/browser/__screenshots__/<project>/`, one folder per viewport, with **no OS suffix**. They are valid only for the Linux image `mcr.microsoft.com/playwright:v1.65.1-noble`. They will not match on macOS or Windows, so do not run `test:visual` locally unless you use that image.
* Screens: setup, confirm game, our half (empty, runners, fence league, absent batter), Review (single with runners, fielder's choice, double-play choices), completion, opponent live / Quick Score / fence limit, mercy offer, Manage lineup, Game controls, End half early, Call last inning, Box Score, Season and Games (v0.8.0), Scorebook, pending credit, final game, Teams & rosters, Edit team, Home dashboard and Team Overview (v0.9.6). Key screens are repeated with the root font size at **200 %** (`-text200`).
* **Tolerance** (`playwright.config.ts`): per-pixel colour `threshold: 0.1` and `maxDiffPixelRatio: 0.001` (about 330 pixels of a 390 × 844 page). Rendering in the pinned image is identical run to run, so this only absorbs sub-pixel anti-aliasing. A changed word, icon, colour or shifted element exceeds it. Animations are disabled, the clock is paused and the time zone is UTC.
* On a mismatch Playwright writes `<name>-expected.png`, `<name>-actual.png` and `<name>-diff.png` under `test-results/`. CI uploads that folder (artifact `visual-regression-diagnostics`).
* **Bottom bar (v0.7.1):** the game views' navigation is `position: fixed`. In full-page screenshots `visual.spec.ts` applies `visual-fullpage.css` (Playwright `stylePath`) so the bar is drawn once, at the end of the page, instead of over the middle of the image. Viewport screenshots (dialogs, Review sheet) show it where it really is.
* **v0.7.2 navigation in tests:** during a game, exports, *Set up a new game* and Restore are in the More view (`gameTab(page, 'More')`); roster row actions are in each row's ⋮ menu (`rowAction(page, 'Move Mike up')` opens the menu, then taps). Buttons inside a closed menu are hidden, so a state check uses `getByRole('button', { name, includeHidden: true })`. *We are* is a pill: `sideButton(page, 'home')` in setup-helpers. Full-page screenshots also place the sticky Next / Start bar at the end of the form (`visual-fullpage.css`).
* **v1.0 checkpoints (D-58):** baselines are not regenerated for checkpoints on `feature/v1.0-mobile-ux`; the visual job stays blocking and reports their differences, and the v1.0 release re-baselines once.
* **Baselines are never updated automatically** (`updateSnapshots: 'none'`). To approve an intentional UI change, run the *Update visual baselines (manual)* workflow (Actions tab, or push a branch named `baseline/<anything>`), download the `visual-baselines` artifact, review every changed image, and commit them yourself in the pull request.
* Local use of the same image, if Docker is installed (not exercised by this project's CI):
  `docker run --rm -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.65.1-noble sh -c "npm ci && npx vite build && npx playwright test --project=visual-390x844 --project=visual-360x800"`

## Adding a test

Build the state with `fixture()` and the helpers in `tests/v05/helpers.ts` (`play`, `exec`, `withBases`, `finishOurHalf`), open it with `openGame`, and assert results rather than the presence of buttons. Read stats with `statsRow`, saved-event counts with `storedEventCount`. Do not use retries or arbitrary sleeps.

## Design system

Design rules: `.kiro/steering/design-system.md`. The current components, navigation and layouts: `docs/ux/design-system.md`. Visual approval: `.kiro/steering/release-process.md`.

Prefer role and accessible-name locators (`getByRole`, `getByLabel`) over classes, ids or styled `innerText`. Helpers such as `toLineup()`, `coedOn()`, `rowAction()`, `gameTab()` and `statsRow()` hide the current layout from the specs; when an approved UX change moves a control, update the helper and keep every assertion.
