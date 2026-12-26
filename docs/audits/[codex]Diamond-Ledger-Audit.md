# Diamond Ledger | Information architecture and navigation audit

**Decision brief · 24 December 2026 · v1.1 development pilot**  
[`deploy/development` at `9c73f76`](https://github.com/giovannijoe/ScoreKeeper/tree/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb) · Laptop and phone layouts in Chromium · Local build with a simulated cloud

## Executive summary

**Approve a single team dashboard, a single game page and one rule for deciding which games belong in team results. Hold wider shared-team rollout until recovery and account isolation pass on two devices.** Keep the fast local scorebook and its offline saves. The work can ship in small steps.

The clearest failure came after a captain took over from an offline scorer. Both recorded the third batter differently. The app detected the conflict. Opening the same game through the schedule then replaced the scorer’s working copy without asking. **“Download my version” returned the captain’s play.** Accepting the cloud game cleared the remaining conflict copy. Only a file saved before the detour still contained the scorer’s strikeout.

A second test exposed a result after sign-out. Home locked the shared scorebook and Stats was empty, yet a device team with the same name displayed the shared opponent, date, score and record. I saw no evidence of a signed-out cloud write. Both findings concern disposable records. I did not inspect live records, so the frequency in real use is unknown.

### What each person needs

- **Captain** — Open the same team from anywhere, see who can do what, invite a scorer, prepare a game and know when the other device can see it. Today the same Captain can get two different sets of team tabs. Saving a schedule can also publish unrelated roster edits.
- **Scorer** — Recognize the assigned game, know who holds it, save without service and recover every recorded play. A scheduled start can fail after half a minute offline. Changing a prepared game’s team or date can leave the original available to start again.
- **Teammate** — Open a result directly, follow the plays and trust the totals. Today a phone can count an unshared game or a discarded one. Another phone can still show a live game after everyone else sees Final.

### What to fund first

Rank reflects adoption impact, harm if left in place and likely return for the work. Effort is relative. Ratings are judgment from the audit, without usage telemetry. Evidence numbers refer to the appendix.

| Rank | Common cause and effect | Adoption | Risk | Return / effort |
|---|---|---|---|---|
| 1 · P0 | Opening a game can replace its local plays. Unsent work and recovery files are at risk. [E3](#e3) | High | Critical | Very high / small containment, medium full fix |
| 2 · P0 | Team summaries can bypass account checks. A shared result survives sign-out in another team’s view. [E4](#e4) | High | Critical | Very high / small containment |
| 3 · P0 | Schedules, downloaded games and totals disagree on identity and status. A discarded result can reappear. [E2](#e2), [E5](#e5)–[E7](#e7) | Very high | High | High / large in stages |
| 4 · P0 | Entry path chooses the team tools. Joining ends in settings. [E1](#e1) | Very high | High | Very high / small to medium |
| 5 · P0 | Schedule details can drift during setup. Offline start depends on a recent role check. [E8](#e8) | High | High | High / small guard, medium recovery |
| 6 · P0 for participation, P1 for convenience | A roster draft, today’s lineup and a player’s identity follow different rules. [E9](#e9) | High | High | High / medium to large |
| 7 · P1 | Back, export and history can point at a different game. [E10](#e10) | High | Medium to high | High / medium |

**The local-only hypothesis is partly supported.** The app still builds navigation around the game open in this browser. Several lists group games by team name. But invitations, team IDs, permission checks, verified play histories and device-specific scoring authority already work. A normal handoff preserved the runner and next batter. Two phones disagreed even after successful sync because each screen picked different records. A rewrite would put working protections at risk.

**Approve the safety checks now.** Route existing shortcuts to their intended screens in parallel. Make new shortcuts to game history available only once looking at a game cannot replace it. Treat the next pilot as a test of one shared result all the way from invitation to final totals. The live service and physical devices still need verification.

[Current map](#current-map) · [Proposed map](#proposal) · [Data model](#data-model) · [Issue priorities](#priorities) · [Pilot checklist](#pilot) · [Evidence](#evidence) · [Decisions](#decisions)

---

## 1. Where people go today

### Current map

| Destination | How to get there | What a person actually gets |
|---|---|---|
| **Home** | Brand, signed-in HOME, or launch with no open game | Signed in, a device-based digest across teams. Start Quick Game opens Setup. Five earliest scheduled plans link to the team schedule, unfinished games may offer Resume, five recent scores are text, My Teams opens Overview. Signed out, quick setup or a small resume hub. Opening the app without a specific link when a game is open goes straight to Score, even for a Final. |
| **Teams** | Global TEAMS, Setup → Manage teams & rosters, or Home → My Teams | Directory grouped by owned, member and device teams. Edit and View roster both lead to Overview from the global directory. The dashboard has Overview, Roster including saved lineups, Games and eligible Access. Directory also has drafts, creation, team JSON and an Upcoming shortcut. |
| **Games** | Team → Games, directory → Upcoming, Stats → Games, Account → Games in the cloud | Four meanings. A schedule with Started cards and static saved summaries, a reduced schedule sheet, a searchable device library by season, or a sync and scoring work list. There is no global Games tab or durable game-specific address. |
| **Stats** | Global STATS, team Games → Season stats and past games, Setup library link, game More → Season stats & past games | Season leaders, player splits, batting, clutch, filters and CSV. Games opens a saved box with JSON and Discard. The team shortcut drops the originating team. More starts with the working game’s team and year. “All games” backup covers the accessible library beyond the visible filter. |
| **Account** | ACCOUNT, avatar, Setup or More → Account & sync | Sign-in, Sync now, sign-out, conflicts, transfers of scoring, cloud teams, team administration, Join a team, diagnostics and eligible admin tools. Team access links to the dashboard. Open team under ownership takes a different path. Rule profiles are grouped under Account in global navigation and reachable from Setup. |
| **Setup** | Start Quick Game, Set up a new game, or a plan’s Start scoring | Game → Lineup → League rules, with a quick start when eligible. Links to Teams, rule profiles, account, library and Restore / open JSON. Neither tab bar follows the form. |
| **In game** | Resume, Start, Started → Open game, claim, restore or launch | **Score · Box Score · Scorebook · Teams · More**. Score has Manage lineup, game info and situational actions. Box Score and Scorebook follow the working game. Teams opens a second directory mode. More groups season history, CSV, backups, account and new game. |
| **Game actions** | Game ⋯, Game info, Final panel or row ⋮ | Game ⋯ holds timing, rules, corrections, undo, Switch scorer, End game, JSON and Discard as applicable. Game info may offer cloud reopen. Final offers box, book, Return to games, export/new game and undo. A plan’s ⋮ holds edit or start and cancel, then disappears at Started. |

**Why Back is unpredictable.** Team sections have addresses. Most game views have addresses that omit the game ID. A draft, open box, filter or dialog can change without a new address. Browser Back can skip the box and list together. The app’s Back uses a limited set of previous screens plus a fallback. From Score the avatar’s Back landed on More. “Back to setup” can return to Home. The in-game Teams link to season stats even changes the bottom bar. See E1 and E10.

<a id="proposal"></a>

## 2. Recommended navigation

Keep the four global destinations. A captain usually knows the team, a scorer knows today’s opponent and a teammate knows the result. Those are three useful ways into **the same game**. A fifth global Games tab would add another scope choice. Give Home direct game links and make Games the first clearly visible task on the team page.

```text
Signed in
  Home       My next games · Return to scoring · Needs attention · Recent results
             My teams · Join a team · Quick game
  Teams      Switch team · Join a team · Create where eligible · On this device
    Team     Overview | Games | Roster & lineups | Stats | Access when eligible
      Games  Upcoming | In progress | Completed | Discarded for Captains
        Plan    Prepare / review → Start once → linked game
        Game    Summary | Box score | Play-by-play | Files | permitted actions
      Stats  This team + season → included games → same game page
  Stats      Selected team + season → same Stats view · separate device history
  Account    Identity · Connection · Sync and recovery · Rules · Administration

Scoring      Score | Box Score | Scorebook | Team | More
             Game ⋯ for game actions · scorer status and handoff near the score
             Team, history and Account retain a named Return to scoring action

Signed out   Quick setup or Resume · Device teams · Device history · Open backup
             Sign in remains optional
```

- **Landing.** Signed-in Home works from readable local data. With no memberships, lead with Join and a visible device-only start. Retain direct return to an interrupted game on bare launch when this device is scoring it. A completed or followed game goes to Home with its result or follow link. This narrows D-47 and needs approval. Honor explicit links first, subject to access.
- **Switching.** Show team, scope and role together in every picker, including Playing for and import. Distinguish namesakes with a stable short identifier or agreed team detail. Remember the last readable team per account and device. Changing the team being browsed never moves a game, replaces a lineup or grants scoring rights. Label the separate return action with team, opponent and inning.
- **One route per object.** Use team ID and section, team plus plan ID for preparation, and game ID plus view for results and scoring. Check the team binding on entry. Keep old links as checked redirects. A missing, offline, discarded or inaccessible target gets an explanation and safe return. Do not briefly show protected details while checking.
- **Back.** Close an overlay, then return to the exact originating list, team, season, filter and scroll position. Team and game subviews participate in browser history. Back from a direct link falls back to its parent when using the app’s Back. Browser Back remains native. A standalone **Return to scoring** always targets the named session. Refresh restores the route and last saved state. Never commit an unfinished play by navigating.
- **Game actions.** Viewing a result cannot take the scoring slot. Show who is scoring and the last verified update. Offer Follow, Resume here, Claim or Take over as appropriate. Keep corrections with their game and preserve the Scorebook as the event record. Separate **Remove download**, **Discard for team**, **Restore for team**, **Delete device-only game** and **Open backup**. Cancel exits with no second question.

### Before and after

| Goal | Today | Proposed |
|---|---|---|
| Invite from an owned team | Account → Open team → editor → leave → find Team access | Any Open team → Access → Invite → pending status |
| Join and find first assignment | Sign in → Account → Join → preview → confirm → stay in Account → Home → View schedule → locate game again | Join from Home or Teams → sign in if needed → preview team and role → Open team → exact next game |
| Start without a plan | Team overview may offer Schedule or nothing → Home → Start Quick Game → choose team again | Team → Games → Start unscheduled, team fixed. Home keeps the quick path. |
| Recover a local original | Export → vacate working slot → import to a team → check another device | Device history → game → Share with team → confirm team and possible plan → track receipt |
| Check a roster or settings mid-inning | Teams or avatar → different screens and fallback paths → find Score | Team → Roster or avatar → Back to origin, or Return to scoring with inning and matchup |
| Review last night while scoring today | More → past games → box → Scorebook shows today | Recent result or Completed → game → Box score, Play-by-play or JSON → return to live game |
| Undo an administrative discard | Captain → Access → Discarded games → Restore. Other copies can disagree. | Captain → Games → Discarded → Restore for team → same game and totals after sync |

<a id="data-model"></a>

## 3. What a shared game should mean

**Use one answer to “which game, whose copy, who may act, and what counts?”** Build it from the existing team, plan, game, membership and sync records. Most of this can start as a shared read function. New durable fields, migrations and changes to historical counting are separate approvals.

| Concept | Proposed rule | Where people see it |
|---|---|---|
| Identity and access | Membership belongs to an account and team. A roster player is a separate person record. Check readable scope before building any summary or file, including the working copy. Recheck access at action time. | Same badge and permitted actions on every path. Sign-out locks team material and retains pending work for authorized return. |
| Team and season | Group shared results by team ID and game-date year. Preserve the recorded team name as history. Group a saved device team by its own ID. Show unbound history separately, with a reviewed way to link it. | Namesakes stay separate. A rename keeps earlier seasons. A tournament can later filter the same games without cloning them. Teams facing each other retain independent books. |
| Plan and game | A plan has preparation details and at most one official link. Keep the prepared lineup and the actual game lineup distinct. Once linked, derive the card from the game’s current state. A cancelled plan, discarded game and reopened game have different effects. | One entry moves from Upcoming to In progress to Completed. A pending start shows the device and retry state. Old links resolve to the existing record or a clear unavailable state. |
| Team record and device copy | A team game has one game ID, event history, current version and team disposition. Each device has a local copy, its last verified version, upload receipt, pending work, conflicts and download preference. Opening a view changes none of these. | Same result wherever viewed. An offline device shows the last verified version and time. A newer, clean read-only copy can update without touching a scoring session. |
| Scoring authority | Separate permission to score from actually holding this game on this device. Preserve the server check on user, device, authority generation and version. Never award the official game to a second offline starter. | Distinguish “You’re scoring here”, “You’re scoring on another device”, “A teammate is scoring” and “Available to claim”. A takeover warns that the other phone may have unsent plays. |
| Recovery | Preserve each divergent log with its source and last common play. Compare the differing plays. Keep an access-controlled recovery copy through interrupted resolution. A fork stays out of team totals until explicitly accepted. | Download each identifiable version, inspect a preview, then choose. Do not claim the browser saved a file merely because a download started. |
| Players | Prefer verified team/player IDs and confirmed aliases. Preserve game-time names, roles, attendance and event credit. Use conservative matches with review for ambiguity. Keep a person’s current roster status separate from how they appeared that day. | Setup suggests existing players. The captain can resolve an unmatched participant. Scorers adjust today’s lineup without publishing roster changes. |

### Make status answer a specific question

| Situation | What the scorer should see | What teammates can know |
|---|---|---|
| Signed out, or signed in with an unshared original | **On this device only** · Share or back up | Nothing about that game through team sync |
| Signed in and offline, with an assigned game | **Saved here · 1 play waiting** · last team update time | Last accepted plays only. No device can know the contents of another device’s offline queue. |
| Server accepted this log | **Team saved through event 12** · scoring here or elsewhere | Event 12 is available. This does not prove another phone has fetched it. |
| Downloaded team game | **Following · 10 of 12 events here** or **Final · up to date** | This copy has a team source even if it never uploads. Show the last check when offline. |
| Conflict or access change | **Team and device differ** · review versions, or **Access changed** · sign in to verify | Count only the team’s accepted history. Protect unsent work without exposing it to another account. |
| Local save failed | **Not saved** · retry this play or back up | No receipt until the durable save and upload succeed. This warning outranks general connection status. |

Use separate messages for **roster saved**, **scheduled game linked** and **plays accepted**. Each names its object and expires when the context changes. Keep the status area stable while messages change.

**Team totals.** Derive figures from the same eligible game IDs and verified logs on Overview, Stats, player detail and CSV. Preserve the existing split between finished records/runs and live batting unless a counting change is approved. Show “1 Final + 1 live” and pending credit. Let people inspect the included games. Exclude private games, discarded team records and unresolved alternate copies. Show local scoring progress separately before acceptance. Never present a partial offline library as the full season.

**Removing a download** should free device storage while leaving the team entry and a deliberate download action. If the events needed to compute a season are missing, show coverage, offer to fetch them, and avoid a misleading full-team number. **Discard for team** should hide the result from normal lists, open links and calculations upon the next successful check. Retain recoverable data. **Restore** reinstates the same ID once, respecting separate download preferences. Deleting an unshared original can destroy its sole copy. Give that action a backup warning.

**Sharing after sign-in.** Offer the scorer a preview of this original, eligible teams, a matching unstarted plan if appropriate, possible duplicates and affected participants. Default to keeping it private. Confirm an explicit target using the same authorization as team import. Verify the link and server receipt before declaring it shared. If another device already started that plan, preserve both histories and show the collision. Same date and opponent are a warning under D-26, never proof of identity. Doubleheaders are legitimate.

<a id="priorities"></a>

## 4. Approval and backlog sequence

These are proposed changes to priority. **Bring the participation safeguards in step 4 forward wherever existing rules allow.** Schedule new credit and replay rules separately. No issues were filed, edited or closed.

| Order | Scope and issue recommendations | Gate for completion |
|---|---|---|
| **0 · Contain immediate harm** | New P0 defects for the conflict export/overwrite chain and signed-out result exposure. Add E3 and E4 regressions first. Temporarily prevent unsafe Started opens for pending, conflicting, hidden or discarded copies. Protect all replacement paths. Link [#48](https://github.com/giovannijoe/ScoreKeeper/issues/48) and [#59](https://github.com/giovannijoe/ScoreKeeper/issues/59) without combining their diagnoses. | Both histories remain recoverable after every detour. No restricted summary, count, roster detail or file is exposed. Verify account switches, revoked membership, interrupted downloads and two tabs. |
| **1 · Fix entry and setup in parallel** | Navigation only for existing-team links, explicit roster targets, join completion, role and device labels, correct Back labels and build ID. Pin a prepared team and plan fields, disclose D-68’s full save, and offer an explicit unscheduled exit. Prioritize [#44](https://github.com/giovannijoe/ScoreKeeper/issues/44) for invitation visibility, with separate server work for history, revoke and replacement. Include [#43](https://github.com/giovannijoe/ScoreKeeper/issues/43) for stable taps after visual approval. | Same eligible tools from every path. Preview and acceptance still use existing permissions. One scheduled start produces one linked game or an explicit pending/conflict state. |
| **2 · Unify game state** | Promote [#46](https://github.com/giovannijoe/ScoreKeeper/issues/46) (B-222), [#47](https://github.com/giovannijoe/ScoreKeeper/issues/47) (B-223) and [#48](https://github.com/giovannijoe/ScoreKeeper/issues/48) (B-224) into one P0 acceptance test. Add stale open Final and zero-play starts. First expose a common read of team row, verified local log, receipt, visibility and role. Then reconcile clean followers, implement disposition and bind list actions to that read. | Two accounts, two browsers for one account and a fresh profile agree after sync. No old link changes eligibility. Download removal remains separate. |
| **3 · Make game history safe to link** | Scope team seasons and explicit sharing, add read-only game detail, then link Recent, Completed, Scorebook, files and pending-credit notices. Pair [#55](https://github.com/giovannijoe/ScoreKeeper/issues/55) with the detail view. Keep corrections behind their current checks. Define the offline-start contract and add setup recovery alongside [#60](https://github.com/giovannijoe/ScoreKeeper/issues/60). | Viewing or exporting another result never changes the live session. Team IDs and game versions behind equivalent totals match. |
| **4 · Protect participation now, expand rules separately** | Pull [#49](https://github.com/giovannijoe/ScoreKeeper/issues/49)’s direct return-to-available action forward with the existing availability command. Triage [#50](https://github.com/giovannijoe/ScoreKeeper/issues/50) as a scoring-record risk. Specify [#45](https://github.com/giovannijoe/ScoreKeeper/issues/45)’s late arrivals before [#57](https://github.com/giovannijoe/ScoreKeeper/issues/57)’s new in-game players. Join [#56](https://github.com/giovannijoe/ScoreKeeper/issues/56) and [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58) on identity and reconciliation. Address [#54](https://github.com/giovannijoe/ScoreKeeper/issues/54)’s unused bench display without changing games-played credit. | Repeat the doubleheader with absences, substitutions and changed call-ups. No omitted batter, unintended out, split identity or phantom game played. New event types and credit changes require approval. |
| **Later** | [#51](https://github.com/giovannijoe/ScoreKeeper/issues/51) option A is present in this build. Verify it in the pilot before treating the open issue as new engineering. Keep [#52](https://github.com/giovannijoe/ScoreKeeper/issues/52) tap protection and [#53](https://github.com/giovannijoe/ScoreKeeper/issues/53) scoreless-half convenience separate. Defer [#39](https://github.com/giovannijoe/ScoreKeeper/issues/39), [#40](https://github.com/giovannijoe/ScoreKeeper/issues/40) and [#41](https://github.com/giovannijoe/ScoreKeeper/issues/41) analytics expansion, tournament structures and visual polish. Leave [#61](https://github.com/giovannijoe/ScoreKeeper/issues/61)’s specific pilot records untouched. | Prioritize new analytics only after the same set of games can be explained on both devices. |

**What can ship independently.** The team-link fixes and invite instructions need no new permission. Restricting the dashboard input and guarding replacement use existing local evidence. Displaying a downloaded game properly requires reading outside the upload list. Reconciling an open Final or discard needs sync and storage work. A new authority to promote an alternate scorebook needs server enforcement. Keep these changes separate in review.

**Keep the work incremental.** Reuse the existing roster, schedule, access, box score and scoring components. Start with selectors and tests against current records. Compare proposed and current included game IDs on fixtures covering legacy names, imports, renames and doubleheaders before changing counts. Use additive schema changes if required and keep the existing free-tier infrastructure. Retain original JSON, historical replay, append-only verified events and derived statistics. Avoid a second stored totals table or extra always-on service.

**Work likely to be undone** includes adding Access to every editor, changing the save badge alone, enabling a destructive button based on role alone, deleting every downloaded copy on discard, adding a third history list, or automatically merging namesakes. All leave at least one conflicting source of truth. Reuse current permissions. A server rule change must include SQL, pgTAP, the fake gateway and contract tests together. Major navigation needs an approved spec, visual baselines need approval, persisted formats need explicit review and scoring, credit or counting changes need Giovanni’s approval and a recorded decision.

<a id="pilot"></a>

## 5. Next pilot | one captain, one scorer, two devices

Use a disposable team on a laptop and a real phone. Give the captain an eligible test team and the scorer a separate standard account. Record the build, team and game identifiers, device, holder, last accepted event, connection state, displayed result and included game IDs at each checkpoint. Use a clean browser profile on the laptop for fresh reads. Run the takeover on a separate disposable game. **A green badge alone never passes a checkpoint.**

| Check | Observable pass criteria |
|---|---|
| 1. Invite and join | Captain opens the same Access view from Home, Teams and Account, saves three regulars and one call-up, issues a Scorer invitation and sees it pending. Phone distinguishes sign-in code from invite, previews team and role, confirms once and opens that team. Captain sees acceptance. Scorer can view the roster and cannot administer it. |
| 2. Schedule and start | Prepare two same-day games with distinct start times and different attendance. Phone identifies game one, sees the prepared order, sets Ann, Bo, Cy and Dee as today’s order and reloads before starting. The same team, order and plan return or are explicitly recoverable. Team and plan stay fixed. Start once. Laptop sees the same game, including the awaiting-first-play state. |
| 3. Lose connection | With four batters, walk Ann while online, wait for both devices, then disconnect the phone for over a minute. Strike out Bo, visit Teams, Roster, Stats and Account, use Back and tabs, refresh. Exactly one out, Ann on first, Cy due, one waiting play. Laptop still has the walk. After reconnect and a successful sync on both, both show exactly two plays and the same holder. |
| 4. Transfer normally | Before handoff, a separate laptop profile signed in as the scorer sees the phone as holder and cannot write. Release on the phone after acknowledgment. Claim as Captain on the laptop. Same runner, batter, game ID and plays. Original phone becomes read-only. |
| 5. Finish and review | Laptop walks Cy and ends 0–0 using a permitted reason on this test game. Phone already following updates to Final. Both show one tie and team on-base percentage .667 for two walks in three appearances, no pending credit. Open box, ordered plays and JSON from Completed and recent results. Restore the file in a separate offline test profile and compare IDs, plays and result. |
| 6. Doubleheader | Game two uses its own attendance. Preview the previous game and next eligible slot, toggle the call-up and add a new participant. Confirm order and bench. Start with a new ID. Reviewing game one must leave game two’s batter and runners unchanged. A typed player’s later reconciliation preserves the original book. |
| 7. Remove, discard, restore | Remove the phone’s clean game-one download. Team totals remain available online and offline coverage is explicit. Redownload deliberately. Captain discards for team. After sync, both lists, totals, old schedule link and fresh profile exclude it. Restore once and compare included IDs, record, rates and player totals. |
| 8. Force a conflict | On another game, go offline after two accepted plays. Phone records a strikeout. Captain takes over and walks the same batter. Reconnect. Visit the old Started link, Resume, Back and Account before resolving. Replay both exported files and verify the different third plays. Interrupt resolution once. Both versions remain recoverable and only one counts. The captain sees the last accepted play and the handover boundary. The returning scorer can identify their unaccepted play. |
| 9. Field and privacy checks | Repeat a prepared start after a cold offline launch and a wait beyond 30 seconds. The user can score locally with an explicit sharing state. Separately fail sign-in with a warmed offline app, start a guest game immediately, score, reload and export. Sign in to a namesake. It remains private until shared once. Sign out with a downloaded result open. A same-named device team reveals no shared metadata, even on refresh. |

Repeat viewing with the scorer temporarily demoted to Viewer after all pending work is safe. Results and play-by-play remain readable, scoring and team removal remain unavailable. Stop rollout on any lost play, cross-account disclosure, unexplained extra game, unauthorized action or mismatch after verified sync.

---

<a id="evidence"></a>

## Appendix A · Evidence and limits

### Scope and method

**Audited revision.** The supplied checkout was clean on `work` at `d6fd3cdbb47866896214d7013355f2e7e27e5899`, with older v0.9.6 guidance. I checked the remote ref and GitHub commit, then built a separate checkout of [`giovannijoe/ScoreKeeper` at `9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb`](https://github.com/giovannijoe/ScoreKeeper/commit/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb) on `deploy/development`. Its project-state file still names `2957340`. The [subsequent project state](https://github.com/giovannijoe/ScoreKeeper/blob/feature/v1.1-pilot-feedback/.kiro/steering/project-state.md) records the later development deployment, [run 51200257296](https://github.com/giovannijoe/ScoreKeeper/actions/runs/51200257296). D-72 and the opponent correction are in this tree. The package/build label still reports v1.0.0 in About and diagnostics. Use a build revision for pilot comparisons. See [project-state.md 4–10][ref1], [App.tsx 74–86][ref2], [App.tsx 1173][ref3] and [#51](https://github.com/giovannijoe/ScoreKeeper/issues/51).

**Intent.** Reviewed [AGENTS.md](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/AGENTS.md), project state, agent, cost, delivery, design, authorization and spec guidance, [project decisions](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/docs/project/decisions.md), [backlog](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/docs/project/backlog.md), [domain rules](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/docs/project/domain-rules.md), UX and cloud documentation, and [GitHub Issues](https://github.com/giovannijoe/ScoreKeeper/issues). The newer issue migration records D-74. The audited decisions run through D-72. Treat later issue proposals and the call-up draft separately from shipped behavior. In conflicts with older cloud notes, use the current authorization matrix and latest applicable database function, particularly for Scorer versus Co-Captain. D-40, D-47, D-48 and D-61 explain the current dashboard, launch, Access and game tabs. D-24–27, D-67–70 and D-72 constrain changes.

**Observed** means I exercised the built application in headless Chromium on loopback, using the repository’s HTTP simulator and fake gateway. **Code** means a path traced in the pinned source, including SQL, without claiming a live execution. **Reported** is existing pilot or issue evidence only. **Inference** is an interpretation or likely consequence. The source links are the evidence references. Abbreviated IDs below are synthetic. No project, issue, pilot or production record was changed.

- Node 24.22.3, clean dependency install, typecheck and Vite build passed with a chunk-size warning. Independent browser walkthroughs used isolated 1366 × 850 laptop and 390 × 844 mobile contexts, simulated sign-in codes, disposable games and network toggles. Service workers were normally blocked as in the browser fixtures, enabled and warmed for offline restart checks. I checked text and enabled states, dialogs, downloaded JSON, local active/library records, account bindings, conflict contents and simulator event counts.
- **18 targeted test files passed** with Node’s test runner. Three `tests/v08/library*.test.ts` files plus 15 in `tests/v09` covering the fake contract, navigation, permissions and properties, rolling lineup, drafts, scheduled plans, sync diagnostics, engine, operations and store, team actions and intent, game integrity and setup lineup. These passing tests did not cover the full sequence in E3.
- **Environment boundary.** No login to the live development service, no production instance identified under D-14, no live data inspection, no real email delivery or signup hook, no deployed database, row-level security or pgTAP run. No full browser/visual CI, physical touch, Safari, Android, storage eviction, or real simultaneous radio loss. The simulator can show client behavior and rejects some invalid operations. It cannot establish deployed database behavior. See [cloud-support.ts 6–47][ref4], [server.ts][ref5], [fakeGateway.ts 256–278][ref6].

**Evidence index** · [Team access and invitations](#e1) · [Discard controls](#e2) · [Conflict recovery](#e3) · [Sign-out exposure](#e4) · [Stale Final](#e5) · [Discard and restore](#e6) · [Local original](#e7) · [Starts](#e8) · [Participation](#e9) · [Back and export](#e10)

**Test key.** A was a laptop Captain who was also the accountable Owner and League Admin. S was a standard account with Scorer membership on a phone. B was a second phone profile signed into S’s account. V was a teammate, initially Viewer, changed through Co-Captain to non-Owner Captain for controlled comparisons. C and D were separate clean mobile profiles for A. L began as a guest then used S’s login. Z had a device team and later used S’s login. Primary cloud team Comets `05b12c3c…`, scheduled Hawks `d4f5346…`, then Owls. Separate simulations tested changes of team and date.

<a id="e1"></a>

### E1 · Find a team, invite and arrive at the right game

**Observed · Captain, online.** To manage members, A kept the same login, role, team ID, laptop, connection and synced team copy. No game was needed for the first three paths. The expectation was one dashboard with identical capabilities. Only the entry changed.

| Entry | Result | Explanation |
|---|---|---|
| Home → My Teams → Open | `#/teams/{id}/overview` · Overview, Roster, Games, Access | Dashboard. Saved lineups live inside Roster. |
| Global TEAMS → Edit | Same address and tabs | Useful second entrance. “Edit” opens Overview. |
| Account → Teams → Team access | `#/teams/{id}/access` · same four tabs, Access selected | Correct direct link under D-48. |
| Account → Teams you own → Open team | `#/teams` · Roster, Lineups, Games · no Access or Overview | Account passes an edit target to the directory. A distinct editor owns these tabs. |
| Directory → Upcoming | Schedule dialog, no editing, Access or stats link | Reduced version of the shared Games component. Useful if identified as a preview. |
| With a draft, Resume draft. With a game open, in-game Teams → Edit | Editor tabs again | Additional contexts. Draft resumes the local editor. The game directory has no dashboard callback. |

**Controlled variations.** V kept the same phone, team, online copy and Access address. Viewer and Co-Captain saw Overview while the hash still said Access. On promotion to Captain the tab appeared. The invite list omitted Captain. A as Owner could invite a Captain. S also saw Overview at that hash. On V’s now-authorized phone going offline, the tab remained and members failed to load. These are different from the editor case. A device team has no Access, and a team pending initial upload is intentionally treated as device-only on the dashboard. Account’s Team access shortcut has its own sync-status condition. For S, global View roster opened Overview, while the game version expanded a read-only roster inline.

**Code.** The dashboard condition is `teamCapabilities`. The directory editor, the dashboard and the Upcoming dialog reuse parts but have different parents. Account sets `teamFocus` or links directly to the hash. See [App.tsx 280–308][ref7], [App.tsx 358–373][ref8], [App.tsx 1026–1069][ref9], [App.tsx 1121][ref10], [Teams.tsx 105–116][ref11], [Teams.tsx 148–224][ref12], [TeamDashboard.tsx 202–210][ref13], [TeamDashboard.tsx 253–284][ref14], [Cloud.tsx 312–355][ref15], [Cloud.tsx 629–647][ref16].

**Observed · invite through start.** A created a Scorer invitation, manually relayed its one-time code in the test, and prepared Hawks. S used a separate email sign-in code, then Account → Join a team → Join → preview → Join this team. The team and role preview worked. Confirmation left S in Account and asserted the roster and games were on the device. Home → View schedule → team Games → Start scoring found Hawks. The invite instructions still say “ScoreKeeper”. There is no pending list to tell A whether the code was accepted, expired or replaced.

**Code and consequence.** Invitation acceptance awaits a sync attempt, with no check that the roster and games actually arrived. The database allows a qualifying open invitation for signup, ties acceptance to the email and revokes a previous open code when reissuing for the same email and team. The code is shown once, valid seven days. Show how to retry a failed join and how to replace an expired invitation. Show membership acceptance separately from download progress and link to the team immediately. Distinguish the email login code from the captain’s invitation. See [#44](https://github.com/giovannijoe/ScoreKeeper/issues/44), [Cloud.tsx 207–249][ref17], [Cloud.tsx 543–546][ref18], [Cloud.tsx 649–655][ref19], [SQL v090 17–23][ref20], [SQL v090 426–455][ref21], [SQL v096 313–405][ref22].

#### Permission checks behind the controls

| Authority | Should permit | Easy mistake |
|---|---|---|
| Viewer | Read this team, schedule, scores, stats and scorebooks | A disabled scoring menu does not remove read permission. Today the Started button requires scoring capability. |
| Scorer or above | Prepare today’s game-only order, start or claim when eligible, score as holder, add games by import | Membership alone does not own this game. Takeover requires Captain or the current scorer’s own account on another device. |
| Co-Captain or above | Also edit shared roster and presets, prepare/cancel schedules, reopen team Finals and discard for team | The current scoring user with Scorer or above can also discard that game. A Co-Captain cannot generally force another user off it. |
| Captain | Manage non-Captain members, take over, restore team games | Database role `owner` means Captain. It does not by itself make someone the accountable Owner. |
| Owner | Additionally manage Captains, transfer or delete the team | `teams.owned_by` supplies this separate fact. An Owner is also a Captain. |
| Account level | League Admin creates cloud teams within quota. App Admin administers the service. Standard accounts join teams. | None of these substitutes for a team role. Device teams have local actions and no membership. |

**New mismatch · Code.** The directory hides the entire creation form when a signed-in standard account’s cloud creation capability is false. Steering also allows this person to create device teams. Existing device teams, local import and hand-entered games remain practical alternatives. Separate “Create on this device” from “Create a shared team” and leave server eligibility intact. See [authorization.md 5–40][ref23], [permissions.ts 37–66][ref24], [Teams.tsx 186–218][ref25], [App.tsx 1069][ref26].

<a id="e2"></a>

### E2 · Discard the same Final from different places

**Observed.** The goal was to choose the scope of removal before changing any record. A kept the same Comets ID, Hawks ID, Captain/Owner role, holder laptop, connection and four-event Final. I cancelled prompts between paths. C repeated the route comparison within a clean downloaded copy of that Final using A’s account. The A-to-C comparison changes both device and copy history. It cannot isolate a device effect. I did not convert an acknowledged holder into a plain download on the same device. The upload flag and sync-list check in E5 identify the copy condition in source.

| Constant copy within each row | Score → Game ⋯ → Discard this game | Final → Return to games → Hawks → Discard game | HOME → STATS → Games → Hawks → Discard game |
|---|---|---|---|
| A · online, holder, acknowledged | Team first, Cancel then asks about this device | Same two prompts | Same two prompts |
| C · online, downloaded, read-only | Disabled. JSON still available. | Enabled. Generic permanent-sounding device prompt only. | Same local prompt |
| A · same clean copy taken offline | Tested removal offered device only, with connection explanation | No team action while offline by code | Same handler by code |
| V · one downloaded copy, role alone changed | Read-only guard by code | Stats comparison at right | Viewer → Co-Captain → Captain still got only device prompt |
| Separate live game · offline with one unsent play | Visible action was blocked by the handler | Same unsent/conflict guard by code | Same guard by code |

**Code.** One `discard()` handler. Game controls inherit the broad scoring lock. The saved box uses a general busy check. Team-wide removal additionally needs a row in the sync display list, role or scoring user, connection and no known pending/conflicting plays. The server checks role, current scorer **user** and expected version. A downloaded Captain can have permission while the UI lacks the row. A Viewer’s local removal is not a server permission escalation. Separate each allowed action and its explanation. Do not simply enable Game ⋯.

Sources · [GameControls.tsx 103–110][ref27], [StatsViews.tsx 44–65][ref28], [App.tsx 722–773][ref29], [App.tsx 860][ref30], [App.tsx 1183–1189][ref31], [gameIntegrity.ts 5–14][ref32], [SQL v094 295–345][ref33], [SQL v090 843–854][ref34]. E5 explains the missing row. E6 shows what actually changed after confirmation.

<a id="e3"></a>

### E3 · New critical finding | a schedule detour defeats conflict recovery

**Observed · one game, two people.** S expected a locally saved play to survive takeover and remain downloadable until a deliberate choice. A expected to continue from the last accepted play. BB means walk and K means strikeout.

| Step | Scorer’s phone S | Captain A and simulated team |
|---|---|---|
| Establish common history | Ann BB, Bo K. Return and reload showed one out, Ann on first, Cy due. | Two events accepted. |
| Disconnect S, record Cy K | Three local events, one waiting | Still two. A saw scoring on another device and confirmed takeover. |
| A records Cy BB, S reconnects | Conflict C4. Account → Download my version contained **BB K K**. | Three accepted events, **BB K BB**. No silent combination of the plays. |
| Before resolution S chooses team Games → Started → Hawks → Open game | No replacement prompt. Active and library copies became **BB K BB**. “Nothing was overwritten” remained. Download my version now contained **BB K BB**. The separate conflict record still had **BB K K**. | Team history unaffected. |
| A finishes by umpire decision, S syncs and chooses Use the cloud game | Automatic backup again had the captain’s third play. The conflict store was now empty. Only the earlier manual export verified the strikeout. | Four events including the end, 0–0 Final. |

**Code.** Home Resume uses the local copy. Started calls `latest()` then `openGame()`. Unlike Load newer copy, that path lacks the unsent/conflict guard. Opening checks access, binding and pending saves, but confirms only when changing IDs. The local transaction checks the expected revision and same account/team. The same ID can still contain different plays. Conflict export prefers current JSON over the preserved snapshot. Use cloud writes the checked download, adopts it and removes the conflict. These individually reasonable checks do not protect that branch through the whole sequence.

**Inference and containment.** Without the earlier manual download the scorer could lose the only accessible version of that strikeout. The server never accepted it. Guard every open, restore, duplicate-game shortcut, claim and replacement with the same identity, disposition and history check. Preserve the exact divergent version plus any later verified continuation. Confirm the local revision again at commit. Read-only previews must never write the working game. Test equal-length divergence explicitly. Export the stored branch even if the active one has changed. Keep recovery until the selected copy is verified and disposition is explicit.

**Code only.** Keep my game also prefers the current local log, replays it under a deterministic new ID and tries to discard the old one for Captain/Co-Captain. A Scorer can leave both counting. Keep both files identifiable and separate “save an alternate” from “publish another result”. This was not the button exercised in the table.

Sources · [App.tsx 78–86][ref35], [App.tsx 890–936][ref36], [App.tsx 1085][ref37], [persistence.ts 159–195][ref38], [scopedAccess.ts 60–87][ref39], [Cloud.tsx 531–540][ref40], [Cloud.tsx 557–575][ref41], [Cloud.tsx 604–614][ref42], [engine.ts 752–835][ref43], [engine.ts 890–894][ref44].

<a id="e4"></a>

### E4 · New critical finding | a locked scorebook still supplies a result

**Observed · Z, shared browser.** A device team named Comets (`2d40a335…`) existed before sign-in. After signing into S’s account I saw separate badges for the cloud and device teams. I opened the downloaded Hawks Final and signed out. Home said “Scorebook belongs to another account”. Global Stats was empty. Set up a new game → Manage teams & rosters → Edit the device Comets → Overview showed Hawks, the date, tie 0–0 and a 0–0–1 record. Games showed the saved result. It persisted after reload. A signed-out visitor should see only device-team data. The demonstrated exposure was summary metadata. I did not establish access to protected play details, a full export or a cloud mutation.

**Code.** The library shelf checks account and access. The team branch renders before the working-game lock and passes the raw current game to both `libraryGames` and the open-game summary. The dashboard matches by name. It can therefore add the restricted game back after filtering. Check access before providing any current game to any selector. Test different names, namesakes, sign-out, role loss, account switch, loading, refresh, derived totals and exports. Preserve the locked original for its authorized user.

Sources · [App.tsx 212–236][ref45], [App.tsx 327–341][ref46], [App.tsx 368–383][ref47], [App.tsx 1030–1063][ref48], [TeamDashboard.tsx 61–63][ref49], [TeamDashboard.tsx 95–116][ref50], [TeamDashboard.tsx 324–339][ref51], [library.ts 283–296][ref52], [persistence.ts 20–31][ref53], [scopedAccess.ts 39–64][ref54].

<a id="e5"></a>

### E5 · Same account, different device | the follower can stay live after Final

**Observed.** With S scoring Hawks, B used Home → Resume as the same user. It opened read-only with “you, on another device” and Take over. A used team Overview → Resume Scoring and saw the Scorer on another device. Both could tell someone else held the game once inside. The entry labels implied immediate scoring. By code, a different ordinary Scorer needs a handoff and a Viewer gets no Home Resume. On Owls, S used Game ⋯ → Switch scorer → Account → Hand off scoring after acknowledgment. A claimed it. Same game, Dee on first, Ann due, S read-only. Preserve that behavior.

**Observed · new stale Final case.** B left the two-event download open. At three team events B saw both Cloud Saved and Load newer copy. After A finalized at four, Sync now removed the update offer and scoring explanation. B showed Saved on this device, Home listed Unfinished with Resume and Stats counted one live game, no finished record and .500 on-base percentage. V had a Final, one tie and .667. The two-event view persisted through a later restore and sync. Another clean four-event download showed About claiming it was unlinked while Sync details identified the downloaded copy and four events on each side. The expectation was a current Final or an explicit stale warning. [#46](https://github.com/giovannijoe/ScoreKeeper/issues/46) understates the effect.

**Code.** A successful local save writes the working game and library transactionally. A separate binding records user, team and upload intent. Sync checks roles, pushes team changes, pending planned starts and games, then pulls. It wakes on reconnect and polls while visible. A receipt tracks accepted history. Pull caches team rows, skips discarded, hidden and zero-event games, skips a copy at least as long, and deliberately avoids overwriting an open game. This protects a writer. A clean follower still needs an update path.

The displayed game list consists of assignments or acknowledged copies plus eligible remote live games. Ordinary downloads use `upload: false`. Without an assignment or receipt, a remote live row can report Cloud Saved with no local event count to compare. At Final the extra live row disappears. The header, About, Account, Game info, update control and discard UI lose facts that diagnostics can still see. An empty “Games in the cloud” list is therefore weak evidence of upload failure. Diagnostics can even recommend loading a newer open copy after the control has disappeared. See [diagnostics.ts 45–63](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/diagnostics.ts#L45-L63). Version zero can also trigger the duplicate warning while absent from the live list.

**Sources** · [App.tsx 311–342][ref55], [App.tsx 870–887][ref56], [App.tsx 1085][ref37], [Cloud.tsx 48–102][ref57], [Cloud.tsx 145–163][ref58], [Cloud.tsx 616–627][ref59], [SyncDetails.tsx 24–40][ref60], [persistence.ts 20–31][ref53], [engine.ts 170–199][ref61], [engine.ts 296–312][ref62], [engine.ts 474–528][ref63], [engine.ts 553–611][ref64], [engine.ts 655–705][ref65], [gameIntegrity.ts 15–22][ref66], [operations.ts 91–156][ref67], [SQL v094 265–323][ref68], [SQL v110 45–65][ref69].

<a id="e6"></a>

### E6 · Remove, discard and restore | one server row, several local results

**Observed · online, same Hawks ID.** Tested before adding the private Foxes game to the team. The old link was the saved `#/teams/{id}/games` address followed by its existing Started → Open game button. There is no independent game permalink to test in this build. Expected device removal to affect one copy, team discard to exclude the result everywhere on sync, and restore to return it once.

| Action | Team and captain | Other device results after sync |
|---|---|---|
| C removed its clean download from Stats | A retained the Final | C showed no counted game. Started → Open game repopulated it and counted one tie again. |
| A discarded for team | A’s active slot cleared to Setup. Team result gone. Captain Access listed the discarded game. | V and C retained the downloaded Final and counted one tie, .667. Current confirmation explicitly says teammates with copies must remove them. |
| D signed in fresh as A after discard | Same account as A, same discarded server state | Initially empty Stats. Old schedule path opened the Final and Stats then counted one tie, .667. A still saw Discarded. This was local reappearance, **no team restore**. |
| C removed the copy again. A used Access → Discarded games → Restore | A counted one Final again | V counted one. C stayed empty with its separate device hide. B still counted the stale live version from E5. |

**Code.** The device command removes the local library record and clears the working slot if applicable. A separate user/device preference suppresses normal downloads. The preference write follows deletion and its error is ignored, so failure between the two could make a removed copy return on sync even without the schedule shortcut. This failure mode is inferred. Team discard sets a server marker and also removes the caller’s copy. Normal pulls skip that row without excluding already stored games from calculations. Restore clears the team marker and the caller’s hide. A plan remains Started, with its original lineup and no edit menu. Its open handler reads a cached cloud row without the normal discarded/hidden checks. A device-only scheduled game on Z also offered this cloud-dependent shortcut. It asked for sync even though the local game was still available via Score.

**New capacity risk · Code, untested at limit.** Upcoming is sorted by date and time and filters by state, with no lower date bound. Old unstarted plans can crowd out today’s first five. The SQL create check counts **all 200 schedule rows** for a team, including started and soft-deleted rows. Started rows reject ordinary edits. Investigate archive/quota behavior before multi-season use. Hiding old cards alone will not free quota.

Sources · [#47](https://github.com/giovannijoe/ScoreKeeper/issues/47), [#48](https://github.com/giovannijoe/ScoreKeeper/issues/48), [Teams.tsx 329–369][ref70], [teams.ts 154–161][ref71], [App.tsx 738–766][ref72], [App.tsx 928–936][ref73], [persistence.ts 246–262][ref74], [syncStore.ts 115–123][ref75], [engine.ts 479–491][ref76], [engine.ts 890–929][ref77], [model.ts 172][ref78], [SQL v095 92–105][ref79].

<a id="e7"></a>

### E7 · Sign-in after local scoring | the name is doing the work of an ID

**Observed · L, warmed phone, offline.** Requesting a sign-in code failed. I entered Comets by hand, started against Local Foxes (`2868b16…`), walked Mike and reloaded offline. Mike was still on first, Giovanni due. I finished 0–0, reconnected and signed into S’s account. The original kept its ID and had no cloud binding. It did not upload on sign-in. This is a useful privacy default. On Z, Home distinguished a shared team from its device namesake. Setup offered just “Comets · 4 active” and “Comets · 3 active”. The counts could be identical.

| View before explicit sharing | What it counted |
|---|---|
| L → cloud Comets Overview and season | Hawks plus private Foxes, two ties and .750 on-base percentage |
| A → Comets on laptop | Hawks only, one tie and .667 |
| L → Account → Games in the cloud | Could report no games despite a downloaded Final. Neither this list nor Overview proved Foxes was shared. |

**Observed · trying to share the original.** L downloaded Foxes JSON from Stats → Games. On the team dashboard, Games → Import games skipped that same Final as “the game in progress”, zero linked. After opening Hawks through Started and accepting the switch, Foxes was still in the library. Importing the identical file now added zero new games and linked one. After sync V received Foxes with the same ID. The hidden variable was whether the Final occupied the working slot. Avoid this workaround in the field because opening another game can replace local work.

**Code.** A new game selected for a shared team acquires a binding. A typed team name does not. D-67 makes dashboard import target that team, while Stats offers eligible teams or a device-only choice. A readable, unbound, inactive game can be linked. Already differently bound games cannot be reassigned this way. Restore / open JSON replaces or resumes a working copy subject to checks. It is not a command to publish to a chosen team. Teams JSON imports local roster data. Account → Put this team in the cloud creates a shared team for an eligible creator and does not reconcile two existing teams by name.

**Why counts differ · Code.** The dashboard filters by normalized name and selects the year from its latest game, then next plan, then current year. Team Games also compares text, with slightly different normalization. Stats groups by normalized name plus game-date year even where a team ID is available. The directory supplies the local saved list. Global Stats uses the filtered shelf. Game Stats overlays current memory by ID. Dashboard adds the current game separately. The namesake case was observed. Splitting history after a rename is inferred. D-70’s verified **player** grouping does not fix **game** membership.

- Record and runs use Finals. Game count, batting and rates can include live games. Pending credit contributes what is known. Last 5 limits games before totals. Search, minimum appearances, women and Exclude Call-ups filter player rows after team totals. A season CSV recomputes the unfiltered season. Label the export’s scope.
- Ordering uses game date, local save time then game ID, with current memory first on date ties. Different save or download order can change a Last 5 boundary. Prefer a shared game-day sequence with deterministic ties. Show the contributing games and filters before diagnosing a scoring defect.

Sources · [Setup.tsx 147–162][ref80], [App.tsx 374–395][ref81], [App.tsx 550–581][ref82], [App.tsx 638–677][ref83], [App.tsx 779–815][ref84], [persistence.ts 267–307][ref85], [engine.ts 633–654][ref86], [TeamDashboard.tsx 95–116][ref50], [StatsViews.tsx 44–75][ref87], [StatsViews.tsx 99–154][ref88], [library.ts 62–78][ref89], [library.ts 102–166][ref90], [library.ts 266–297][ref91].

<a id="e8"></a>

### E8 · New start risks | online identity drift and offline access

**Observed.** Expected one confirmed plan to produce one discoverable game regardless of interruptions. In two additional clean simulations A created a 29 December Comets plan against TestOwls. Each experiment changed only one setup field. A fresh phone using the same login checked the outcome.

| Variation | Laptop result | Other device |
|---|---|---|
| Change Playing for to Falcons | Original scheduled rules stayed visible. Start and one K produced a Falcons game marked Cloud Saved. No explicit detach decision. On the Comets page the header still identified Falcons. | Comets @ TestOwls was still scheduled with Start available. Falcons @ TestOwls appeared unfinished. |
| Keep Comets, change date to 30 December | Start reported a link failure with INVALID. After a K, Cloud Saved replaced the warning. | Comets had both an unstarted plan on the 29th and a live game on the 30th. |

**Code.** Setup retains the plan ID and pinned profile while team, opponent, date and side remain editable. Start persists the game with the selected team, then looks for the plan on that team. The schedule command requires the original side, date and opponent. Game upload can succeed independently. Sharing one game with the unintended team and starting another from the original card are real risks even with valid permissions. Pin identity, permit game-day lineup changes and provide an explicit edit-plan or detach action. A failed link needs a persistent repair task.

**Observed · offline phone, S.** A recently connected scorer started Breakers offline, walked a player, reloaded from the warmed app and reconnected. The same game ID linked and the team received one event. A cached offline launch could offer Start, yet reject the final step as read-only. In a separate timed attempt, after 35 seconds offline Start was rejected. Reconnecting and retrying succeeded. Once live, an offline K on Hawks persisted and uploaded on reconnect. The observed limit applied to starting a shared game. Scoring an existing game continued offline.

**Code.** The dashboard uses stored membership for capabilities. New scoring for an established team also needs an engine role checked live within the 30-second polling window. Cold engines start without that check. Stored editing roles can stage roster changes under a different check. This conflicts with the offline expectation in [requirement 21.4](https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/.kiro/specs/v0.9.6-auth-ia-redesign/requirements.md#L340-L349). Preserve local work under last-known authorized scope, mark a provisional start and revalidate before publishing. If access cannot be used, offer independent device scoring without copying restricted roster data. A plan already started elsewhere must preserve the competing local log for review.

Sources · [Setup.tsx 72–82][ref92], [Setup.tsx 108–111][ref93], [Setup.tsx 147–158][ref94], [App.tsx 539–581][ref95], [App.tsx 940–956][ref96], [engine.ts 88][ref97], [engine.ts 222–271][ref98], [engine.ts 334–366][ref99], [engine.ts 709–736][ref100], [SQL v095 126–188][ref101].

<a id="e9"></a>

### E9 · Roster, game-day changes and the second game

**Observed and code.** The goal was to keep the right people in today’s order through a refresh, a roster change and a second start. Four different things are described as saving or reusing a lineup.

| Object and path | What survived | Risk and recommendation |
|---|---|---|
| A → Roster → add Dee as call-up → reload → Resume draft | The roster draft survived. Saving Hawks in the draft’s Games section committed Dee too. | Drafts are local, keyed by account and team, with a baseline and stale-write check. D-68 deliberately commits the entire draft on Save scheduled game or Cancel game. Preview all pending changes immediately. Split the save boundary only with approval. |
| A → Games → Edit game and lineup | The plan contains its own order, bench, absences and pinned rules. Nested edits before Save scheduled game are component state by code. | Distinguish changes to the plan from defaults and today’s scorebook. Make unsaved state visible before leaving. |
| S → Owls setup → Lineup → add FieldOnly offline | The row survived reconnect and a team update in this run. Refresh left the lineup address but showed sample players such as Mike. The prepared selection and edit were gone from the form. | The mounted form survives ordinary navigation. Refresh, account change or remount can lose it. Recover a local draft keyed by account, scope, team, plan and baseline version. Offer review when the roster changed. Never substitute sample players for a lost team draft. |
| A returning user → Start Quick Game | Code remembers a team, lineup choice and settings. The current preset or default is resolved again. With no saved order, active players bat. A later active addition outside a saved order starts on the bench. | This does not reconstruct the last game’s changed attendance or final order. Label the source and show changes. |

**Observed · same day, changed call-ups.** Owls was prepared with three batters. Dee, in Hawks, appeared under Not attending today. Rolling with only three eligible put Ann first. Putting Dee back with Bat and rolling brought Dee to the top, the next eligible returning player. A new typed Em followed the returning players. The actual game started with five, while Started still described the three-person plan. On L, the same preparation had no eligible returning players after the more recent, private Comets Final. The app could pick the local namesake as its source.

**Code.** Scheduled setup loads active players in the plan. Omitted active players are available under Not attending. “Reset to saved lineup” resolves the saved preset or team default and can replace the prepared order. Rolling selects the latest eligible Final through the selected date using the last recorded event time on date ties. A known binding wins, but an unbound name match still qualifies. Replay supplies the cursor, final occupant or returning starter, availability and order. New batters follow. Show the source game and time, preview included and omitted players, let the scorer choose another verified Final and distinguish Reset to plan from Load team default. A later correction could change which Final sorts last.

**Participation risks · Code and reported.** A typed player can be added to the roster from Setup with the same ID by an editor. A separately created roster player can have a different ID. Season lines use verified team/player IDs and unambiguous imported aliases, otherwise normalized name and number. A match uses the roster’s current call-up status. An unmatched typed player may escape Exclude Call-ups. The game box maps the whole game roster including unused bench. Season games played use a plate appearance, run or pending credit. A courtesy-run appearance alone can display without adding a game played. Those are different questions. Keep the lineup intact and distinguish “on bench” from “played”.

An absent batter under an auto-out rule has a prominent out action and secondary text pointing to Manage lineup. A late arrival who never made the game roster is absent from substitution candidates. Updating the team mid-game cannot add a participant to the live snapshot. A team-only absent out adds an out without creating pending player credit. The normal credit resolver cannot repair that later. Make availability easy to change before confirming an out. Assess later corrections through append-only replay, including inning effects.

Sources · [#45](https://github.com/giovannijoe/ScoreKeeper/issues/45), [#49](https://github.com/giovannijoe/ScoreKeeper/issues/49), [#50](https://github.com/giovannijoe/ScoreKeeper/issues/50), [#54](https://github.com/giovannijoe/ScoreKeeper/issues/54), [#56](https://github.com/giovannijoe/ScoreKeeper/issues/56), [#57](https://github.com/giovannijoe/ScoreKeeper/issues/57), [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58), [rosterDrafts.ts 7–63][ref102], [TeamDashboard.tsx 118–145][ref103], [TeamDashboard.tsx 194–200][ref104], [Teams.tsx 377–420][ref105], [ScheduledGame.tsx 16–33][ref106], [App.tsx 212–225][ref107], [App.tsx 431–439][ref108], [App.tsx 928–957][ref109], [App.tsx 1140–1142][ref110], [Setup.tsx 58–98][ref111], [Setup.tsx 159–220][ref112], [Setup.tsx 262–270][ref113], [teams.ts 105–120][ref114], [quickSetup.ts 35–47][ref115], [rollingLineup.ts 11–55][ref116], [boxScore.ts 33–49][ref117], [library.ts 102–155][ref118], [Scoring.tsx 173–185][ref119], [LineupManager.tsx 63–100][ref120], [engine.ts 522–545][ref121].

<a id="e10"></a>

### E10 · Leaving and returning | which game will this action use?

**Observed · S, Hawks live.** During offline scoring I visited Teams → View roster, used browser Back to return to Score and reached season stats through More. The read-only team roster did not alter the game. From the game’s Teams directory, the season link switched to global Stats and browser Back returned to the directory. The Score avatar opened Account without the game tabs. Its Back went to More. Using Score and reloading after reconnect preserved the saved strikeout, runner, batter and team. In a separate guest game, refreshing during review of a single returned to the last confirmed walk. No unconfirmed hit was recorded. Preserve the safe boundary and label unfinished work.

**Observed · A, Owls live.** More → Season stats & past games → Games → Hawks displayed the saved Hawks box. Selecting Scorebook then showed Dee’s walk in **Owls**. The Game ⋯ JSON contained Owls and was named `diamond-ledger-v0.5-backup.json`. The saved box’s own Download JSON backup used the selected result and a date/opponent filename. A second device could use Started → Open game → Scorebook to see Hawks, but this installed it as the working game. A Viewer cannot rely on that path. Use read-only play-by-play and restorable JSON beside every authorized result. Label CSV as a report. Include a short game ID or game number in filenames to distinguish a doubleheader.

**Code.** Game tabs point to the working slot. Stats keeps selected season, tab, opened game and filters inside the component. Opening a box unmounts the list. All games returns inside Stats, and browser Back can return directly to the directory. Team → Games uses global Stats without passing the team. In-game More uses game Stats with More selected. Final → Return to games selects the Games subtab temporarily. Home and dashboard recents are static. Overview chooses Resume before Start, Prepare, Schedule and Summary as applicable. A stale unfinished game can displace today’s plan. The header can simultaneously show the working game’s team and status above another team’s dashboard. With no readable working game, the badge instead summarizes the account’s teams. It cannot certify the open form. Even View Game Summary uses the working-slot resume path. The user needs a deliberate distinction between viewing and resuming. The in-game Book, Score and More still act on the working game even when a different team has been visited. Display its matchup on the return action.

**Corrections · Code.** Final’s “Reopen / undo latest” attempts an undo event. Game info → Reopen this game asks the server to unlock the Final for scoring, restricted to Captain and Co-Captain. The holder can append permitted corrections that keep it Final under D-27 and D-72. A missing display row also hides the server reopen entry. Keep undo, a reasoned correction, server reopen and administrative restore separate. The pending-credit notice should link to that game’s Scorebook with permission-aware next steps.

Sources · [#55](https://github.com/giovannijoe/ScoreKeeper/issues/55), [appRoute.ts 1–70][ref122], [useAppRoute.ts 5–24][ref123], [BottomNav.tsx 20–40][ref124], [Home.tsx 33–106][ref125], [teamActions.ts 120–148][ref126], [teamActions.ts 190–219][ref127], [App.tsx 345–355][ref128], [App.tsx 384–399][ref129], [App.tsx 1006–1053][ref130], [App.tsx 1080–1085][ref131], [App.tsx 1104–1145][ref132], [StatsViews.tsx 44–76][ref133], [BoxScore.tsx 13–43][ref134], [GameEnding.tsx 48–63][ref135], [SQL v094 532–551][ref136], [SQL v110 162–173][ref137].

### Pilot claims still open

| Evidence | What remains unknown |
|---|---|
| [#59](https://github.com/giovannijoe/ScoreKeeper/issues/59) / [#62](https://github.com/giovannijoe/ScoreKeeper/issues/62) · JF-2 | “The cloud cannot be reached” while Sync worked did not recur. “Use the cloud game” completed here with the E3 backup defect. Preserve the request for exact errors and HTTP detail on iPad Safari, MacBook and S24. No basis to conclude the reported fetch ordering caused either issue. |
| [#60](https://github.com/giovannijoe/ScoreKeeper/issues/60) / [#63](https://github.com/giovannijoe/ScoreKeeper/issues/63) · JF-4 | Reconnect alone did not clear the tested lineup. Refresh did. The older removed-preset and default-lineup audit evidence and the Keep my team loss warning were not verified against the pilot database. |
| [#43](https://github.com/giovannijoe/ScoreKeeper/issues/43) / [#37](https://github.com/giovannijoe/ScoreKeeper/issues/37) | Lost Resume tap during status-strip movement and a takeover test timeout are reported separately. The issue cites trace evidence for movement. Neither timing failure was independently reproduced. Avoid treating a delayed tap as proof of a navigation bug. |
| [#51](https://github.com/giovannijoe/ScoreKeeper/issues/51) / [#52](https://github.com/giovannijoe/ScoreKeeper/issues/52), [#56](https://github.com/giovannijoe/ScoreKeeper/issues/56) / [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58), [#61](https://github.com/giovannijoe/ScoreKeeper/issues/61) | The correction control exists. Repeated taps as the historical cause, individual player alias repairs, manual plan cleanup and the disposition of specific pilot duplicates remain unverified. [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58) describes a later draft and reserved D-73, outside this audited build. |

Other untested cases include two devices starting one plan at the exact same time, mixed client versions, server or storage failure during conflict resolution, revocation during an offline scoring session, full restore of each exported branch on real devices, ownership transfer, the 200-plan limit, archived tournaments and long-running multi-season migrations. The two-device checks in section 5 are proposed acceptance criteria for a future pilot.

[ref1]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/.kiro/steering/project-state.md#L4-L10
[ref2]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L74-L86
[ref3]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1173
[ref4]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/tests/browser/cloud-support.ts#L6-L47
[ref5]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/tests/cloud-sim/server.ts
[ref6]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/fakeGateway.ts#L256-L278
[ref7]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L280-L308
[ref8]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L358-L373
[ref9]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1026-L1069
[ref10]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1121
[ref11]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Teams.tsx#L105-L116
[ref12]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Teams.tsx#L148-L224
[ref13]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L202-L210
[ref14]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L253-L284
[ref15]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L312-L355
[ref16]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L629-L647
[ref17]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L207-L249
[ref18]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L543-L546
[ref19]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L649-L655
[ref20]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261129000300_v090_signup_hook.sql#L17-L23
[ref21]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261129000200_v090_functions.sql#L426-L455
[ref22]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261216000100_v096_league_admin_ownership.sql#L313-L405
[ref23]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/.kiro/steering/authorization.md#L5-L40
[ref24]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/permissions.ts#L37-L66
[ref25]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Teams.tsx#L186-L218
[ref26]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1069
[ref27]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/GameControls.tsx#L103-L110
[ref28]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/StatsViews.tsx#L44-L65
[ref29]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L722-L773
[ref30]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L860
[ref31]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1183-L1189
[ref32]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/gameIntegrity.ts#L5-L14
[ref33]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261212000100_v094_roles_and_game_integrity.sql#L295-L345
[ref34]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261129000200_v090_functions.sql#L843-L854
[ref35]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L78-L86
[ref36]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L890-L936
[ref37]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1085
[ref38]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/persistence.ts#L159-L195
[ref39]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/scopedAccess.ts#L60-L87
[ref40]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L531-L540
[ref41]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L557-L575
[ref42]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L604-L614
[ref43]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L752-L835
[ref44]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L890-L894
[ref45]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L212-L236
[ref46]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L327-L341
[ref47]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L368-L383
[ref48]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1030-L1063
[ref49]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L61-L63
[ref50]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L95-L116
[ref51]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L324-L339
[ref52]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/library.ts#L283-L296
[ref53]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/persistence.ts#L20-L31
[ref54]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/scopedAccess.ts#L39-L64
[ref55]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L311-L342
[ref56]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L870-L887
[ref57]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L48-L102
[ref58]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L145-L163
[ref59]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Cloud.tsx#L616-L627
[ref60]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/SyncDetails.tsx#L24-L40
[ref61]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L170-L199
[ref62]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L296-L312
[ref63]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L474-L528
[ref64]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L553-L611
[ref65]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L655-L705
[ref66]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/gameIntegrity.ts#L15-L22
[ref67]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/operations.ts#L91-L156
[ref68]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261212000100_v094_roles_and_game_integrity.sql#L265-L323
[ref69]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261222000100_v110_opponent_run_correction.sql#L45-L65
[ref70]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Teams.tsx#L329-L369
[ref71]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/teams.ts#L154-L161
[ref72]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L738-L766
[ref73]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L928-L936
[ref74]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/persistence.ts#L246-L262
[ref75]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/syncStore.ts#L115-L123
[ref76]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L479-L491
[ref77]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L890-L929
[ref78]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/model.ts#L172
[ref79]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261214000100_v095_scheduling_admin.sql#L92-L105
[ref80]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L147-L162
[ref81]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L374-L395
[ref82]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L550-L581
[ref83]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L638-L677
[ref84]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L779-L815
[ref85]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/persistence.ts#L267-L307
[ref86]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L633-L654
[ref87]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/StatsViews.tsx#L44-L75
[ref88]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/StatsViews.tsx#L99-L154
[ref89]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/library.ts#L62-L78
[ref90]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/library.ts#L102-L166
[ref91]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/library.ts#L266-L297
[ref92]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L72-L82
[ref93]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L108-L111
[ref94]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L147-L158
[ref95]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L539-L581
[ref96]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L940-L956
[ref97]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L88
[ref98]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L222-L271
[ref99]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L334-L366
[ref100]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/sync/engine.ts#L709-L736
[ref101]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261214000100_v095_scheduling_admin.sql#L126-L188
[ref102]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/storage/rosterDrafts.ts#L7-L63
[ref103]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L118-L145
[ref104]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/TeamDashboard.tsx#L194-L200
[ref105]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Teams.tsx#L377-L420
[ref106]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/ScheduledGame.tsx#L16-L33
[ref107]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L212-L225
[ref108]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L431-L439
[ref109]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L928-L957
[ref110]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1140-L1142
[ref111]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L58-L98
[ref112]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L159-L220
[ref113]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Setup.tsx#L262-L270
[ref114]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/teams.ts#L105-L120
[ref115]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/quickSetup.ts#L35-L47
[ref116]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/rollingLineup.ts#L11-L55
[ref117]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/boxScore.ts#L33-L49
[ref118]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/library.ts#L102-L155
[ref119]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Scoring.tsx#L173-L185
[ref120]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/LineupManager.tsx#L63-L100
[ref121]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/engine.ts#L522-L545
[ref122]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/appRoute.ts#L1-L70
[ref123]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/useAppRoute.ts#L5-L24
[ref124]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/BottomNav.tsx#L20-L40
[ref125]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/Home.tsx#L33-L106
[ref126]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/teamActions.ts#L120-L148
[ref127]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/domain/teamActions.ts#L190-L219
[ref128]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L345-L355
[ref129]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L384-L399
[ref130]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1006-L1053
[ref131]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1080-L1085
[ref132]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/App.tsx#L1104-L1145
[ref133]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/StatsViews.tsx#L44-L76
[ref134]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/BoxScore.tsx#L13-L43
[ref135]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/src/components/GameEnding.tsx#L48-L63
[ref136]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261212000100_v094_roles_and_game_integrity.sql#L532-L551
[ref137]: https://github.com/giovannijoe/ScoreKeeper/blob/9c73f7618bdb8ad226b2c27feba1ae02aa63e4fb/supabase/migrations/20261222000100_v110_opponent_run_correction.sql#L162-L173

---

<a id="decisions"></a>

## Decisions that need product judgment

1. **Which games belong in the team season?** Use verified team ID and game-date year. Count one accepted history per game, keep current live/Final counting rules, and separate unlinked historical games until reviewed. Approve a comparison of old and new totals before migration.
2. **What does removing a copy promise?** Let Remove download free storage and preserve the team listing. Let team discard hide the result everywhere after sync, retain recoverable copies and preserve a separate local download preference through Captain restore. Keep D-25 permissions.
3. **Who decides which conflicting history becomes official?** Keep the last accepted game official by default. Let scorers preserve and submit alternatives privately. Require a Captain to select a different official result with a reason. Preserve both histories and avoid counting both during review.
4. **How far should offline authority extend?** Allow a provisional local start from a previously verified team while disconnected. Require fresh membership and scoring checks before sharing. If access is lost, keep the work locked for authorized recovery. Preserve immediate independent guest scoring.
5. **When should launch return straight to Score?** Narrow D-47 to an unfinished game being scored here. Otherwise open signed-in Home with a direct link to follow or review. Keep deliberate deep links and the guest path.
6. **What should saving a schedule publish?** Ultimately limit it to the plan and explicitly acknowledged roster dependencies. Until D-68 is revised, show exactly which other draft edits will be committed by saving or cancelling the plan.
7. **Which participation changes warrant new scoring rules?** Prioritize the existing availability action, approve [#45](https://github.com/giovannijoe/ScoreKeeper/issues/45)’s bounded first-turn changes for specification, and require explicit decisions on later team-only out corrections and adding an unrostered player. Preserve historical event credit and adopt [#58](https://github.com/giovannijoe/ScoreKeeper/issues/58)’s game-time call-up record with reviewable matching before changing player totals.
