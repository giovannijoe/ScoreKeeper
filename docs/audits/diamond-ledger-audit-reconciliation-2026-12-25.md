# Diamond Ledger | Audit reconciliation and architectural roadmap

**Advisory planning report · 25 December 2026.** Nothing in the repository, GitHub Issues, the Diamond Ledger Project or any branch was changed. The labels WP- (work package), RC- (root cause), PD- (product decision) and NEW- (proposed backlog item) are local to this report. They are not backlog or decision IDs.

**Status update, 25 December 2026 (later the same day).**
- **WP-1 is merged** into `feature/v1.2.0` as v1.2.1 (PR #92, merge commit `a3f7667`, CI run 51731280824 green). Issues #89, #90 and #91 are Awaiting release; part 1 of #48 shipped with them. Not yet deployed to development.
- **Decided:** PD-0 (D-76, privacy correction), PD-1 as **option C** (D-77, delete clean copies of team-discarded games on sync; copies with unsent plays become a recoverable Conflict), **cloud first** for team games (D-78, replacing the wording of product invariant 1), and PD-3 as **accepted Finals only** (D-79, a cloud team's season statistics include a game only once it is Final and its complete log is accepted by the server).
- Sections below are updated where these decisions change them: principles 2 and 4 (3.1), the copy states (3.4), WP-3b, WP-4 and the decision list. The analysis otherwise stands as written.
- **Pilot checks 8 (conflict) and 9 (privacy) passed** on the development site (`4fd61b3`). Check 8 found #93 (no take-over for a started game with no accepted play) and confirmed the Started card stays after a team discard (#48, WP-3a).
- **Still open from these:** whether device-only and guest games also count only when Final (D-79 leaves their current rule in place).

**Status update, 30 December 2026.**
- **WP-3b is complete and merged** into `feature/v1.2.0` as v1.2.5 (PR #114, merge commit `263afc4`; CI run 52684654135 on `a5925fd`; development deploy run 52686076513). Issues #46, #84 and #47 are Awaiting release. A two-round independent review at `7636ca4` found 2 Blocking, 3 Major and 1 Minor; all are fixed in `1c63015` with regression coverage.
- **Completed in WP-3b:** a downloaded copy says it is the team's ("Synced", or "Updating" while newer plays download); every path offers the same Discard from one capability in `permissions.ts`, with a reason when unavailable; and D-77's discard reaches every device (clean copies removed through `persistence.ts`, unsent plays kept as a C7 Conflict, open games closed only in one checked transaction, restore once everywhere, each device's own removal choice preserved). Importing or restoring a discarded game's file says it was discarded. No server, migration or persisted-format change.
- WP-1 (v1.2.1), WP-2 (v1.2.2/v1.2.3), WP-3a (v1.2.4) and WP-3b (v1.2.5) are on `feature/v1.2.0`.
- **Sequencing restored (D-85, later on 30 December).** Giovanni confirmed that the reconciliation sequence governs: finish the incomplete Wave 1 tracks (WP-5a and WP-8a) before the minor close-out, then continue the later waves in order. Version assignment is secondary. PR #115 to `main` is a draft. The development site is the season's pilot; production starts only at v2.0 after adoption is confirmed. #48 (WP-9), #60 (H2, evidence #63) and #58 (WP-8b) stay later, and #76's source rule stays with WP-4. New findings such as #93 are triaged into a wave.
- **Wave 1 completion, 30 December 2026.** WP-5a is on `feature/v1.2.0` and deployed as v1.2.6 (`d050361`, CI run 52698932504, deploy run 52700133061): #74 whitespace, the #72 Account Back part, the #70 Open-team route, and NEW-9 as #116 (join opens the team and reports download), #117 (invitation wording) and #118 (Access offline state). WP-8a is in PR #119 (v1.2.7, CI run 52709858255): #45 with D-86 and the additive lineup-event migration, #49, #54, #87 and the #76 preview. #45 awaits independent review; #76’s carry-forward rule remains later.
- **PD-2 decided (D-87, 30 December).** Option A, extended: season statistics always come from the cloud team's record; signed out and for device-only teams there are no season statistics (supersedes D-80); offline shows the last synced season with its time; an unlinked game counts only after "Add to team" (#69, same release). This replaces the device parity review as the gate before WP-4: a live pilot check 12 proves equal team totals on two devices with a same-name local game present, and a read-only listing of each pilot team's Final cloud games is reviewed with the pilot data decisions (#61, #47) before WP-4 ships. The WP-3a parity report (`src/sync/gameParity.ts`) is no longer needed and is removed in WP-4. Issues: see #68.
- **Still outside the completed packages:** the same-name rule (WP-4, #68), the read-only Game page (WP-6, #82), the discarded list's location (WP-7, #85), and server plan removal/repointing (WP-9, part of #48). Real-device pilot checks for WP-3b are not yet run.
- **Navigation choices decided (D-91 to D-96, 30 December).** Giovanni approved every recommendation for WP-6 and WP-7: the read-only Game page, which also settles PD-4 as option A (D-91); one game file (D-92); PD-9 as option A, superseding D-47 (D-93); one team screen, including in-game Teams and the Discarded list in Games (D-94); Home sections and the Return to scoring bar (D-95); and the design guidelines for every layout change (D-96). They feed the v1.3 navigation spec (PD-11, D-83).
**Sources compared.**
- **Original audit**: `docs/audits/information-architecture-audit.md`, commit `682e479`, cited as IA-01 to IA-14, C-1 to C-6 and K1 to K4.
- **Codex audit**: `[codex]Diamond-Ledger-Audit.md`, dated 24 December, cited as E1 to E10.
- **Repository**: `main` at `556985f`.
- **Backlog**: issues #29 to #88 and their Project fields, read on 25 December 2026.

---

## Executive summary

**Both audits examined the code that runs today.** Both reviewed build `9c73f76` in Chromium against the repository's cloud simulator. Between `9c73f76`, the v1.1.0 merge (`9589438`) and current `main`, `src/` and `supabase/` are identical. Every code-level finding therefore applies to the development site now. The methods differed in ways that explain most apparent disagreements:
- The Codex audit warmed the service worker for cold offline launches and opened the downloaded files to check what they contained.
- The original audit blocked service workers and ran up to four roles at once.
- Neither touched the real database, Safari, or a physical phone.

**What both audits agree on.** Saving plays is sound. Plays save on the device first, wait through outages and upload on reconnect. One device scores each game, and the server checks every write. What people see about a team is weak. Team lists and totals come from whatever this device holds, matched by team name. The single slot used for scoring is also the only full game viewer. Both audits independently reproduced #46, #47 and #48. Both found that the way in decides which team screen a Captain gets.

**The Codex audit found the two most serious problems. I confirmed both in source.**

1. **A recorded play can be lost after a takeover.** The scorer's game was in Conflict. Opening the same game from the schedule's Started card replaced the scorer's copy without a prompt. "Download my version" then returned the Captain's play, and "Use the cloud game" cleared the remaining conflict copy.
   - `openScheduledPlan` calls `latest()` and then `openGame()`. `openGame()` asks for confirmation only when the game ID changes.
   - `conflictExportJson` returns the current copy in preference to the saved conflict copy (`currentJson ?? conflict.json`).
2. **A shared result shows after sign-out.** A device team with the same name displayed the shared game's opponent, score and record. `App.tsx` hands the open game to the team dashboard before any access check, and the dashboard matches games by name.

The Codex audit also found four further problems:
- A teammate's phone can keep showing a finished game as live. This breaks the existing domain rule "A finished game never appears as in progress".
- A prepared game's team or date can be changed at setup. The server then refuses the link, but the warning is hidden and the plan stays startable.
- A team game cannot be started after about 30 seconds without a connection.
- Refreshing Setup can replace the prepared lineup with sample players.

**The original audit found smaller problems the Codex audit missed.**
- The discard prompt changes at the last out.
- Captains never get "View Game Summary".
- Only Captains can see who is on the team.
- Invitations are 64-character codes.
- Account's Back button lands on More.

**Combining the audits shows fewer, deeper causes.**
- **Name matching leaks both ways.** A device game counts for the cloud team (IA-02), and a cloud game shows on a device team after sign-out (E4). The same lines of code cause both.
- **"Viewing a game loads it into the scoring slot"** causes several separate symptoms:
  - the play-loss chain;
  - removed games coming back;
  - the Scorebook and game file showing the wrong game;
  - no play-by-play outside the scoring slot.
- **The sync engine recognizes only two kinds of cloud copy.** That one gap explains:
  - the wrong status labels;
  - the discard prompt that changes at Final;
  - the update control that disappears for followers;
  - the hidden reopen action.
- **The field fallback is one chain, not four bugs.** An offline start is refused, so the scorer starts a device-only game with typed names. The app will not add that game to the team while it is open, and the pilot ended up rebuilding games by hand.
- **The server already enforces prepared-game identity.** It requires a scheduled start to keep the plan's opponent, date and side. The client lets people change them and then hides the failure.

**The decisions with the most leverage.**
1. **Split the original audit's K1 in two.**
   - Record Giovanni's existing direction from #47 now: count one copy per game ID, exclude team-discarded games on every device, and restore them everywhere.
   - Decide separately, with a comparison report, whether same-name device games leave cloud-team totals (#68).

   This lets most cross-device fixes ship before the harder rule is settled.
2. **Commission one navigation spec.** It should cover game-ID addresses, a read-only Game page (#82), one team screen (#70) and a return-to-scoring control (#72).
3. **Decide how far offline authority extends** for starting a team game.

**Recommended sequence.**
1. WP-1: protect recorded plays and private results (containment).
2. WP-3: one record per game, without the same-name counting change.
3. WP-4: team games by team ID, released together with a share-with-team flow.
4. WP-6 and WP-7: the navigation spec.

WP-2 (prepared games), WP-5 (joining and managing a team) and WP-8 (participation) run in parallel wherever they do not touch the same files.

**Approve WP-1 first.** It needs no new scoring or counting rule. It:
- guards every path that can replace the game in the scoring slot;
- exports the saved conflict copy;
- stops the Started card from reopening discarded or removed games;
- checks access before the open game reaches any team summary;
- gives each build its own version label (v1.1.0 still reports `v1.0.0`).

**Postpone or avoid the following:**
- changing status wording before copy states exist;
- new shortcuts into game history before viewing is safe;
- adding Access to the older team editor;
- a "Followed games" group in Account;
- discard filters layered on name matching;
- team-defined seasons and new analytics;
- choosing an official result between conflicting versions.

Until WP-1 passes the two-device checks in section 8, hold any wider rollout of shared teams.

---

## 1. Audit reconciliation

### 1.1 Comparable builds and methods

| | Original audit | Codex audit | Effect on conclusions |
|---|---|---|---|
| Build | `9c73f76`, exported with `git archive` | `9c73f76` in a separate checkout (the supplied checkout was an older `d6fd3cd`) | Same code. Equal to v1.1.0 and `main` for `src/` and `supabase/` |
| Backlog consulted | Legacy B-219 to B-233, JF-2, JF-4 | Issues #29 to #63 | Neither saw #68 to #88, created 25 December from the pilot feedback and the original audit. Those issues encode the original audit's K1 to K3, so the current backlog leans toward one audit |
| Offline | Service workers blocked; the network dropped with the page loaded; short outages | Service workers blocked except for warmed offline-restart checks; outages over 30 s | Only Codex could observe the 30-second start limit and cold offline launches |
| Accounts and devices | Up to four accounts at once; Owner, second Captain, Co-Captain, Scorer, Viewer | Seven profiles, including one account on two devices, clean profiles and a same-name device team | Codex covered same-account second devices and sign-out exposure. The original covered more role permutations |
| What was inspected | Headings, buttons, status pills, dialogs; 118 screenshots | Text and enabled states, downloaded JSON contents, IndexedDB records, simulator event counts; 18 unit test files run (Node 24, CI uses 22) | Opening the downloaded file is how Codex caught E3. The original checked only that a download started |
| Neither covered | Real Supabase, RLS and pgTAP, Safari, iPadOS, Android, physical touch, installed PWA, storage eviction, simultaneous starts, mixed client versions, revocation during offline scoring | | Section 1.7 |

**This review** read both audits in full and the current source, decisions (D-01 to D-75), domain rules, steering, the v0.9.6 spec, the applied pilot-feedback issue plan and every open issue with its comments. I verified the material code claims by reading source at `main`. I did not run the application or the tests.

### 1.2 Comparison matrix

| # | Finding | Original | Codex | Repository check (this review) | Final assessment |
|---|---|---|---|---|---|
| 1 | Team views count this device's games, matched by team name | IA-01, C-1 | E7 | `seasonKey` (`library.ts:70`), `sameTeam` (`TeamDashboard.tsx:61`) | Established independently. RC-1 |
| 2 | A same-name device game counts for the cloud team on one phone | IA-02 | E7 | Same lines | Established independently. Record integrity |
| 3 | After sign-out, a same-name device team shows a shared game's result | Missed | E4 | `App.tsx:376–383` adds the open game to the dashboard before any access check, then matches by name | Established by one audit and code. **Privacy, P0** |
| 4 | A downloaded Final reads "Saved on this device" and offers no team discard | IA-03 | E2, E5 | The snapshot holds only uploads and games live elsewhere (`engine.ts:296`, `:523`) | Established independently (#46) |
| 5 | The discard prompt changes when the game becomes Final | IA-03 (rows C0, C1) | Not tested | Same snapshot rule | One audit; explained by RC-3 |
| 6 | Removed or discarded games return through the Started card; teammates keep counting; restore is uneven | IA-04 | E6 | `latest()` checks neither discard nor the device's hidden list (`engine.ts:891–893`) | Established independently (#47, #48) |
| 7 | A fresh profile reintroduces a team-discarded game | Not seen; "a fresh browser shows the truth" | E6 | Same `latest()` path | Qualifies the original audit |
| 8 | A schedule detour replaces a conflicted copy; "Download my version" returns the Captain's play | Missed; conflict recovery was listed as behaviour to keep | E3 | `openGame` confirms only for a different game ID; `conflictExportJson` returns `currentJson ?? conflict.json` (`scopedAccess.ts:60–63`); `useCloudCopy` then removes the conflict | Established. **Data loss, P0** |
| 9 | A following device stays live after Final, and its update offer disappears | Missed | E5 | Pull never writes the open game (`engine.ts:487`); the live-elsewhere row ends at Final | Established. Breaks the domain rule "Finished games" (`domain-rules.md:30`). **P0** |
| 10 | Finished games have no single home; play-by-play needs the scoring slot | IA-05 | E10 | `openGame` installs every viewed game | Established independently (#82) |
| 11 | From Stats, the box score's Scorebook shows the working game; Game ⋯ JSON is named `v0.5-backup` | File names only | E10 | | Established (#55, #82) |
| 12 | The way in decides the team screen; Account's Open team opens the older editor | IA-07 | E1 | `onOpenTeam` sets `teamFocus` and goes to `teams` (`App.tsx:1026`) | Established independently (#70) |
| 13 | Access is hidden for non-Captains without explanation; only Captains see the member list | IA-07, Q5 | E1 (Access only) | | Access part established; member list needs a decision |
| 14 | "Resume" appears on games the person cannot score; stale games and past plans outrank today's game | IA-06 | E5, E6, E10 | `primaryTeamAction` order; plans stay upcoming whatever their date | Established independently |
| 15 | Back and return are unpredictable | IA-08 | E10 | Back allow-lists in `useAppRoute.ts` | Established independently (#72) |
| 16 | Joining ends in Account; the success text claims the roster arrived; there is no pending list | IA-10 | E1 | The message follows `syncNow()` without a check (`Cloud.tsx`, `accept`) | Established (#44, #75) |
| 17 | A prepared game's team or date can change; the server refuses the link; the plan stays startable | IA-09 (link unverified) | E8 | `start_scheduled_game` requires the plan's opponent, date and side (`20261214000100_v095_scheduling_admin.sql`) | Established. Codex resolves the original's open question. **P0** (a game can upload to the wrong team) |
| 18 | A team game cannot be started after about 30 s without a fresh role check | Not tested | E8 | `verifyTeamScoring` (`engine.ts:267–271`); deliberate test (`tests/v09/team-intent.test.ts:130`); conflicts with v0.9.6 Requirement 21.4 | Established. A deliberate rule that conflicts with a requirement, so it needs a decision |
| 19 | Refreshing Setup loses the prepared lineup and shows sample players | Not tested | E9 | `SAMPLE` defaults (`Setup.tsx:25`); setup state is held in memory | Established. Participation, needs a cheap guard |
| 20 | Saving a scheduled game also saves unrelated roster edits | Not raised | E9 | D-68 says so | Deliberate; only the disclosure is missing |
| 21 | The build reports `v1.0.0` | IA-12 | Appendix A | Still `v1.0.0` in v1.1.0 (`App.tsx:74`, `package.json`) | Established; no issue exists |
| 22 | Keep my game by a Scorer leaves both versions counting | Not raised | E3 (code) | Its confirmation text says so (`Cloud.tsx`, `keepMyGame`) | Established; by design under D-36 |
| 23 | The schedule quota counts started and deleted plans | Not raised | E6 (code) | `count(*) … >= 200` over every row (`v095_scheduling_admin.sql:102`) | Established; not urgent |
| 24 | A signed-in Standard User cannot create a device team | Not raised | E1 (code) | `canCreate` at `App.tsx:1069` versus `authorization.md` | Conflicts with the authorization steering; low |

### 1.3 Where one audit deepens or qualifies the other

- **E3 qualifies the original audit's "keep" list.** The original saw conflict screens that "download my version before anything is replaced". The intent is right, but the file is wrong after a detour through any path that reinstalls the game. The behaviour is unsafe until WP-1 lands.
- **E8 resolves IA-09.** The original saw a plan stay "Scheduled" after the opponent changed and could not say whether it would link. The server refuses a link whose opponent, date or side differ. The game uploads unlinked and the plan stays startable, so a second game can follow.
- **E5 extends IA-03.** The downloaded-copy gap affects more than the label. The open follower never receives the Final, so its Home, Stats and status all describe a live game.
- **E7 explains IA-02's "cannot be added while open".** The hidden variable is the scoring slot. The Codex audit's workaround (open another game to free the slot) would itself expose the E3 path. Neither audit should recommend that workaround before WP-1.
- **IA-03's change at Final explains E2.** In E2 a clean downloaded Captain copy had Discard disabled on one path and a device-only prompt on another. Both follow from the snapshot rule.
- **E9 narrows the original's "roster drafts survive refresh".** That holds for the roster draft only. The Setup form is a different object, and it does not survive.
- **The pilot feedback independently confirms IA-07, IA-05, IA-01 and IA-02 as user experience** (issues #68, #70, #82, #84). The diagnosis in those issues comes from the original audit, so the evidence is independent but the explanation is not.

### 1.4 Disagreements explained by conditions

| Apparent disagreement | Condition that differs | Resolution |
|---|---|---|
| Conflict recovery works (original) or fails (Codex) | The original resolved from Account directly. Codex detoured through the Started card first and opened the file | Both observations are correct. The guard is missing on the detour |
| Offline scoring works (both) or offline start fails (Codex) | Outage length and launch state. Scoring an existing game never needs a role check; starting a new team game does | Both correct. CI tests (`v095-scheduling.spec.ts:57`, `v096-team-dashboard.spec.ts:297`) cover only short outages |
| The lineup survives (original) or is lost (Codex) | Roster draft and reconnect, versus Setup form and refresh. Codex also saw reconnect alone keep the lineup | Different objects and triggers. #60's scope should change |
| A fresh browser shows the truth (original) or reintroduces a discarded game (Codex) | Whether the Started card was tapped | Both correct |
| JF-2, "The cloud cannot be reached" (#59) | Chromium, versus the reported iPad Safari | Neither reproduced it. Evidence request #62 stands |

### 1.5 Genuine disagreements and open questions

1. **Launch landing (D-47).** The original audit said to keep D-47; the Codex audit says to narrow it. The code sends a bare launch to Score for any open game, including a Final or a followed read-only copy (`appRoute.ts:43`). I now agree with narrowing it. The value depends on whether viewing still loads games into the slot, so it belongs with the Game page (WP-6), not before.
2. **Do this device's unsent plays count in team totals?** The original audit said yes, with a note. The Codex audit says to show local progress separately. No evidence settles this; it is a product decision (PD-3).
3. **What does removing a download mean for a team game?** The original audit did not address it. The Codex audit proposes storage only, with a visible coverage note. I adopt the Codex model, subject to PD-4.
4. **Conflicting versions.** The Codex audit would keep an alternate history out of totals until a Captain accepts it. D-36 (JF-1 option A) already makes Keep my game a new team game. I recommend deferring this (PD-8).
5. **Order of work.** The original audit said "K1 first". The Codex audit said to contain harm first and to link game history only once viewing is safe. Codex is right about containment. The original is right that labels need a copy-state model first. Section 5 merges the two.
6. **#73, the roster editor closing after about 30 seconds.** Neither audit reproduced it. The 30-second role window (`POLL_MS`, `engine.ts:88`) is a plausible link but only a hypothesis.

### 1.6 Recommendations revised or withdrawn

**Original audit**

| Recommendation | Change | Evidence that changed it |
|---|---|---|
| K1 as one decision | **Split** into PD-1 (discarded games; Giovanni's direction already stated in #47) and PD-2 (same-name games) | The pilot's cross-device disagreements (IA-01, #47) are fixed by PD-1 alone. PD-2 needs a parity report and a share flow |
| "Keep conflict recovery that downloads first" | **Qualify**: not safe until WP-1 | E3, confirmed in `scopedAccess.ts:60–63` |
| Keep D-47 as is | **Revise**: narrow it with WP-6 | `appRoute.ts:43`; E10 |
| Safe now: Home Recent scores open the Stats box score | **Withdraw** | Throwaway once the Game page lands. Codex's rule to add history shortcuts only once viewing is safe |
| K4 wording as its own change | **Revise**: only after WP-3a | Wording without copy states would flip again (E2, IA-03) |
| "No server change needed" | **Qualify** | True for K1 to K4. #44, the member list, removing a started plan and the schedule quota need server work |
| "The sync engine stays as it is" | **Qualify** | No rewrite, but four targeted changes: follower updates, conflict export, disposition in `latest()`, and possibly start authority |
| Q5, member list for every role | **Keep, lower priority** than #44 | No pilot report asks for it |

**Codex audit**

| Recommendation | Change | Reason |
|---|---|---|
| Verify #51 option A before treating it as new work | **Resolved** | #51 closed in v1.1.0 (D-72, D-75) |
| Promote #46, #47 and #48 to one P0 acceptance test | **Keep the test, split the work** | `latest()` belongs in WP-1, copy state in WP-3, the counting rule in WP-4 |
| Narrow D-47 | **Accept, later** | With WP-6 |
| Pin a prepared game's team and fields | **Accept, no new decision** | It mirrors an existing server rule |
| Captain selects the official result among conflicting versions | **Defer** | Rare, and it revises D-36. Contain with wording first |
| Hold wider shared-team rollout | **Accept** as the WP-1 rollout gate | |
| Ship #43 with stable taps in step 1 | **Keep separate** | Header timing does not share a cause with entry paths |

### 1.7 Questions neither audit adequately addressed

- **Browser storage eviction.** The app never requests persistent storage (no `navigator.storage.persist()` in `src/`). WebKit deletes a site's IndexedDB and LocalStorage after seven days of Safari use without interaction with the site. Web apps added to the home screen are exempt ([WebKit blog](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)). Three things sit only in that storage on iPad and iPhone Safari:
  - a device-only game, which is its only copy;
  - pending uploads;
  - the device's hidden-games list, which may explain #83.

  Not verified on devices.
- **Mixed client versions in one team.** Older builds cannot replay D-72 corrections, and #45 adds two more event types. Neither audit tested what an older client does with such a game. Because every build reports `v1.0.0`, nobody can tell which build a teammate runs.
- **Pilot data under a new counting rule.** The pilot holds known duplicates (#61), the discarded Outcasts original (#47) and unconfirmed alias SQL (#56). A parity run on real libraries (read-only) is needed before PD-2.
- **Account changes on a shared device** while the first account has unsent plays.
- **Membership revoked during an offline scoring session.**
- **Accounts on many teams.** Team switching and how Home groups several teams.
- **Two tabs on one device.** The storage compare-and-set is tested in units but not in the browser.

### 1.8 Behaviour both audits say to keep

- Guest launch opens Game Setup and scores with no cloud prompts.
- Local save first, then the separate "Upload pending" state and upload on reconnect.
- One scorer per game. Read-only "Scoring authority" on other devices, the takeover warning, and the normal handoff that keeps the runner and batter.
- The join preview names the team and role before confirming.
- Reloading during play review returns to the last confirmed play and records no half-entered play.
- Roster drafts survive navigation and reload.
- Signing in during a game keeps it open and scorable.
- A device-only original does not upload just because someone signs in.
- Home "Upcoming games → Start scoring" for a Scorer.
- Every write is re-checked by the server. Append-only, hash-chained events. Derived statistics. Frozen replay.

---

## 2. Consolidated root-cause analysis

### 2.1 Root causes and their symptoms

| Cause | What it is | Symptoms (matrix rows, issues) | Evidence |
|---|---|---|---|
| **RC-1** Team membership comes from team names | Dashboard, Team Games, Stats seasons, Home and the rolling lineup group this device's games by normalized name and year. The open game is added to the dashboard before any access check | Rows 1–3; #68, #69, #76 source; namesakes in Setup's "Playing for"; private originals counted (E7) | Code and observed in both audits |
| **RC-2** Viewing a game loads it into the scoring slot | `openGame` is the only full viewer. Viewing, resuming and adopting share one path | Rows 8, 10, 11; resurrection through the Started card (row 6); import skips the open game (IA-02, E7); D-47 lands on viewed Finals; Viewers cannot use Started | Code and observed in both audits |
| **RC-3** The sync engine knows two copy states | The snapshot holds games this device uploads and games live elsewhere. Downloaded and Final copies are in neither | Rows 4, 5, 9; empty "Games in the cloud"; hidden reopen entry; diagnostics disagree with the screen; "Cloud Saved" shown offline for a followed game | Code and observed in both audits |
| **RC-4** Lifecycle and disposition are not applied on the device | Team discard sets a server flag and deletes only the caller's copy. Pull skips the row but keeps stored copies. A plan is "scheduled" or "started" forever | Rows 6, 7, 23; #47, #48, #83; past plans Upcoming; uneven restore | Code and observed |
| **RC-5** Prepared-game identity and setup state are fragile | The client lets plan fields change and keeps the Setup form in memory with sample defaults | Rows 17, 19; IA-09; #60; a masked link failure | Code and observed (Codex) |
| **RC-6** Starting needs a role check under 30 s old | A deliberate engine rule, tested as such | Row 18; pushes scorers into the device-only fallback | Code, test and observed (Codex) |
| **RC-7** Game-time players are loosely tied to the roster | Typed names get new IDs; call-up status follows the current roster; bench players carried from presets | #45, #49, #50, #54, #56, #57, #58, #76, #77 | Reported in the pilot, plus code |
| **RC-8** Navigation is chosen by entry path; addresses lack the game | Two team screens; game views without a game ID; Back allow-lists | Rows 12, 13, 15, 16; #70, #72 | Observed in both audits |
| **RC-9** Capability checks are scattered and lack the copy state | `permissions.ts`, `gameIntegrity.ts`, `App.tsx` and `Cloud.tsx` each decide parts. Each improvises its own copy-state test | #84; Started requires scoring capability even for reading; Account's Team access link depends on sync status | Code (IA-13, E2) |

**Shared screens do not always mean shared causes.** These items are independent of the causes above:
- #43, a header geometry timing problem;
- #52, repeated +Run taps;
- #53, #78, #80 and #81, scoring and setup layout;
- #59, unreproduced.

### 2.2 How the causes combine (discoveries neither audit reached alone)

1. **Takeover play loss (RC-2, RC-3, RC-4).** The steps:
   1. An offline scorer is taken over, and a Conflict is saved.
   2. The Started card downloads the team version, because it ignores disposition and divergence.
   3. `openGame` replaces the same-ID copy without asking.
   4. The export prefers the replaced copy.
   5. "Use the cloud game" deletes the saved conflict.

   Fixing two lines (guard and export) closes this path. Removing viewing from the slot (WP-6) closes the class.
2. **Name matching leaks both ways (RC-1 with RC-2).** IA-02, a device game counting for the cloud team, and E4, a cloud game shown on a device team, come from the same lines in `App.tsx:376–383` and `TeamDashboard.tsx:61`. The access part is a privacy correction that does not depend on PD-2. The counting part does depend on PD-2.
3. **The field fallback pipeline (RC-6, RC-1, RC-7, RC-2).** The steps:
   1. There is no signal, or sign-in fails.
   2. The scorer starts a device-only game with a typed team name and typed players.
   3. It counts on one phone only.
   4. It cannot be added to the team while open, and the only workaround is unsafe.
   5. The JSON is hard to find (#55).
   6. The pilot rebuilt games by hand (Raccoons game, #55, #56).

   Fixing both ends (PD-5 for starting, #69 for sharing) shrinks everything in between.
4. **Duplicate games (RC-5, RC-4, RC-1).** The steps:
   1. A plan field changes, so the link is refused and the plan stays startable.
   2. A second game is started; D-26 warns but never blocks.
   3. Someone discards the duplicate for the team, but the discard does not reach other devices.
   4. The Started card brings the duplicate back.
   5. Totals differ by device.

   Pinning the plan is cheap and removes one source of duplicates.
5. **Followers stuck at "live" (RC-3 meets a correct protection).** The pull deliberately never writes the open game. That protects a scorer's unsent plays. A clean follower has no unsent plays, so the same rule leaves it stale. The fix is a narrower rule: update the open copy only when it has no local tail and no conflict.
6. **Capabilities need the copy state (RC-9 depends on RC-3).** The permission mirror spread out because each screen needed "is this a team copy, and who holds it?" and had no shared answer. Consolidating the mirror (#84) first needs one copy-state input.

### 2.3 Changes that resolve several problems

| Change | Problems resolved |
|---|---|
| Guard same-ID replacement and export the saved conflict (WP-1) | Row 8; makes the field fallback workaround safe |
| Check access before any summary selector (WP-1) | Row 3; prerequisite for every later change to team summaries |
| `latest()` refuses discarded or hidden games (WP-1) | Rows 6 and 7 (resurrection paths) |
| One record per game ID, a shared selector (WP-3a) | Rows 4, 5, 9; #46 data, #48 Started card, #84, correct "Resume" (row 14), reopen visibility, RC-9 drift |
| PD-1: discard and restore reach every device (WP-3b) | #47, uneven restore, most rows of IA-01's table, part of #83 |
| PD-2: team games by team ID, with a share flow (WP-4) | Rows 1 and 2, #69, #76 source, the prerequisite for #88, namesakes in Setup |
| Read-only Game page by game ID (WP-6) | Rows 10 and 11; #82, #55, Viewer access, D-47 landing, the viewing half of RC-2 |
| Pin prepared-game identity (WP-2) | Row 17, IA-09, one source of duplicates |
| PD-5: provisional offline start (WP-2) | Row 18 and the entry to the field fallback pipeline |

---

## 3. Recommended destination architecture

No rewrite is needed. The destination keeps the event log, the server authority, local-first saving, the single scoring slot and the four app tabs and five game tabs (D-40, D-61). It adds one shared read model, one rule about who may write the scoring slot, and addresses that name their object.

### 3.1 Principles

1. **Identity is an ID.** Every game has one game ID and belongs to at most one team ID. Names are labels and history.
2. **A team's games are the team's list (D-78).** A cloud team's games are the games its server record lists and has not discarded. Season statistics count a game only once it is Final and the server has accepted its complete log (D-79); live games and unsent plays show on the game itself, not in the season. Device teams group by their own ID; guests keep name grouping. The treatment of unbound same-name games still depends on PD-2.
3. **Viewing never writes.** Only Start, Resume, Claim, Take over and Restore write the scoring slot. Each checks first for unsent plays, an open conflict, or a different history under the same ID.
4. **Every copy has a stated relationship to the team.** The relationships are: Scoring here, Following, Device only, Needs review, and Not downloaded here. Under D-77 a team-discarded game has no copy on any device; it appears only in the Captain's Discarded list.
5. **The server decides; one mirror explains.** `permissions.ts` computes each game action from Team_Role, Owner (`owned_by`), device-team status and the copy state. It returns the action or the reason it is unavailable.
6. **A prepared game keeps its identity.** Team, opponent, date and side are fixed once the plan exists. Changing them means editing the plan or starting an unscheduled game on purpose.
7. **Unsaved work persists locally and is never replaced by defaults.**
8. **Offline, a device keeps doing what it was last verified to do.** The server re-checks on upload. This depends on PD-5.
9. **Totals come from an explicit set of game IDs.** The screen can show that set and how much of it this device holds.
10. **Addresses name the object**: team ID with section, plan ID, game ID with view.

### 3.2 Current and proposed maps

**Current data flow**

```text
Team views (Home, dashboard, Team Games, Stats, rolling lineup)
   reads: device library + the open game (no access check) ── grouped by normalized team name + year
Cloud status (status pill, Games in the cloud, Discard prompt, Game info)
   reads: sync snapshot = games this device uploads + games live elsewhere
Viewing a game (View Game Summary, Started → Open game, Resume)
   writes: installs the game into the single scoring slot (openGame → persist)
Discard
   for the team: server flag; the caller's copy deleted; other devices unchanged until removed by hand
   on this device: copy deleted, then a per-account hide (IndexedDB)
Plan
   scheduled | started (permanent); Started card reads the cached row without disposition
```

**Proposed data flow**

```text
Team record (server, cached per team)          Device facts (src/storage, sync store)
  game rows: id, team, version, discarded,        library copies with team bindings
  scorer, final                                    scoring slot (one, writes only)
  plans: id, identity, started game                receipts, conflicts, remove-download marks,
                     \                             setup drafts
                      \                           /
                       ▶  Game index: one pure selector in src/sync  ◀── roles mirror (permissions.ts)
                          one entry per game ID:
                          team · lifecycle · copy state · coverage · holder · plan link · allowed actions
                                         │
     ┌───────────────┬───────────────────┼──────────────────┬───────────────────┐
   Home           Team Games          Stats and CSV       Game page          Status pill, Discard,
 (scoring here,  (Upcoming, Live,    (included IDs,     (read-only,         Reopen, Started card
  live, next,     Final, Discarded,   coverage note)      by game ID)
  recent)         Device only)
```

The index is a function with tests. It is not a new store and not a stored table. Statistics stay derived from plays.

**Proposed navigation** (merges both audits)

```text
SIGNED OUT: unchanged. Setup landing, device teams, device history, open a backup. Sign-in optional.

SIGNED IN   HOME | TEAMS | STATS | ACCOUNT   (D-40)
  Return to scoring (named team, opponent, inning) on every app screen while this device holds a game
  HOME     Scoring here (the only "Resume") · Live in my teams ▶ Game page · Next up (past dates flagged)
           · Recent finals ▶ Game page · My teams · Join a team · Quick game
  TEAMS    Team list (cloud teams, then "On this device only") ▶ the team screen
    Team   Overview | Games | Roster & lineups | Access (by role; a hidden section is explained)
      Games  Upcoming | Live | Final | Discarded (Captain) | On this device only
             Plan ▶ prepare ▶ start once ▶ linked game      Game ▶ Game page
  STATS    Team chosen by ID + season ▶ included games ▶ Game page
  ACCOUNT  Identity · Sync and conflicts · Rule profiles · League Admin / App Admin when held

GAME PAGE  #/games/<id>/<view>: Summary & box score | Play-by-play | Files | actions by role
           (Score here, Claim, Take over, Reopen, Discard for the team, Remove download)
SCORING    Score | Box Score | Scorebook | Teams (this game's team) | More     (D-61)
```

### 3.3 Identity and authority

| Concept | Identifier | Authoritative source | On the device | Offline |
|---|---|---|---|---|
| Account | auth user ID | Supabase Auth | scoped stores keyed by user ID | session cached; no new grants |
| Cloud team | `teams.id` | Server | team cache, roster copy, drafts | last verified copy |
| Device team | local team ID | Device | library teams | full |
| Membership | team member row (user, team, Team_Role); Owner is `teams.owned_by` | Server | last verified roles, mirrored by `permissions.ts` | shown as last verified |
| Roster player | team player ID plus imported aliases | Server for cloud teams | roster copy | last verified copy |
| Plan | plan ID within team | Server | team cache; setup draft | prepare from cache |
| Game | game ID (`config.id`) | Server event log for team games; the device for device-only games | library copy with binding; scoring slot | full for held games |
| Accepted history | game version and hash chain | Server | receipt | "Team saved through play N" |
| Scoring authority | scorer user, device, generation | Server | holder state | holder keeps scoring |
| Team disposition | `games.discarded_at` | Server | applied on sync (PD-1) | last known |
| Device preference | remove-download mark per account | Device | sync store | full |
| Game-time participant | player ID in the game roster, call-up mark (D-73) | The game log, never rewritten | | full |

### 3.4 State transitions

**Plan**

| From | Event | To |
|---|---|---|
| Scheduled | Start (identity fixed) | Starting here: a local game exists and the link is pending |
| Starting here | Link accepted | Linked: shows the linked game's state (Live, Final, Discarded) |
| Starting here | Another device already started it | Collision: both histories kept for review |
| Starting here | Offline, provisional (PD-5) | Starting here, retry on reconnect; a refusal stays visible |
| Scheduled | Cancel (Co-Captain or above) | Cancelled |
| Linked, game discarded | Captain removes or repoints the plan (WP-9) | Removed (audited) |

**Game**: Live → Final; Final → Live only by reopen (D-27). Corrections that keep it Final are appended (D-27, D-72). Any state → Discarded for the team → Restored (D-25).

**Copy on this device, per account**

| From | Event | To |
|---|---|---|
| Not here | Sync download | Following |
| Following | Newer accepted version, no local tail | Following, updated, including when the game is open |
| Following | Claim or take over | Scoring here |
| Scoring here | Taken over while holding unsent plays | Needs review: both versions kept and exportable |
| Scoring here | Handoff with nothing unsent | Following |
| Device only | "Add to <team>" confirmed (PD-2) | Scoring here or Following, now bound |
| Clean team copy | Team discard reaches the device (D-77) | Deleted from this device; the cloud keeps the game |
| Team copy with unsent plays | Team discard reaches the device (D-77) | Needs review: the unsent plays are a recoverable Conflict, then the library copy is removed |
| Not here (team-discarded) | Captain restores | Following, after the next sync |
| Following | Remove download (PD-4) | Not here; still listed, totals keep coverage |

### 3.5 Responsibilities by layer

| Layer | Owns | Changes in this roadmap |
|---|---|---|
| `src/domain/` | Scoring, replay, statistics from given game IDs, lineup rules, rolling lineup | Season by team ID (WP-4); deterministic game order; lineup helpers for #45 |
| `src/storage/` | Library, scoring slot, bindings, drafts, scoped access | Same-ID replacement guard (WP-1); setup draft (WP-2); disposition marks (WP-3b) |
| `src/sync/` | Engine, authority, conflicts, game index, `permissions.ts` | Follower update, `latest()` disposition, conflict export (WP-1, WP-3a); index; per-game capabilities |
| Components | Presentation and interaction | Read the index and capabilities; no rules of their own |
| Server | Permissions, append-only events, plan rules | Only WP-5b (invitations, member list), WP-8b (alias RPC), WP-9 (plan lifecycle, quota), and #45's event types |

### 3.6 What stays and what changes

**Keep:**
- the append-only, hash-chained log;
- server checks on every write;
- the one-scorer generation and version check;
- the compare-and-set local saves;
- the scoped access checks (`scopedAccess.ts`);
- frozen replay;
- derived statistics;
- the conflict copy;
- D-25, D-26, D-27, D-36, D-40, D-48, D-61, D-67, D-68 and D-70, unless a PD below revises one.

**Assumptions to change:**
1. "A team's games are this device's games with its name." Use the team's list (PD-1 now, PD-2 later). This changes the normative rule "A season is one team name in one calendar year" (`domain-rules.md:27`), so it needs a D- entry.
2. "Opening a game means installing it." Separate viewing from holding.
3. "The snapshot describes cloud games." Every team game gets a copy state.
4. "A plan is scheduled or started." Its state follows the linked game.
5. "Starting needs a role check under 30 s old." Subject to PD-5.
6. "Setup lives in memory." Persist it as a draft (PD-6).
7. "Removing a team game from a device deletes it from this device's totals." Subject to PD-4.

### 3.7 Correctness versus usability

| Required for correctness (records, privacy, rules) | Usability and discoverability |
|---|---|
| WP-1 (all), stale Final follower, discard reaching every device, prepared-game pinning, no sample players for a saved team, #49 prevention, #45 late arrivals, the namesake counting rule (once decided), Keep my game double counting | Game page, one team screen, return to scoring, Back, Home sections, copy-state wording, member list, invitation link, Quick links, discarded placement, ROE, header geometry |

---

## 4. Architectural dependencies

Edge labels: **hard** means it must come first. **decision** means a product decision is required. **coupled** means the work should share a branch or spec. **files** means sequence the work because it touches the same code. Work packages without edges are independent.

```mermaid
flowchart LR
  PD1[PD-1 discard and one copy per game]
  PD2[PD-2 team games by team ID]
  PD3[PD-3 unsent plays in totals]
  PD4[PD-4 meaning of remove download]
  PD5[PD-5 offline start authority]
  PD6[PD-6 setup draft storage]
  PD7[PD-7 invitation link, member list]
  PD8[PD-8 conflicting versions]
  PD9[PD-9 launch landing]
  PD10[PD-10 participation rules]
  PD11[PD-11 navigation spec]

  WP1[WP-1 Protect plays and private results]
  WP2[WP-2 Prepared games start once]
  WP3a[WP-3a Game index, follower updates]
  WP3b[WP-3b Copy states, discard everywhere]
  WP4[WP-4 Team games by team ID, share flow]
  WP5a[WP-5a Join and open the right team]
  WP5b[WP-5b Invitations and members]
  WP6[WP-6 Game page]
  WP7[WP-7 One team screen, return to scoring]
  WP8a[WP-8a Participation fixes now]
  WP8b[WP-8b Player identity and call-ups]
  WP8c[WP-8c Lineup carry-forward, in-game additions]
  WP9[WP-9 Plan lifecycle and retention]
  WP10[WP-10 Conflict authority]

  WP1 -->|hard| WP3a
  WP3a -->|hard| WP3b
  WP3a -->|hard| WP4
  WP3b -->|hard| WP6
  WP1 -->|hard| WP6
  WP3a -->|hard| WP7
  WP6 ==>|coupled| WP7
  WP1 -.->|files| WP2
  WP5a ==>|coupled| WP5b
  WP4 -->|hard| WP8c
  WP3b -->|hard| WP10
  WP3a -->|hard| WP9
  PD1 -.->|decision| WP3b
  PD2 -.->|decision| WP4
  PD3 -.->|decision| WP4
  PD4 -.->|decision| WP4
  PD5 -.->|decision| WP2
  PD6 -.->|decision| WP2
  PD7 -.->|decision| WP5b
  PD8 -.->|decision| WP10
  PD9 -.->|decision| WP6
  PD11 -.->|decision| WP6
  PD11 -.->|decision| WP7
  PD10 -.->|decision| WP8b
  PD10 -.->|decision| WP8c
```

| From | To | Relationship | Why | Cost of the wrong order |
|---|---|---|---|---|
| WP-1 | WP-3a | Hard dependency | Both change the open and update paths in `engine.ts` and `App.tsx`. The index assumes replacement is guarded | Follower updates written before the guard would add another path that can overwrite a conflicted copy |
| WP-3a | WP-3b, WP-4, WP-7 | Hard dependency | They display or count the index's answer | Each would derive copy state on its own, recreating IA-13 drift, then be rewritten |
| WP-1, WP-3b | WP-6 | Hard dependency | Game page actions need guarded replacement and correct copy states | A Game page that offers Score here without the guard reopens E3; actions without copy state show wrong prompts |
| WP-6, WP-7 | each other | Implementation coupling | They share the route model (game ID, team ID, plan ID) and Back rules. One spec, two sub-branches | Two route designs, and Back rules changed twice |
| PD-1 | WP-3b | Shared decision | Giovanni's direction exists in #47 but is not recorded | Without it, discard labels would say "Discarded" while totals still count the game |
| PD-2, PD-3, PD-4 | WP-4 | Shared decision | One counting rule | Partial rules change counts twice |
| WP-4 and #69 | released together | Coordinated release | Same-name games leave totals and become "On this device only" in the same build | Totals drop with no explanation; looks like data loss |
| WP-6 and WP-7 visual changes | released together | Coordinated release | One baseline approval round | Repeated baseline approvals and churn |
| #45 client and migration | released together | Coordinated release | New event types need server acceptance (gate:migration) | Events refused, or unreadable by older clients (NEW-16) |
| WP-1 | WP-2 | File sequencing | Both edit start and open paths in `App.tsx` | Merge conflicts in the scoring-slot code |
| #49 | #50 | Hard dependency (already recorded) | Prevent before correcting | |
| #45 | #57 | Hard dependency (already recorded) | Adding a player needs the in-game order model | |
| WP-5a, WP-8a, NEW-3, NEW-15, NEW-16 | none | Independent | Different files and rules | |
| Interim history shortcuts, Followed games group, status wording alone, Access in the older editor | WP-3, WP-6, WP-7 | Superseded | Section 7 | Throwaway work |

---

## 5. Recommended implementation branches

Work package names are working titles. Branch names follow the minor-branch rules on `feature/v1.2.0` (`release-process.md`) and are confirmed with Giovanni before creation. Effort is relative (S, M, L), with no numerical estimate.

### WP-1 Protect recorded plays and private results (containment, first)

- **Outcome.** No path loses a recorded play or shows a result to an account that cannot read it. Pilot reports carry a build identifier.
- **Problem.** RC-2 and RC-4 at the replacement boundary; the privacy half of RC-1.
- **Issues.** #48, the `latest()` part only (refuse a discarded or device-hidden game and say why). Related #59: keep its diagnosis separate.
- **New items.**
  - NEW-1: conflict overwrite chain.
  - NEW-2: sign-out exposure.
  - NEW-3: build label.
  - NEW-4: write the device-hide mark before deleting the copy.
- **Excluded.** Status wording; any counting rule; the Game page; Keep my game semantics; conflict screen redesign.
- **Prerequisites.** Giovanni confirms that NEW-2 is a privacy correction, not a counting change (PD-0).
- **Why these belong together.** They guard one boundary: what may be written into the scoring slot and what may reach a summary. They also share the same two-device test fixtures. Each stays valid in the destination architecture.
- **Components.**
  - `App.tsx`: `openGame`, `openScheduledPlan`, `resumeHomeGame`, the restore path, `dashboardGames`, `dashboardOpenGame`, `homeGames`.
  - `Cloud.tsx`: `downloadConflict`, `resolveGame`.
  - `scopedAccess.ts`: `conflictExportJson`.
  - `engine.ts`: `latest`, `useCloudCopy`, `forget`.
- **Effort and risk.** M. Medium risk: it touches scoring-slot paths, but no scoring rule.
- **Acceptance.**
  - A browser test reproduces E3 and fails first. After the fix, Started → Open game, Home Resume, Account open, Restore and Back each leave a divergent local log intact.
  - "Download my version" contains the scorer's play. The conflict record remains until the chosen copy is verified.
  - Replacing a same-ID copy that has unsent or divergent plays requires an explicit choice that names what is kept.
  - The Started card on a discarded or device-hidden game explains why and downloads nothing.
  - After sign-out, account switch, role loss or refresh, no team, Home or Stats view shows any field of a game the current account cannot read. This includes namesake teams.
  - About and diagnostics show a distinct identifier for every deploy.
- **Regression and migration.** Guest scoring, normal Resume, handoff and claim are unchanged. No persisted format changes. Confirmation prompts change text; check whether any browser test asserts the old text.
- **If work stops here.** The app is safe for records and privacy. Cross-device confusion and navigation remain.

### WP-2 Prepared games start once, as prepared

- **Outcome.** One plan produces one linked game, or a visible pending or repair state. A refresh never loses the prepared lineup. A scorer at a field with no signal can start (if PD-5 is approved).
- **Problem.** RC-5, and RC-6 if PD-5 is approved.
- **Issues.**
  - #60, redefined: the setup lineup survives refresh, remount and account change, and never falls back to sample players for a saved team. The Codex evidence covers the refresh case, so that part no longer waits on #63.
- **New items.**
  - NEW-6: pin the plan's team, opponent, date and side; keep a refused link visible; Start Quick Game starts clean (IA-09).
  - NEW-7: offline start authority (PD-5). It also shows the read-only state before the scorer fills in Setup.
  - D-68 disclosure (wording within NEW-6): list the draft changes that Save scheduled game will commit.
- **Excluded.** #76 and #77 rules; #45 events; plan removal (WP-9); changing D-68's save boundary.
- **Prerequisites.** PD-6 (local setup draft), and PD-5 for the offline part only. WP-1 merged first, because both touch the same files.
- **Why these belong together.** They share Setup, `start`, `linkScheduledStart` and `openScheduledPlan`, and one set of tests. Participation rules (WP-8) stay separate because they need scoring decisions; this package is plumbing.
- **Components.** `Setup.tsx`, `App.tsx` start paths, `quickSetup.ts`, a new local draft store (following `rosterDrafts.ts`), and `engine.ts` `verifyTeamScoring` (PD-5 only).
- **Effort and risk.** M. Medium risk.
- **Acceptance.**
  - A plan's team, opponent, date and side cannot change without "Edit the plan" (Co-Captain or above) or "Start as an unscheduled game".
  - A refused link stays visible until it is repaired.
  - Reloading at Lineup restores the prepared order and plan link, or says that setup was lost. It never shows sample players for a saved team.
  - Start Quick Game shows no leftover opponent.
  - With PD-5: after two minutes offline following a verified role, a start works locally and links on reconnect. A refusal keeps the plays and offers export.
- **Regression and migration.** `team-intent.test.ts:130` asserts the current rule. It changes only with a PD-5 decision record, never to get green. No game format change.
- **If work stops here.** Fewer duplicates and no lost setups. Everything else is unchanged.

### WP-3a One record per game: index and follower updates

- **Outcome.** Every device knows each team game's state. Followers see the Final. Started cards show the game's real state.
- **Problem.** RC-3 and RC-4; the foundation for RC-9.
- **Issues.** #48 (Started card derived from the linked game).
- **New items.**
  - NEW-5: stale Final on a follower.
  - NEW-8: the game index selector and a parity report comparing current and proposed included game IDs per team (input for PD-2).
- **Excluded.** Visible wording changes, the same-name rule, Home redesign.
- **Prerequisites.** WP-1.
- **Why these belong together.** One data contract. Labels, actions and counts must read the same entry.
- **Components.** `engine.ts` (`refresh`, `pull`), a new pure selector in `src/sync/`, `teamActions.ts`, `TeamGames` in `Teams.tsx`, diagnostics.
- **Effort and risk.** M to L. Medium to high risk (sync engine).
- **Acceptance.**
  - Two accounts, one account on two browsers, and a fresh profile agree on each team-bound game's lifecycle after sync.
  - A follower with the game open shows Final within one sync, with no Resume and no live count.
  - The parity report runs on fixtures with legacy names, imports, renames and doubleheaders.
- **Regression and migration.** The open-game protection for a holder with unsent plays stays. No persisted format change.
- **If work stops here.** Correct states and no stuck followers. The labels are still old.

**v1.2.4 audit follow-up ([PR #109](https://github.com/giovannijoe/ScoreKeeper/pull/109)).**
- #99 publishes the full team game list before individual downloads. The index flags refused links and divergent copies, and leaves the unsent count unknown when it cannot verify the history.
- #98 and #110 repair a stale acknowledgement when the current cloud history proves every local play was accepted. The same check covers open followers, closed copies and explicit downloads.
- #100 keeps a linked Final visible after a rename. Device-only schedules use the saved local link. Server-side plan removal and repointing remain in #48 (WP-9).
- Seven local regression checks failed before the fixes. Afterward, 26 targeted tests and TypeScript passed. The full suite, build, CI, signed-out browser scenario, pilot checks and second review are pending.

### WP-3b Copy states and discard everywhere

- **Outcome.**
  - A downloaded game says it is the team's.
  - The same role sees the same discard action on every path, or a reason it is unavailable.
  - Discard and restore reach every device.
- **Issues.** #46, #84, #47 (D-77). The reopen entry comes from the index.
- **Excluded.** The same-name rule (WP-4); the discarded list's location (WP-7, #85).
- **Prerequisites.** WP-3a, D-77 (decided), baseline approval for the visible labels (D-58).
- **Why separate from WP-4.** It fixes most of the observed pilot disagreement without the harder namesake decision.
- **Components.** `Cloud.tsx` (`cloudPill`, Games in the cloud), `App.tsx` `discard`, `GameControls.tsx`, `StatsViews.tsx`, `permissions.ts`, `gameIntegrity.ts` folded into the mirror, sync store disposition marks.
- **Effort and risk.** M. Medium risk.
- **Acceptance.**
  - For each role and copy state, Stats, the post-game box score and Game ⋯ offer the same action. A disabled action names its reason.
  - After a team discard and sync, every device deletes its clean copy (D-77), so the game leaves lists and totals. A copy holding plays the server lacks becomes a recoverable Conflict before its library copy is removed. Device-only games are untouched.
  - A restore brings the game back once on every device at its next sync, including the one that discarded it. A device's own removal preference is kept separate.
  - The Conflict screen offers Download my version and Keep my game for a discarded game; it does not offer Use the cloud game. Importing a file of a discarded game says it was discarded for the team instead of re-adding it.
- **If work stops here.** Team-bound games agree across devices. Same-name device games still count on the phone that holds them.

**v1.2.5 implementation (PR #114).**
- One capability, `gameDiscard` in `src/sync/permissions.ts` (the D-25 rule moved from `gameIntegrity.ts`, re-exported), drives Stats → Games (both entry points), the post-game box score and Game ⋯. Game ⋯ is no longer disabled by scoring authority; a disabled action names its reason. A followed copy, live or Final, shows "Synced" with the cloud icon, or "◌ Updating".
- D-77 runs after each pull, only on this account's copies bound to the discarded game's team. A clean copy is verified against the cloud's hash chain and removed through `persistence.ts` (`removeDiscardedCopy`, binding kept); a copy holding plays the cloud lacks becomes a C7 Conflict first; the open game closes only in one checked transaction (`closeDiscardedSlot`, app-guarded). Device-only and unbound copies are untouched. No device-removal mark is written, so a restore brings the game back once on every device, including the one that discarded it and games with no plays; a copy removed from a device on purpose stays removed. A C7 Conflict whose plays the cloud accepted (a lost upload answer) ends once proven, so Keep my game cannot publish a duplicate.
- The Conflict screen for a discarded game offers Download my version and Keep my game, not Use the cloud game (the engine refuses it too). Importing or restoring that game's file says it was discarded instead of re-adding it.
- Independent review (two rounds, `7636ca4`): 2 Blocking (cross-tab play deletion, empty-game restore), 3 Major (false C7 after a lost answer, restore overriding a device's removal, in-game Stats missing the capability) and 1 Minor (live followed copy). All fixed in `1c63015`. Validation: 691 unit tests, CI run 52684654135 on `a5925fd` all jobs green (470 functional, 18 visual with no differences), development deploy run 52686076513. The real-device pilot check is pending.
### WP-4 A cloud team's games are its own (coordinated release)

- **Outcome.** Every member's device shows the same team record and season. A field-fallback game is clearly not shared and can be added in one confirmed step.
- **Issues.**
  - #68, the rule.
  - #69, labels and "Add to <team>" for the open game too (extends D-67).
  - #76, source selection by team ID.
- **New items.** NEW-10: deterministic game order for Last 5 and a scope label on the season CSV.
- **Excluded.** Team-defined seasons (#88); new analytics.
- **Prerequisites.**
  - WP-3a.
  - PD-2 and PD-4; D-78 and D-79 (decided).
  - The pilot data decisions (#61 and the Outcasts original in #47) before a parity run on real data.
  - A D- entry and an update to `domain-rules.md:27`.
- **Why these belong together.** Counts and labels change in the same build, or games vanish from totals without explanation.
- **Components.** `library.ts` (`seasonKey`, `seasons`, `seasonView` inputs), `TeamDashboard.tsx`, `StatsViews.tsx`, `rollingLineup.ts`, `Setup.tsx` ("Playing for"), the import path (D-67).
- **Effort and risk.** L. High risk: it changes counts, so it needs approval and the parity diff.
- **Acceptance.**
  - Two devices show equal totals, including when a namesake device team exists.
  - Every game in the parity diff has a stated reason.
  - Guest statistics are unchanged.
  - Coverage shows when a listed game's plays are not on the device.
  - The rolling lineup names its source game and never picks a private namesake.
- **If work stops here.** The trust problem is solved. Navigation is still old.

### WP-5a Join and open the right team (small, now)

- **Outcome.** Every signed-in way to open a team leads to the team screen. A new Scorer lands on the team after joining.
- **Issues.**
  - #74 (pasted whitespace).
  - #72, Account Back only.
  - The one-handler League Admin route from #70 (Account → Open team → dashboard).
- **New items.** NEW-9: join completion opens the team and reports download honestly; the invitation text names Diamond Ledger; distinguish the email sign-in code from the invitation code; show Access's offline state before the form.
- **Excluded.** Restructuring the team screen; invitation listing.
- **Prerequisites.** None. No spec needed: these are small fixes to existing paths.
- **Effort and risk.** S. Low risk.
- **Acceptance.** Same team, role and device give the same sections from Home, TEAMS and Account. A code with a trailing newline or a non-breaking space joins. After confirming, the person is on the team's screen.

### WP-5b Invitations and members (server)

- **Issues.** #44, #75 (with PD-7).
- **New items.** NEW-11: member list for every role, with names and roles and no emails (D-32).
- **Prerequisites.** PD-7. Each server rule ships with its pgTAP tests, fake gateway and contract cases in one task (`authorization.md`). Run `scripts/ops/local-db-test.sh --reset --contract` before review.
- **Effort and risk.** M. Medium risk (RLS).
- **Acceptance.**
  - A Captain sees pending, accepted, expired and revoked invitations.
  - Only the Owner (`owned_by`) replaces a Captain invitation.
  - A Scorer joins from what the Captain sent without retyping.
  - Every member sees who is on the team; no email is shown to non-Captains.

### WP-6 Game page and safe history (first slice of the navigation spec)

- **Outcome.** Any authorized teammate opens a game's box score, play-by-play and file without touching the scoring slot.
- **Issues.** #82, #55, plus the E10 cases.
- **Prerequisites.** WP-1, WP-3b, PD-11 (spec and a D- entry extending D-61), PD-9.
- **Excluded.** Box score contents (#54, #87).
- **Components.** Routes (`appRoute.ts`), `BoxScore`, a read-only Scorebook, exports, the index.
- **Effort and risk.** L. Medium risk.
- **Acceptance.**
  - A property test shows viewing never changes the scoring slot's events or revision.
  - A Viewer opens play-by-play.
  - The JSON file from the Game page restores the same game ID and plays.
  - Home Recent, team Games → Final and Stats → Games open the same page.

### WP-7 One team screen and return to scoring (second slice of the same spec)

- **Issues.** #70, #72 (in-game Teams, return to scoring), #85, #71.
- **New items.** NEW-12: a signed-in Standard User can create a device team, as `authorization.md` states.
- **Also included.**
  - Home sections built from the index (IA-06).
  - Past-dated plans marked.
  - Setup-era controls removed from signed-in TEAMS (IA-14).
- **Prerequisites.** WP-3a, PD-11, WP-6's route model.
- **Effort and risk.** L. Medium risk (navigation and baselines).
- **Acceptance.**
  - Every signed-in path gives the same sections for the same team and role.
  - A hidden section says why.
  - One control returns to the same batter and runners from Teams, Stats and Account.
  - Back returns to the origin.
  - "Resume" appears only for a game this device holds.

### WP-8a Participation fixes now

- **Issues.** #49, #54 with #87, #45 (already in v1.2.0; tests exist on local branch `fix/b-221-late-arrival-lineup`, based on a pre-v1.1 commit), and the #76 preview part (show the source game and the players carried, dropped and added).
- **New items.** NEW-16: check older clients against newer event types before #45 ships.
- **Prerequisites.** #45's rules recorded as a D- entry when it lands, as its issue already states.
- **Effort and risk.** M. Medium risk (#45 migration).
- **Acceptance.**
  - On an absent-batter card, "He's here, bat now" records availability with no out.
  - Unused bench players are left out of the box score.
  - The late-arrival moves follow #45's rules, with pgTAP and contract cases.

### WP-8b Player identity and call-ups

- **Issues.** #58 (D-73), #56 (typed names offer roster matches; an audited alias RPC replaces operator SQL).
- **Prerequisites.** PD-10. The server rule ships with its tests in one task.
- **Effort and risk.** M to L.

### WP-8c Lineup carry-forward and in-game additions

- **Issues.** #57 (after #45), #50 option A (after #49), #77 (saved-lineup format), and #76's carry-forward rule.
- **Prerequisites.** WP-4 for #76's source; PD-10.
- **Effort and risk.** M.

### WP-9 Plan lifecycle and retention (server, later)

- **Issues.** #48 (remove or repoint a started plan through an audited RPC), #86.
- **New items.** NEW-13: the schedule quota counts only live plans, or archives old ones; Upcoming gets a lower date bound.
- **Prerequisites.** WP-3a (the derived Started state removes most of the urgency), PD-12. P2.

### WP-10 Conflict authority and recovery visibility (later)

- **New items.**
  - NEW-14: the Captain sees that plays were left behind after a takeover (IA-11).
  - NEW-15: Keep my game alternates (PD-8).
- **Prerequisites.** WP-1, WP-3b. P2.

### Independent, opportunistic items

- #43 header geometry (baseline approval).
- #52, #53 and #78 (confirm the screen first).
- #80 and #81 (evidence first).
- #73: reproduce on v1.1.0 before fixing.
- #37: investigate the timing; never re-run to get green.
- NEW-17: browser storage eviction. Investigate on iPad and iPhone Safari. Consider requesting persistent storage, a home-screen install prompt for scorers, and a backup reminder for unshared games.

### 5.1 Sequence and parallel work

| Wave | Start | Can run in parallel | Gate to the next wave |
|---|---|---|---|
| 1 | WP-1; decisions PD-0, PD-1, PD-5, PD-6, PD-11 | WP-5a, WP-8a, NEW-17 investigation, writing the navigation spec | WP-1 passes pilot checks 3, 8 and 9 on development |
| 2 | WP-2, WP-3a | WP-5b once PD-7 is decided; WP-8b once D-73 is recorded | Parity report reviewed by Giovanni |
| 3 | WP-3b | Navigation spec approval | Discard and restore checks pass on three devices |
| 4 | WP-4 (coordinated), WP-6 | | Totals equal on two devices and a fresh profile |
| 5 | WP-7 | WP-8c, WP-9, WP-10 | |

**Suggested release mapping.**
- **WP-1** ships first as a bugfix spec (`specs.md` allows `vX.Y.Z-fix-<name>`), on a sub-branch of `feature/v1.2.0`, deployed to development before the rest.
- **The v1.2.0 spec**, still to be regenerated, takes WP-2, WP-3a, WP-3b, WP-5a and WP-8a, plus #58 if D-73 is ready. If capacity is short, move WP-3b to v1.3.0 rather than drop WP-2.
- **A v1.3.0 spec, "Team and game navigation"**, takes WP-4, WP-6 and WP-7 as three sub-branches under one route model.

### 5.2 Challenge to this roadmap

- **Unneeded coupling?** Splitting K1 removed the largest one. #47 is a sub-issue of #68 today. Its sync rule should move under PD-1 and WP-3b, so it is not held back by the namesake decision. The navigation spec stays one document, but splits into implementation slices.
- **Premature decisions.**
  - Captain chooses the official version (PD-8).
  - Team-defined seasons (#88).
  - The saved-lineup bench format (#77).
  - Permanent deletion (#86).

  All wait.
- **Too large to review?** WP-4 and WP-7. WP-4 is staged behind the parity report, so the counting change is one reviewed diff with known effects. WP-7 can land per entry path.
- **Inexpensive fixes with lasting value**, whatever the destination:
  - build label;
  - League Admin route;
  - Account Back;
  - #74;
  - `latest()` guard;
  - access before selectors;
  - plan pinning;
  - no sample players for a saved team;
  - #49;
  - #54 with #87;
  - the #76 preview.
- **Inexpensive fixes that are throwaway.** See section 7.
- **If only WP-1 and WP-3 are funded.** Records and privacy are protected. Team-bound games agree on every device, and discard works. Remaining: namesake counting, old navigation, and play-by-play only through the guarded scoring slot (none for Viewers). That is an acceptable resting state.
- **If work pauses after WP-4.** Totals and labels are trustworthy and navigation is unchanged. That is safe and understandable.
- **A simpler sequence?** The "patch each symptom" path amounts to WP-1 plus WP-3, without a named index. The only difference is whether the copy-state derivation is shared. With at least five consumers, sharing it is cheaper. Keep the index as a function, not a framework.
- **Failure modes still open.**
  - Storage eviction (NEW-17).
  - Mixed client versions (NEW-16).
  - Revocation during offline scoring.
  - Simultaneous starts of one plan.
  - Server failure during conflict resolution.
  - Account switching with pending work.

  Section 8 tests these where possible.

**Revisions made after this challenge:**
- moved the #76 preview into WP-8a;
- split WP-3 into a and b;
- re-parented #47 under PD-1;
- added the rollout gate;
- withdrew the interim history shortcut.

---

## 6. GitHub backlog disposition

"Rework risk" is the chance that doing the item now in isolation gets redone. Priorities use the Project's P0 to P3 scale.

| Issue | Current problem | Root cause | Recommended disposition | Proposed branch | Dependencies | Priority | Rework risk | Rationale |
|---|---|---|---|---|---|---|---|---|
| [#48](https://github.com/giovannijoe/ScoreKeeper/issues/48) | Started card never ends; reopens discarded games | RC-4, RC-2 | Split: guard now, derived card next, removal RPC later | WP-1, WP-3a, WP-9 | — | P0 (guard), P1 | Low if split | Guard has lasting value; the card needs the index |
| [#46](https://github.com/giovannijoe/ScoreKeeper/issues/46) | Downloaded copy reads device-only | RC-3 | Include; choose the label from the index, drop the "Followed games" group option | WP-3b | WP-3a | P1 | High if alone | Wording without copy state flips at Final |
| [#84](https://github.com/giovannijoe/ScoreKeeper/issues/84) | Discard differs by path | RC-9, RC-3 | Include with #46 | WP-3b | WP-3a | P1 | Medium | Needs copy state as an input |
| [#47](https://github.com/giovannijoe/ScoreKeeper/issues/47) | Discard does not reach devices | RC-4 | Redefine under PD-1; move from #68's sub-issue to WP-3b | WP-3b | PD-1, WP-3a | P0 | Low with PD-1 | Giovanni's direction already stated in the issue |
| [#68](https://github.com/giovannijoe/ScoreKeeper/issues/68) | Totals from same-name copies | RC-1 | Narrow to the namesake rule; foundation goes to NEW-8 | WP-4 | WP-3a, PD-2/3/4 | P1 | Low after split | Separates the decision from the foundation |
| [#69](https://github.com/giovannijoe/ScoreKeeper/issues/69) | Device-only vs cloud indistinct; cannot add | RC-1, RC-2 | Include; coordinated release with #68 | WP-4 | #68 | P1 | Low | Counts and labels must change together |
| [#88](https://github.com/giovannijoe/ScoreKeeper/issues/88) | Winter season split by year | RC-1 | Defer | — | WP-4 | P3 | High now | Needs team-ID seasons first |
| [#82](https://github.com/giovannijoe/ScoreKeeper/issues/82) | No home for finished games | RC-2 | Include; first slice of the navigation spec | WP-6 | WP-1, WP-3b, PD-11 | P1 | Low | Removes the viewing half of RC-2 |
| [#55](https://github.com/giovannijoe/ScoreKeeper/issues/55) | Game JSON hard to find; names differ | RC-2 | Combine with #82; the file-name part can ship now | WP-6 (name now) | — | P1 | Low | One label and name everywhere has lasting value |
| [#70](https://github.com/giovannijoe/ScoreKeeper/issues/70) | Two team screens by entry path | RC-8 | Split out the League Admin route now; rest in spec | WP-5a, WP-7 | PD-11 | P0 (route), P1 | Low | One handler gives the destination behaviour today |
| [#72](https://github.com/giovannijoe/ScoreKeeper/issues/72) | In-game Teams and return | RC-8 | Account Back now; rest in spec | WP-5a, WP-7 | PD-11 | P1 | Low | Matches the original audit's "safe now" |
| [#85](https://github.com/giovannijoe/ScoreKeeper/issues/85) | Discarded list under Access | RC-8 | Fold into the spec | WP-7 | PD-11 | P2 | Medium if alone | Placement belongs to the Games section design |
| [#71](https://github.com/giovannijoe/ScoreKeeper/issues/71) | Duplicate Quick links | RC-8 | Include to batch the baseline | WP-7 | — | P2 | Low | Independent if WP-7 slips |
| [#73](https://github.com/giovannijoe/ScoreKeeper/issues/73) | Roster closes after ~30 s | Unknown (RC-6?) | Retain for investigation; reproduce on v1.1.0 first | — | — | P1 | Unknown | May be superseded by WP-7 if confined to the older editor |
| [#44](https://github.com/giovannijoe/ScoreKeeper/issues/44) | No pending invitations | RC-8 | Include; server work in one task | WP-5b | PD-7 | P1 | Low | Captains cannot see acceptance |
| [#74](https://github.com/giovannijoe/ScoreKeeper/issues/74) | Pasted whitespace breaks codes | — | Implement now | WP-5a | — | P2 | Low | Small, lasting |
| [#75](https://github.com/giovannijoe/ScoreKeeper/issues/75) | Long code on a phone | — | Include after PD-7 | WP-5b | PD-7 | P2 | Low | Link carries today's code |
| [#60](https://github.com/giovannijoe/ScoreKeeper/issues/60) | Setup lineup lost | RC-5 | Expand: refresh, remount, account change; never sample players; unblock the refresh case | WP-2 | PD-6 | P0 (guard) | Low | Codex evidence covers refresh |
| [#45](https://github.com/giovannijoe/ScoreKeeper/issues/45) | Late arrivals cannot move down | RC-7 | Continue in v1.2.0; check older clients first (NEW-16) | WP-8a | NEW-16 | P0 | Low | Pilot-confirmed; tests written |
| [#49](https://github.com/giovannijoe/ScoreKeeper/issues/49) | Absent card offers only the out | RC-7 | Implement now; raise to P0 | WP-8a | — | P0 | Low | Prevents a record the app cannot fix |
| [#50](https://github.com/giovannijoe/ScoreKeeper/issues/50) | Team-only auto-out uncorrectable | RC-7 | Complete after #49 and PD-10 | WP-8c | #49 | P2 | Low | Credit change needs a D- entry |
| [#57](https://github.com/giovannijoe/ScoreKeeper/issues/57) | Cannot add an unrostered player | RC-7 | Complete after #45 | WP-8c | #45, PD-10 | P2 | Low | Format change |
| [#54](https://github.com/giovannijoe/ScoreKeeper/issues/54) | Unused bench in box score | RC-7 | Implement now with #87 | WP-8a | — | P1 | Low | Display only |
| [#87](https://github.com/giovannijoe/ScoreKeeper/issues/87) | Box score breakdown rows | — | Implement with #54 | WP-8a | — | P2 | Low | Same screen, one baseline |
| [#56](https://github.com/giovannijoe/ScoreKeeper/issues/56) | Typed names get new IDs | RC-7 | Combine with #58 under D-73 | WP-8b | PD-10 | P1 | Medium | One identity decision |
| [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58) | Call-ups mis-filtered | RC-7 | Include in v1.2.0 if D-73 is recorded | WP-8b | PD-10 | P1 | Low | Spec pending |
| [#76](https://github.com/giovannijoe/ScoreKeeper/issues/76) | Rolled lineup unexplained | RC-7, RC-1 | Split: preview now; source rule after WP-4 | WP-8a, WP-4 | WP-4 | P1 | Low if split | Preview has lasting value |
| [#77](https://github.com/giovannijoe/ScoreKeeper/issues/77) | Saved lineups carry a bench | RC-7 | Defer to WP-8c | WP-8c | PD-10 | P2 | Medium | Persisted format change |
| [#86](https://github.com/giovannijoe/ScoreKeeper/issues/86) | Permanent deletion? | RC-4 | Defer; recommend no purge of events | WP-9 | PD-12 | P3 | — | Invariant 3 |
| [#83](https://github.com/giovannijoe/ScoreKeeper/issues/83) | Old games returned after clearing data | RC-4 | Retain for evidence; likely expected under PD-4 | — | PD-1, PD-4 | P2 | — | Device hides live in IndexedDB |
| [#59](https://github.com/giovannijoe/ScoreKeeper/issues/59), [#62](https://github.com/giovannijoe/ScoreKeeper/issues/62) | "Cloud cannot be reached" | Unknown | Retain; do not merge with NEW-1 | — | Evidence | P2 | — | Not reproduced in Chromium |
| [#61](https://github.com/giovannijoe/ScoreKeeper/issues/61) | Pilot duplicates | — | Decide before the WP-4 parity run | — | Giovanni | P1 | — | Real-data parity depends on it |
| [#43](https://github.com/giovannijoe/ScoreKeeper/issues/43) | Header moves during upload | UI timing | Independent | — | Baseline | P2 | Low | No shared cause |
| [#37](https://github.com/giovannijoe/ScoreKeeper/issues/37) | Flaky takeover test | Unknown | Investigate; never re-run | — | — | P2 | — | Covers the same conflict path as NEW-1 |
| [#52](https://github.com/giovannijoe/ScoreKeeper/issues/52), [#53](https://github.com/giovannijoe/ScoreKeeper/issues/53), [#78](https://github.com/giovannijoe/ScoreKeeper/issues/78), [#80](https://github.com/giovannijoe/ScoreKeeper/issues/80), [#81](https://github.com/giovannijoe/ScoreKeeper/issues/81) | Scoring and setup UI | — | Independent; unchanged | — | As recorded | As set | Low | Outside these causes |
| [#39](https://github.com/giovannijoe/ScoreKeeper/issues/39)–[#41](https://github.com/giovannijoe/ScoreKeeper/issues/41) | Clutch expansions | — | Defer until totals agree across devices | — | WP-4 | P3 | Medium | New analytics on disputed totals |
| **NEW-1** | Opening a game replaces a conflicted copy; the export returns the wrong version (E3) | RC-2 | New bug | WP-1 | — | P0 | Low | Data loss |
| **NEW-2** | Same-name device team shows a shared result after sign-out (E4) | RC-1, RC-2 | New bug | WP-1 | PD-0 | P0 | Low | Privacy |
| **NEW-3** | Every build reports `v1.0.0` (IA-12) | — | New hardening | WP-1 | — | P1 | Low | Pilot evidence needs it |
| **NEW-4** | Device-hide mark written after deletion (E6, inferred) | RC-4 | New hardening | WP-1 | — | P2 | Low | Removed copy could return |
| **NEW-5** | Follower stays live after Final (E5) | RC-3 | New bug | WP-3a | WP-1 | P0 | Low | Breaks a domain rule |
| **NEW-6** | Prepared-game identity editable; refused link masked; Quick Game reuses setup (E8, IA-09) | RC-5 | New bug | WP-2 | — | P0 | Low | Mirrors a server rule |
| **NEW-7** | Offline team start refused after ~30 s (E8) | RC-6 | New finding, needs a decision | WP-2 | PD-5 | P1 | Low | Feeds the field fallback |
| **NEW-8** | One record per game ID and a parity report | RC-3, RC-9 | New design (foundation) | WP-3a | WP-1 | P0 | Low | Everything later reads it |
| **NEW-9** | Join completion, invitation text, code confusion (E1, IA-10) | RC-8 | New finding | WP-5a | — | P1 | Low | First-run experience |
| **NEW-10** | Deterministic Last 5 order; CSV scope label (E7) | RC-1 | New finding | WP-4 | — | P3 | Low | Explainable totals |
| **NEW-11** | Member list for every role (Q5) | RC-8 | New design, needs a decision | WP-5b | PD-7 | P2 | Low | Responsibilities visible |
| **NEW-12** | Standard User cannot create a device team (E1) | RC-9 | New finding | WP-7 | — | P3 | Low | Matrix mismatch |
| **NEW-13** | Schedule quota counts started and deleted plans; no date bound (E6, IA-06) | RC-4 | New finding | WP-9 | PD-12 | P2 | Low | Bites after several seasons |
| **NEW-14** | Captain not told of plays left behind (IA-11) | RC-3 | New finding | WP-10 | WP-3b | P2 | Low | Recovery visibility |
| **NEW-15** | Keep my game by a Scorer leaves both counting (E3) | — | New question | WP-10 | PD-8 | P2 | Medium | Revises D-36 if changed |
| **NEW-16** | Older clients and newer event types (D-72, #45) | — | New investigation | WP-8a | — | P1 | — | Mixed builds in one team |
| **NEW-17** | Browser storage eviction for device-only games | — | New investigation | Independent | — | P1 | — | Irreversible loss, unverified |

Issues #30 to #36, #38, #63 to #65 and #79 are unaffected by this reconciliation.

---

## 7. Work to avoid or defer

| Isolated fix | Why it would be redone | What replaces it | Temporary containment? |
|---|---|---|---|
| New status words for downloaded copies (#46) before the index | The label would still flip at Final and disagree with Discard | WP-3b labels from the index | No. Sync details already explains the state |
| A "Followed games" group in Account & sync | Home "Live" and the Game page make it diagnostics only | WP-3b, WP-6 | No |
| Home Recent scores linking to the Stats box score | The Game page replaces the target | WP-6 | No |
| Extra buttons on the Final panel for play-by-play or files | The Game page replaces them | WP-6 | No |
| Adding Access or Members to the older editor | WP-7 retires it as a signed-in destination | WP-5a route fix now, WP-7 | Yes: the one-handler route fix |
| Rewording the Discard prompt alone | The gate still differs by path | #84 in WP-3b | No |
| Enabling Game ⋯ Discard by role alone | Ignores copy state and scoring holder | #84 | No |
| A discarded-game filter on top of name matching | Built by name; the destination filters by game ID | PD-1 in WP-3b | No |
| Deleting every downloaded copy on discard | Destroys copies that may hold unique plays (#47 rejected it) | Mark and hide (PD-1) | No |
| Removing duplicate team names from "Playing for" one at a time | PD-2 decides whether a device namesake is offered at all | WP-4 | Yes: the WP-1 access check covers the privacy half |
| Rewriting the "Resume" primary-action rule for one case (IA-06) | Must use the index's holder and lifecycle facts | WP-3a then WP-7 | No |
| A third history list or an extra global Games tab | Adds another scope choice | Team Games and the Game page | No |
| Merging namesake teams automatically | Silently changes identity (invariant 3) | Explicit "Add to <team>" (#69) | No |
| Team-defined seasons (#88) before team-ID membership | Seasons would still group by name | WP-4, then #88 | No |
| Captain choosing an official version (PD-8) now | Rare; revises D-36; needs the index | WP-10 | Yes: say in Keep my game that both count until one is discarded |
| Age-based cleanup of local games | A device-only game may be the only record (#47) | Retention decision (PD-12) | No |

---

## 8. Validation strategy

### 8.1 Cross-branch checks (automated, CI judges)

| Check | Proves | Introduced by | Kept by every later branch |
|---|---|---|---|
| E3 sequence as a browser test (two devices, offline takeover, detour through the Started card, Back and Account; then export and resolve) | No path loses a divergent log; the export holds the scorer's play | WP-1 | Yes |
| Replacement guard unit tests (same ID with unsent plays, open conflict, different history of equal length) | Only explicit choices replace a copy | WP-1 | Yes |
| Selector access tests (signed out, account switch, role removed, namesake, refresh) | No unreadable game reaches any summary or file | WP-1 | Yes |
| View-never-writes property test (any sequence of view operations) | The slot's events and revision never change on view | WP-1, extended in WP-6 | Yes |
| Index parity on fixtures (legacy names, imports, renames, doubleheaders, discards, restores) | Proposed and current included IDs differ only as intended | WP-3a | Required before WP-4 |
| Device independence (two accounts, one account on two browsers, a fresh profile) | Equal included game IDs, states and totals after sync | WP-3a, WP-3b, WP-4 | Yes |
| Permission mirror per path (#84) | Same action or reason on Stats, post-game box score, Game ⋯, Game page | WP-3b | Yes |
| Server changes: `scripts/ops/local-db-test.sh --reset --contract` | SQL, pgTAP, fake gateway and contract agree | WP-5b, WP-8, WP-9 | Yes |
| Existing guest, frozen replay, library and engine suites | Signed-out scoring, offline saves and scoring rules unchanged | All | Yes |

Browser and visual suites run in CI, per `cost-discipline.md`. Baselines change only with Giovanni's approval.

### 8.2 Pilot scenarios (development site, disposable team, laptop plus a real phone)

At each checkpoint, record:
- build identifier;
- team ID and game IDs;
- device;
- scoring holder;
- last accepted play;
- connection state;
- the result shown;
- the included game IDs.

A green badge alone never passes a checkpoint.

| # | Scenario | Pass when | Gates |
|---|---|---|---|
| 1 | Signed-out scoring: open with the network off, quick game, three innings, reload mid-inning, export | No cloud prompt. Every play, batter and runner kept. The export restores the same game. Time to first pitch no slower than today | Every wave |
| 2 | Invite and join: Captain invites a Scorer; the phone joins | Join lands on the team, which shows the role. The Captain sees acceptance (after WP-5b). Every signed-in path opens the same team screen | WP-5a, WP-5b, WP-7 |
| 3 | Prepare and start: two same-day plans with different attendance; reload at Lineup; start game one | The same team, order and plan return. One linked game. The other device sees it, including before the first play | WP-2 |
| 4 | Offline: walk a batter online, go offline for over a minute, strike out the next, visit Teams, Stats and Account, use Back, reload, reconnect | Exactly the plays recorded; one waiting play; both devices equal after sync. With PD-5, a start after two minutes offline also works | WP-1, WP-2 |
| 5 | Normal handoff: release on the phone, claim on the laptop | Same runner, batter, game ID and plays. The phone becomes Following | Every wave |
| 6 | Finish while followed: the phone keeps the game open as the laptop ends it | The phone shows Final within one sync, with no Resume and no live count. Both show the same record and on-base percentage | WP-3a |
| 7 | Completed game from another device and role (Viewer included) | Box score, play-by-play and file open from Home and team Games without touching the scoring slot. The file restores the same game | WP-6 |
| 8 | Conflict. Phone (scorer) starts the game and records one play; wait for **Cloud Saved**. Phone offline; record a strikeout (K). Laptop (Captain): Account & sync → **Sync now** → Games in the cloud → **Take over scoring** on the game's row; record a walk (BB). Reconnect the phone (it shows **▲ Conflict**). On the phone, before resolving: team → Games → Started → **Open game**, then Home → Resume and Back. Then Account & sync → Conflicts → **Download my version**, open the file and read the last `"outcome"`. Then **Use the cloud game**. Do not use Keep my game | The detour says "nothing was replaced" and keeps the phone's plays. The file's last outcome is the phone's K. Use the cloud game downloads a file first, then shows the laptop's BB read-only, and the Conflict closes. Both devices show the same plays. **Passed on development `4fd61b3`, 2026-12-25.** A game with no accepted play cannot yet be taken over (#93) | WP-1 |
| 9 | Privacy: sign out with a downloaded result open; a same-named device team exists; reload | The device team shows no field of the shared game | WP-1 |
| 10 | Remove, discard, restore: remove a download on one device; Captain discards for the team; fresh profile signs in; Captain restores | Removal changes only that device's storage (PD-4). The discard reaches every device and the fresh profile, including through the old Started card. The restore returns the game once everywhere | WP-1, WP-3b |
| 11 | Field fallback: failed sign-in, guest game typed with the team's name, then sign in | Labelled "On this device only". Not counted for the team until "Add to <team>" is confirmed; then the same game ID appears on the other device | WP-4 |
| 12 | Doubleheader with a changed call-up and a late arrival | The person can say which lineup will appear before applying it. The call-up keeps the same player ID. Reviewing game one leaves game two's batter and runners unchanged | WP-8, WP-6 |
| 13 | Role change: demote the Scorer to Viewer after pending work is safe | Results and play-by-play readable; scoring and team discard unavailable, with reasons | WP-3b, WP-6 |
| 14 | Team totals: compare Overview, Stats, a player's line and the CSV on both devices and a fresh profile | The same included game IDs on every screen and device | WP-4 |

**Stop rollout on any of these:**
- a lost play;
- a cross-account disclosure;
- an unexplained extra game;
- an unauthorized action;
- a mismatch after both devices report a successful sync.

---

## Appendix: evidence and limitations

### Source references verified in this review (code at `main` `556985f`, identical to `9c73f76` for `src/` and `supabase/`)

| Claim | Reference |
|---|---|
| Build label | `src/App.tsx:74` (`BUILD = 'v1.0.0'`); `package.json` version `1.0.0` |
| Dashboard receives the open game before access checks; name match | `src/App.tsx:376–383`; `src/components/TeamDashboard.tsx:61–62`, `:95–97` |
| Season is name plus year | `src/domain/library.ts:70`; normative rule `docs/project/domain-rules.md:27` |
| Finished games never appear in progress | `docs/project/domain-rules.md:30` |
| Viewing installs into the slot; confirmation only on a different ID | `src/App.tsx:890` (`openGame`), `:910` (`resumeHomeGame`), `:928` (`openScheduledPlan`) |
| Conflict export prefers the current copy | `src/storage/scopedAccess.ts:60–63` |
| Use the cloud game removes the conflict | `src/sync/engine.ts:752` (`useCloudCopy`), conflict removal at `:771` |
| `latest()` ignores discard and hide | `src/sync/engine.ts:891–893` |
| Pull skips discarded and hidden rows, and never writes the open game | `src/sync/engine.ts:485–487` |
| Snapshot holds uploads and live-elsewhere rows only | `src/sync/engine.ts:296`, `:511–527` |
| Device removal deletes the copy; hide follows | `src/storage/persistence.ts:246–262`; `src/sync/engine.ts:929` |
| 30-second start rule | `src/sync/engine.ts:88`, `:267–271`; `src/App.tsx:562`; `tests/v09/team-intent.test.ts:130`; `.kiro/specs/v0.9.6-auth-ia-redesign/requirements.md`, Requirement 21.4 |
| Server requires the plan's opponent, date and side | `supabase/migrations/20261214000100_v095_scheduling_admin.sql`, `start_scheduled_game` |
| Schedule quota counts every row | Same file, line 102 |
| Sample players in Setup | `src/components/Setup.tsx:25` |
| Bare launch to Score for any open game | `src/appRoute.ts:43` |
| Account's Open team goes to the older editor | `src/App.tsx:1026` |
| Standard User creation gate | `src/App.tsx:1069` |
| Join message after sync without a check | `src/components/Cloud.tsx`, `accept` |
| Keep my game leaves both games for a Scorer | `src/components/Cloud.tsx`, `keepMyGame` confirmation text |
| No persistent storage request | No `navigator.storage.persist` in `src/` |

### Other sources

- **Decisions.** D-25, D-26, D-27, D-36, D-40, D-47, D-48, D-56, D-58, D-61, D-67, D-68, D-70, D-72, D-74 and D-75 (`docs/project/decisions.md`; next free ID D-76; D-73 reserved).
- **Steering and specs.** `AGENTS.md`, `.kiro/steering/` (agents, project-state, cost-discipline, project-management, authorization, release-process on `main` and on `feature/v1.2.0`, specs, delivery), `.kiro/specs/v0.9.6-auth-ia-redesign/requirements.md`.
- **Pilot feedback plan.** `docs/audits/pilot-feedback-2026-12-20-issue-proposal.md` on `feature/v1.2.0` (approved and applied as #68 to #88).
- **Issues and Project.** Issues [#29 to #88](https://github.com/giovannijoe/ScoreKeeper/issues); Project fields (Status, Priority, Size, Schedule note) read with `gh project item-list`.
- **WebKit storage policy.** [WebKit blog 10218](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), section "7-Day Cap on All Script-Writeable Storage".

### Verification methods

- Read-only `git` (log, diff, show) and `gh` (issue view, project item-list).
- Source reading at `main`, and on `feature/v1.2.0` for documents only.
- No application run, no test run, no database access, no live-site sign-in. Exported issue text sits in `/tmp/sk-recon/` (temporary, outside the repository).

### Unresolved factual uncertainties

- **Frequency.** Neither audit has usage data. E3 needs an offline takeover. E4 needs a shared device and a namesake. E5 needs a follower with the game open at Final, which matches the pilot's "looked stuck" report in #46 and is probably common.
- **Real-stack behaviour.** RLS, pgTAP, the deployed functions and real network timing were not exercised by either audit. The simulator mirrors the rules and is checked by contract tests in CI.
- **Devices and other causes.** Safari and iPadOS behaviour, storage eviction, physical touch timing (#43) and the cause of #73 are unverified.
- **Pilot data.** Whether the pilot SQL workarounds ran (#47, #48, #56) is unconfirmed, so real-data parity is unknown.
- **Inferred, not observed.** Whether Keep my game's new ID can be traced back to the original without a stored link. The failure window in NEW-4.

---

## Product decisions requiring human judgment

Ordered by when the work needs them.

**PD-0 Treat the sign-out exposure fix as a privacy correction.** *Decided 25 December: A (D-76).*
- **Decision.** Removing a game the current account cannot read from a device team's totals: is it a privacy correction (no D- entry) or a counting change?
- **Alternatives.**
  - (A) Privacy correction under invariant 2 and the authorization matrix (signed out means device data only).
  - (B) Counting change needing a D- entry.
- **Recommendation.** A. Counts change only where the count was unauthorized.
- **Tradeoff.** None for legitimate data.
- **Depends.** WP-1 (NEW-2).
- **If delayed.** The exposure stays on the pilot.

**PD-1 Discarded games and one copy per game ID.** *Decided 25 December: option C with the unsent-plays guard (D-77), together with cloud first for team games (D-78).*
- **Decision.** Record the direction Giovanni stated in #47.
- **Alternatives.**
  - (A) On sync, mark team-discarded copies, hide them and exclude them from lists and totals on every device; restore everywhere; a copy with plays the server lacks becomes Needs review.
  - (B) Keep per-device removal (today).
  - (C) Delete copies on sync.
- **Recommendation.** A, as a D- entry.
- **Tradeoff.** Device totals change where a discarded game was still counted, which is the intended result.
- **Depends.** WP-3b, #47, #83.
- **If delayed.** Discards keep diverging, and the pilot keeps needing SQL.

**PD-2 A cloud team's games by team ID (#68).**
- **Decision.** Should same-name, unbound device games stop counting in a cloud team's totals?
- **Alternatives.**
  - (A) Group by team ID for bound games. Show unbound name matches as "On this device only" with "Add to <team>". Guests keep name grouping.
  - (B) Hybrid: count bound games by ID plus labelled name matches.
  - (C) Keep name matching.
- **Recommendation.** A, decided after reviewing the parity report from WP-3a. Update `domain-rules.md:27` with the D- entry.
- **Tradeoff.** A field-fallback game drops out of team totals until someone adds it, which can feel like loss without #69 in the same release.
- **Depends.** WP-4, #69, #76, #88.
- **If delayed.** Namesake totals stay device-dependent. The privacy half is already contained by WP-1.

**PD-3 Unsent plays in team totals.** *Decided 25 December, stricter than either option: season statistics include a game only once it is Final and its complete log is accepted by the server (D-79). Open: whether device-only and guest games follow the same rule.*
- **Decision.** Do plays the server has not accepted count?
- **Alternatives.**
  - (A) Count them for games this device holds, labelled "includes N plays not yet sent". Exclude Needs-review copies.
  - (B) Count accepted history only, and show local progress separately (Codex).
- **Recommendation.** A for the holder, B for everything else.
- **Tradeoff.** A keeps offline game-day totals live. B is stricter but shows the scorer stale numbers offline.
- **Depends.** WP-4, WP-3b.
- **If delayed.** WP-4 cannot be finalized.

**PD-4 What "Remove from this device" means for a team game.** *Decided 30 December: A (D-91).*
- **Alternatives.**
  - (A) Storage only: the team listing and totals stay; plays are fetched when online, and coverage shows offline.
  - (B) A personal hide that also drops the game from this device's totals (today).
  - (C) Remove the action for team games and offer only team discard.
- **Recommendation.** A.
- **Tradeoff.** Offline totals may show partial coverage.
- **Depends.** WP-4, #83.
- **If delayed.** Totals stay device-dependent for anyone who removes downloads.

**PD-5 Offline start authority.**
- **Decision.** How long may a device start a team game on its last verified role?
- **Alternatives.**
  - (A) Start locally under the last verified Scorer-or-above role within a bounded age that Giovanni chooses (for example, the current sign-in session). Mark the start provisional; the server re-checks on link and upload; a refusal keeps the plays and offers export.
  - (B) Keep the 30-second rule, and show the read-only state before Setup.
  - (C) Trust any cached role indefinitely.
- **Recommendation.** A. No unauthorized write is possible, because the server checks every append.
- **Tradeoff.** A revoked member could score locally until reconnecting. The deliberate test (`team-intent.test.ts:130`) changes with the decision record.
- **Depends.** WP-2 (NEW-7).
- **If delayed.** Scorers without signal keep falling back to device-only games, which feed RC-1 and #56.

**PD-6 Persist the Setup draft locally.**
- **Alternatives.**
  - (A) Persist per account, team and plan, with a baseline and review when the roster changed.
  - (B) Keep it in memory, but never show sample players for a saved team, and warn that setup was lost.
- **Recommendation.** A, with B as the minimum if A is not approved.
- **Tradeoff.** A adds a local stored structure, which needs approval.
- **Depends.** WP-2, #60.
- **If delayed.** Refreshes keep losing prepared lineups and plan links.

**PD-7 Invitations and member visibility.**
- **Decisions.**
  - (a) An invitation link that carries today's code, or a shorter code (#75).
  - (b) Whether every member sees names and roles, without emails (NEW-11).
- **Recommendation.** (a) A link, with grouped display of the code as the typing fallback. (b) Yes, read-only.
- **Tradeoff.** A shorter code needs a server migration. A member list needs an RLS read and touches D-32's no-email rule.
- **Depends.** WP-5b, #44.
- **If delayed.** Joining stays copy-and-paste, and Scorers cannot see their team.

**PD-8 Conflicting versions (Keep my game, D-36).**
- **Alternatives.**
  - (A) Keep D-36. Label the new game as an alternate and show both to Captains, who resolve by discarding one.
  - (B) Keep alternates out of totals until a Captain accepts them (Codex).
  - (C) No change.
- **Recommendation.** Defer the choice to WP-10. Meanwhile, make the Keep my game confirmation state plainly that both games count until one is discarded.
- **Tradeoff.** B needs a durable link between versions, which is a format change.
- **Depends.** WP-10, NEW-15.
- **If delayed.** Rare double counts, which a Captain can still remove.

**PD-9 Launch landing (D-47).** *Decided 30 December: A (D-93, supersedes D-47).*
- **Alternatives.**
  - (A) Narrow D-47: a bare launch returns to Score only for an unfinished game this device holds; otherwise open Home with a link to the game.
  - (B) Keep D-47 as is.
- **Recommendation.** A, landing with WP-6.
- **Tradeoff.** People who reopen a finished game they scored land on Home, one tap away.
- **Depends.** WP-6.
- **If delayed.** Launches land on viewed or followed games.

**PD-10 Participation rules still open.**
- **Decisions.**
  - Approve #50 option A (after #49).
  - Approve #57's in-game roster event.
  - Choose what carries forward in #76 (final occupants and call-ups who played, with a preview).
  - Decide #77's saved-lineup bench format.
  - Record D-73 (#58) and #45's rules.
- **Recommendation.** #50 A, #76 carry-forward with a preview, D-73 as drafted. Defer #77.
- **Tradeoff.** Each new event type needs replay, server acceptance and an older-client check (NEW-16).
- **Depends.** WP-8b, WP-8c.
- **If delayed.** Participation errors stay preventable (#49) but not correctable.

**PD-11 Commission the navigation spec.** *Decided 25 December: A (D-83); its open choices were settled on 30 December (D-91 to D-96).*
- **Alternatives.**
  - (A) One spec covering the route model, the Game page, one team screen, Home sections and return to scoring, implemented as two or three sub-branches.
  - (B) Separate specs per issue.
  - (C) Piecemeal fixes.
- **Recommendation.** A, for v1.3.0, written in parallel with WP-3.
- **Tradeoff.** A larger spec review, but one route design and one baseline approval.
- **Depends.** WP-6, WP-7, #70, #72, #82, #85.
- **If delayed.** The interim shortcuts become tempting, and they are throwaway (section 7).

**PD-12 Schedule retention and quota.**
- **Alternatives.**
  - (A) Count only plans that are neither started nor deleted toward the 200 limit, and later archive by season.
  - (B) Raise the limit.
  - (C) No change.
- **Recommendation.** A. No purge of cloud events (#86).
- **Tradeoff.** Needs an additive migration with pgTAP and contract cases.
- **Depends.** WP-9, NEW-13.
- **If delayed.** No effect for several seasons; then new plans are refused.
