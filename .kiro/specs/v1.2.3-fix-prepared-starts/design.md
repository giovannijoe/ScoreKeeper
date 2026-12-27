# Prepared game start design

## Storage and sync

- In `App.tsx`, Start and Retry save pass the same game and pending plan to `saveGame`. In `storage/persistence.ts`, extend the existing account/team binding inside the active and library transaction. Preserve that metadata on later plays. A checked update in `preparedStartStore` prevents a late response from replacing a newer decision. The binding is device metadata. Game configuration, backups, hashes, scoring and the database contract stay unchanged.
- In `storage/scopedAccess.ts` expose starts to the current account. In `sync/engine.ts`, upgrade old team and Setup markers before normal upload. Use explicit IDs only. The current server RPC decides which game starts the plan. Check the returned plan ID and configuration hash, then allow normal play upload. Check the binding again immediately before upload to cover saves made during a sync round.
- Preserve pending starts on transport failure. Preserve refusals until a user decision. For a race, save the latest local history and winning ID in C6. The [sync state table](../../../docs/cloud/sync.md#starting-a-scheduled-game-v123-94-and-96) describes all transitions. No server rule or permission changes.

## Interaction

Home, Team Dashboard, Games, Score and Account & sync use the game ID and the same start state. Scoring continues while the device retries automatically. When a plan disappears, Score still leads to the affected game in Account & sync. A Captain, Co-Captain or Scorer can retry a known link or confirm sharing separately after a fresh role check. The confirmation explains the risk of creating two games. Viewers get no sharing controls. Existing Conflicts actions handle competing starts.

Follow [Scheduled start recovery](../../../docs/ux/design-system.md#scheduled-start-recovery-v123-94-and-96). Check pending, refused and competing starts at normal text size on 360×800 and 390×844, plus existing 200% coverage. Expect changes only to affected notices, status and actions. Keep screenshot baselines unchanged pending review.
