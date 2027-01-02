# Offline-first sync and the cloud screens (v0.9.0 and v0.9.1)

Milestone 4 connects the Milestone 3 cloud client to the app. **With no cloud settings in the build (every
build until Milestone 5 adds `.env.production`), the app is exactly v0.8.1**: same screens, same text, no
network request. A test proves it.

## What a user sees (cloud build only)

| Where | What |
|---|---|
| Setup page, and More during a game | **Account & sync** (“· sign in” while signed out) |
| Account & sync, signed out | Email → **Email me a code** → 6-digit code → **Sign in**. Invitation-only. Without signing in everything works on the device as before. |
| Account & sync, signed in | Sync status and **Sync now**, **Sign out** (local games and teams stay), **Conflicts**, **Games in the cloud** (status, plays waiting, who is scoring, **Download unsynced changes**, **Hand off scoring**, **Score this game here**, **Take over scoring**), **Teams** (**Put this team in the cloud** for device-only teams, **Team access** for owners: members, roles, remove, **Create invitation**), **Join a team** with an invitation code |
| Account & sync → **Sync details for troubleshooting** (collapsed) | Read-only. Per game: whether this device's copy uploads (scored by this account), is a **downloaded copy** of a teammate's game (never uploads) or is device-only; plays here, plays in the cloud and plays the cloud confirmed; who the cloud says is scoring (this device, another device by short id and same/other account, or nobody); open Conflicts; the last refusal; and one plain-words **Why**. **Copy report** puts the same as text on the clipboard (no email, token or plays; device and account ids shortened to 8 characters, game ids in full for `scripts/ops/game-diagnostics.sql`). `src/sync/diagnostics.ts`, `SyncEngine.diagnostics`. |
| Status strip (game in a cloud team) | **Local Saved**, **Syncing**, **Cloud Saved** or **Conflict**, in place of “Saved on this device”. A local save failure (**NOT SAVED**) and the storage-conflict lock still take priority. |
| Score view, game scored on another device | “Scoring is on another device.” All play buttons disabled, plus **Score this game** / **Take over scoring** where the role allows, and **Load it** when the cloud has a newer copy |
| Setup → Playing for | Account teams appear here. A game started by a permitted scorer for a pending team is saved locally and uploads after the team is confirmed |
| Stats | Teammates' games are downloaded, verified, replayed and added to the device's game library, so Stats shows them as usual. Statistics are always derived from the events. |

## How it works (`src/sync/engine.ts`)

- **Local first.** A play is saved to IndexedDB before anything else, exactly as in v0.8.1. The engine
  only reads the device's database and writes library copies (never the game open in the active slot).
- **Game events are not queued separately.** Unsynced plays are the plays after the acknowledged version and hash,
  so a crash, a closed tab or a lost answer can only mean "send again", which the server ignores by
  event id.
- **When it runs:** after every local save (play or team), when the device comes back online, when
  the app becomes visible, after sign-in, and every 30 seconds while the app is on screen. Not while
  hidden. One tab at a time (Web Locks). Push, then pull.
- **Retries:** 2 seconds, doubling to at most 5 minutes, with jitter. A play saved during a round triggers
  one more round straight away.
- **Never signed out by an outage.** Offline, a paused Free project and server errors are "cannot be
  reached": plays stay Local Saved for as long as it takes. Only Supabase Auth itself ending the session
  signs the user out, and that never touches local data.
- **One scorer per game.** The device that starts a game scores it. Others follow it read-only. **Hand
  off scoring** (everything Cloud Saved) lets a scorer claim it; the owner (or the same user on another
  device) can **Take over scoring**. Plays the old device made offline afterwards become a Conflict
  (C4) with a downloadable copy. If a device takes over a game it had itself scored further offline, its
  extra plays are uploaded when the cloud is still a prefix of them, otherwise kept as a conflict copy.
- **Conflicts are never resolved automatically.** Each keeps a normal game backup (or teams file) of this
  device's version. Options: **Download my version**, **Use the cloud game** (downloads yours first),
  **Use the cloud team**, and for a cloud restored to an earlier point (C10) **Re-send from this device**
  (owner or the scorer), which only sends plays after the point the cloud still has.
