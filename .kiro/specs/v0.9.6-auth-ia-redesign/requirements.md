# Requirements Document

## Introduction

Release v0.9.6 separates account-level authority from team-level roles (B-205) and gives signed-in people a dashboard with app-wide bottom navigation (B-206), as decided in D-40. It supersedes the v0.9.5 "Captain account" capability (D-08, D-28, B-109). It is an authorization change, not only a wording change: the server gains an accountable team owner, per-account team quotas and ownership transfer.

### Scope

| ID | Item | In v0.9.6 |
|---|---|---|
| B-205 | Authorization model redesign: League Admin replaces the Captain account; Captain is only a team role; accountable owner, quotas, transfer, App Admin oversight | Yes |
| B-206 | Information architecture: guest lands on Game Setup; signed-in lands on Home with HOME · TEAMS · STATS · ACCOUNT navigation; team dashboard | Yes |
| v2.0 | Formal league entities, league-scoped admins, divisions, seasons, standings, tenant isolation | No (documented migration path only, Requirement 22) |

Approved deferrals: none yet.

### Current state (assessed from the repository at `origin/main` 0876166)

- Account level: `private.is_app_admin` reads `app_metadata.is_app_admin`. `private.is_team_admin` (wrapped by `private.is_captain_account`, D-28) ORs `app_metadata.can_create_teams` with `private.signup_allowlist`. `public.captain_account_requests` holds requests; `admin_decide_captain_account_request` and `admin_set_captain_account` grant and revoke.
- Team level: `public.team_members.role` is `owner` (shown as Captain), `co_captain`, `scorer` or `viewer`, ranked 4/3/2/1 by `private.role_rank`. A trigger keeps at least one `owner` per team. There is no single accountable owner: every Captain can delete the team, invite or promote other Captains and remove members.
- Creation: `public.create_team` requires `is_team_admin` and allows 20 teams per account by `teams.created_by`. The client puts device teams in the cloud through `SyncEngine.shareTeam`.
- Client: `Cloud.tsx` `CaptainAccountPanel` shows "This account is not a Captain account yet" even to a team Captain (B-205 finding). `Teams.tsx` and `Cloud.tsx` hide team creation with Captain-account copy. Team Access (`TeamAccess`) lives in Account & sync, shown when `role === 'owner'`.
- Navigation: `appRoute.ts` has static routes; a bare launch opens `game/score` when a game is open, otherwise `home`, which renders Game Setup. `BottomNav` exists only on `game/*` routes.
- Tests touched: pgTAP `02`, `06`, `08`, `09`; `tests/v09/captain-accounts.test.ts`, `contract.ts`, `sync-engine.test.ts`, `navigation.test.ts`; browser `v095-captain-account.spec.ts`, `v095-structural.spec.ts`, `navigation.spec.ts`, `teams.spec.ts`, `cloud-visual.spec.ts`; the Supabase contract helper that grants `can_create_teams`.

### Decisions (Q-16 to Q-25)

Approved by Giovanni on 2026-12-15 with every recommended option ("Approve the spec with recommended answers"). Task 1.2 records them in `docs/project/decisions.md`. The requirements below are written for these options.

