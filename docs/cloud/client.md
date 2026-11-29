# ScoreKeeper cloud client (v0.9.0, Milestone 3)

Milestone 3 adds the code that moves teams, rosters, lineup presets, league profiles and games between this
device and the cloud database. **Nothing in the app calls it yet**: the screens, the scoring engine, local
storage and the production build are unchanged. Milestone 4 adds the automatic sync engine, the
Local Saved / Syncing / Cloud Saved / Conflict status and the sign-in and conflict screens on top of it
(see [sync.md](sync.md)).

## Files (`src/sync/`)

| File | What it does |
|---|---|
| `canonical.ts` | The hash contract shared with the database: canonical JSON, SHA-256, config, payload and chain hashes. Pure and synchronous. |
| `model.ts` | Pure rules: unsynced plays derived from the game, log comparison (in sync, ahead, behind, diverged), batching, conflict cases C2–C10, the four status labels, team/roster/preset mapping and "what changed" planning. |
| `gateway.ts` | The `CloudGateway` interface: every read and write the app may ask of the cloud. |
| `supabaseGateway.ts` | The real gateway: Supabase's Data API with the signed-in user's session. Reads are table selects filtered by Row Level Security; every write is one server function. |
| `auth.ts` | Sign-in with a 6-digit email code; session refresh; sign-out. No password exists anywhere. |
| `syncStore.ts` | A new IndexedDB database, `diamond-ledger-sync-1`: device id, what the cloud confirmed, conflict copies, a cache of the cloud. It never opens the game database `diamond-ledger-v4`. |
| `operations.ts` | Upload a game, download a game, become the scorer, push a team, pull teams, push a league profile. Each is safe to repeat after any failure. |
| `fakeGateway.ts` | An in-memory server with the same rules, for tests only. Nothing in the app imports it, so it is not in the production build. |

## No new dependency

The plan proposed `@supabase/supabase-js`. It is not used: the two Supabase APIs the app needs (Auth's email
code and the Data API's table reads and function calls) are small documented HTTP APIs, and calling them
directly keeps `package.json` dependencies and `package-lock.json` unchanged, adds nothing to the bundle and
keeps every request visible in one file. The rules the SDK would have provided are implemented and tested
here: one refresh for many callers, refresh-token rotation across tabs, and the publishable-key header.

## Safety rules (each one has tests)

- **Local first.** The local game is committed before anything is sent and is never changed, replaced or
  deleted by sync. Unsynced plays are *derived* from the game (everything after the acknowledged prefix,
  checked by hash), so there is no separate outbox that could drift.
- **Acknowledgements only move forward,** and only to a hash this device computed itself. A server answer that
  does not match is treated as a conflict, never accepted.
- **Retries are safe.** A lost response is retried with the same events (the server skips what it already
  stored) or the same mutation id (derived from the change itself), so nothing is applied twice.
- **No silent overwrite.** Every conflict keeps a copy of the local version (a normal game backup that the
  existing Restore opens) and returns a Conflict. Team records carry the row version they were based on.
- **Downloads are verified** link by link against the hash chain and replayed by the real engine before they
  are shown or cached. Statistics are always computed from the replayed plays.
- **Never signed out by an outage.** Offline, a paused project or a server error keeps the session. Only the
  server rejecting the session ends it, and that never touches local data. Sign-out works offline.

## Tests

| Suite | Where | What |
|---|---|---|
| `tests/v09/canonical.test.ts` | Every unit run | SHA-256 against Node's, the database's own test vectors, canonical JSON rules |
| `tests/v09/model.test.ts` | Every unit run | Unsynced plays, log comparison, batching, conflict cases, status priority, team mapping |
| `tests/v09/sync-store.test.ts` | Every unit run | Separate database, device id, forward-only acknowledgements, per-user data |
| `tests/v09/sync-operations.test.ts` | Every unit run | Outages, lost responses, take-over during an outage (C4), restored backups (C5, C6), a rolled-back cloud (C10), seeded random outages, tampered logs, two-device team edits |
| `tests/v09/auth.test.ts`, `supabase-gateway.test.ts` | Every unit run | Requests and error handling against a scripted stand-in for Supabase |
| `tests/v09/contract.ts` via `contract-fake.test.ts` | Every unit run | The gateway contract against the in-memory server |
| `tests/cloud/contract-supabase.test.ts` | CI `database` job | **The same contract against a real local Supabase stack**, plus anonymous access and the publishable key |
