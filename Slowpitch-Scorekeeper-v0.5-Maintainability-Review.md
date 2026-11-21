# Diamond Ledger v0.5: maintainability review

**What was reviewed:** the v0.5 package exactly as delivered (`slowpitch-scorekeeper-v0.5.zip`, SHA-256 `3fae2016…6413`). The review copy matches the source tree file for file.
**Date:** 19 November 2026
**What changed in the app:** nothing.
- No source, style or test file was edited.
- The only experiments, two CSS reformatting probes, ran in a separate scratch copy and were thrown away.

**Baseline re-run today on the untouched code:**

| Gate | Result |
| --- | --- |
| Unit, engine and storage tests | 183 / 183 pass |
| Typecheck | Clean |
| Production build | Same content-hashed files as the delivered build (`index-D_l60OJr.js`, `index-DfMRmxXz.css`) |
| Real-browser walkthrough | 51 / 51 checks pass |
| Screenshots | All 10 were byte-identical across two back-to-back runs, so they can serve as a "no visual change" gate |

## At a glance

- **Six files hold all of the UI.** 24 components live in 5 component files plus `App.tsx`.
  - Two files are grab-bags: `Panels.tsx` has 6 unrelated screens and `Scoring.tsx` has 9 components plus a clock hook and timer math.
  - `Setup.tsx` holds two full screens.
  - `App.tsx` is the hub for everything. It has 20 `useState`, 6 `useRef` and 4 `useEffect`. It also renders the End-half-early dialog, saved-play bar, final panel, export panel and restore picker inline, with no component of their own.
- **The riskiest coupling is rule logic and hand-kept lists inside JSX.** No automated test can reach them.
  - Seven inline lists classify plays and actions.
  - Five softball decisions sit inside the Review sheet.
  - One end-of-game rule is re-derived in the completion panel.
  - Two of the lists already disagree. As a result, an opponent fence HR shows grey in the Scorebook, the same as an admin entry (§2, C2).
- **Tests protect the rules well and the screens thinly.**
  - All 183 unit tests target non-UI code, and 125 of them test the frozen v0.3 and v0.4 copies.
  - No test imports a component.
  - The browser walkthrough covers the main path but never opens the Game ⋯ menu, Manage lineup, Quick Score, the absent-batter card or most Review sub-panels.
  - The browser walkthrough is not in CI.
- **The CSS is compressed and order-dependent.**
  - 28 of 216 lines carry 2–5 rule blocks.
  - Later blocks silently undo earlier ones. For example, the 44 px minimum button width is cancelled at line 186.
- **Five small refactors fix most of this with no behaviour or visual change** (§4). The first can be proven safe mechanically: reformatting the stylesheet produced a byte-identical shipped CSS file.

---

## 0. Your starting assumptions, checked

| Your assumption | What the code shows |
| --- | --- |
| The app contains several major interfaces together | **Correct.** The bundling is in four files. **`App.tsx`** holds the app shell, the Call-last-inning dialog, the End-half-early dialog, the saved-play bar, the final panel, the export panel and the restore picker. **`Setup.tsx`** holds the lineup card *and* Confirm Game. **`Panels.tsx`** holds Lineup, Game controls, Scorebook, Pending credit, Stats and the read-only old-game view. **`Scoring.tsx`** holds 9 scoring components plus a clock hook and timer and time-limit logic. |
| Game setup is one of them | **Correct.** Step 1 (`Setup`, the lineup card) and step 2 (`ConfirmGame`, the league-rules screen) share `Setup.tsx`. Confirm Game alone is 85 lines with 12 rule sections. |
| The `ConfirmPlay` modal is one of them | **Partly.** No component is called ConfirmPlay. The play-confirmation sheet is **`ReviewPlay`**, shown on screen as "Review: \<play\>". It already has its own file, `ReviewPlay.tsx`, but it is one 138-line function. That function holds six sub-panels, 32 buttons and 21 draft-edit calls, and five softball rules are written inline in its JSX. The problem is size and rule logic inside the view, not sharing a file. |
| The CSS uses compressed rules that hide individual styles | **Correct, and order-dependence makes it worse.** There are 239 rule blocks on 216 lines, and 28 lines carry 2–5 blocks each (line 16 has five; the media query on line 146 bundles four unrelated components). Several later blocks override earlier ones: buttons, the batting-order strip, the Review destination grid and the roster rows. See §2, C10. |

---

## 1. UI component map

### 1.1 How the screens connect