| ID | Question | Recommended |
|---|---|---|
| Q-16 | How is the accountable owner stored? | A: new nullable `teams.owned_by`; the owner always also holds a Captain membership |
| Q-17 | Captains who are not the owner lose: delete team, transfer ownership, and assigning, demoting or removing Captains. They keep managing Co-Captains, Scorers and Viewers. Today every Captain has these powers | A: approve the narrowing |
| Q-18 | Ownership transfer: immediate (audited) or offer-and-accept? | A: immediate, to an eligible League Admin by email |
| Q-19 | Source of truth for League Admin | A: new `public.league_admins` table; `can_create_teams` and the allowlist are migrated once, then no longer read for this purpose; the allowlist only permits sign-up |
| Q-20 | Transitional quota for migrated League Admins | A: greatest(5, teams they own after backfill) |
| Q-21 | Signed-in launch with a game open on this device | A: keep returning straight to the game (this is "resuming") |
| Q-22 | Where does team Access live? | A: in the team dashboard's Access section; Account links to it |
| Q-23 | v0.9.5 devices during the dev rollout | A: old RPC names keep working as wrappers; refusals for newly owner-only actions accepted (as D-33) |
| Q-24 | A revoked League Admin, or a quota lowered below the owned count | A: keeps every owned team and all owner powers; only new creation and receiving transfers stop; App Admin sees the teams flagged |
| Q-25 | Test tooling and baselines | A: add `fast-check` (dev only) for property tests; add 2 new visual screens (Home, Team Overview) = 30 baselines; D-04 updated |

## Glossary

- **Server**: the Supabase database functions, Row Level Security policies and triggers in `supabase/migrations/`. It is the only authority for permissions.
- **App**: the ScoreKeeper web client in `src/`.
- **Migration**: the additive v0.9.6 SQL migration and its backfill function.
- **App_Admin**: an account whose `app_metadata.is_app_admin` is true (today `diamond.scorekeeper@gmail.com` on development).
- **League_Admin**: an account with an active row in `public.league_admins`. An app-level designation that allows creating and owning cloud teams. It is not membership in a league entity.
- **Standard_User**: a signed-in account that is neither an App_Admin nor a League_Admin.
- **Guest**: a person using the App without signing in.
- **Team_Quota**: the number of non-deleted cloud teams a League_Admin may own, stored per account on the Server. Default 5.
- **Owned_Count**: the number of non-deleted teams whose `owned_by` is the account.
- **Owner**: the single accountable account of a cloud team (`teams.owned_by`).
- **Eligible_Recipient**: an active League_Admin, other than the current Owner, whose Owned_Count is below their Team_Quota.
- **Team_Role**: a membership role in one team: Captain (database `owner`), Co-Captain (`co_captain`), Scorer (`scorer`), Viewer (`viewer`).
- **Roster_Player**: a player on a team roster (`team_players`). Never the same entity as an account.
- **Cloud_Team**: a team stored on the Server. **Device_Team**: a team saved only on this device.
- **Home_Dashboard**: the signed-in landing screen.
- **Team_Dashboard**: the per-team screen with sections Overview, Roster, Games and Access.
- **App_Nav**: the bottom navigation HOME · TEAMS · STATS · ACCOUNT.
- **Game_Nav**: the existing in-game bottom navigation Score · Stats · Scorebook · Teams · More.
- **Primary_Action**: the one context-aware game action on a Team_Dashboard Overview.

## Requirements

### Requirement 1: League Admin designation

**User Story:** As the App Admin, I want one server-side source of truth for who may create teams, so that granting and revoking is unambiguous. (B-205, D-40, Q-19)

#### Acceptance Criteria

1. THE Server SHALL treat an account as a League_Admin only while that account has an active row in `public.league_admins`.
2. THE Server SHALL answer `private.is_team_admin` and `private.is_captain_account` with the same result as the League_Admin check.
3. THE Server SHALL keep App_Admin status independent of League_Admin status, so that one may be held without the other.
4. THE Server SHALL reject every direct insert, update or delete on `public.league_admins` by the `anon` and `authenticated` roles.
5. WHEN a signed-in account reads `public.league_admins`, THE Server SHALL return only that account's own row.

### Requirement 2: League Admin requests, approval and revocation

**User Story:** As a Standard User, I want to ask for League Admin access, and as the App Admin I want to approve, decline and revoke it. (B-205, B-109, D-36)

#### Acceptance Criteria

