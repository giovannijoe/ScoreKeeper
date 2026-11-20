> Historical v0.1 design context. For implemented v0.2 rules and limits, see [scoring-audit.md](scoring-audit.md) and the root README.

# Product specification and milestone mapping

## Scope and audience

Diamond Ledger is a field-readable, mobile-first slowpitch scorebook. **Milestone A** supports one scorer using one local browser profile. It does not deliver the full collaborative MVP. A league operator must validate rules before relying on it. Every sample player is fictional: Mike #12, Giovanni #24, Chris #7, Alex #18 and six additional fictional teammates.

## A1 — Frozen game setup (implemented)

Opponent is required, not optional. Capture our team, game date, home/away and batting order with setup reorder/add/remove. Freeze roster, league rules and a separate scoring policy in the game configuration. Default rules: 7 regulation innings, 5-run **hard** half-inning cap, 3 outs. Open last is optional and bypasses only the cap, never outs. Home bats bottom; away bats top.

A rule edit is not retroactively applied to a game. Mercy rules, home-run limits and league walk variants are **not** simulated. There is no final-play cap exemption.

## A2 — Auditable transition engine (implemented)

Standalone TypeScript with no React/storage dependency. Input is immutable game state plus a discriminated command; output is success with a new frozen state or rejection with the original state. Commands supply their event ID, timestamp and `expectedVersion`. Replay validates configuration and every original historical event, even those subsequently undone. Version equals full log length, including undo metadata. Previously used IDs cannot be reused.

The full append-only log is authoritative. Replaying derives score, half/inning, bases with runner/player identities, outs, batting index and stats. Proposals do not append events. Correction is restricted to **latest-active-event undo**; the original event remains and an undo record references it. General edits to arbitrary historical events are deferred. Invalid commands, histories and backups do not partially mutate state.

## A3 — Team offense (implemented)

Large controls: 1B, 2B, 3B, HR, BB, fly out, ground out, line out, FC and ROE. Routine unambiguous empty-base plays take one tap; HR always confirms, including empty bases. With existing runners, confirmation includes the batter and **every** current runner. Automatic advancement is a proposal only. The scorer may confirm/edit destinations to 1B, 2B, 3B, home or out. No unknown positions, duplicate participants, duplicate occupied bases or backward base movements are accepted.

Runner IDs identify a base occupant separately from player IDs, supporting deterministic scoring attribution without relying on names. A player cannot occupy two bases or bat while already on a base; proposal, transition and replay/import reject that situation. A small lineup may need the active runner legitimately removed before batting can continue; automatic skipping is not implemented. The demo uses ten clearly fictional players to avoid an unnecessarily short order. Courtesy-runner attribution is not implemented. Between-play tag outs may be recorded without changing the batting index. Force/tag outs within a batting play are classified explicitly. QuickCapture with unresolved runner states is deferred.

### Run adjudication and RBI

Crossing order is explicit; leading runners are proposed first and the scorer can reorder. A hard cap credits only the first eligible crossings up to remaining room. Uncredited crossings leave bases but add **no player R and no batter RBI**. Hits/total bases remain the recorded batting outcome. RBI is always a scorer checkbox, initially false: even HR and forced walks do not silently award it. Error/double-play RBI decisions must be intentional. This prototype is not an automatic official RBI rules engine.

Every out is classified as force, tag or batter-before-first. If a third-out play includes crossings or multiple new outs, the scorer must identify the actual third out. A force or batter-before-first third out permits no counted runs. For a tag timing third out, the scorer explicitly selects the crossings adjudicated before it; absent adjudication, the play is rejected. The UI blocks unresolved ambiguity. More than three outs in one half is invalid.

## A4 — Opponent recording (implemented, required)

Default QuickScore is a final half-inning run total. It records outs as **UNTRACKED / null**, not invented three outs. The scorer records final runs, then separately confirms End Half-Inning with reason `quick-score-completed`; any nonnegative in-cap final total is valid regardless of untracked outs.