```
App  (App.tsx)  ── app shell: header · save/offline status strip · error / info / save-failure banners · footer
│
├─ Opening…                                   while local storage loads
├─ LegacyView (Panels.tsx)                    an older v0.1–v0.4 game opened read-only
├─ No game yet
│   ├─ Setup (Setup.tsx) ─ Roster ×2          step 1: team, opponent, date, side, innings, cap, Coed switch, M/F
│   └─ ConfirmGame (Setup.tsx) ─ Status ×12   step 2: league profile, 12 rule sections, snapshot, save profile, Start
└─ Game in progress
    ├─ ScoreHeader (Scoring.tsx)              score · half · outs/runs/cap · fence row · timer · line score
    │    ├─ "Call last inning" ──────────────▶ LastInningDialog (App.tsx)
    │    └─ "Why?" ──────────────────────────▶ info banner (App)
    ├─ Final panel (inline in App)            game over · Reopen / undo latest
    ├─ Tabs (inline in App): Score | Stats | Scorebook
    ├─ Saved-play bar (inline in App)         ✓ last unit · Edit ─▶ ReviewPlay (edit mode) · Undo
    ├─ SCORE tab (inline section in App)
    │    ├─ Mercy / time offer card (inline) ─▶ GameControls (pre-set to mercy or time)
    │    ├─ Our half
    │    │    ├─ FieldAndLineup ─ "Manage lineup" ─▶ LineupManager (Panels.tsx)
    │    │    ├─ CoedPrompt                    woman on deck: take first base or bat
    │    │    ├─ DueTurnCard                   (instead of the grid) due batter is unavailable
    │    │    └─ grid stack: InertGrid ▸ PlayGrid (+ "tagged OUT between plays" buttons built in App)
    │    │                   CompletionPanel   when the half has stopped
    │    ├─ Opponent half
    │    │    ├─ grid stack: InertGrid ▸ OpponentHalf  (two modes in one component: LIVE | QUICK SCORE)
    │    │    │              CompletionPanel   (same props, second copy in App)
    │    │    └─ DueUp ─ "Lineup" ─▶ LineupManager
    │    └─ "End half early" ─▶ End-half-early dialog (inline JSX in App)
    ├─ STATS tab: StatsView (Panels.tsx)
    ├─ SCOREBOOK tab: Scorebook (Panels.tsx) ─ PendingResolver
    ├─ Game meta line (inline)
    └─ "Keep your scorebook" panel (inline): Undo · 6 exports · old-game buttons · Set up a new game
├─ Restore / open JSON backup (inline in App, inline styles)

Overlays, all through Dialog (Dialog.tsx, rendered into <body> through a portal):
  ReviewPlay (sheet layout) · LineupManager · GameControls ("Game ⋯") · LastInningDialog · End-half-early
```

### 1.2 Component inventory

The "Hooks" column counts calls to useState, useRef, useEffect and useMemo.

