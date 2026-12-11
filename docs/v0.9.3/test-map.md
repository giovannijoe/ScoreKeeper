# v0.9.3 · test map and hygiene review (proposals only)

Every suite mapped to the feature it protects. **Nothing is removed or weakened in v0.9.3.** The candidates at the end are proposals for
your approval; each would be checked line by line before any change (planned for v0.9.5, with the structural visual checks).

## Gates and counts after v0.9.3
| Gate | Where it runs | v0.9.2 | v0.9.3 |
|---|---|---|---|
| Unit (engine, storage, sync, domain) | CI `validate`; `npm test` | 422 | 441 |
| Functional browser (Playwright, Chromium) | CI `validate` | 353 | 376 |
| Walkthrough (`scripts/browser-smoke.mjs`) | CI `validate` | 51 | 51 (unchanged; the count is fixed in `ci.yml`) |
| Visual (option B) | CI `visual`, pinned container | 18 tests / 26 baselines | 18 / 26 (all 26 change once, F7) |
| pgTAP (database rules) | CI `database` | 6 files / 243 | 7 files / 251 |
| Cloud contract (same suite on the in-memory cloud and the real database) | CI `database` and `backup` | 15 | 16 |

## Browser suites (functional project)
| File | Tests | Protects |
|---|---|---|
| quick-score | 7 | Opponent Quick Score, run caps (workflow 1) |
| lineup | 11 | **In-game** lineup: substitutions, unavailable batters (workflow 2) |
| game-controls | 10 | Last inning, timer, End Game (workflow 3) |
| end-half-early | 5 | End half early (workflow 4) |
| review-play | 16 | Review: FC, out order, runner movement (workflow 5) |
| review-play-details | 19 | Review: errors, notes, over-limit ruling (workflow 14) |
| scorebook | 6 | Scorebook, LIFO undo, pending credit (workflow 6) |
| export-restore | 7 | Export and restore (workflow 7) |
| dialog-a11y | 35 | Escape, focus trap and return for every dialog, now including Courtesy runner (workflow 8) |
| setup | 7 | Setup roster editing and identity into the game (workflow 9) |
| confirm-game | 12 | League profiles and frozen rules (workflow 10) |
| coed | 7 | Coed walks (workflow 11) |
| more-drawer | 14 | Infield fly, umpire fence HR, runner out between plays (workflow 12) |
| fence-reconcile | 9 | Fence count reconciliation (workflow 13) |
| touch-targets | 36 | 44 px targets on every screen, three phone sizes (v0.5.1) |
| teams | 12 | Teams and rosters, identity across games (v0.6 task 1) |
| lineups | 11 | Saved lineups in game setup (v0.6 task 2) |
| profile-ux | 14 | Compact Confirm Game, ROE inheritance (v0.6 task 3) |
| quick-setup | 11 | Returning-user quick setup (v0.6 task 4) |
| scoring-layout | 15 | Score screen layout (v0.7.1) |
| setup-layout | 16 | Setup layout, 360 px at 200 % text (v0.7.2) |
| stats-library | 18 | Stats and the game library, SK-13 filters (v0.8.0, v0.9.2) |
| league-association | 2 | NSA / SPN / USSSA templates (v0.8.1) |
| lineup-moves | 6 | ⋮ Move to top / bottom, drag to reorder (v0.8.1) |
| scoring-v081 | 6 | v0.8.1 Score view feedback |
| discard-backup | 5 | Discard a game, back up all games (v0.8.1) |
| navigation | 5 | Routes, Back / Forward (v0.8.1) |
| no-secure-context | 3 | Plain-HTTP LAN use (bug fix) |
| cloud, cloud-conflict, cloud-profiles, cloud-takeover | 9, 2, 1, 3 | Cloud sync, Conflicts, team profiles, take-over (v0.9.0, v0.9.1) |
| csp, error-reports, shell-recovery, roster-drafts | 2, 1, 3, 2 | Content Security Policy, error reports, offline shell, roster drafts (v0.9.0, v0.9.1) |
| v092-cloud, v092-teams-games | 2, 8 | SK-06 to SK-09, SK-12, SK-14 (v0.9.2) |
| **v093-lineups** (new) | 11 | F1 call-up ⋮ at 360/390/820 px and 200 % text; F3 Not attending today; F4 drag between lists; F5 team lineup editor; F6 the NOW line; F8 current profile versions |
| **v093-courtesy** (new) | 7 | SK-11: no-limit and limited rules, CR tag, run credited to the player who reached, League rules setting, sheet at 360/390/820 px |

Unit suites: `tests/v03` and `tests/v04` keep the frozen v0.3 and v0.4 game formats readable (invariant: never removed); `tests/v05` the
engine and Review; `tests/v06` teams, lineups, profiles and quick setup; `tests/v08` the library and over-limit rules; `tests/v09` cloud,
sync, backup and the v0.9.x features (`v093-game-line`, `v093-courtesy`, `v093-profiles`, `v093-lineups` are new).

## Candidates (for approval only; nothing changes in v0.9.3)
1. **Lineup names.** `lineup.spec.ts` (in-game substitutions), `lineups.spec.ts` (saved lineups in setup) and `lineup-moves.spec.ts`
   (moves in setup) differ by one letter. Proposal: rename `lineup.spec.ts` to `in-game-lineup.spec.ts`, and fold `lineup-moves.spec.ts`
   into `v093-lineups.spec.ts`, whose drag tests now cover reordering within and between lists. No test is dropped.
2. **Review.** `review-play.spec.ts` and `review-play-details.spec.ts` test one screen. Proposal: one file, same tests.
3. **200 % text overlap.** `setup.spec.ts`, `setup-layout.spec.ts`, `quick-setup.spec.ts` and `touch-targets.spec.ts` each check large
   text or sideways scrolling on the setup pages. Proposal for v0.9.5: one shared structural check per screen (option C: roles, visible
   text, no horizontal overflow at 360 / 390 px and 200 %), then remove only the copies it provably replaces.
4. **Version-specific suite names** (`v092-*`, `v093-*`) describe when, not what. Proposal: name by feature when they are next touched.

Observation from this release's sandbox runs (not a gate change): on a slow machine, six parallel workers made 13 tests hit the
30-second test timeout; with two workers (as in CI) the same tests passed. Timing margins are worth watching on slower CI runners; a
timeout is never fixed by a re-run.