- **Team edits** go up with the row version they were based on; a teammate's change in between is a
  Conflict, never last-write-wins. The roster, team name, current default lineup and presets are writable by Owner and Scorer of that team only. Viewer sees the roster read-only; neither team imports nor deletion in the Teams editor can replace a shared roster. The last successfully checked role is kept per account and team. It lets known editors stage local roster changes even after a long outage or restart. It never authorizes upload. D-81 (v1.2.2, #96): a Scorer-or-above role confirmed live in the current sign-in session also lets the member start a new team game offline, after any wait; the start is provisional (saved on the device, linked and uploaded on reconnect, where the server checks the role again; a refusal keeps every play). Signing out, a change of account or a role the server removed ends it. Scoring an existing game still follows the one-scorer rules. Every sync round checks current membership before sending writes; a confirmed downgrade or missing membership replaces the saved role and leaves refused edits on this device. An older installation needs one successful check before it can allow offline edits to an existing shared roster.
- **Removing a game** from a device (Discard) is blocked while it has plays not in the cloud; afterwards
  the device does not download it again. It stays in the cloud for the team.

## Tests

| Suite | What it proves |
|---|---|
| `tests/v09/sync-engine.test.ts` (12, Node) | Definition of done 1, 2, 3, 5, 7 and 8 on simulated devices; backoff bounds; a multi-day outage and a paused project never sign out; a real session end does, keeping local plays; take-over during an outage (C4) and its resolution; hand-off and claim; team edit conflicts and viewers; C10 re-send; removed games stay removed; a play saved mid-round; a seeded randomized run with outages, lost answers and take-overs (no play lost, none twice, the viewer only ever holds a prefix of the cloud's game) |
| `tests/v09/team-intent.test.ts` (8, Node) | Account-bound downloads and claims; legacy acknowledgement/assignment adoption without rewriting games; roster and scorebook access and exports after membership removal; pending edits retained; device-only games stay available |
| `tests/browser/cloud.spec.ts` (7, Playwright) | The real app in two or three browser contexts against `tests/cloud-sim/server.ts` (the in-memory server with the database's rules behind Supabase's HTTP endpoints): definition of done 1-8 end to end, cloud-off and signed-out builds make no cloud request, invitation-only sign-in, an outsider's direct requests get nothing, a paused cloud |
| `tests/browser/cloud-visual.spec.ts` (10 screenshots) | The new screens at both sizes, plus sign-in at 200% text. The existing 88 baselines are unchanged. |

The browser specs use a second build of the same app (`dist-cloud/`, built by `playwright.config.ts`
with the simulator's address). The real Supabase stack is covered by the contract tests in CI
(Milestone 3); the definition of done on two real phones against the `dev` project is a Milestone 5 gate.

## Scoring access in the current sign-in (v1.2.3, #96)

Dashboard, schedule and Setup use the start permission confirmed for this
sign-in. The last confirmed roster role still controls what can be read.
A fresh server role check saves its sign-in ID with the membership
snapshot. Reloading or refreshing a token keeps that ID. Signing in again
gets a new one. Sessions created before this change need one online role
check before they can start another cloud team game offline.

When a scorer becomes a Viewer, the game and its plays stay saved on this
device and can be downloaded from Account & sync. The Viewer cannot
upload, retry a link or share it as a separate team game. When an online
check confirms scoring access again, a start paused because of the Viewer
role retries the original link. A cancelled plan or a competing start is
handled by the existing repair or Conflict choices. When membership is
removed altogether, the shared copy and its recovery actions are hidden
until access returns. Its local bytes are retained.

## Opening or removing a team game (v1.2.3, #48 and NEW-4)

Opening the cloud copy from a Started card, the duplicate warning or
**Load it** checks the game's current team disposition before and after
fetching its plays. A team-discarded game is refused even when the last
sync still shows it. A cloud download needs a connection. Existing device
copies can still be read offline.

Removing a team copy from this device first saves the account's hide
mark, then deletes the local bytes. A failed deletion rolls back the mark
if that attempt created it. If interrupted, the copy is either still on
the device or already protected from automatic download. Sync rechecks
the mark at installation. Browser tabs with Web Locks serialize that
check and local write with removal. Explicit re-download asks first and
clears the mark only after the copy is installed. Propagating a team
discard to devices that already hold a copy is part of WP-3b.

## Choosing a saved game conflict (v1.2.3, #89)

**Download my version** and **Keep my game** resolve the selected conflict
by its ID. They use the saved scorebook or a replayable continuation from
this device. A continuation has the same immutable configuration and the
same full sequence of saved events, including their timestamps and actions.

**Keep my game** first compares the downloaded cloud version with the
game's live cloud head, not the last sync, because another device may
still be scoring it. It then publishes the downloaded plays under a new
game ID. A retry reuses the ID for that conflict. The client verifies the new game's
cloud head against the download before replacing local copies, clearing
the selected conflict or attempting to discard the earlier cloud game.
The Captain and Co-Captain discard rule still applies. **Use the cloud
game** saves the verified cloud copy before clearing the selected conflict.
Other conflict copies stay available for review.

## Starting a scheduled game (v1.2.3, #94 and #96)

The first IndexedDB transaction saves the active game, library copy and
account/team binding together. The binding includes the plan ID and a pending
start. **Retry save** repeats that transaction for the same game. A team card
or Setup receipt can show the start, but losing either cannot release an upload.
The game format, exported files and server records are unchanged.

| Local start state | What sync does |
| --- | --- |
| Pending | Call `start_scheduled_game` with the same team, plan, game ID and configuration. Repeat on reconnect or after a lost response. Scoring continues locally. |
| Linked | Verify the returned plan ID and configuration hash before allowing ordinary game sync. Cloud Saved still requires acknowledgement of the plays. |
| Refused | Keep the plays on this device. Account & sync retains the reason and recovery actions even if the team cancelled the plan. A scorer can retry or confirm sharing separately. |
| Conflict | Another start won the plan. Preserve the local game and the winning ID in the existing C6 recovery flow. |
| Detached | The scorer explicitly chose to share this game separately. Upload the original game ID and plays without changing the schedule. |

Before upload, sync upgrades v1.2.2 pending team markers and saved Setup
receipts for the current account. A recorded refusal takes priority over a
pending marker. Conflicting plan IDs require review. An existing binding
decision takes priority over both sources. A team assignment or a game
acknowledgement alone cannot establish a plan link. Older games with no
surviving start evidence cannot be matched reliably by date or opponent.
This change does not remove games already shared by an older client.

## One record per game and the follower update (v1.2.4, #99, #98, #100)
The game index (`src/sync/gameIndex.ts`) is a pure selector with one entry per
game ID this account may read on this device. Each entry gives the team ID,
the lifecycle (live, Final or discarded, from the team's game row; a
device-only game from its own copy), the copy state (scoring here, following,
device only, needs review, not here, or unknown), the accepted version, the local
and unsent plays, the scoring holder and the plan link. A refused link or proven
divergence needs review. When the accepted history cannot be established, the
unsent count is null. It is not a store and holds
no totals. The engine builds it on every refresh and publishes it on the sync
snapshot as `index`. Before the first pull in a session it reads the cached team
lists, so it also works after an offline start. Each pull publishes the complete
team game list before downloading individual play histories.

A device that follows a game with it open now receives newer accepted plays,
including the Final, within one sync (#98). The open copy is written only when
this device does not score it, it has no unsent plays, no pending start link and
no open Conflict, and the downloaded history contains every play of it. The app
then writes through `persist` with the scoring slot's revision check, keeps the
copy's team binding and does not change the view. A former scorer's copy that
follows this way moves its acknowledgement forward to the accepted version.
If a download leaves an old acknowledgement, the next upload attempt checks
the cached history against the current cloud head. When that proves every local
play was accepted, it repairs the acknowledgement and skips the append.
A scorer's copy, or any copy with a local tail or a Conflict, is still never
written underneath.

A started plan's card follows its game (#100): it stays under **Started** while
the game is live or while this device does not know the game's state, and leaves
when the game is Final or discarded for the team. An available linked Final result
stays under Saved games after a team rename. Device-only plans use their local
game binding. A restore brings a live game back to Started.
Removing or repointing a started plan stays in #48 (WP-9).

A cloud team's season (WP-4, D-87) is its cloud record by team ID
(`src/sync/teamSeason.ts`): every Final, not discarded game with its accepted log,
on every device (D-105). Each sync fetches the accepted log of any such game this
device does not keep as it is (removed here, a copy with a different tail, or a
copy of the same length whose hash chain does not end at the row's head) into
the sync cache, never the library; `engine.seasonStates` replays it, also offline.
The season reads a counted game only from a copy that is the accepted log
(`seasonGameIds`): this device's own copy of another history never stands in.
Stats, the team dashboard and the season CSV share one date lookup, which also
reads the cached accepted copy and the cached team record offline, and Roll
Previous Lineup takes its source from the same accepted copies, skipping a game
the record shows as reopened or discarded (#68 review).
Offline the season is the record of the last sync, labelled with that time. The WP-3a parity report was removed with it (#124).
## Team creation and upgrade (v0.9.1)

- Creating a team signed in saves the roster and a create intent to IndexedDB in the same transaction. Sync retries with the same account, stable team/player IDs and original create name, then uses normal row-version checks for edits. An account the Server has said cannot create cloud teams (a Standard User; the app asks at creation when the answer has not loaded) saves a Device_Team instead, with no intent (#131). D-107 (#144): when the Server refuses a create intent with `NOT_TEAM_ADMIN` (made offline before any answer), the team is kept on this device in one IndexedDB transaction (`keepTeamOnDevice`): the account copy becomes the Device_Team with the same ID and content, its games lose their cloud binding and become its device games with every play, and a scheduled game one of them began from is Started with it, as a device start records it. The engine forgets their assignments (`unassignTeam`) before that write, so no assignment outlives the move; if the move fails or the app closes, the games keep their bindings and the next round moves them, and adoption never binds a game kept as that team's device game again. A play or first save that read the binding before the move saves as the team's device game (`saveGame` checks the teams in its own transaction). Create team waits at most `CAPABILITY_WAIT_MS` (4 s) for the account's answer; a request still open then counts as no answer. Other refusals, such as `QUOTA`, keep the intent and show the refusal. `Teams & rosters` and `Account & sync` distinguish device-only, pending, offline, cloud-saved, blocked and conflict states. A conflicting copy is kept for explicit recovery. Requests already sent before sign-out may finish under the old account; the next account cannot resume them.
- Scheduled games (D-68): Save scheduled game and Cancel game save the team immediately (with any open roster draft), so the plan and its lineup upload like Save team. A draft started before the saved team changed is never saved over it: the change stays in the draft and the Conflict is shown.
- Imported games (D-67): signed in, an import from a Team Dashboard adds the games to that team, and an import from Stats asks which team (only teams where the account is Scorer or higher) or keeps them on this device. Added games upload like a game scored for the team, so the team's other devices download them. A game already linked to another team, or another account's copy on this device, is never relinked. Signed out, imported games stay on this device.
- Signed-out and imported teams are device-only. **Put this team in the cloud** is an explicit, account-bound action for legacy device-only teams. After sharing, the device-only source is retained in storage but no longer offered as a separate team with the same ID. Signing out retains known cloud roster IDs even if they were identified only by the old cache. Imports containing any known shared or pending ID are rejected without applying other rows in the file.
- Team copies are account-scoped even when both accounts are members of the same team. Upgrade hides old device-wide copies with recognized cloud IDs (sync records or cache). Those rows are retained unchanged; authorized accounts download a new scoped copy. Unattributed v0.9.0 roster edits are **not** automatically applied to a cloud team: export any unsynced roster from v0.9.0 before upgrading if you need to reconcile it manually. If the browser has no sync metadata identifying an old cloud copy, the app cannot distinguish it from a legacy device-only roster. No schema-version bump, server migration, changes to RLS/RPC authorization, or automatic cloud deletions are required.
- Cloud downloads, open/claim, and conflict recovery record account/team provenance alongside the local game in the same transaction. The link is outside the backup and scoring hash. A downloaded observer copy is not queued for upload. Sign-out or switching accounts hides these copies from the score, library and exports. Once a complete membership check confirms removal, the shared roster and game copies are also withheld for that account; pending changes stay on the device without being exported/shared. Ordinary offline access remains available to that account based on its last confirmed membership.
- On upgrade, existing game IDs found in cloud sync metadata are protected before adoption. Only one unambiguous account/team from an acknowledgement or assignment is eligible for adoption, even offline. Binding records provenance, not permission: a confirmed membership removal still hides the game. Shared scorebooks wait for durable membership on startup; never-checked membership is not access. Same-origin tabs reread their own membership when notified, and on focus or visibility changes. Conflict exports, including saved fallback copies, recheck membership before download. No gameplay is changed. Cache-only or conflicting references remain protected and are never assigned or overwritten automatically; a separate browser can download a fresh copy. An old detached download with no remaining cloud metadata cannot be distinguished from a local-only game. Legacy local teams and games otherwise remain available.
- The v0.9.0 profile fan-out implicitly copied all device profiles to every writable team, including profiles downloaded from other teams. The app no longer downloads team profiles into the global local list or republishes device profiles to teams. Existing profile versions and frozen game rules are untouched. Local-only profile creation remains available for local games; only game-specific rule choices are available in shared team setup. The existing team-scoped backend profile contract remains unchanged; a scoped profile management/authority design is deferred.

## Known limits (v0.9.0)

- Signed-in team copies stay on the device but are excluded from other accounts’ libraries and exports. Signing out clears disposable cloud cache, not account-bound scorebooks or pending edits.
- Statistics and exports are not yet labelled "provisional" while some plays are Local Saved.
- Polling, not push: a teammate sees new plays within about 30 seconds while the app is open.
- iPhone does not sync in the background: plays upload while the app is open.