| Component | File · lines | What it is | Shown when | Hooks | Notes |
| --- | --- | --- | --- | --- | --- |
| `App` | App.tsx 50–235 | Shell, storage, cross-tab lock, old-DB scan, routing, score-tab layout, saved bar, final, export and restore panels, End-half-early dialog | Always | 30 | 187 lines · 25 buttons |
| `LastInningDialog` | App.tsx 40–49 | One-tap "Call last inning" | Header button | 2 | Same action as a GameControls section |
| `Setup` | Setup.tsx 29–65 | Step 1 lineup card | No game | 4 | Owns the M/F check (1 of 3 copies) |
| `Roster` | Setup.tsx 13–28 | Batting order or bench list: name, number, M/F, reorder, remove | Inside Setup ×2 | 0 | |
| `ConfirmGame` | Setup.tsx 71–154 | Step 2 league rules, profile save and clone, Start | After Next | 8 | 85 lines · 13 buttons · builds the GameConfig |
| `Status` | Setup.tsx 67–69 | Confirmed / proposed / unconfirmed picker per rule | Each rule section | 0 | Inline style |
| `ScoreHeader` | Scoring.tsx 37–56 | Score, half, outs/runs/cap, fence, timer, line score | Game screen | 0 | |
| `FieldAndLineup` | Scoring.tsx 57–66 | Diamond plus now / on deck / in the hole | Our half | 0 | |
| `DueUp` | Scoring.tsx 68–71 | "Due up for us" line | Opponent half | 0 | |
| `PlayGrid` | Scoring.tsx 81–97 | 14 play buttons plus a "More" drawer (IFF, umpire ruling, umpire-confirmed HR, runner tagged out between plays) | Our half | 0 | Hit and out styling lists inline |
| `InertGrid` | Scoring.tsx 99–103 | Greys out and disables the grid under the completion panel | Wraps both grids | 2 | |
| `CompletionPanel` | Scoring.tsx 104–118 | "Half complete": Confirm End Half, Undo, mercy | Half stopped | 2 | Re-derives the engine's end-of-game rule |
| `DueTurnCard` | Scoring.tsx 119–131 | Absent batter: skip or auto-out | Due batter unavailable | 1 | |
| `CoedPrompt` | Scoring.tsx 132–137 | Woman takes first base or bats | Coed entitlement pending | 0 | |
| `OpponentHalf` | Scoring.tsx 139–168 | **Two screens:** Live (+1 run, + out, fence-HR picker, +2/+3/+4, umpire override) and Quick Score (final runs + fence count) | Opponent half | 5 | 12 buttons; both modes share state |
| `ReviewPlay` | ReviewPlay.tsx 31–167 | Play confirmation sheet with 6 sub-panels (out details, runner details, error details, change decision, out sequence, notes) | Plays needing a decision; Edit | 9 | 138 lines · 32 buttons · imports 37 names from review.ts and 11 from rules.ts |
| `Unavailable` | ReviewPlay.tsx 19–22 | "Why unavailable?" details | Inside ReviewPlay | 0 | |
| `LineupManager` | Panels.tsx 16–38 | Substitute or mark unavailable / available | Manage lineup / Lineup | 4 | Inline style |
| `GameControls` | Panels.tsx 39–75 | "Game ⋯": rules, last inning, timer, fence reconcile, End Game | Header; mercy / time offer | 9 | 5 sections in one dialog |
| `PendingResolver` | Panels.tsx 76–86 | Pending stat-credit forms | Inside Scorebook | 2 | |
| `Scorebook` | Panels.tsx 87–103 | Play-by-play with reverse-order undo | Scorebook tab | 0 | Its own scoring / control list |
| `StatsView` | Panels.tsx 105–113 | Batting statistics table | Stats tab | 0 | |
| `LegacyView` | Panels.tsx 115–123 | Read-only older game | Old-game banner or button | 0 | Imports both frozen engines |
| `Dialog` | Dialog.tsx 5–36 | Modal shell: focus trap, Escape, inert background. `sheet` switches to the full-height Review layout | Every overlay | 4 | |

### 1.3 Non-visual code living in component files

| File | Code | Used by |
| --- | --- | --- |
| Scoring.tsx 8–36 | `timerRemainingMs`, `clock`, `useClock`, `timeOffer` (time-limit rules and text) | App, Panels, ScoreHeader |
| ReviewPlay.tsx 12–30 | `PendingPlay` type, `OUTCOME_LABELS`, `CAUGHT_LABELS`, `playLabel`, `EFFECTS`, `retirement`, plus an unused `uid` (line 18) | App (type), ReviewPlay |
| Setup.tsx 9–12 | `Basics` type, `SAMPLE` roster, `today()` | App, ConfirmGame |
| App.tsx 32–38 | `download()`, `BACKUP_NAME`, `sortProfiles` | App only |

### 1.4 Size and density

| File | Lines | Characters | Lines over 160 chars | Longest line |
| --- | --- | --- | --- | --- |
| App.tsx | 236 | 28,677 | 53 | 870 |
| ReviewPlay.tsx | 168 | 29,616 | 55 | **1,579** (line 156, third-out timing) |
| Setup.tsx | 155 | 25,834 | 66 | 642 |
| Scoring.tsx | 169 | 23,526 | 52 | 580 |
| Panels.tsx | 124 | 22,486 | 60 | 618 |
| Dialog.tsx | 37 | 2,699 | 3 | 265 |
| styles.css | 216 | 22,192 | 32 | 273 |

---

## 2. Tight coupling: where a small change is risky

