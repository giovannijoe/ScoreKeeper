# Authorization model
Normative for v0.9.6 (B-205, B-206, D-40, D-42 to D-51). Detail: `.kiro/specs/v0.9.6-auth-ia-redesign/`.

## Account level (app-wide)
| Level | Source of truth | May do |
|---|---|---|
| App Admin | `app_metadata.is_app_admin` | Approve/decline/grant/revoke League Admins, set Team_Quota, list and reassign team ownership. Independent of League Admin: one may be held without the other |
| League Admin | active row in `public.league_admins` | Create and own cloud teams within Team_Quota (default 5, 0..50), receive ownership transfers |
| Standard User | signed in, neither of the above | Join teams by invitation; keep creating and scoring Device_Teams on this device |
| Guest | not signed in | Score on this device; no cloud writes |

The allowlist only permits sign-up; it no longer grants team creation. Old RPC names (`can_create_teams`, `request_captain_account`, `admin_*captain_account*`) stay as wrappers over this model for v0.9.5 devices (D-28, D-45, D-49).

## Team level (one team only)
Team_Role: **Captain** (database `owner`), **Co-Captain** (`co_captain`), **Scorer** (`scorer`), **Viewer** (`viewer`). Roles never cross teams. Roster_Players are not accounts.

**Terminology trap.** The database role `owner` is the **Captain**. The accountable **Owner** is `teams.owned_by`. A Captain is not necessarily the Owner. In code comments, prompts and reviews write "Captain (role `owner`)" or "Owner (`owned_by`)", never a bare "owner". A Captain-level check is `require_role(…, 'owner')`; `co_captain` is the lower Co-Captain rank.

Each cloud team has exactly one accountable **Owner** (`teams.owned_by`), who also holds the Captain Team_Role. `teams.created_by` never changes. The Owner is the only member who may delete the team, transfer ownership, or invite, promote, demote or remove a Captain. A Captain who is not the Owner keeps every other Captain action. A Standard User who is Captain keeps every Captain action in that team (D-42, D-43).

## Permission matrix (minimum Team_Role; Owner = the team's Owner only)
| Action | Minimum |
|---|---|
| View team, roster, schedule, games, statistics, scorebooks | Viewer |
| Start unscheduled or scheduled game, claim, resume, record events, game-only lineup changes at setup (D-24) | Scorer |
| Edit roster, saved lineups, team name, type and ROE default; schedule, edit and cancel games; prepare scheduled lineups; reopen a Final game; discard (or that game's scorer, D-25) | Co-Captain |
| Invite, change and remove Co-Captains, Scorers and Viewers; legacy team rule profiles (older clients); undiscard | Captain |
| Invite as Captain, promote to or demote from Captain, remove a Captain; delete the team; transfer ownership | Owner |
| Device_Team | every roster, lineup and scheduling action; no Access section |

## Quota, transfer and revocation
- Owned_Count counts non-deleted teams where `owned_by` is the account; memberships in other accounts' teams do not count. Creation and incoming transfer serialize on the account's `league_admins` row, so Owned_Count never exceeds Team_Quota.
- Transfer or App Admin reassignment is immediate and audited, to an eligible active League Admin below quota; the new Owner becomes Captain, the previous Owner stays Captain, and games, events, rosters, lineups, schedules and other memberships are untouched (D-44).
- Revoking League Admin or lowering Team_Quota never removes a team, an Owner or a membership: the account keeps Owner powers on its teams and loses only new creation and incoming transfers (D-50).
- Migration backfills one Owner per team (creator if Captain, else earliest-joined Captain, else creator with `needs_review`) and League Admins from the v0.9.5 rule with quota greatest(5, Owned_Count) (D-46).

## The Server decides; `permissions.ts` mirrors
The database functions, RLS policies and triggers are the only authority. `src/sync/permissions.ts` (`teamCapabilities`) mirrors the matrix only to show or hide controls; hiding a control is never security. The fake cloud mirrors the same rules, and property/contract tests prove the mirror equals the Server. Every write is re-checked server-side.

Role-aware screens (Home, Team Dashboard, Account panels, primary actions) may differ by account level, Team_Role, Owner and Device_Team, but take those facts from the Server through this mirror and never add permission logic of their own. Name props and variables for what they hold: a list filtered by `role === 'owner'` is Captain teams, not owned teams (D-56).

## Rule template publishing (D-69)

The public catalog gives guests and signed-in accounts read access to published versions. An App Admin can publish across the catalog and grant or revoke access to an individual template ID. A League Admin can publish an assigned template only while their League Admin grant remains active. Team roles have no effect on catalog publishing. The database verifies each publish and grant.

## v2.0 boundary
v0.9.6 has no league entity, league id, tenant structure or league management function. League Admin is global and app-level. v2.0 adds `leagues`, nullable `teams.league_id` and `league_memberships`; one membership per active `league_admins` row seeds it, quotas may move per league, and `owned_by`, `created_by`, memberships, games and events stay unchanged. League-scoped checks become `private.is_league_admin_of(league_id, uid)`; team-role checks (`has_team_role`) do not change. The official league score stays separate from team scorebooks (invariant 4).