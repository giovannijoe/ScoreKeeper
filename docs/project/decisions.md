# Decisions log
Status: normative. Binding until Giovanni changes them. Append-only: a later entry wins over an earlier one, and IDs are never reused.
To change a decision, add a new row that names the one it supersedes. Next ID: D-56.
Release mechanics (merge commits, typed phrases, baselines): `.kiro/steering/release-process.md`. Open questions: `backlog.md`.
Entries D-01 to D-40 were moved from the retired handover pack (v9); "Handoff", "assessment" and "kit" sources refer to that archive.

| ID | Date | Decision | Source |
| D-01 | ≤2026-12-10 | Release split: P0 = v0.9.1, P1 = v0.9.2 and later. v1.0 waits until usability is verified. P2 (SK-15, league administration) comes after v1.0 | Handoff A3.1 |
| D-02 | ≤2026-12-10 | Supabase migrations are approved when additive and never silently rewrite history | Handoff A3.3 |
| D-03 | ≤2026-12-10 | Only explicitly enabled accounts create teams (allowlist `private.signup_allowlist` or `app_metadata.can_create_teams = true`). Invited users join a team that already exists. The UI hides "New team" with an explanation; the server enforces. Granting/revoking is done by SQL until the admin screens ship (D-10) | Handoff A3.4 |
| D-04 | ≤2026-12-10 | Visual option B: the visual job stays blocking with 26 stable core baselines (13 per size) | Handoff A3.5 |
| D-05 | ≤2026-12-10 | Branch naming `feature/vX.Y.Z`; confirm the name before creating anything | Handoff A3.6 |
| D-06 | ≤2026-12-10 | The mock-up is a design guideline, not a final state; the requirements win over the mock-up; typography decision deferred | Handoff A3.7 |
| D-07 | 2026-12-10 | Role model: **Captain** (DB `owner`, "C" icon on the roster); **Co-Captain** = "team admin", a new role that builds rosters and subs and sets players inactive, but cannot invite or create teams; **Scorer** starts games from existing lineups, may add today-only players, cannot edit the roster; **Viewer** read-only. A Captain or Co-Captain promotes a today-only player to Call-up as the **same identity** | Handoff A3.8 |
| D-08 | 2026-12-11 | Only Captain accounts create teams; the creator becomes Captain. The user-facing "team admin" capability is renamed **Captain account**; "team admin" now means Co-Captain. Internal SQL names stay or are renamed additively (choice: Q-06) | Handoff A3.8 |
| D-09 | 2026-12-11 | Existing memberships stay exactly as they are; `owner` maps to Captain; `carrgiancarlog@gmail.com` keeps his roles and gets no Captain account | Handoff A3.8 |
| D-10 | 2026-12-11 | SK-10 moves to v0.9.4 with the roles; admin screens move to v0.9.5 | v0.9.3 assessment §10 |
| D-11 | 2026-12-11 | Game-log "keep mine" (joint finding 1): design in v0.9.3, build in v0.9.5; option A recommended | v0.9.3 assessment §10 |
| D-12 | 2026-12-11 | F2 applies in setup only; F3: unmentioned active players start on the bench | v0.9.3 assessment §10 |
| D-13 | 2026-12-11 | Courtesy runners are "just to track": limits warn and record, never block; CR tag on the base | Chat |
| D-14 | 2026-12-11 | No production instance yet; later a commit to main will deploy production | Chat |
| D-15 | 2026-12-11 | Lean process approved (handoff A6): fixes after the PR as small patches, CI is the judge, rigour matched to the change | v0.9.3 assessment §10 |
| D-16 | 2026-12-11 | v0.9.3 visual plan corrected: 24 of the 26 baselines must change (the 2 `stats-season` screens unchanged); baselines approved | Chat |
| D-17 | 2026-12-11 | The CR run-credit bug was patched on the branch before merging, not deferred | Chat |
| D-18 | 2026-12-11 | v0.9.4 includes final-game handling (server) and team-wide discard alongside the roles | Chat |
| D-19 | 2026-12-11 | Rule confirmation: the Captain confirms the team's copy (v0.9.5); league-level ownership goes to the backlog | Chat |
| D-20 | 2026-12-11 | Slowpitch rules confirmed: CR run to the original batter, CR tracked count, OBP then OPS, ROE off by default, rule templates start proposed (detail: `domain-rules.md`) | Chat |
| D-21 | 2026-12-11 | Handover pack v2 structure approved (separate zip, never in the repository) | Chat |
| D-22 | 2026-12-12 | v0.9.3 base accepted as verified (merge 571c4f8 on origin, annotated tag, pin 0640a554) although main CI run 48901082567 failed one browser test (shell-recovery, suspected race); same tree green on the PR (48895546359, 48895539819) and dev deploy (48899407750). A small v0.9.4 item (B-117) finds and removes the race: no retries, no re-runs, no weaker checks (Q-11 option A) | Chat |
| D-23 | 2026-12-12 | Roster "C" icon (member-to-player link) deferred to v0.9.5 with the admin screens (Q-01 A) | Chat |
| D-24 | 2026-12-12 | A Scorer may reorder today's lineup only (app rule; nothing saved to the team) (Q-02 A) | Chat |
| D-25 | 2026-12-12 | Team-wide discard: Captain, Co-Captain, or that game's scorer. Undiscard stays Captain-only (Q-03 A) | Chat |
| D-26 | 2026-12-12 | Duplicate-game guard warns and offers to open the existing game; it never blocks (Q-04 A) | Chat |
| D-27 | 2026-12-12 | Reopening a Final game: Captain and Co-Captain only, logged and shown in Game info. The holder may still append corrections that keep the game Final (Q-05 A) | Chat |
| D-28 | 2026-12-12 | Internal names stay (`is_team_admin`, `NOT_TEAM_ADMIN`); add `private.is_captain_account()` as a wrapper (Q-06 A) | Chat |
| D-29 | 2026-12-12 | Scope: SK-10 moves to v0.9.5; B-106 stays in v0.9.4. Supersedes D-10 for SK-10 (Q-07 A) | Chat |
| D-30 | 2026-12-12 | B-108 kit-script change (PR-head polling, planned visual list printout) is in the v0.9.4 kit, with rehearsal and independent review (Q-08 A) | Chat |
| D-31 | 2026-12-12 | SK-10 permissions for v0.9.5: Captain and Co-Captain create and edit; a Scorer may also start an unscheduled game (Q-09 A) | Chat |
| D-32 | 2026-12-12 | "Who is scoring" shows the role plus "you"; no email to non-Captains, no new server data (Q-12 A) | Chat |
| D-33 | 2026-12-12 | Old v0.9.3 clients during the dev rollout: accepted (dev only); each device is updated after D1 (Q-13 A) | Chat |
| D-34 | 2026-12-12 | README counts table is corrected in B-107 to the measured v0.9.4 counts (Q-14 A) | Chat |
| D-35 | 2026-12-12 | Gate G3: branch `feature/v0.9.4` as proposed in the v0.9.4 assessment section 8, taken as confirmed by "proceed with the next gates". Nothing is created on GitHub until his kit run (K3/K4) | Chat |
| D-36 | 2026-12-15 | v0.9.5 plan approved as proposed: branch `feature/v0.9.5` in the real repository (no kit); first App Admin `diamond.scorekeeper@gmail.com` (dev bootstrap SQL only); JF-1 option A with Scorer start; team copies of templates start all-proposed; structural checks option C; JF-3 SKIP_WAITING approved; Q-15 A (keep the CR-only season line); no planned deferrals | Chat |
| D-37 | 2026-12-15 | CI runs only on pull requests to main, pushes to main and manual dispatch; feature-branch commits are validated together in the release PR | Chat |
| D-38 | 2026-12-15 | v0.9.5 visual baselines: 26 screenshots (13 screens x 2 sizes) approved by the typed phrase "Approve v0.9.5 visual differences"; derived from CI run 49459475987 | Chat |
| D-39 | 2026-12-15 | v0.9.5 merged as is ("Merge v0.9.5 as is"); merge commit 2984992, annotated tag v0.9.5; no production deploy | Chat |
| D-40 | 2026-12-15 | Authorization and information-architecture redesign (B-205, B-206): Team Owner / account capability becomes **League Admin**; Captain is only a role within a team; Account & sync states the teams a user captains and, separately, whether they may create teams. Guest/offline lands on Game Setup; authenticated users land on a dashboard with bottom navigation HOME, TEAMS, STATS, ACCOUNT | Chat |
| D-41 | 2026-12-15 | The handover pack is retired (v9 stays a frozen archive outside the repo). Project memory lives in the repo: `docs/project/` (decisions, backlog, domain rules) and `.kiro/steering/` (state, cost discipline, release process). One Kiro spec per release under `.kiro/specs/`. Long release workflows run as versioned `scripts/ops/` scripts that write one log | Chat |
| D-42 | 2026-12-15 | Q-16 A: the accountable team Owner is stored in nullable `teams.owned_by`; the Owner always also holds the Captain Team_Role. `teams.created_by` never changes when the Owner changes (B-205) | Chat |
| D-43 | 2026-12-15 | Q-17 A: a Captain who is not the Owner loses delete team, ownership transfer, and inviting, promoting, demoting or removing Captains; they keep every other Captain action, including managing Co-Captains, Scorers and Viewers. The former Captain powers move to the Owner only | Chat |
| D-44 | 2026-12-15 | Q-18 A: ownership transfer is immediate and audited, by email to an Eligible_Recipient (active League Admin, other than the current Owner, below quota); there is no offer/accept step | Chat |
| D-45 | 2026-12-15 | Q-19 A: `public.league_admins` is the one source of truth for League Admin. `app_metadata.can_create_teams` and `private.signup_allowlist` are migrated once and no longer read for this purpose; the allowlist only permits sign-up | Chat |
| D-46 | 2026-12-15 | Q-20 A: a migrated League Admin's transitional Team_Quota is the greater of 5 and its Owned_Count after backfill | Chat |
| D-47 | 2026-12-15 | Q-21 A: a signed-in launch with a bare address while a game is open on this device returns straight to that game's Score view, as today | Chat |
| D-48 | 2026-12-15 | Q-22 A: team Access lives in the team dashboard's Access section; Account & sync links to it instead of embedding it | Chat |
| D-49 | 2026-12-15 | Q-23 A: v0.9.5 devices keep working through the old RPC names as wrappers over the League Admin model; refusals for newly Owner-only actions are accepted on development (as D-33) | Chat |
| D-50 | 2026-12-15 | Q-24 A: a revoked League Admin, or a League Admin whose Team_Quota falls below its Owned_Count, keeps every owned team and all Owner powers; only new team creation and incoming transfers stop; the App Admin ownership list flags these teams | Chat |
| D-51 | 2026-12-15 | Q-25 A: add `fast-check` (dev dependency only) for property tests, and 2 new visual screens (Home dashboard, Team Overview) at both phone sizes: 30 baselines in total; this updates D-04 | Chat |
| D-52 | 2026-12-16 | v0.9.6 Phase 1 retrospective: database work runs pgTAP locally (`scripts/ops/local-db-test.sh`) before review or push once the local stack is installed; CI stays the final judge (refines D-15). One agent owns a server rule with its pgTAP, fake-cloud and contract changes. Reviews get a severity rule and, before 1.0, at most two rounds before reporting to Giovanni. Lock-changing migrations carry a lock table covering triggers and cascades. Rules: `cost-discipline.md`, `specs.md`, `authorization.md` | Chat |
| D-53 | 2026-12-17 | v0.9.6 visual approval: Giovanni typed `Approve v0.9.6 visual differences`; 30 stable baselines (15 per size) installed, adding `home-dashboard` and `team-overview` at 360x800 and 390x844 from baseline run 49983199119 after review of CI run 49960552736; updates D-04 (26, 13 per size) | Chat |
| D-54 | 2026-12-17 | v0.9.6 merged ("Merge v0.9.6") after development deploy and device acceptance; merge commit 8757ca2, annotated tag v0.9.6, main CI run 49996995662; no production deploy | Chat |
| D-55 | 2026-12-17 | CI triggers narrowed (replaces D-37): `ci.yml` runs on pull requests to main that are ready for review (draft PRs skip every job), not for docs-only PRs (`docs/**`, `.kiro/**`, `.agents/**`, `*.md`), and by manual dispatch; a newer push cancels the older PR run; no push trigger, including main, because `merge-release.sh` verifies the merge tree equals the CI-tested PR head. `deploy/development` is the live pilot and counts as production until a separate instance exists (after 1.0); it has no CI trigger and is deployed only by `deploy-dev.sh`, which accepts a run only if every job ran and passed. `[skip ci]` is not used | Chat |