| # | Hotspot | Evidence | Why a small change is risky | Risk |
| --- | --- | --- | --- | --- |
| C1 | **`App()` is the hub for everything** | 20 `useState`, 6 `useRef`, 4 `useEffect`. Owns storage, the cross-tab stale check, the old-database scan and routing. Renders 5 overlays plus the saved bar and the final, export and restore panels inline | Adding or moving any screen or dialog means editing App. The "can I score now?" lock is spelled out separately in four handlers (lines 123, 130, 145, 223). It also reads `saves.current.pending` from the save controller during render (lines 180, 193, 223, 226, 229). That value lives outside React, so the screen refreshes only because another state change happens at the same moment. | High |
| C2 | **Play and action categories are hand-kept lists, and two already disagree** | Saved-bar exclusions (App 119); no-Edit outcomes `K, BB, HR` (App 201); Scorebook scoring kinds (Panels 92); grid hit / out styling (Scoring 85–86); Review cause-row and fixed-out lists (ReviewPlay 85, 144) | A new action type has to be added to several lists by memory. v0.5 added `opponentFence` to the saved-bar list but not to the Scorebook's. As a result, **opponent fence HRs show grey in the Scorebook**, like "End of half" admin entries (see image below). The Edit rule exists only in JSX and in the audit doc. | High |
| C3 | **Softball rules written inside JSX** | ReviewPlay: retouch-appeal locations (82), walk award (83), when the Cause row shows (85), fixed batter outs (144), caught-ball runner chips (145). CompletionPanel: "· ends the game" (Scoring 108) re-derives the engine's end-of-game rule (engine.ts 345–347). `timeOffer` (Scoring 29–36). | None of the 183 unit tests can reach these, because they live in components. A rule change made in review.ts or engine.ts can leave the screen saying something different. v0.4 → v0.5 changed exactly this area (LDP and SF). | High |
| C4 | **ReviewPlay ↔ review.ts interface is very wide** | 37 imported names from review.ts and 11 from rules.ts. 21 calls of the form `setDraft(old => reviewX(state, pending.proposal, old, …))` | Any signature change in review.ts touches many JSX call sites in the longest lines of the codebase (up to 1,579 characters), which makes those diffs hard to review. | Medium |
| C5 | **Two "last inning" UIs** | `LastInningDialog` (App 40–49) and the GameControls section (Panels 49–54) both build `declareFinal` | Wording and defaults already differ ("Open inning — no run cap…" vs "Open (no run cap…)", two buttons vs a scope toggle). A rule change must be made twice. | Medium |
| C6 | **Components import helpers from other components** | Panels imports `clock` and `timerRemainingMs` from Scoring.tsx. App imports `timeOffer`, `useClock` and labels from component files. | Splitting or renaming a component file breaks unrelated screens. Rules that sit in component files can't be unit-tested without React. | Medium |
| C7 | **Knowledge of each frozen version is spread across the UI** | App: old-DB scan (77–89), downloads (171–176), banner (186), buttons (222). LegacyView imports both frozen engines. Also dispatch.ts. | When v0.6 freezes v0.5, at least four files need coordinated edits. Missing one shows an old game with the wrong label or the wrong export. | Medium |
| C8 | **Setup, Confirm Game and the tests build a game in different ways** | Confirm Game assembles the config itself (Setup 93–99, slot IDs `slot-<player>`). The test helper builds its own (tests/v05/helpers.ts 23–24, slot IDs `s0, s1…`). The M/F check exists three times with three messages (Setup 39–40, ConfirmGame 88–89, engine 46). | Tests can pass while the screen builds a slightly different game. Changing a validation message or rule needs three edits. | Medium |
| C9 | **Behaviour and tests depend on CSS class names** | Review focus-return uses `.review-sheet` and the first `h3` (ReviewPlay 59–64). Dialog's `sheet` flag switches between two layouts (Dialog 33). The browser test selects by class: `.saved-play-bar`, `.half-summary .value`, `.mf-btn.on`, `.base-1/2/3`, `.review-credit`, `.upcoming .mf`, `.mf-toggle`. | Renaming a class in a "CSS-only" tidy-up can break keyboard focus with no visible sign, or break the browser walkthrough. | Medium |
| C10 | **Compressed, order-dependent CSS** | See the list below | You cannot tell what a rule does without reading the whole file. Moving or splitting a block changes the look. | Medium |

**C10 details (styles.css):**

- **Density.**
  - 239 rule blocks sit on 216 lines.
  - 28 lines carry 2–5 blocks each. Line 16 has five; line 146 is a media query with four unrelated components (dialog backdrop, app padding, panel padding, score size).
- **Silent late overrides.**
  - `button { min-width: 44px }` (line 8) is cancelled for every button by `button, .chip, .badge { … min-width: 0 }` (line 186). Only Review-sheet buttons, Review destinations and M/F buttons get 44 px back.
  - `.upcoming li` is declared as a two-column grid (line 100) and then turned into stacked blocks (line 188), so the grid columns never apply.
  - `.review-destinations` columns are set at line 159 and replaced at line 189.
  - `.roster-list li` columns are repeated identically at lines 62 and 202.
- **Colours outside the palette.** 61 raw hex colours appear outside `:root` (22 distinct). For example, the amber border `#fec84b` and the red border `#fda29b` are each used five times and have no named variable.
- **Hard overrides.** There are 4 `!important` (line 9, disabled buttons) and 5 inline `style={{…}}` blocks in components (App 226, Panels 34, ReviewPlay 91 and 150, Setup 68).
- **Housekeeping.**
  - One dead selector (`.review-footer-row`, line 152).
  - Class names are global strings with no lint or format config.

