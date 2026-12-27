# Prepared game start design

## Storage and sync

- In `App.tsx`, Start and Retry save pass the same game and pending plan to `saveGame`. In `storage/persistence.ts`, extend the existing account/team binding inside the active and library transaction. Preserve that metadata on later plays. A checked update in `preparedStartStore` prevents a late response from replacing a newer decision. The binding is device metadata. Game configuration, backups, hashes, scoring and the database contract stay unchanged.
- In `storage/scopedAccess.ts` expose starts to the current account. In `sync/engine.ts`, upgrade old team and Setup markers before normal upload. Use explicit IDs only. The current server RPC decides which game starts the plan. Check the returned plan ID and configuration hash, then allow normal play upload. Check the binding again immediately before upload to cover saves made during a sync round.
- Preserve pending starts on transport failure. Preserve refusals until a user decision. For a race, save the latest local history and winning ID in C6. The [sync state table](../../../docs/cloud/sync.md#starting-a-scheduled-game-v123-94-and-96) describes all transitions. No server rule or permission changes.

## Interaction

Home, Team Dashboard, Games, Score and Account & sync use the game ID and the same start state. Scoring continues while the device retries automatically. When a plan disappears, Score still leads to the affected game in Account & sync. A Captain, Co-Captain or Scorer can retry a known link or confirm sharing separately after a fresh role check. The confirmation explains the risk of creating two games. Viewers get no sharing controls. Existing Conflicts actions handle competing starts.

Follow [Scheduled start recovery](../../../docs/ux/design-system.md#scheduled-start-recovery-v123-94-and-96). Check pending, refused and competing starts at normal text size on 360×800 and 390×844, plus existing 200% coverage. Expect changes only to affected notices, status and actions. Keep screenshot baselines unchanged pending review.

## Setup restoration

`storage/setupDrafts.ts` keeps one account-scoped selection with the exact team and plan IDs. `App.tsx` sets it when opening a prepared setup and clears it for Quick Game, a successful start, an unavailable setup or an explicit switch to an unscheduled game. Older draft records stay available from their plans.

Wait for the current account's membership and roster shelf, then check the selected plan against its readable schedule before reading its draft. Render Setup and Confirm Game only with data from the current account. A change of account hides the old form and notice immediately. An unavailable plan shows generic copy with a Dismiss action. Follow [Restoring Game Setup](../../../docs/ux/design-system.md#restoring-game-setup-v123-60-and-95) for the two phone sizes.

## Conflict recovery

`sync/history.ts` compares the canonical configuration and full event prefix after replaying a backup. `Cloud.tsx` passes the selected conflict ID and the downloaded JSON to `sync/engine.ts`. The engine checks membership, reloads the conflict and verifies that the chosen history still matches. Keep my game replays it under a new ID stable for that conflict and confirms the published cloud head before cleanup. Device storage checks the saved copy and its binding before removal. Use the cloud game records only the acknowledgement for the version installed.

Use the existing backup downloads and confirmation in Account & sync. These choices still follow D-36 for discarding the earlier game. If the upload cannot be verified or a local copy has changed, keep the conflict available. No layout change is expected. Check the existing controls at 360×800 and 390×844.

## Discard and device removal

`sync/engine.ts` reads one game's live disposition through the existing authorized games table. `SupabaseGateway` bypasses cached HTTP responses for those reads. The engine checks the head again after fetching the scorebook and only installs a verified matching copy. `App.tsx` uses this path for list opens and updates to an open game. Devices keep their existing offline resume path.

Store the existing hide mark before deleting local game bytes. A failed deletion only undoes a mark created by that attempt. Use the same local write lock for removal, installing a list download and importing sync downloads. The Upcoming dialog closes before reporting an unavailable Started game. Review the [Started game notice](../../../docs/ux/design-system.md#opening-a-started-game-v123-48) at both phone sizes. The database and server permissions stay as deployed. WP-3b covers applying a team discard to copies already on other devices.

## Sign-in and role recovery

`auth.ts` gives each sign-in a device-generated ID, kept through reload and token refresh. `syncStore.ts` records that ID with the roles from a complete server check. `SyncEngine.startRole` supplies the same capability to the start command and `App.tsx`. Team Dashboard, Teams, Game Setup and Confirm Game explain the missing permission using existing styles. Existing games retain their own scoring authority checks.

Sync pauses a pending prepared link when the server confirms a Viewer role. Account & sync authorizes the file download against current membership. After a confirmed upgrade to a scoring role, sync retries the original prepared link. The server still decides whether it can link. After removal, account scoping withholds the game and file until the team verifies access again. Review [Start and recovery access](../../../docs/ux/design-system.md#start-and-recovery-access-v123-96) at both phone sizes.
