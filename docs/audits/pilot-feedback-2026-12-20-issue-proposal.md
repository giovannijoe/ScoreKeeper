# Pilot feedback 2026-12-20: proposed GitHub issue update

Status: approved by Giovanni and applied on 2026-12-24 as issues #68 to #88, with the corrections in section 5. The issues are now the source of truth; sections 1 to 4 record the proposal as approved.

Source: "Diamond Ledger | Pilot feedback" (two league games on 2026-12-20 and the follow-up review), compared with
`giovannijoe/ScoreKeeper` issues #29 to #65 and the "Diamond Ledger" Project (#1) as read on 2026-12-23, and with
`docs/audits/information-architecture-audit.md` (`682e479`, advisory; its IA-, C-, K- and Q- IDs are local to the audit).

Conventions applied (D-74, `.kiro/steering/project-management.md` on `docs/github-issues-migration`):

- No new B-, JF-, Q- or E- IDs. New issues are cited by number; the Legacy ID field stays empty.
- Each issue has one `type:` label, its `area:` labels and any `gate:` labels, and is added to the Project with Status, Priority and Size.
- The milestone is left unset on every new issue. Giovanni schedules. "v1.1 candidate" in a Schedule note now means a candidate for v1.2.0 (`feature/v1.2.0`), since v1.1.0 closed without these items.
- Issues are public: game IDs by short prefix only, no personal details beyond what Git already holds.
- `N1` to `N21` below are placeholders for the issue numbers GitHub assigns.

## 1. Classification