![Scorebook: the opponent 2-run fence HR entry (bottom) is grey like the "End of bottom 1 confirmed" admin entry, while "Opponent +1 out" is dark](scorebook-opponent-fence-hr-grey.png)

*From today's browser run: the opponent's 2-run fence HR (bottom) is grey like the admin entry "End of bottom 1 confirmed", while "Opponent +1 out" is normal ink.*

### Found during the review (not changed; your call)

1. **Opponent fence HRs render grey in the Scorebook** (C2). This is visual only and scoring is unaffected. Fixing it means changing the Scorebook list, which changes appearance, so it needs your OK.
2. **Touch-target width.**
   - The global 44 px minimum button width is cancelled at line 186. Buttons still pass the walkthrough's ≥ 40 × 40 px check because of their padding.
   - The header "Call last inning" button is 40 px tall (line 193), while the rest of the app uses 44–48 px.
3. **Dead code.** There is an unused `uid` in ReviewPlay.tsx (line 18) and an unused `.review-footer-row` selector.
4. **CI.** It runs typecheck, unit tests and build, but not the browser walkthrough.

---

## 3. Regression tests today

### 3.1 Gates

| Gate | Command | Today | In CI (`.github/workflows/ci.yml`) |
| --- | --- | --- | --- |
| Unit / engine / storage | `npm test` | **183 / 183** (85 frozen v0.3 · 40 frozen v0.4 · 58 v0.5) | Yes |
| Typecheck | `npm run typecheck` | Clean | Yes |
| Production build | `npm run build` | Same asset hashes as delivered | Yes |
| Real-browser walkthrough | `node scripts/browser-smoke.mjs` against `vite preview --port 4173` | **51 / 51** (48 named checks + 3 overflow checks at 360 px / 200 % text) | **No** (manual; needs Playwright + Chromium) |
| Screenshot comparison | Compare the 10 walkthrough PNGs before and after | Byte-identical across two runs today | **Not set up** (proposed in §4) |

### 3.2 Unit suites

None of these import a component. All of them exercise the rules, storage and save layers directly.

| Suite | Tests* | Code under test | What it protects |
| --- | --- | --- | --- |
| v03/legacy-engine | 23 | frozen v0.3 | Schema-1 replay and exports for old games |
| v03/restore | 5 | frozen v0.3 | Restore rules for old backups |
| v03/review-v3 | 31 | frozen v0.3 | v0.3 Review rules, save controller, focus-target resolver |
| v03/scoring-v2 | 19 | frozen v0.3 | v0.3 scoring engine |
| v03/storage | 7 | frozen v0.3 | v0.3 database behaviour |
| v04/fence-hr · lineup-coed · review-control · storage-v3 | 9 · 8 · 14 · 9 | frozen v0.4 | v0.4 games still replay and export identically (read-only) |
| **v05/confirm-audit** | 4 | current | When a confirm screen opens: never for K / BB / HR(F) / HR(I); outs and hits only with a runner decision; one-tap defaults always valid in all 24 base/out states |
| **v05/feedback** | 12 | current | Each v0.4 field-feedback item: sac fly and time play, opponent fence limit (live and Quick Score), coed switch / presets / elected walk, 2B/3B stats, LDP gone, live default, last inning with no reason, Edit replays identically, opponent walk-off limit |
| **v05/reg-fence-hr** | 9 | current | Fence-HR limit table, no-fence N/A, opponent Quick Score, live opponent HR with runs, over-limit ruling, umpire override, HR(I) |
| **v05/reg-lineup-coed** | 8 | current | Coed two-base walk table, triggers, atomic coed group, stable slots and substitution, skip / auto-out, blocked current batter |
| **v05/reg-review-control** | 14 | current | Hit runner defaults, RBI matrix, ROE off, caught ball + runner out (replaces LDP), named conflicts, stop states, last inning, timer, mercy, End Game revert, undo order, JSON round trip |
| **v05/storage-v4** | 11 | current | Own database, write conflict, quota failure, profiles never overwritten, older databases untouched, atomic coed group, **Edit = one save**, restore by schema |

\*As counted by the Node test runner, including sub-steps.

### 3.3 Browser walkthrough (51 checks, phone profile 390 × 844)

