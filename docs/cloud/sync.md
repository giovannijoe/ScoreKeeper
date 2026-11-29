# Offline-first sync and the cloud screens (v0.9.0, Milestone 4)

Milestone 4 connects the Milestone 3 cloud client to the app. **With no cloud settings in the build (every
build until Milestone 5 adds `.env.production`), the app is exactly v0.8.1**: same screens, same text, no
network request. A test proves it.

## What a user sees (cloud build only)

| Where | What |
|---|---|
| Setup page, and More during a game | **Account & sync** (“· sign in” while signed out) |
| Account & sync, signed out | Email → **Email me a code** → 6-digit code → **Sign in**. Invitation-only. Without signing in everything works on the device as before. |
| Account & sync, signed in | Sync status and **Sync now**, **Sign out** (local games and teams stay), **Conflicts**, **Games in the cloud** (status, plays waiting, who is scoring, **Download unsynced changes**, **Hand off scoring**, **Score this game here**, **Take over scoring**), **Teams** (**Put this team in the cloud**, **Team access** for owners: members, roles, remove, **Create invitation**), **Join a team** with an invitation code |
| Status strip (game in a cloud team) | **Local Saved**, **Syncing**, **Cloud Saved** or **Conflict**, in place of “Saved on this device”. A local save failure (**NOT SAVED**) and the storage-conflict lock still take priority. |
| Score view, game scored on another device | “Scoring is on another device.” All play buttons disabled, plus **Score this game** / **Take over scoring** where the role allows, and **Load it** when the cloud has a newer copy |
| Setup → Playing for | Cloud teams appear here; a game started for one belongs to that team and uploads |
| Stats | Teammates' games are downloaded, verified, replayed and added to the device's game library, so Stats shows them as usual. Statistics are always derived from the events. |

## How it works (`src/sync/engine.ts`)

- **Local first.** A play is saved to IndexedDB before anything else, exactly as in v0.8.1. The engine
  only reads the device's database and writes library copies (never the game open in the active slot).
- **Nothing is queued separately.** Unsynced plays are the plays after the acknowledged version and hash,
  so a crash, a closed tab or a lost answer can only mean "send again", which the server ignores by
  event id.
- **When it runs:** after every local save (play, team, profile), when the device comes back online, when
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
  Conflict, never last-write-wins. A viewer's local roster edits are not sent (shown with **Use the cloud
  team**). A cloud team cannot be deleted on one device.
- **Removing a game** from a device (Discard) is blocked while it has plays not in the cloud; afterwards
  the device does not download it again. It stays in the cloud for the team.

## Tests

| Suite | What it proves |
|---|---|
| `tests/v09/sync-engine.test.ts` (12, Node) | Definition of done 1, 2, 3, 5, 7 and 8 on simulated devices; backoff bounds; a multi-day outage and a paused project never sign out; a real session end does, keeping local plays; take-over during an outage (C4) and its resolution; hand-off and claim; team edit conflicts and viewers; C10 re-send; removed games stay removed; a play saved mid-round; a seeded randomized run with outages, lost answers and take-overs (no play lost, none twice, the viewer only ever holds a prefix of the cloud's game) |
| `tests/browser/cloud.spec.ts` (7, Playwright) | The real app in two or three browser contexts against `tests/cloud-sim/server.ts` (the in-memory server with the database's rules behind Supabase's HTTP endpoints): definition of done 1-8 end to end, cloud-off and signed-out builds make no cloud request, invitation-only sign-in, an outsider's direct requests get nothing, a paused cloud |
| `tests/browser/cloud-visual.spec.ts` (10 screenshots) | The new screens at both sizes, plus sign-in at 200% text. The existing 88 baselines are unchanged. |

The browser specs use a second build of the same app (`dist-cloud/`, built by `playwright.config.ts`
with the simulator's address). The real Supabase stack is covered by the contract tests in CI
(Milestone 3); the definition of done on two real phones against the `dev` project is a Milestone 5 gate.

## Known limits (v0.9.0)

- Teammates' games become part of the device's game library and stay after sign-out (like a downloaded
  backup). Signing out removes only the cached cloud copies.
- Statistics and exports are not yet labelled "provisional" while some plays are Local Saved.
- Polling, not push: a teammate sees new plays within about 30 seconds while the app is open.
- iPhone does not sync in the background: plays upload while the app is open.
