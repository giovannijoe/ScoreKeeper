# v0.9.3 · joint findings 1 to 4 (report)

Status of the four open findings from the v0.9.2 dev-site test. Findings 2 and 4 were to be **investigated before anything is changed**;
nothing in v0.9.3 changes their code paths or any stored data. Finding 1 is **designed here and built in v0.9.5** (decided 2026-12-11).

## 1 · Game-log Conflict: "Keep my game" (design; build in v0.9.5)

Today a game Conflict offers only **Use the cloud game** (the device's version is saved as a file first). A cloud game log is append-only
and hash-chained, and a database trigger refuses any update or delete of `game_events`. So "keep mine" can never overwrite the cloud log in
place. Two designs keep that guarantee:

| | Option A · keep mine as a new game (no migration) | Option B · archive and replace (migration) |
|---|---|---|
| What happens | 1. Both versions are saved as files. 2. This device's log is uploaded as a **new** cloud game (new id), held by this device. 3. The cloud's version is **discarded** (soft delete; Undiscard brings it back). | A Captain-only server function moves the cloud log into a new archive table, installs this device's log under the **same** game id, and moves scoring authority to this device (epoch + 1). |
| Ids | The kept game gets a new id; the device's library record and active slot are re-keyed, with the person's confirmation. | The id stays. |
| Database | No change. Uses `create_game`, `append_game_events`, `discard_game`. | New table (RLS, backup tooling: `scripts/backup/dump.ts`, `scripts/ops/expected-sql.sh`, `tests/v09/backup.test.ts`), an exception path through the append-only guard, pgTAP. |
| Who | Discarding is Captain-only today; with the v0.9.4 roles a Captain or Co-Captain completes it. A Scorer can upload the new game; the old one stays until a Captain discards it, and both are listed meanwhile. | Captain only. |
| Risk | Two games for one date until the discard; season stats exclude discarded games, so nothing is counted twice after it. | Touches the one guarantee every other cloud rule depends on (an uploaded play is never changed). |
| Size | M | L |

**Recommendation: A**, built in v0.9.5 with the v0.9.4 roles in place. It never changes an uploaded play and needs no migration.
**Questions for v0.9.5:** may a Scorer start "Keep my game" (leaving the discard to a Captain), or only a Captain or Co-Captain? Is a new game id acceptable (it appears only in files and backups)?

## 2 · "Use the cloud game → The cloud cannot be reached" while Sync works (reproduce first; no code changed)

- **What the code does** (`src/components/Cloud.tsx`, `resolveGame`): it first downloads "your version" as a file, then fetches the cloud
  copy. If the fetch fails it says: "Your version was downloaded, but the cloud game could not be fetched, so nothing was replaced and the
  Conflict stays." followed by the reason. A network-level failure gives "The cloud cannot be reached"; since v0.9.2 a server error names
  its HTTP status instead.
- **Leading hypothesis (unproven):** on iPad Safari the file download started a moment earlier interrupts the next request, which then
  fails at the network level. Background Sync never downloads a file, so it keeps working.
- **Second hypothesis:** a real server error (the message would then say "(HTTP nnn)").
- **Reproduction on the dev site:** make one game Conflict between two devices (score the same game offline on both, then go online).
  Tap **Use the cloud game** on the iPad (Safari), then repeat on the MacBook and on the S24. Send the exact sentence from each, and whether
  it contains "(HTTP …)". If only Safari fails and the sentence has no HTTP status, the fix is small: fetch and check the cloud copy first,
  then download the file, then replace.

## 3 · Update banner on iPad Chrome (deferred to v0.9.5)

The banner wording was done in v0.9.2 ("Update ready…"; it never tells anyone to clear site data). The proposed **Use the new version now**
button needs the waiting service worker to accept a "take over" message. `src/sw.template.js` has no such message today, and this kit's
safeguard script refuses any change to the service worker file. A worker learns the message only in the version that ships it, so the
button could first work at the update **after** that one. Recommendation: plan it for v0.9.5 as an approved service-worker change, then
field-test it on iPad Chrome, iPad Safari, S24 Chrome and the MacBook. The "about 24 hours" recovery stays unproven until then.

## 4 · Lineup loss (investigated; no data touched; hardening only with your approval)

What was lost is unknown (your answer, 2026-12-11). Code paths that can make a lineup disappear:

| | Path | Evidence that would show it | Proposed hardening |
|---|---|---|---|
| H1 | Game setup is rebuilt when the signed-in account changes (`App.tsx`: `key={[accountId, removedTeamStamp]}`). An order being built on the Lineup page and not yet saved resets after sign-in, sign-out or a session ending. | Nothing in the database: the order was never saved. Fits "I set it up and it was gone". | Keep the in-progress setup when the same account reconnects. |
| H2 | **Keep my team** on a team Conflict sends this device's team record. If another device saved a default lineup meanwhile, it is cleared. The cloud's copy is in the downloaded file. | A `team.default_lineup_cleared` row in `audit_log` (written since v0.9.2). | Before Keep my team replaces the cloud team, name any default lineup or preset the cloud has and this device lacks. |
| H3 | **Use the cloud team** replaces a local default lineup or preset that had not been uploaded. The device's copy is downloaded first. | A downloaded "my-version" file holding the lineup. | Same naming step as H2, in the other direction. |
| H4 | A lineup saved while signed out, or under another account, is in a different local copy of the team. | The lineup reappears when signed out (or under the other account). | None needed; a one-line note on Teams when signed-out copies exist. |

Removed presets are soft-deleted (`deleted_at`) but not audited. The next evidence is the read-only dev SQL in the v0.9.3 assessment
(Appendix B: team audit rows, every preset including removed ones, which teams have a default lineup). v0.9.3 adds a regression test that
a lineup made in the team's Lineups section survives Save team and appears in game setup.