| Area | Checks |
| --- | --- |
| Old games read-only | 1–3: v0.4 and v0.3 games detected, opened read-only, never rescored |
| Setup and Confirm Game | 4–9: M/F appears only for coed; every player must be marked; one Coed choice; three presets; Back keeps entries |
| Our half | 10–21, 27–31: M/F in the lineup strip; walk and strikeout save with no confirm; coed card; single opens Review with one-tap Save; no LDP / SF buttons; caught-ball runner outs; third-out timing; sac-fly footer; ground out with Edit / Undo; Edit → Cancel keeps the play; Edit → Save replaces it; fence HR with no confirm |
| Opponent half | 22–26, 32–36: opens live; their panel sits above "due up"; solo and 2-run HRs add runs; must wait at 2; may go +1; never +2; saved bar shows their action |
| Header | 33: last inning called in one tap |
| Stats and Scorebook | 37–40: 2B / 3B columns, LDP gone; SF line; BB2 line; plain-language narrative |
| Storage and offline | 41–47: reload restores; own database; older databases byte-identical; offline shell; offline reload |
| Quality | 45 (buttons ≥ 40 × 40 px), 48 (no page errors), and 3 overflow checks at 360 px / 200 % text (setup, review sheet, opponent live) |

### 3.4 Coverage by screen

| Screen / component | Rules unit-tested | Exercised in browser | Not covered by any test |
| --- | --- | --- | --- |
| Setup | M/F validation (engine) | Yes | Reorder, remove, add bench player |
| ConfirmGame | Profiles and snapshots | Yes (coed only) | Profile save / clone; fence, mercy, time and absence fields; the config it builds (C8) |
| ScoreHeader | Fence gate | Yes | Timer row, line score |
| FieldAndLineup / DueUp | Lineup strip | Yes | — |
| PlayGrid | `availableActions` | Yes (main buttons) | "More" drawer: IFF, umpire ruling, umpire-confirmed HR, tagged-out-between-plays |
| CoedPrompt | Coed group | Yes ("bats") | "Takes first base" path |
| **ReviewPlay** | review.ts / rules.ts | Partly (hit, caught ball, timing, Edit) | Change decision, Edit sequence, Details / notes, Error details, FC target, GIDP choices, over-limit ruling, umpire override, hit credit, and the **inline rules in C3** |
| CompletionPanel | Stop states | Implicitly | Mercy button; "ends the game" label (C3) |
| OpponentHalf, live | Fence limit, walk-off | Yes | +2 / +3 / +4 chips, umpire-allowed override |
| **OpponentHalf, Quick Score** | Yes | **No** | Whole screen |
| **DueTurnCard** | Skip / auto-out | **No** | Whole card |
| Saved-play bar | Edit = one save | Yes | Edit hidden for K / BB / HR (rule only in JSX) |
| LastInningDialog | Declare final | Yes ("next inning") | "This inning", open toggle |
| **End-half-early dialog** | Early end | **No** | Whole dialog |
| **GameControls (Game ⋯)** | Timer, End Game, reconcile | **No** | Whole dialog |
| **LineupManager** | Substitution | **No** | Whole dialog |
| Scorebook / PendingResolver | Undo order, credit resolve | Narrative only | Resolver form; undo from the Scorebook; grey styling (C2) |
| StatsView | Stats | Yes | — |
| LegacyView | Frozen replays | Yes | Download buttons |
| Export / Restore | Export / restore functions | Reload and offline only | Export buttons, restore file picker |
| Dialog | Focus-target resolver (frozen twin only) | Indirectly | Escape, Tab trap, focus return |

### 3.5 How to run

```bash
npm test                         # 183 unit / engine / storage tests
npm run typecheck
npm run build                    # note the CSS file hash in dist/assets
npx vite preview --port 4173 &   # then, in a second terminal:
SHOTS=shots-baseline LEGACY_JSON=tests/fixtures/legacy-v03-schema2.json \
V04_JSON=tests/fixtures/v04-schema3.json node scripts/browser-smoke.mjs
# Set PLAYWRIGHT_MODULE / CHROMIUM if Playwright is not installed in the project.
```

---

## 4. The five smallest refactors

### Safety net (set up once, use after every step)

1. On the untouched v0.5 code, run the four gates in §3.5.
2. Save the baseline outputs:
   - the 10 walkthrough screenshots (`SHOTS=shots-baseline`);
   - the SHA-256 of `dist/assets/*.css`.
3. After each refactor, re-run with `SHOTS=shots-after` and compare: `for f in shots-baseline/*.png; do cmp -s "$f" "shots-after/$(basename "$f")" && echo "same $f" || echo "DIFF $f"; done`
4. Pass condition: 183 / 183, typecheck clean, 51 / 51, all 10 screenshots identical.
   - Capture the baseline and the "after" run on the **same day on the same machine**, because the game date defaults to today.
   - These steps need a browser run, so the CI gap (§3.1) is worth closing first.