1. WHEN a Standard_User requests League Admin access, THE Server SHALL record one pending request for that account.
2. WHEN a Standard_User with a pending request requests again, THE Server SHALL return the existing pending request without creating another.
3. WHEN an active League_Admin requests League Admin access, THE Server SHALL return status approved without creating a request.
4. WHEN an App_Admin approves a pending request, THE Server SHALL make the account an active League_Admin with the default Team_Quota in the same transaction.
5. WHEN an App_Admin declines a pending request, THE Server SHALL mark it declined without changing any League_Admin row.
6. WHEN an App_Admin grants League Admin by email, THE Server SHALL make that existing account an active League_Admin and decide any pending request as approved.
7. WHEN an App_Admin revokes League Admin by email, THE Server SHALL set that account's League_Admin row inactive and keep its Team_Quota value.
8. IF an account that is not an App_Admin calls any approval, grant, revocation, quota or reassignment function, THEN THE Server SHALL refuse with `FORBIDDEN` and change nothing.
9. WHEN an App_Admin approves, declines, grants or revokes, THE Server SHALL write one audit log entry naming the action and the target email.

### Requirement 3: Team quotas

**User Story:** As the App Admin, I want each League Admin to have a configurable team allocation, so that growth on the free tier stays controlled. (B-205, Q-20, Q-24)

#### Acceptance Criteria

1. WHEN an account first becomes a League_Admin, THE Server SHALL set its Team_Quota to the database default of 5.
2. WHEN an App_Admin sets a Team_Quota between 0 and 50 for an account, THE Server SHALL store that value for that account only.
3. IF an App_Admin sets a Team_Quota outside 0 to 50, THEN THE Server SHALL refuse it as invalid and keep the previous value.
4. THE Server SHALL count toward a Team_Quota only non-deleted teams whose Owner is that account.
5. THE Server SHALL not count memberships in teams owned by other accounts toward a Team_Quota.
6. WHEN an App_Admin lowers a Team_Quota below the account's Owned_Count, THE Server SHALL keep every owned team and its Owner unchanged.
7. THE App SHALL display Team_Quota, Owned_Count and remaining allocation only from values returned by the Server.

### Requirement 4: Team creation within quota

**User Story:** As a League Admin, I want to create cloud teams up to my allocation, so that I can run the teams I am accountable for. (B-205)

#### Acceptance Criteria

1. WHEN an active League_Admin whose Owned_Count is below their Team_Quota creates a team, THE Server SHALL create it with that account as Owner and as Captain.
2. IF an active League_Admin whose Owned_Count equals or exceeds their Team_Quota creates a team, THEN THE Server SHALL refuse with code `QUOTA`, the quota and the Owned_Count, and create nothing.
3. IF a Standard_User or an inactive League_Admin creates a cloud team, THEN THE Server SHALL refuse with code `NOT_TEAM_ADMIN` and create nothing.
4. WHEN several create-team requests from one League_Admin run concurrently, THE Server SHALL serialize them so that the Owned_Count never exceeds the Team_Quota.
5. WHEN the creator repeats a create-team request for a team id they already own, THE Server SHALL return the existing team without counting it again.
6. WHILE an account is a Standard_User, THE App SHALL keep creating and scoring Device_Teams on this device.

### Requirement 5: Accountable owner

**User Story:** As the App Admin, I want each cloud team to have exactly one accountable owner, so that responsibility is never ambiguous. (B-205, Q-16)

#### Acceptance Criteria

1. THE Server SHALL store exactly one Owner for every team created or migrated in v0.9.6.
2. THE Server SHALL keep the Owner's membership in the team at the Captain Team_Role.
3. IF any request would remove the Owner's membership or change it below Captain, THEN THE Server SHALL refuse with code `OWNER_MEMBERSHIP` and change nothing.
4. THE Server SHALL keep `teams.created_by` unchanged when the Owner changes.
5. WHEN a member lists a team, THE Server SHALL tell the member whether they are its Owner without revealing the Owner's email to non-Captains.

### Requirement 6: Ownership transfer

**User Story:** As a team Owner, I want to hand a team to another League Admin, so that a team outlives my involvement. (B-205, Q-18)