| Pilot feedback item | Verdict | Issue |
|---|---|---|
| Local and cloud teams look alike | New (audit IA-01, IA-02) | N1, N2 |
| Team dashboard hidden behind Edit | New (IA-07, IA-14) | N3 |
| Team dashboard differs by route | New, same cause as above (two team screens) | N3 |
| Home and Teams overlap; duplicate Quick links | New | N4 (Home's purpose goes to N3) |
| Teams loses the live game's context | New (IA-08) | N5 |
| Roster closes after about 30 seconds | New bug | N6 |
| Invitation code awkward on a phone | New. Server already strips leading and trailing spaces; other pasted whitespace is not stripped | N7, N8 (related #44) |
| Roll Previous Lineup produced an unexpected order | New | N9 |
| Saved lineups include absent players | New design; the box-score symptom is #54 | N10 |
| ROE still appears under League rules | New | N11 |
| iPhone keyboard felt intrusive | New evidence request | N12 |
| Advanced runner screen takes too much scrolling | New | N13 |
| Bases loaded: review the whole play at a glance | New | N14 |
| A late batter could not be moved down | **Duplicate** of #45 (B-221) | Comment on #45 |
| Undo could not fix an older play ("one out, two outcomes") | **Duplicate** of #50 (B-226); prevention is #49 (B-225) | Comments on #49, #50 |
| A local game needs an obvious JSON export | **Duplicate** of #55 (B-230), small enhancement | Comment on #55 |
| Finding the play-by-play was difficult | New (IA-05, K2) | N15 |
| Old test games reappeared after clearing Chrome data | New investigation | N16 (related #47, #48) |
| Discard changes depending on the route | Partly #46 (B-222); the Game panel and post-game box score cases are new | N17, comment on #46 |
| Discarded games buried under Access | New | N18, N19 |
| Condensed box score includes unnecessary rows | Bench rows are #54 (B-229), enhanced; the breakdown dropdown is new | Comment on #54, N20 |
| A calendar year may split a winter season | New; confirmed in code | N21 |

Existing issues the feedback does not touch keep their current fields.

## 2. Updates to existing issues

No label, field or milestone changes are proposed on existing issues. Only comments and relationships.

| Issue | Change |
|---|---|
| #45 (B-221) | Comment: the pilot feedback confirms the need ("Allow an eligible player to move down the order during a game without having to declare him unavailable"). No scope change. |
| #49 (B-225) | Comment: the pilot feedback's "one out, two different statistical outcomes" is this case. #49 prevents it at the moment it happens. |
| #50 (B-226) | Comment: the pilot asks to "correct that specific play and the batter's statistics while preserving the out, score and later plays", which is option (A). Recommend (A) when Giovanni decides. |
| #55 (B-230) | Comment adding two acceptance criteria: the game file action has one label and one file name on every path (today "Save game file (JSON)" under Game ⋯ and "Download JSON backup" in Stats → Games); the export notes say which file restores a game. Related: N15 (Game page), which may become its single home. |
| #54 (B-229) | Comment adding acceptance criteria: an unused bench player is left out; a pinch runner who entered stays listed even with all zeroes, marked as a substitute; a courtesy runner is shown as a courtesy runner, not as a substitute, and is listed only if the box score already shows courtesy runs. Display only. |
| #46 (B-222) | Comment: the pilot saw Discard differ by route under one login; the route-specific gating is N17. |
| #47 (B-223) | Comment and relationship: make #47 a sub-issue of N1. The audit (5.4) recommends landing its sync rule as part of the team-games read model, not on top of name matching. |
| #48 (B-224) | Comment: possibly related to N16 (games returning). |
| #44 (B-220) | Relationship: related to N8 (invitation link or shorter code). |
| #56 (B-231), #58 (B-233) | Relationship: related to N9 and N10 (call-ups carried between games). |

## 3. New issues

Body template, matching the migrated issues without the legacy lines:

```
**Type:** <Type> · **Size:** <Size>
**Schedule when:** <Schedule note>
### Description
### Acceptance criteria
### References
- Source: pilot feedback 2026-12-20, section "<section>"
```

### N1. A cloud team's games and statistics come from the team's cloud list, not from same-name copies

- Labels: `type:design`, `area:sync`, `area:stats`, `gate:needs-decision`
- Project: Status **Needs decision**, Priority **P1**, Size **L**, Decision refs: D-67, D-70; Schedule note: "Unblocks N2, N9, #46, #47, #48; Giovanni to decide (audit K1, Q1)"
- Description: The pilot's largest obstacle was using one team across devices. Each device counts the games it holds, matched by team name (`library.ts:70` `seasonKey`, `TeamDashboard.tsx`, `teamActions.ts`, `rollingLineup` source). Proposed (audit K1): a cloud team's games are the games the cloud lists for its team ID and does not mark discarded, plus this device's not-yet-uploaded games for that team ID. Name matching stays for device-only teams and guests. Changes what Stats counts, so it needs Giovanni's approval and a D- entry. No server or stored-format change expected.
- Acceptance: two devices signed in to the same team show the same record, game count and season lines after sync; a device's unsent plays still count offline, with a visible note; guest statistics do not change.
- Sub-issues: #47.

### N2. Show where each team and game is saved, and offer to add a device-only game to its cloud team

- Labels: `type:finding`, `area:sync`, `area:ui`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P1**, Size **M**, Decision refs: D-58, D-67; Schedule note: "After N1"
- Description: After a failed sign-in a scorer started locally; after signing in there were two teams named IHT/FT and it was unclear which one held the game or whether another device could see it (audit IA-02; the Raccoons game, #55). Proposed: team lists, "Playing for" and game lists label a device-only team or game "On this device only"; when a device-only game matches a cloud team the account can score for, offer an explicit, confirmed "Add this game to <team>" that names who will see it (audit Q2; extends D-67, including the game that is open).
- Acceptance: a device-only team with a cloud team's name is distinguishable in every list; nothing is added to a cloud team without confirmation; the label stays correct when switching from signed-out to signed-in use.

### N3. One team screen for every entry path, opened by tapping the team name

- Labels: `type:design`, `area:ui`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P1**, Size **L**, Decision refs: D-56, D-61; Schedule note: "Needs a spec (navigation restructuring); audit K3, Q4"
- Description: Teams opens a list and the dashboard is reached through Edit, which reads as changing team details. Depending on the route, the same Captain gets the team dashboard (Overview, Roster, Games, Access) or the older "Edit team" editor (Roster, Lineups, Games, no Access) (audit IA-07: ACCOUNT → League Admin → Open team and in-game Teams → Edit open the older editor). Proposed: the dashboard is the only team screen for signed-in users, opened by tapping the team name; guests keep the current flow until a later spec. When a section is hidden for a role, say why instead of falling back silently. The spec also answers what Home is for after sign-in (pilot: "Clarify what Home is for after sign-in").
- Acceptance: every signed-in entry path opens the same screen with the same sections for the same team and role; Back returns to where the person came from; a hidden section is explained.

### N4. Remove the duplicate Quick links panel from the team dashboard

- Labels: `type:finding`, `area:ui`, `gate:baseline-approval`
- Project: Status **Ready**, Priority **P2**, Size **S**, Decision refs: D-58; Schedule note: "v1.1 candidate; a visible change needs baseline approval (D-58)"
- Description: On the dashboard, Schedule Game is already the prominent action; Quick links (`TeamDashboard.tsx:342`) repeats it and the Roster tab. Remove the panel and keep Schedule Game prominent for roles that may schedule (Co-Captain and above, through `permissions.ts`).
- Acceptance: no action is lost for any role; Schedule Game stays reachable in one tap from the dashboard.

### N5. During a game, Teams opens the game's team and one control returns to the same scoring session

- Labels: `type:finding`, `area:ui`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P1**, Size **M**, Decision refs: D-47, D-61; Schedule note: "Changes the in-game Teams tab (D-61); audit IA-08"
- Description: The scoring bar's Teams opens the device-wide teams list and the older editor, not the team being scored. Other observed exits (audit IA-08): the brand mark is the only way to Home; the header avatar opens Account with no navigation and its Back lands on More; Account → Team access swaps the game navigation for the app navigation. Proposed: in-game Teams opens the active team's dashboard; a persistent control returns to the same batter and runners; Account's Back returns to the screen it came from (the last part is "safe now" in audit 5.3 and could ship alone).
- Acceptance: from Score, Teams shows the game's team; one tap returns to the same scoring session from Teams, Stats and Account.

### N6. The roster editor returns to the teams list after about 30 seconds

- Labels: `type:bug`, `area:lineup`, `area:ui`, `area:sync`
- Project: Status **Triage**, Priority **P1**, Size **S–M**; Schedule note: "v1.1 candidate; reproduce first"
- Description: After Teams > Edit > Roster, the app returned to the full teams list roughly every 30 seconds. Other routes not checked. Unverified lead: the sync engine polls every 30 s (`POLL_MS = 30_000`, `src/sync/engine.ts:88`), and the older editor keeps the open team in local state (`edit` in `TeamsForContext`, `Teams.tsx`), with an effect on `[openTeamId, teams]` (`Teams.tsx:105`). A sync that replaces `teams` or remounts the component may close the editor. The audit observed that roster drafts survive navigation (C03, C04), so unsaved edits may be kept even though the screen closes; confirm.
- Re-test first: `14a8a9c` ("Keep the open screen while a sync re-reads downloaded games", in v1.1.0) landed after the pilot games and may already fix this. File the issue only if it still happens on a v1.1.0 build.
- Acceptance: a regression test that holds the roster open across a sync poll fails first and then passes; the roster stays open until the user leaves; drafts are kept.

### N7. Ignore all whitespace pasted into an invitation code

- Labels: `type:hardening`, `area:auth`
- Project: Status **Ready**, Priority **P2**, Size **S**; Schedule note: "v1.1 candidate; no server change"
- Description: An extra space can come along when pasting the invitation. The server already strips leading and trailing spaces (`btrim(p_code)` in `accept_invitation` and the preview function), but `btrim` strips only the space character, so a pasted newline, tab or non-breaking space, or a space inside the code, still fails as "not valid for this email". The client sends the code as typed to the preview (`Cloud.tsx`, `invitationPreview(join)`). Codes are hexadecimal, so removing all whitespace before preview and accept is safe. Mirror it in `fakeGateway.ts` if the fake compares raw codes.
- Acceptance: unit tests for a code with a trailing newline, a non-breaking space and an internal space; preview and accept both succeed.

### N8. A shorter invitation code, or an invitation link, that can be checked on a phone

- Labels: `type:design`, `area:auth`, `area:ui`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P2**, Size **M**; Schedule note: "Giovanni to choose link or shorter code (audit Q6); pair with #44"
- Description: The invitation is a 64-character hex code (two UUIDs without hyphens, `v090_functions.sql`) and is longer than the visible field (audit IA-10). Options: (A) an invitation link that carries today's code (no server change; email binding and one-time use stay); (B) a shorter code, which changes server generation and needs `gate:migration` (migration, pgTAP, fake cloud and contract cases in one task); (C) show the pasted code grouped in blocks so it can be inspected. Recommended: A, with C as the fallback for typing.
- Acceptance: a Scorer joins from what the Captain sent without retyping it; the join preview still names the team and role.

### N9. Roll Previous Lineup names its source game and what carries forward

- Labels: `type:finding`, `area:lineup`, `area:ui`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P1**, Size **M**, Decision refs: D-70; Schedule note: "v1.1 candidate; Giovanni to decide which order carries forward"
- Description: In the second game the scorer expected game 1's call-ups, new names and order changes to carry forward; the rolled order looked like a default or preset. What the code does (`src/domain/rollingLineup.ts:39`, `RollPreviousLineup.tsx`): it rotates game 1's starting slots to the batter due next, prefers each slot's final occupant, restores the starter when the substitute is not batting today, keeps only the players in the setup's current list, and puts new batters last. The source game is found by team name and date (audit C-1). So a call-up from game 1 who is not in today's default list likely drops out, which matches the report (unverified). The message already names the opponent and date, but not which order (starting or final) or which players were dropped or added.
- Decide: whether game 1's final occupants and call-ups carry into today's list. Show the source game, "continues from <batter>", and the players carried, dropped and added before applying.
- Acceptance: the person can say beforehand which lineup will appear and it does (audit pilot criterion 8); a call-up who played game 1 keeps the same player ID (#56).

### N10. Saved lineups store the batting order only; today's bench is chosen at setup

- Labels: `type:design`, `area:lineup`, `gate:needs-decision`
- Project: Status **Needs decision**, Priority **P2**, Size **M**; Schedule note: "Changes the saved-lineup format; may need `gate:migration` once designed"
- Description: Default and preset lineups carry a bench into every game, so call-ups who are not at the field end up in the game roster and the box score (#54). A bench is rare in league games but likelier in playoffs and tournaments. Proposed: a saved lineup holds the batting order; Setup offers "Add to bench" from the team roster for today's game. Existing saved lineups with a bench need a defined treatment (keep as is, or drop the bench on next save). Changes a persisted structure, so it needs approval and a D- entry.
- Acceptance: a game started from a saved lineup has an empty bench unless the scorer adds players; existing saved lineups still load.

### N11. ROE is a team statistics preference; do not ask for it again under League rules

- Labels: `type:finding`, `area:ui`, `area:stats`, `gate:baseline-approval`
- Project: Status **Triage**, Priority **P2**, Size **S**, Decision refs: D-58; Schedule note: "Confirm the screen first"
- Description: ROE was understood to be the team's stat-keeping choice (Team settings → ROE default), but it appeared again under League rules during setup. In code, the setup summary shows "ROE: ON (team default)" or "Ask before this game", and the League rules page always renders an ROE control (`Setup.tsx:228`, `:351`), preloaded from the team default. Proposed: with a team default set, show it read-only as "Team setting: ROE ON" with a link to change it for this game only if Giovanni wants a per-game override; ask only when the team has no default.
- Acceptance: a team with an ROE default is not asked again during setup; the game still records the ROE choice it used.

### N12. Evidence: iPhone 14 keyboard opening during scoring or player-name edits

- Labels: `type:evidence`, `area:ui`
- Project: Status **Needs evidence**, Priority **P3**; Schedule note: "Requested 2026-12-23"
- Description: On an iPhone 14 the keyboard seemed to open often, possibly during player-name edits; on a Galaxy S24 the app felt close to native. Screens not recalled. Needed: the screen and control each time the keyboard opens unexpectedly, the iOS version, and whether it was Safari or the installed app. Some appearances may be normal (a focused text field).
- Purpose: decide whether there is a bug (for example autofocus on a text field) before changing anything.

### N13. Advanced runner screen: the batter and every runner's outcome visible together

- Labels: `type:finding`, `area:scoring`, `area:ui`, `gate:baseline-approval`
- Project: Status **Triage**, Priority **P1**, Size **M**, Decision refs: D-58; Schedule note: "Needs screenshots at 360 px and 390 px; may need a spec"
- Description: On a single with a runner on first, the default places runners on first and second. When the lead runner reaches third, the advanced screen handles it, but spacing and scrolling make it easy to miss another runner. Proposed: one compact row per runner (batter included) with the outcome controls on that row, so all rows fit on a 390 px screen without scrolling, keeping 44 px minimum targets and 8 px between scoring targets. Presentation only: no change to how runner outcomes are recorded.
- Acceptance: with bases loaded, the batter and three runners fit without scrolling at 390 px and normal text; existing scoring tests pass unchanged.

### N14. Review the whole play at a glance before confirming

- Labels: `type:design`, `area:scoring`, `area:ui`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P2**, Size **M**; Schedule note: "After N13; Giovanni to decide whether it adds a step"
- Description: Bases loaded, runner from third out at home, a throwing error and another run scores: the scorer must account for everyone without scrolling back. Proposed: a one-line-per-player summary (for example "R3 out at home · R2 scores (E6) · R1 to 3rd · Batter to 2nd") above Confirm, built from the same play the engine records. Whether it is always shown or only for plays with two or more runners is the decision.
- Acceptance: the summary matches the recorded play in engine tests; confirming takes no extra tap for a simple play.

### N15. One read-only Game page per game: box score, play-by-play and game file

- Labels: `type:design`, `area:ui`, `area:stats`, `gate:needs-decision`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P1**, Size **L**, Decision refs: D-61; Schedule note: "Needs a spec and a D- entry extending D-61 (audit K2, Q3)"
- Description: No clear path led from a finished game to its play-by-play; it seemed reachable only on the scoring device. The audit confirms (IA-05): Home's Recent scores and the team's Saved games cannot be tapped; Stats → Games opens a box score without play-by-play; a Captain or Co-Captain never sees "View Game Summary" (`teamActions.ts:212`); other routes load the game into the scoring slot. Proposed: a read-only Game page per game ID, opened from Home, the dashboard and Stats, without replacing the open game; it reuses `BoxScore`, the Scorebook in read-only mode and the existing exports (one home for #55's game file). Interim (audit 5.3): make Recent scores open the existing read-only box score.
- Acceptance: an authorized teammate on another device opens the box score and play-by-play of a finished game from game history without loading it for scoring.

### N16. Old test games reappeared after clearing Chrome site data

- Labels: `type:investigation`, `area:sync`
- Project: Status **Triage**, Priority **P2**, Size **S–M**; Schedule note: "Investigate before #47 is decided"
- Description: After clearing site data in Chrome on a phone, several old test games appeared again in the games list. Their earlier status and the reason are unknown. Unverified lead: a device-only removal is stored in this device's hidden list (`syncStore.hiddenGames`, IndexedDB), which clearing site data erases; the cloud still lists games that were never discarded for the team, so the device downloads them again. The Started card (#48) is another way a game returns. Evidence needed: the games' names or short IDs, and whether each was removed on this device, discarded for the team, or neither.
- Outcome: state which games a fresh device should show and why; then decide whether a device-only removal should follow the account (a decision, related to #47).

### N17. Discard shows the same action, and the same reason when unavailable, on every path

- Labels: `type:bug`, `area:sync`, `area:ui`, `gate:baseline-approval`
- Project: Status **Triage**, Priority **P1**, Size **M**, Decision refs: D-25, D-58; Schedule note: "With #46; consolidate the gate in `permissions.ts`"
- Description: Under one login, More > Stats > Games showed Discard game; the box score shown right after finishing lacked it; the Game panel showed it greyed out. The audit (Discard by entry path) found the Game ⋯ button is disabled by scoring authority (`scoringDisabled`), not by discard permission, while the Stats path is not, and the discard rule lives in `gameIntegrity.ts` instead of `permissions.ts` (IA-13). Proposed: one discard capability from `src/sync/permissions.ts` for every path, and a stated reason whenever it is unavailable (offline, no permission). The team-wide versus device-only prompt for downloaded copies stays with #46. No server rule change.
- Acceptance: for each role and copy state, Stats, the post-game box score and the Game panel offer the same action; a disabled action names its reason; a test covers the mirror for each path.

### N18. Put discarded-game recovery near Games and say how long games stay there

- Labels: `type:finding`, `area:sync`, `area:ui`, `gate:baseline-approval`
- Project: Status **Needs decision**, Priority **P2**, Size **S–M**, Decision refs: D-58; Schedule note: "Placement is navigation; fold into N3's spec if that is scheduled first"
- Description: The Discarded games list is in Team Access (`Cloud.tsx:200`), found by accident in the area used to grant permissions; it was unclear how long games stay there. Proposed: show "Discarded games" in the team's Games section, visible to roles that may undiscard (Captain, through `permissions.ts`), with a line stating that discarded games are kept and can be restored.
- Acceptance: a Captain finds and restores a discarded game from Games; other roles do not see the restore control.

### N19. Question: should discarded games ever be permanently deleted or cleaned up automatically?

- Labels: `type:question`, `area:sync`, `gate:needs-decision`
- Project: Status **Needs decision**, Priority **P3**; Schedule note: "Question for Giovanni"
- Question: The pilot suggested an optional permanent delete and automatic cleanup after a recovery window (no duration given). Cloud game logs are append-only and hash-chained (invariant 3), and #47 rejected age-based deletion of local games because a device-only game may be the only record. Recommended: no permanent deletion of cloud events; optionally hide discarded games from the list after a window while keeping them restorable. Any purge needs a D- entry.

### N20. Box score: remove the PA, BB2 and HR breakdown; list homers in the batting summary

- Labels: `type:finding`, `area:stats`, `area:ui`, `gate:baseline-approval`
- Project: Status **Ready**, Priority **P2**, Size **S**, Decision refs: D-58; Schedule note: "v1.1 candidate with #54; a visible change needs baseline approval (D-58)"
- Description: The condensed box score has a "Plate appearances, BB2 and HR breakdown" disclosure (`BoxScore.tsx:83`). Proposed: remove it from the condensed box score, list home runs in the batting summary line (HR(F) and HR(I) as today's labels), and keep PA and two-base walks (BB2) in the detailed exports. Display only: no credit or stored data changes.
- Acceptance: the box score still shows every home run; the CSV exports keep PA and BB2.

### N21. Team-defined seasons

- Labels: `type:design`, `area:stats`, `gate:needs-decision`
- Project: Status **Needs decision**, Priority **P2**, Size **L**, Decision refs: D-57, D-70; Schedule note: "After N1; may need `gate:migration` if seasons are stored for cloud teams"
- Description: Seasons follow the calendar year: `seasonKey` is the team name plus the first four characters of the game date (`src/domain/library.ts:70`). A winter league can span December 2026 and January 2027, and a team can play in overlapping leagues. Proposed: a team defines named seasons (start and end dates, or games assigned to a season); a later tournament could group its own games. Season statistics stay derived from plays; only the grouping is stored.
- Acceptance: a season spanning two calendar years shows one set of season totals; games outside any defined season keep today's calendar-year grouping.

## 4. Applying the proposal

After Giovanni approves (and edits) this list, apply it with one versioned script in `scripts/ops/` (cost-discipline rule 3), not by hand:
create the issues, add them to Project #1 with the fields above, post the comments in section 2, and set the sub-issue
and related links. `scripts/ops/gh-migrate-backlog.mjs` reads `backlog.md` at a pinned commit and is not suited to
this; a small companion script with its own plan file and dry run is the safer route. `gh` needs the `project` scope.

## 5. Applied (2026-12-24)

Applied with `node scripts/ops/gh-apply-issue-plan.mjs --plan scripts/ops/github-issues/pilot-feedback-2026-12-20.json --apply`
and checked with `--verify`. The plan file holds the final titles, bodies, labels and Project fields. No milestone was set
and no existing issue's labels or fields changed.

| Placeholder | Issue | Placeholder | Issue | Placeholder | Issue |
|---|---|---|---|---|---|
| N1 | #68 | N8 | #75 | N15 | #82 |
| N2 | #69 | N9 | #76 | N16 | #83 |
| N3 | #70 | N10 | #77 | N17 | #84 |
| N4 | #71 | N11 | #78 | N18 | #85 |
| N5 | #72 | N12 | #79 | N19 | #86 |
| N6 | #73 | N13 | #80 | N20 | #87 |
| N7 | #74 | N14 | #81 | N21 | #88 |

Links: #47 is a sub-issue of #68. Blocked-by links: #69 and #88 by #68, #81 by #80. GitHub has no "related" link
type, so a related issue is a "Related" line in the new issue's body and, for existing issues, the comment from section 2.
Comments were posted on #44, #45, #46, #47, #48, #49, #50, #54, #55, #56 and #58.

Duplicates: none merged beyond section 1. Checked and kept apart, one behaviour per issue: N20 and #54 (same box score;
scheduled together), N4 and N3 (N4 is small and ready on its own), N18 and N3 (N18's note says to fold it into N3's spec
if that comes first), N2 and #46 (device-only games versus downloaded copies; now cross-linked).

Corrections made while applying:

- Schedule notes say "v1.2.0 candidate" instead of "v1.1 candidate" (N4, N6, N7, N9, N20).
- N1's note read "Unblocks N2, N9, #46, #47, #48", but N21 also waits for N1, N9 is a v1.2.0 candidate, and #46 and #48
  stand alone. It now reads "Blocks N2 and N21; informs N9, #46, #47 (sub-issue), #48", and only N2 and N21 have a
  blocked-by link.
- N2 is related to #46, because both concern the "Saved on this device" wording. An acceptance criterion was added: a
  downloaded copy of a teammate's game is not labelled "On this device only".
- N6: the effect at `Teams.tsx:105` opens the editor. The one that closes it is `Teams.tsx:85`, when `allowed()` turns
  false after `teams`, `canReadDraft` or `canEdit` change. `14a8a9c` changes only `App.tsx`'s library and game-access
  stamps, and neither unmounts Teams, so it probably does not fix this. The issue was filed (Triage) with "re-test on
  v1.1.0 first; close if it no longer happens" instead of being held back.
- N7: the fake cloud already trims with JavaScript `trim()` (`fakeGateway.ts:338`, `:622`), which is more lenient than
  the server's `btrim`, so tests against the fake pass where the server refuses. The body says so in place of "mirror it
  in `fakeGateway.ts` if the fake compares raw codes".
- N9: the source game is matched by its cloud team binding when it has one, and by team name otherwise
  (`previousFinal`).
- N15: "View Game Summary" is in `TeamDashboard.tsx:238`; the ordering that hides it from a Captain or Co-Captain is
  `src/domain/teamActions.ts:205-218`.
- N17 cites `App.tsx:860` (`scoringDisabled`) and `mayDiscardForTeam` in `src/sync/gameIntegrity.ts`.
- Comment on #55: its second criterion (export notes name the restorable file) was already in #55's proposal and is
  marked as such. The comment on #54 states that it chooses "leave unused bench players out" over the muted Bench line.
- Extra cross-links: N3 with N4, N5 and N18; N7 with N8; N13 with N14; N18 with N19; the comment on #44 also names N7.