Do one refactor per commit, in this order.

| # | Refactor | Files touched | Size | Logic edits | Proof of no change |
| --- | --- | --- | --- | --- | --- |
| R1 | Expand the stylesheet: one rule and one declaration per line, with a section index | 1 | Whitespace and comments only | None | **Shipped CSS byte-identical** (tested) |
| R2 | Move non-visual helpers and shared prop types out of component files | 5 new · 4 edited | ~60 lines moved | None | Gates + identical screenshots |
| R3 | One screen per file | 9 new · 3 edited · 1 removed | ~250 lines moved verbatim | None | Gates + identical screenshots |
| R4 | One compiler-checked table for play and action categories | 1 new · 3 edited · 1 test | ~45 lines + 5 call sites | None (membership copied exactly) | New pin test + gates + screenshots |
| R5 | Lift the inline softball rules out of ReviewPlay and CompletionPanel | 1 new · 2 edited · 1 test | ~35 lines + 6 call sites | None (expressions moved verbatim) | New pin tests + gates + screenshots |

### R1 · Expand the stylesheet (smallest, zero-risk)

**Change.**
- Reformat `styles.css` to one rule block per line, or one declaration per line in Prettier style. Keep the order exactly as it is.
- Add a short index comment at the top listing the sections: tokens, base elements, shell, Setup and Confirm Game, Scoring, Scorebook, Dialogs and Review, large-text resilience, v0.5 additions.
- At each late override, add a one-line comment pointing back to the rule it overrides, for example `/* overrides .upcoming li grid above */`.
- Do **not** merge, reorder or delete anything in this step.

**Why it helps.** Every rule becomes visible and diffable, and the hidden overrides from C10 are labelled where they happen.

**Proof.** I tested both variants in a scratch copy:
- One rule per line (216 → 255 lines) and one declaration per line (216 → 1,318 lines) both produced a shipped CSS file with the **same SHA-256 as today** (`a47eaf89…1426`).
- The minifier removes whitespace and comments, so the screen cannot change.
- Gate for this step: CSS hash unchanged.

### R2 · Move non-visual helpers and shared prop types out of component files

**Change.** Cut and paste with no edits inside the functions:
- `timerRemainingMs` and `timeOffer` go to `src/domain/timer.ts`.
- `clock` goes to `src/components/format.ts`.
- `useClock` goes to `src/components/useClock.ts`.
- `OUTCOME_LABELS`, `CAUGHT_LABELS`, `playLabel`, `EFFECTS` and `retirement` go to `src/components/labels.ts`.
- Add `src/components/props.ts` with `type Run = (a: Action) => Promise<boolean>` and `type GameProps = { state: GameState; disabled: boolean; run: Run }`. This replaces the five copies of the `run` signature and is type-only, so it emits no code.
- Delete the unused `uid` in ReviewPlay.tsx.
- Update imports in App, Panels, Scoring and ReviewPlay.

**Why it helps.**
- It breaks the component-to-component imports (C6).
- It makes the time-limit rule (`timeOffer`) unit-testable without React.
- R3 becomes pure file moves.

### R3 · One screen per file

**Change.** Cut and paste whole functions with no edits inside them:

| From | To |
| --- | --- |
| `Setup.tsx` | `Setup.tsx` keeps `Setup`, `Roster` and `SAMPLE`. A new `ConfirmGame.tsx` takes `ConfirmGame`, `Status` and `MODES`. |
| `Panels.tsx` | `LineupManager.tsx`, `GameControls.tsx`, `Scorebook.tsx` (with `PendingResolver`), `StatsView.tsx`, `LegacyView.tsx`. Then delete Panels.tsx. |
| `Scoring.tsx` | `OpponentHalf.tsx` (with `HR_KINDS`). The rest of the "our half" components stay. |
| `App.tsx` | `LastInningDialog.tsx`. The End-half-early JSX (App line 233) moves verbatim to `EndHalfEarlyDialog.tsx`. Its note text stays in App and is passed in as props, so state ownership does not change. |

**Why it helps.**
- It answers your "several interfaces together" concern directly.
- Each screen can be found, reviewed and changed alone.
- App shrinks by its two dialogs, and frozen-version imports (C7) are confined to `LegacyView.tsx`.

**Notes.**
- The JS bundle hash may change because module order changes. Use the screenshots and the 51 checks as the proof.
- Do **not** rename CSS classes (C9).