#### Acceptance Criteria

1. WHEN the Owner transfers a team to the email of an Eligible_Recipient, THE Server SHALL make that account the Owner.
2. WHEN a transfer succeeds, THE Server SHALL give the new Owner the Captain Team_Role, adding a membership if none exists.
3. WHEN a transfer succeeds, THE Server SHALL keep the previous Owner's membership at Captain.
4. WHEN a transfer succeeds, THE Server SHALL leave every game, game event, roster player, lineup, scheduled game, rule profile and other membership of the team unchanged.
5. IF the target is not an active League_Admin, THEN THE Server SHALL refuse with code `NOT_ELIGIBLE` and change nothing.
6. IF the target's Owned_Count equals or exceeds their Team_Quota, THEN THE Server SHALL refuse with code `QUOTA` and change nothing.
7. IF the caller is not the Owner, THEN THE Server SHALL refuse with `FORBIDDEN` and change nothing, including when the caller is a Captain of the team.
8. WHEN concurrent transfers target one League_Admin, THE Server SHALL serialize them so that the target's Owned_Count never exceeds their Team_Quota.
9. WHEN a transfer succeeds, THE Server SHALL write one audit entry with the team, previous Owner and new Owner.

### Requirement 7: App Admin ownership oversight

**User Story:** As the App Admin, I want to see who owns each team and reassign ownership, so that I can resolve ownership problems. (B-205)

#### Acceptance Criteria

1. WHEN an App_Admin lists team ownership, THE Server SHALL return for each non-deleted team its id, name, Owner email, whether the Owner is an active League_Admin, and member count.
2. THE Server SHALL not return roster, lineup or game contents through the ownership list.
3. WHEN an App_Admin reassigns a team to an Eligible_Recipient, THE Server SHALL apply the same effects as an Owner transfer.
4. IF an App_Admin reassigns a team to an account that is not an Eligible_Recipient, THEN THE Server SHALL refuse with `NOT_ELIGIBLE` or `QUOTA` and change nothing.
5. WHEN an App_Admin lists League Admins, THE Server SHALL return each account's email, active state, Team_Quota and Owned_Count.

### Requirement 8: Revocation preserves teams

**User Story:** As the App Admin, I want revoking League Admin to be safe, so that no team or membership is lost. (B-205, Q-24)

#### Acceptance Criteria

1. WHEN League Admin is revoked, THE Server SHALL keep every team the account owns, with the account as Owner.
2. WHEN League Admin is revoked, THE Server SHALL keep every Team_Role membership of the account and of other members.
3. WHILE an account owns teams but is not an active League_Admin, THE Server SHALL allow it the Owner actions on those teams.
4. WHILE an account owns teams but is not an active League_Admin, THE Server SHALL refuse it new team creation and incoming transfers.
5. WHILE a team's Owner is not an active League_Admin, THE App SHALL flag that team in the App_Admin ownership list as needing review.

### Requirement 9: Team-level permissions

**User Story:** As a team member, I want my role in a team to decide what I can do in that team, so that responsibilities are clear. (B-205, D-07, D-24, D-25, D-27, D-31, Q-17)