Live mode is selectable at the start of an opponent half. It provides +Run, +Out and shared latest-event undo. Reject negative runs, zero added runs, fourth outs and scoring after a stop. Reaching three outs or cap stops new scoring but **never automatically advances**. The only continuation is explicit End Half-Inning (or undo). Ending a Live half early requires an explanatory reason. Duplicate QuickScore/finalization is rejected by state/version/ID rules.

## A5 — Regulation flow (implemented)

Explicitly confirmed ends alternate top/bottom and reset bases, half runs and mode. Batting order continues between our halves. After top regulation-final, omit bottom if home already leads. In bottom final, crossing the home-winning threshold stops new scoring pending end confirmation. Ties are valid after final bottom; no automatic extra inning. No additional events may score after game completion, except a latest-event undo may reopen the preceding state.

## A6 — Stats and exports (implemented)

From confirmed, currently active events: PA, AB, H, BB, TB, R, RBI; `AVG = H/AB`, `OBP = (H+BB)/(AB+BB)`, `SLG = TB/AB`, `OPS = OBP+SLG`; zero denominators display zero. BB is not AB. FC/ROE are AB but not hits. Normal outs are AB. Sacrifices, HBP and other OBP terms are absent by explicit policy, never inferred.

CSV includes proper quoting/escaped embedded quotes, numeric stats, team totals, and apostrophe mitigation for formula-like text fields. A separate innings CSV reconciles scores. JSON backup has schema version, full frozen configuration and full log; import replays rather than trusting a derived scoreboard. It rejects invalid or oversized input before replacement.

## A7 — Local durability and PWA (implemented; browser field verification pending)

Persist the full config/log to IndexedDB. Do not display Saved until transaction completion. Failures leave an explicit NOT SAVED warning, current in-memory data, JSON backup and retry. Refresh reloads and replays the active slot. New games replace that single slot only after UI notice; export is the way to retain older games.

Each write reads the stored revision and conditionally writes the next revision inside the **same serialized IndexedDB readwrite transaction**. A losing concurrent tab becomes read-only instead of overwriting the winner. Broadcast/focus revision checks flag stale tabs early; atomic CAS is the final guard. This protects one origin/profile across local tabs, not cloud devices. Damaged stored records are refused, never silently replaced.

Production builds emit a service worker precaching the shell, hashed assets, manifest and icons. Offline-ready requires a successful installation and affirmative active-worker cache verification. The first visit must be online. Development mode does not register a worker. Updates wait for normal safe activation; no forced reload while a game is open. Game data is not in the shell cache.

## Milestone mapping

| Requirement | Milestone A delivery | Later milestone |
| --- | --- | --- |
| Pure engine, log, guard, undo | Implemented; latest-only undo | General historical correction UX |
| Team offense and runner adjudication | Implemented explicit destinations / timing | League-specific RBI/sacrifice policies |
| Required opponent modes | QuickScore + Live | Optional opponent detail scorebook |
| Stats / CSV / JSON | Implemented | Seasons, advanced stats |
| Local save / tab concurrency | IndexedDB atomic CAS | Authenticated shared synchronization |
| PWA shell | Original production worker; first online install required | Browser/field certification |
| Roster changes | Setup order/edit only | Substitutions, skips, late arrivals, courtesy |
| League variants | Frozen 7/5/3 defaults + open-last | Mercy, HR limits, walks, cap overrides, extras |
| GitHub / deployment | Local source + CI + handoff docs | User-authenticated publish/deploy |

## Acceptance evidence

Automated tests cover complete seven-inning home/away flow, identities, required confirmations, cap/open behavior, outs, hitting/walk/FC/ROE stats, explicit third outs, undo, stale/duplicate guards, CSV/JSON reconciliation and the persistence adapter with a deterministic IndexedDB protocol double. Actual phone/browser offline, usability, reload and concurrent-tab checks remain in the explicitly **planned, not run** field checklist. See validation results; no build or browser execution is claimed when tooling is unavailable.