### R4 · One compiler-checked table for play and action categories

**Change.** Add `src/components/playCategories.ts`:

```ts
// How each recorded action appears in the UI. Copied from v0.5 behaviour; change only on purpose.
export const ACTION_UI: Record<Action['type'], { savedBar: boolean; scorebookStyle: 'scoring' | 'control' }> = { … };
export const NO_EDIT_OUTCOMES = ['K', 'BB', 'HR'] as const;           // App 201
export const GRID_HIT = ['1B', '2B', '3B', 'HR', 'HRI', 'BB'] as const; // Scoring 86
export const GRID_OUT = ['airout', 'groundout', 'K', 'GIDP'] as const;   // Scoring 85
```

The current membership of the 20 action types must be copied exactly:

| Action type | Saved bar today (App 119) | Scorebook style today (Panels 92) |
| --- | --- | --- |
| play, group, runnerOut, opponentRun, opponentOut, quickScore, absentOut | shown | scoring |
| **opponentFence**, slotSkip, coedChoice, declareFinal | shown | **control (grey)** |
| undo, endHalf, opponentMode, timer, substitute, availability, fenceReconcile, statResolve, endGame | hidden | control |

Then:
- Replace the inline lists at App 119, App 201, Panels 92 and Scoring 85–86 with lookups.
- Add `tests/v05/ui-categories.test.ts`, which pins the table to today's values.

**Why it helps.**
- Because the table is a `Record` over every action type, the next new action fails to compile until someone decides how the saved bar and the Scorebook should treat it. The v0.5 `opponentFence` slip (C2) would have been caught.
- The opponent-fence grey becomes a one-word change you can make later, if you choose to.

### R5 · Lift the inline softball rules out of ReviewPlay and CompletionPanel

**Change.**
- Add `src/domain/reviewView.ts`. It leaves review.ts, rules.ts and the engine untouched.
- Move these expressions into it verbatim as named functions:

| Function | Moved from | What it decides |
| --- | --- | --- |
| `appealOutLocations(p, actor, movement)` | ReviewPlay 82 | Retouch appeals happen at the source base only |
| `walkAward(state, action)` | ReviewPlay 83 | Elected coed walk = one base; otherwise `bbAward` |
| `showsCauseRow(p, action, actor, m)` | ReviewPlay 85 | When the Cause row appears |
| `isFixedBatterOut(actor, m)` | ReviewPlay 144 | Caught, strikeout, infield fly, out before first |
| `isCaughtRunner(state, action, actor)` | ReviewPlay 145 | Runner gets the "thrown out advancing / doubled off / left early" chips |
| `halfEndsGame(config, view)` | Scoring 108 | The "· ends the game" label |

- Components call the functions instead. No JSX changes.
- Add `tests/v05/review-view.test.ts`:
  - Pin each function's output across the 24 base/out states, the same pattern as `confirm-audit.test.ts`.
  - Assert that `halfEndsGame` always agrees with what the engine does after End Half.

**Why it helps.**
- It closes the biggest test gap (C3). The rules most likely to change next (coed, sac fly, appeals) become testable in Node.
- ReviewPlay gets shorter without any visual change.

---

## 5. Next candidates (after the five)

- **Split `App()`.**
  - Move storage, the cross-tab stale check and save state into a `useGameSession` hook.
  - Extract `SavedPlayBar`, `FinalPanel`, `ExportPanel` and `RestorePanel`.
  - Render `CompletionPanel` once instead of twice.
- **Break ReviewPlay's six sub-panels into components.** This is easier after R5.
- **Make one "last inning" UI** (C5). This needs your wording choice.
- **Add a version registry for read-only older games** before v0.6 freezes v0.5 (C7).
- **CSS second pass.**
  - Fold late overrides into their original rules.
  - Name the repeated border colours.
  - Move the five inline styles to classes and drop `!important`.
  - The shipped CSS will change, so the proof is the screenshot comparison.
- **Move the save controller's pending flag into React state** (C1). This changes behaviour, so it needs its own tests.
- **Add a shared `buildGameConfig`** used by both Confirm Game and the test helper (C8).
- **Add the browser walkthrough to CI**, plus checks for Game ⋯, Manage lineup, Quick Score, the absent-batter card and End half early.

## Decisions for you

1. Opponent fence HRs show grey in the Scorebook: make them scoring entries (a visual change), or keep them as they are?
2. Restore 44 px minimum touch targets (button width, and the 40 px "Call last inning" button), or keep the current sizing?
3. Should I implement R1–R5 as v0.5.1 using the safety net above (no behaviour or visual change), or leave this as guidance?