Permission matrix (minimum Team_Role; "Owner" means the team's Owner only):

| Action | Minimum |
|---|---|
| View team, roster, schedule, games, statistics, scorebooks | Viewer |
| Start an unscheduled or scheduled game, claim, resume, record events, game-only lineup changes at setup (D-24) | Scorer |
| Edit roster, saved lineups, team name and type; schedule, edit and cancel games; prepare scheduled lineups; reopen a Final game; discard (or the game's scorer, D-25) | Co-Captain |
| Invite, change and remove Co-Captains, Scorers and Viewers; team rule profiles; undiscard | Captain |
| Invite as Captain, promote to or demote from Captain, remove a Captain; delete the team; transfer ownership | Owner |

#### Acceptance Criteria

1. THE Server SHALL allow each action in the permission matrix to every member whose Team_Role meets the minimum.
2. IF a member whose Team_Role is below an action's minimum requests that action, THEN THE Server SHALL refuse with `FORBIDDEN` and change nothing.
3. IF a Captain who is not the Owner invites a Captain, changes a role to or from Captain, or removes a Captain, THEN THE Server SHALL refuse with `FORBIDDEN`.
4. IF a Captain who is not the Owner deletes the team, THEN THE Server SHALL refuse with `FORBIDDEN`.
5. WHILE a Standard_User holds the Captain Team_Role in a team, THE Server SHALL allow that user every Captain action in that team.
6. WHERE the team is a Device_Team, THE App SHALL offer every roster, lineup and scheduling action and no Access section.
7. THE Server SHALL keep Roster_Players and accounts separate, so that no role change, transfer or revocation creates, removes or renames a Roster_Player.

### Requirement 10: Isolation

**User Story:** As a member of one team, I want other teams' data and other accounts' privileges to stay out of reach. (B-205, product invariants 2 and 5)

#### Acceptance Criteria

1. IF an account without a membership in a team reads or writes that team's data, THEN THE Server SHALL return nothing for reads and refuse writes with `FORBIDDEN`.
2. THE Server SHALL give a League_Admin no access to a team that the account neither owns nor is a member of.
3. THE Server SHALL give an App_Admin no roster, lineup or game access to a team the account is not a member of.
4. WHILE an account holds different Team_Roles in different teams, THE Server SHALL apply each team's Team_Role only to that team.

### Requirement 11: Migration and backward compatibility

**User Story:** As Giovanni, I want the upgrade to keep every account, team, role and game exactly as it is. (B-205, D-02, D-09, Q-16, Q-19, Q-20, Q-23)

#### Acceptance Criteria

1. THE Migration SHALL be additive: new tables, new nullable columns, new functions, `create or replace` with unchanged signatures, and a new trigger.
2. THE Migration SHALL not change any existing row of `team_members`, `team_invitations`, `games`, `game_events`, `game_event_ids`, `team_players`, `lineup_presets`, `league_profiles`, `scheduled_games` or `auth.users`.
3. WHEN the Migration runs, THE Migration SHALL set each team's Owner to its creator if the creator is a Captain of it, otherwise to its earliest-joined Captain.
4. IF a team has no Captain when the Migration runs, THEN THE Migration SHALL set its Owner to its creator and list it as needing review.
5. WHEN the Migration runs, THE Migration SHALL make every account that `private.is_team_admin` accepted before the Migration an active League_Admin.
6. WHEN the Migration makes an account a League_Admin, THE Migration SHALL set its Team_Quota to the greater of 5 and its Owned_Count.
7. THE Migration SHALL not make an account a League_Admin only because it owns a team.
8. WHEN the Migration backfill runs a second time, THE Migration SHALL change nothing.
9. WHILE a v0.9.5 App calls `can_create_teams`, `request_captain_account`, `captain_account_request_status` or the `admin_*captain_account*` functions, THE Server SHALL answer from the League_Admin model.
10. THE Migration SHALL ship with a written rollback that restores the v0.9.5 function bodies and copies active League_Admins back to `app_metadata.can_create_teams`.

### Requirement 12: Account terminology and Standard User view

**User Story:** As a team Captain who is not a League Admin, I want Account & sync to state my roles and my creation ability as separate facts, without an error tone. (B-205, D-40)

#### Acceptance Criteria

1. THE App SHALL not display the term "Captain account" anywhere.
2. WHILE a signed-in account holds Captain in one or more teams, THE App SHALL list those teams as "You are Captain of" followed by the team names.
3. WHILE the account is a Standard_User, THE App SHALL show a neutral line that the account does not create its own teams, and a quiet "Request League Admin access" action.
4. WHILE the account is a Standard_User, THE App SHALL not use the warning, notice or error style for the League Admin status.
5. WHILE a request is pending, THE App SHALL show that the request is pending instead of the request action.
6. WHEN a Standard_User opens Teams, THE App SHALL hide cloud team creation and explain in one neutral sentence that League Admins create cloud teams.

### Requirement 13: League Admin account view

**User Story:** As a League Admin, I want to see my status, owned teams and allocation, and act on my teams. (B-205)

#### Acceptance Criteria

1. WHILE the account is a League_Admin, THE App SHALL show League Admin status, Owned_Count, Team_Quota and remaining allocation.
2. THE App SHALL list teams the account owns separately from teams it participates in, each participating team with its Team_Role.
3. WHERE a team is owned by the account, THE App SHALL offer open-team and transfer-ownership actions for it.
4. WHEN the Owner confirms a transfer to an email, THE App SHALL call the Server and show the Server's result in plain words.
5. WHILE the Owned_Count equals or exceeds the Team_Quota, THE App SHALL show that no allocation remains and disable cloud team creation.

### Requirement 14: App Admin screens

**User Story:** As the App Admin, I want to manage League Admins, quotas and ownership from the App. (B-205, B-109)

#### Acceptance Criteria

1. WHILE the account is an App_Admin, THE App SHALL show League Admin requests with approve and decline actions.
2. WHILE the account is an App_Admin, THE App SHALL list League Admins with email, active state, Team_Quota, Owned_Count, a quota editor and a revoke action.
3. WHILE the account is an App_Admin, THE App SHALL offer granting League Admin by email.
4. WHILE the account is an App_Admin, THE App SHALL list team ownership and offer reassigning a team's Owner by email.
5. WHILE the account is not an App_Admin, THE App SHALL not render any App Admin section.

### Requirement 15: Landing

**User Story:** As a guest I want to score at once, and as a signed-in user I want an overview first. (B-206, D-40, Q-21)

#### Acceptance Criteria

1. WHEN a Guest opens the App without an open game, THE App SHALL show Game Setup as today.
2. WHEN a signed-in account opens the App without an open game, THE App SHALL show the Home_Dashboard.
3. WHEN anyone opens the App with a bare address while a game is open on this device, THE App SHALL return to that game's Score view as today.
4. WHILE the device is offline with a stored session, THE App SHALL render the Home_Dashboard from data saved on this device.
5. WHEN a signed-in account signs out, THE App SHALL show the Guest experience.

### Requirement 16: App navigation

**User Story:** As a signed-in user, I want persistent navigation outside a game. (B-206)

#### Acceptance Criteria

1. WHILE a signed-in account views Home, Teams, a Team_Dashboard, Stats, Account or Rule profiles, THE App SHALL show the App_Nav with HOME, TEAMS, STATS and ACCOUNT.
2. WHILE a game route is shown, THE App SHALL show the Game_Nav exactly as in v0.9.5 and not the App_Nav.
3. WHILE Game Setup, lineup or confirm is shown, THE App SHALL show neither bottom navigation.
4. WHILE the App is used by a Guest, THE App SHALL not show the App_Nav.
5. THE App SHALL mark the current App_Nav destination with `aria-current="page"`.
6. WHEN a person uses the browser back action after an App_Nav change, THE App SHALL return to the previous destination.

### Requirement 17: Home dashboard

**User Story:** As a signed-in user, I want my next games, unfinished games, results and teams in one place. (B-206)

#### Acceptance Criteria

1. THE App SHALL show on the Home_Dashboard the upcoming scheduled games of the account's teams, earliest first, at most 5.
2. THE App SHALL show on the Home_Dashboard every game on this device that is not Final, each with a Resume action for members with Scorer or above or for Device_Teams.
3. THE App SHALL show on the Home_Dashboard the 5 most recent Final games with their scores.
4. THE App SHALL show on the Home_Dashboard My Teams, each with the account's Team_Role or Owner badge.
5. WHEN Start Quick Game is chosen, THE App SHALL open Game Setup.
6. IF a Home_Dashboard section has no items, THEN THE App SHALL show a one-line empty state for that section.

### Requirement 18: Team dashboard structure

**User Story:** As any team member, I want one consistent team screen. (B-206)

#### Acceptance Criteria

1. THE App SHALL show a Team_Dashboard with sections Overview, Roster and Games for every team member and for Device_Teams.
2. WHERE the account is a Captain or the Owner of the team, THE App SHALL also show the Access section.
3. THE App SHALL show in Overview the team name, the season year, the account's Team_Role or Owner status, the team's win-loss-tie record and runs for and against, the next scheduled game and up to 3 recent results.
4. THE App SHALL compute the record and summaries with the existing library season functions, from games saved on this device.
5. WHERE the account may edit the roster or schedule games, THE App SHALL show quick links to Roster and to scheduling in Overview.
6. THE App SHALL keep the existing roster editor, saved lineups, scheduling and Access behaviour inside the Team_Dashboard sections.

### Requirement 19: Context-aware game actions

**User Story:** As a team member, I want the main action to match the game state and my role. (B-206)

#### Acceptance Criteria

1. WHILE a game of the team is open and not Final on this device and the account may score, THE App SHALL show Resume Scoring as the Primary_Action.
2. WHILE no game is open and an upcoming scheduled game has a lineup and the account may score, THE App SHALL show Start Scoring as the Primary_Action.
3. WHILE the next scheduled game has an empty lineup and the account may schedule games, THE App SHALL show Prepare Lineup as the Primary_Action.
4. WHILE the team has no upcoming scheduled game and the account may schedule games, THE App SHALL show Schedule Game as the Primary_Action.
5. WHILE none of the above applies and the team has a Final game on this device, THE App SHALL show View Game Summary as the Primary_Action.
6. THE App SHALL never show a Primary_Action that the Server would refuse for the account's Team_Role.
7. WHILE the account is a Viewer, THE App SHALL show only View Game Summary or no Primary_Action.

### Requirement 20: Mobile layout and accessibility

**User Story:** As a scorer at the field, I want compact, readable, touch-friendly screens. (B-206, design system)

#### Acceptance Criteria

1. THE App SHALL render the Home_Dashboard, Team_Dashboard and App_Nav at 360x800 and 390x844 without horizontal scrolling.
2. THE App SHALL give every App_Nav item and dashboard action a touch target of at least 44 by 44 CSS pixels.
3. THE App SHALL meet WCAG 2.1 AA text contrast on the new screens.
4. THE App SHALL show the Team_Dashboard Overview's Primary_Action within the first screen at both phone sizes.
5. THE App SHALL reuse the existing design tokens and component classes for the new screens.

### Requirement 21: Scoring and offline regressions

**User Story:** As a scorer, I want scoring to behave exactly as before. (Product invariants 1 and 3)

#### Acceptance Criteria

1. THE App SHALL keep guest and offline scoring, saving locally, restore and export unchanged.
2. THE App SHALL keep the in-game Score, Stats, Scorebook, Teams and More views unchanged.
3. THE Server SHALL keep game event append, hash chaining, scoring authority, claim, take-over and frozen game formats unchanged.
4. WHILE the device is offline, THE App SHALL let a member with Scorer or above start and continue scoring a team game from the Team_Dashboard.

### Requirement 22: Future multi-league architecture and steering

**User Story:** As a future maintainer, I want the path to formal leagues documented and the model written into steering. (B-205, D-01, D-40)

#### Acceptance Criteria

1. THE Server SHALL contain no league entity, league id column, tenant structure or league management function in v0.9.6.
2. THE design SHALL document how app-level League_Admin rows can become league-scoped administration without changing team ids, Owners, memberships or game data.
3. THE design SHALL document the limitations of the v0.9.6 model.
4. WHEN the authorization model is approved, THE project steering SHALL state the account-level and team-level model, the permission matrix and the Owner rules for future agents.
