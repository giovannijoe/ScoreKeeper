# Diamond Ledger: information architecture and navigation audit

Status: advisory audit. It changes no application code, project record, decision, backlog entry or data. Audit IDs (IA-, C-, K-) are local to this report and are not backlog or decision IDs.

| | |
|---|---|
| Build reviewed | `9c73f76` "feat(scoring): correct opponent runs for a finished half (B-227, D-72)", which is `origin/deploy/development` and `origin/feature/v1.1-pilot-feedback`: the build pilots use. It reports itself as `v1.0.0` (see IA-12). |
| Giovanni's checkout | `main` at `ccc8713` (v1.0.0 close-out). It differs from the reviewed build in 32 files: the B-227 correction, Sync details, a fix that stops lists blanking during sync, and hiding Hand off on Final games. None changes navigation. |
| Pilot evidence used | Backlog entries B-219 to B-233, JF-2 and JF-4 in the local `feature/v1.1-pilot-feedback` worktree (`3c1d9f3`, the Dec 20 and 21 IHT/FT games), and `docs/v0.9.3/joint-findings.md`. |
| Inspected | Source of the reviewed build; the running cloud build against the repository's simulated cloud (`tests/cloud-sim/server.ts`, which carries the database rules behind Supabase's HTTP endpoints); Chromium through Playwright with up to four accounts and devices at once (laptop 1280x800, phones 390x844 with touch). |
| Not inspected | The live development site and real Supabase (I did not sign in, to keep real games untouched); Safari, iPadOS, Android and installed PWAs; the offline service worker (the probes block service workers, so "offline" means the network dropped while the page stayed loaded). |

Every finding below carries one label: **Observed** (seen in a probe run), **Code** (traced in source), **Reported** (pilot backlog only) or **Inferred**.

---

## 1. Summary

**The hypothesis holds for what people see about a team, and fails for how plays are saved.**

Saving and sharing plays is built for the cloud and behaves well. A play is saved on the phone first, waits through an outage, uploads on reconnect, and one device holds scoring authority with clear take-over and conflict handling. An invitation, a scheduled game and a phone scorer met without help in my runs.

What a person sees about a team is still assembled the way the local-only app did it. The team dashboard, Stats, Home and the Discard prompts read "every game this device happens to hold whose team name matches". They do not read "this team's games". There is also one game slot, built for scoring, and it doubles as the only full game viewer. These two habits explain most of the pilot reports and several problems the pilot did not hit yet.

**What goes wrong, most damaging first**

1. **Team totals depend on the device.** After a discard and a restore, three members of one team saw two different records (Observed). A game scored signed-out for a device team with the cloud team's name counts in the cloud team's stats on the scorer's phone only, and the app will not add it to the team while it is open (Observed). [IA-01, IA-02]
2. **A teammate's finished game looks like a local-only game.** It says "Saved on this device", is missing from "Games in the cloud", and Discard says "deleted from this device … cannot be undone" with no team option, even for the Captain (Observed; B-222 reproduced). A copy removed from a device comes back the next time someone on that device taps the old "Started" card (Observed; B-224 reproduced). [IA-03, IA-04]
3. **Finished games have no home.** Home's "Recent scores" and the team's "Recent results" and "Saved games" cannot be tapped. Stats shows a box score but no play-by-play. Play-by-play needs the game loaded into the scoring slot, and the dashboard button that does this never appears for a Captain or Co-Captain (Observed for the Captain, Code for both). [IA-05]
4. **Team management has two different screens, chosen by the way in.** "TEAMS → Edit" opens the team dashboard with Access. "Account → League Admin → Open team" and the in-game Teams tab open an older editor with no Access (Observed). Only Captains and the Owner ever see who is on the team. [IA-07]
5. **"Resume" points at games the person cannot score.** Home and the team dashboard offer "Resume" and "Resume Scoring" for a teammate's live game. The code also lets any stale unfinished game outrank "Start Scoring" for today's game (Observed and Code). [IA-06]

**Three decisions unlock most fixes** (Section 5):

- **K1. Define a team's games by team ID from the cloud list**, plus this device's unsent plays, instead of by team name in the device library. This changes what Stats counts, so it needs Giovanni's approval and a D- entry. It addresses IA-01 to IA-04, IA-06, B-222, B-223 and B-224 together.
- **K2. Add one read-only Game page** that opens any game without replacing the open game. It extends D-61's read-only box score and gives finished games, play-by-play, the game file and team discard one place. This is a navigation change and needs a spec.
- **K3. Make the team dashboard the only team screen** for every entry path. Retire the older editor as a destination and remove Setup-era controls from TEAMS. This also needs a spec.

A fourth, smaller decision (**K4**) fixes the words for a copy's state: *Scoring here*, *Following*, *Device only*, *Discarded for the team*. None of these needs a rewrite. The sync engine, scorer authority, local-first saving and server rules stay as they are. The work is in read models (`src/domain/library.ts`, the sync snapshot) and navigation.

**Keep:** invitation preview, Home "Upcoming games → View schedule → Start scoring", offline status wording, one-scorer authority and its conflict screens, roster drafts that survive refresh, and guest scoring that starts at Setup.

---

## 2. Main findings

### 2.1 Ranked findings

Ranked by adoption impact, then likelihood, then risk to records. "New" means no pilot report covers it.

| ID | Finding | Adoption impact | Likelihood | Risk to records | Evidence | Pilot link |
|---|---|---|---|---|---|---|
| IA-01 | Team record, stats and game lists differ by device. Each device counts whatever games it holds, by team name. | High | High | High | Observed (F, B), Code | B-223 reproduced. Restore asymmetry is new |
| IA-02 | A signed-out game for a device team with the cloud team's name joins the cloud team's stats on that phone only. It never uploads and cannot be added while open. | High | Medium | High | Observed (B) | New. Fits the Raccoons game (B-230) and "IHT/ft" (B-231) |
| IA-03 | A teammate's finished game reads as device-only: status, "Games in the cloud" and the Discard prompt. | High | High | Medium | Observed (E, F) | B-222 reproduced and extended |
| IA-04 | Removed or discarded games return (Started card) or stay counted (teammates). Restore skips the device that discarded. | Medium | High | High | Observed (F) | B-223, B-224 reproduced |
| IA-05 | Finished games have no single home. Play-by-play needs the scoring slot. Captains never get "View Game Summary". | High | High | Low | Observed (E), Code | New. B-230 adjacent |
| IA-06 | "Resume" and "Resume Scoring" point at games the person cannot score. Stale unfinished games and past-dated plans outrank today's game. | Medium-high | Medium | Medium | Observed (A, B, D), Code | New |
| IA-07 | Two team-management screens, chosen by entry path. Access is shown only to Captains and the Owner. | High | High | Low | Observed (A, G) | New. B-220 adjacent |
| IA-08 | Leaving and returning to a game: the brand mark is the only way to Home, Account has no navigation and its Back lands on More, Team access drops the game. | Medium | High | Low | Observed (A, C) | New |
| IA-09 | Hidden setup state: "Start Quick Game" reopens an abandoned scheduled setup with its opponent filled in. | Medium | Medium | Low-medium | Observed (H), Code | New |
| IA-10 | Account & sync is the only place to join a team and the busiest screen. Invitations are 64-character codes. | Medium | High | Low | Observed (A), Code | New |
| IA-11 | After a take-over during an outage, only the displaced scorer learns that plays are stranded. | Medium | Low | Medium | Observed (D) | New |
| IA-12 | Two builds report the same version, `v1.0.0`, although older builds cannot open corrected games (D-72). | Medium | Medium | Medium | Code | New |
| IA-13 | The permission mirror is split across four files. Discard is gated differently per path. | Low now | n/a | Low | Code, Observed (E, F) | New |
| IA-14 | Setup-era labels and controls on signed-in screens. | Low | High | None | Observed (A, G) | New |

### 2.2 Common causes behind the symptoms

| Cause | What it is | Findings it explains |
|---|---|---|
| C-1 Team games are "this device's copies, matched by team name" | The dashboard (`TeamDashboard.tsx:62`), the team's Saved games (`Teams.tsx:331`), seasons (`library.ts:70`, `:116`), the open-game match (`App.tsx:380`) and Roll Previous Lineup (`rollingLineup.ts:13`) group games by normalized team name and year from the device library. The cloud's list of the team's games is used only by sync. | IA-01, IA-02, IA-04, IA-06 |
| C-2 The scoring slot is the only full game viewer | "View Game Summary" and the Started card's "Open game" load a finished game into the active slot (`App.tsx:890`, `:910`, `:928`). Stats opens a box score without play-by-play. Home and team lists of finished games cannot be tapped. | IA-05, IA-03 (no place to show cloud state) |
| C-3 The interface knows two copy states | The sync snapshot lists games this device uploads plus games in progress elsewhere (`engine.ts:296`, `:522`). A downloaded Final copy is in neither list, so the status pill, "Games in the cloud" and Discard treat it as device-only. | IA-03, IA-04, IA-11 |
| C-4 Two team screens and Setup-era chrome | The v0.9.6 team dashboard was added beside the older "Teams & rosters" editor. Which one opens depends on the caller (`Teams.tsx:104`, `:175`). TEAMS still carries "← Back to setup" and the restore-file picker (`App.tsx:354`, `:1142`). | IA-07, IA-14 |
| C-5 Game shell and app shell are separate | Game routes show Game_Nav, app routes show App_Nav, and `#/game/account` shows neither (`appRoute.ts:57`). Exits are one-way links rather than a persistent "live game" context. | IA-08, IA-09 |
| C-6 The permission mirror is spread out | `permissions.ts` (dashboard), `gameIntegrity.ts:7` (discard, reopen), `App.tsx:280` to `:290` and `:340` (edit, start, read-only) and inline rules in `Cloud.tsx:150`, `:612`, `:625`, `:632`. No mismatch observed; the risk is drift. | IA-13 |

### 2.3 Evidence that challenges the hypothesis

These signed-in behaviours are cloud-native and worked in every run:

- Invitation, join preview ("You are joining Riverside 3 as Scorer"), Home "Upcoming games → View schedule", and "Start Scoring" on a phone. A scheduled game reached a newly joined scorer with no Sync step (Observed A11a to A17).
- Offline scoring: "● Local Saved" plus "Cloud unavailable · Upload pending", "Download unsynced changes" in Account, and automatic upload on reconnect (Observed D01, D01b, D02).
- One scorer per game: other devices get a read-only "Scoring authority" notice (it names the scorer by role, D-32). The take-over prompt states the consequence. The displaced device gets a Conflict that names the case and downloads "my version" before anything is replaced (Observed D04 to D10).
- A fresh browser shows the cloud's truth (Observed F, "fresh captain browser").
- Role-specific dashboards match the matrix for the Owner, a second Captain, a Co-Captain, a Scorer and a Viewer. A non-Owner Captain cannot invite a Captain (Observed G).

So the barrier is not sync plumbing. It is the read side: lists, totals, game viewing and discard, which still come from device copies matched by name.

### 2.4 Pilot reports I could not reproduce or did not test

| Report | Result |
|---|---|
| JF-2 "Use the cloud game → The cloud cannot be reached" | Not reproduced. "Use the cloud game" succeeded in Chromium (D10). The report concerns iPad Safari, which I could not run. |
| B-219 lost "Resume Scoring" tap while the pending pill leaves | Not tested. It needs pointer timing during an upload. |
| B-213 flaky take-over test | Not tested. |
| B-225 to B-229 scoring items | Out of scope for navigation; not re-tested. |
| B-231 typed Setup players get new IDs | Not re-tested. My attempt to add a typed batter stalled in the probe and was dropped. |
| JF-4 H1 lineup lost on account change | Partly. Signing in during a game kept the game open and scorable (B03 to B05). A Setup form open during sign-in was not tested. |

### 2.5 Behaviour worth preserving

| Behaviour | Where | Evidence |
|---|---|---|
| Guest launch opens Game Setup directly; header says "Not signed in · this device only" | `#/home` signed out | Observed B01, B02 |
| Signing in mid-game keeps the game open and scorable | More → Account & sync | Observed B03 to B05 |
| Join preview names team and role before joining | Account → Join a team | Observed A11a |
| Home "Upcoming games" with "View schedule" for a Scorer | Home | Observed A12, A13 |
| Dashboard primary action for a Scorer with a prepared game is "Start Scoring" | Team Overview | Observed A14 |
| Offline wording and the separate "Upload pending" pill | Header | Observed D01 |
| Read-only "Scoring authority" notice, take-over confirmation, conflict recovery that downloads first | Score, Account | Observed D04 to D10 |
| Roster drafts survive navigation and reload, and are shared by the dashboard and the in-game editor | Teams, dashboard Roster | Observed C03, C04, C12 |
| A review dialog lost on reload loses nothing saved; the game resumes at the same batter and runners | Score | Observed C01, C02 |
| A deep link to a section the role cannot see falls back to Overview | `#/teams/<id>/access` as Scorer | Observed S1 |
| Bare launch with an open game returns to Score (D-47); browser Back from Home returns to Score | Launch, Home | Code `appRoute.ts` (`resolveAppRoute`); Observed C09 for Back |

---

## 3. Navigation maps

### 3.1 Current map (reviewed build)

```text
SIGNED OUT (no bottom navigation)
#/home = Game Setup "1 · Game"
  ├─ Manage teams & rosters ──► #/teams "Teams & rosters" (← Back to setup)
  │     └─ Edit <team> ───────► #/teams/<id>/overview  team dashboard, no Access
  ├─ Rule profiles ───────────► #/rules
  ├─ Account & sync · sign in ► #/account
  ├─ Season stats and past games (n) ► #/stats
  ├─ Restore / open JSON backup
  └─ Next → Lineup → League rules → Start game ──► GAME SHELL

SIGNED IN  App_Nav: HOME | TEAMS | STATS | ACCOUNT
HOME #/home
  ├─ Start Quick Game ──────► Setup (no bottom navigation; may reopen an abandoned scheduled setup, IA-09)
  ├─ Upcoming games: View schedule ► team dashboard Games
  ├─ Unfinished games: Resume ► GAME SHELL (read-only when someone else scores, IA-06)
  ├─ Recent scores (cannot be tapped)
  └─ My Teams: Open ────────► team dashboard Overview
TEAMS #/teams "Teams & rosters" (← Back to setup, Export/Import teams, Restore JSON backup)
  ├─ Edit / View roster ────► team dashboard #/teams/<id>/{overview|roster|games|access}
  ├─ Upcoming ──────────────► dialog with the team's plans
  └─ Create team ───────────► older inline "New team" editor (Roster | Lineups | Games)
STATS #/stats  Season | Games ─► read-only Box Score (Download JSON backup, Discard game)
ACCOUNT #/account
  ├─ Sync now, Sign out, Sync details
  ├─ League Admin: Open team ► older inline "Edit team" editor, no Access (IA-07)
  ├─ Conflicts, Games in the cloud (uploads and live games only)
  ├─ Teams: Team access ────► team dashboard Access
  └─ Join a team (only place to accept an invitation)
#/rules (ACCOUNT highlighted, reachable only from Setup)

GAME SHELL  Game_Nav: Score | Box Score | Scorebook | Teams | More   Header: brand, avatar, Game ⋯
  ├─ Teams ─► "Teams & rosters" flat list ─► Edit ─► older inline editor (← Back to score)
  ├─ More ──► Season stats & past games #/game/stats, CSV exports, Account & sync, Set up a new game, Restore
  ├─ avatar or More → Account & sync ─► #/game/account (no bottom navigation; ← Back goes to More)
  │     └─ Team access ─► team dashboard (game shell left behind)
  ├─ Game ⋯ ─► controls, Switch scorer, Save game file (JSON), Discard this game
  └─ brand ─► HOME (only way to app screens)
```

### 3.2 What the main destinations mean to a user today

| Word | What a signed-in user would expect | What it actually is |
|---|---|---|
| Home | My next game and how my teams are doing | Everything this device holds: plans from teams on this device (any date), every unfinished game in the library (teammates' live games and abandoned tests too), the last five finals with no action, and the team list. Signed out, Home is the Setup form. |
| Teams | My teams | A device-wide directory with Setup-era controls (Back to setup, Export/Import teams, Restore JSON backup). A row opens the dashboard from TEAMS, but the older editor from the game shell and from League Admin. |
| Games | The team's games | Not a destination. It means four things: the dashboard's Games section (plans, Started cards and a plain list of saved games), Stats → Games (the device library with box scores), Account's "Games in the cloud" (the sync queue) and Home's game sections. |
| Stats | The team's season | The device library grouped by team name and year. Two devices of the same team can show different seasons (IA-01). |
| Account | Me, sign out | Sign-in, sync status, League Admin and App Admin tools, conflicts, the sync queue, cloud status per team, the only Join a team form, and diagnostics. |

### 3.3 Proposed map

The four App_Nav tabs (D-40), the five Game_Nav tabs (D-61) and the signed-out Setup landing stay. What changes is what each screen reads and where it leads.

```text
SIGNED OUT: unchanged (Setup landing, device-only teams, Stats, Sign in).

SIGNED IN  App_Nav: HOME | TEAMS | STATS | ACCOUNT
[Live game bar on every app screen while this device has an open game ► Score]
HOME (landing)
  ├─ Scoring on this device ─► Score (the only "Resume")
  ├─ Live in your teams ─────► Game page, following (Take over offered by role)
  ├─ Next up (by date; past-dated plans marked "Not started") ─► Start scoring | Prepare lineup
  ├─ Recent finals ──────────► Game page
  └─ My teams (role badge) ──► team dashboard
TEAMS ─► team list (cloud teams, then "On this device only")
  └─ team dashboard: the only team screen, from every entry path
       Overview | Roster & lineups | Games | Members
       Games:   Upcoming | Live | Final (each ► Game page) | On this device only (not shared)
       Members: names and roles for every member; invite, change, remove and pending invitations by role
STATS ─► season of a team (chosen by team, not name) | Games ─► Game page
ACCOUNT ─► Signed in as, Sign out, Join a team, Sync & conflicts, Rule profiles,
           League Admin / App Admin only when held

GAME PAGE (read-only, any game ID; never replaces the open game)
  Summary & box score | Play-by-play | Files (game file JSON, CSVs) |
  Actions by role: Open for scoring / Take over, Reopen, Discard for the team, Remove from this device

GAME SHELL  Game_Nav: Score | Box Score | Scorebook | Teams | More
  Teams ─► this game's team (roster and lineups), not the device-wide directory
  Account opened here returns here; brand ─► Home with the Live game bar
```

**Signed-in landing.** Home, as now (D-40), except a bare launch with an open game goes to Score (D-47). Home's sections come from the cloud team list plus this device's unsent work (K1).

**Team switching.** No global team switcher. Home "My teams" and TEAMS lead to the dashboard. Stats picks a team by team ID; today it picks a name and year (IA-01).

**Active game context.** A Live game bar on app screens returns to Score. "Resume" is reserved for games this device scores. A game someone else scores is "Live" and opens on the Game page.

**Back.** A screen's own "← Back" returns to where it was opened from, with the tab root as fallback. Account opened from the avatar returns to the screen it covered. Browser Back already follows history and stays as it is.

**Completed games.** One Game page, reached from Home Recent finals, dashboard Games → Final, and Stats → Games.

### 3.4 Before and after for the most consequential tasks

| Task | Today (observed) | Proposed |
|---|---|---|
| Captain invites a scorer | TEAMS → Edit → Access → email and role → Create invitation → copy a 64-character code into another app. Scorer: sign in → ACCOUNT → Join a team → paste → Join → Join this team. The scorer's email must already be allowed to sign up. | Team → Members → Invite → share a link that carries the code. The scorer opens it, signs in and sees the join preview. Pending invitations are listed (B-220). |
| Scorer finds the scheduled game | HOME → View schedule → Games → Start scoring → Setup's three steps | HOME → Next up → Start scoring → Setup |
| Return to an interrupted game | Bare launch → Score (D-47). From app screens: HOME → Unfinished → Resume, or brand → Home first when inside the game shell | Live game bar on every app screen; Resume only for games this device scores |
| Captain checks a live game | HOME → Unfinished → "Resume" → read-only Score. Or Team → "Resume Scoring" → read-only Score | HOME → Live in your teams → Game page |
| Another device opens a finished game's play-by-play | Viewer or Scorer: Team → View Game Summary → game loads into the scoring slot → Scorebook. Captain or Co-Captain: STATS → Games → game → box score only. Play-by-play only through the Started card → Open game. | HOME → Recent finals, or Team → Games → Final → Game page → Play-by-play |
| Discard a duplicate for the team | Depends on copy state. Impossible in the app from a teammate's Final copy (B-222). | Game page → Discard for the team, offered by role. Other devices hide it on their next sync. |
| See team totals | The device library, matched by team name | The team's cloud game list plus this device's unsent plays, with any difference labelled |

---

## 4. Evidence

Probe IDs (A01, F03 …) refer to the screenshots and logs listed in Appendix A.

### IA-01 Team totals differ by device (Observed, Code)

- **Goal.** The team compares its record after a mistaken game is discarded and restored.
- **Route and state.** Probe F. One Final game, scored by the Scorer on a phone and downloaded by the Captain (laptop) and the Viewer (phone). All online unless stated. Record read from the dashboard Overview; Stats agreed in every row.
- **Expected.** Every member sees the same record at every stage.
- **Actual.**

| Stage | Captain | Scorer | Viewer | Fresh browser (Captain) |
|---|---|---|---|---|
| After Final and sync | 0–0–1 | 0–0–1 | 0–0–1 | |
| Captain removes its copy (Stats → Discard game) | 0–0–0 | 0–0–1 | 0–0–1 | |
| Captain taps the old Started card, "Open game" | 0–0–1 (downloaded again) | | | |
| Scorer discards for the whole team, everyone syncs | 0–0–1 | 0–0–0 | 0–0–1 | |
| Captain restores from Access, everyone syncs | 0–0–1 | **0–0–0** | 0–0–1 | 0–0–1 |

- **Consequence.** No member can tell which record is the team's. A restore leaves the device that discarded permanently different, although the restore message says it "comes back with the next sync on this device and on teammates' devices that did not remove it themselves".
- **References.** `library.ts:70` and `:116` (season = team name + year from the library); `engine.ts:485` (a pull skips discarded rows but never hides an existing copy); `engine.ts:911` and `:929` (restore unhides only on the restoring device; discard hides on the discarding device).

### IA-02 A field fallback game counts for the cloud team on one phone only (Observed)

- **Goal.** Sign-in fails at the field. The scorer scores signed out, then signs in and joins the cloud team with the same name.
- **Route and state.** Probe B. Scorer's phone signed out → Manage teams & rosters → device team "Outcasts 1" with the cloud roster's names → game vs Toronto Raccoons, two plays → More → Account & sync → sign in → join "Outcasts 1" as Scorer. The Captain's laptop is online throughout.
- **Expected.** The scorer can tell the game is not shared and can add it to the team. Teammates see what the scorer sees, or the scorer is told they do not.
- **Actual.**
  - The game stays open and scorable after sign-in, with the same status, "● Saved on this device" (B05).
  - Home's My Teams lists two "Outcasts 1" rows whose buttons share the accessible name "Open Outcasts 1"; only a small badge (Scorer, On this device) differs (B06). TEAMS groups them as "Your teams · Cloud Saved" and "On this device · Saved on this device only" (B07). Setup's "Playing for" offers two identical "Outcasts 1 · 5 active" options (B10).
  - The cloud team's dashboard claims the device game. Its primary action is "Resume Scoring", and its Saved games list and the Stats season ("Outcasts 1 · 2026 season, Games 1") include it (B08, scorer totals). The device team's dashboard shows the same game (B09b).
  - The Captain's devices show 0 games for the team (B, captain totals).
  - Exporting the game and importing it from the cloud team's Games section reports "Imported 0 new games … 0 added to Outcasts 1; they upload to the cloud when it can be reached. The game in progress was left as it is (use Restore to replace it)" (B11).
  - Account says "Games in the cloud: No games in a cloud team on this device yet". Only Sync details says "Not linked to a cloud team for this account".
- **Consequence.** A real league game can exist on one phone only while that phone shows it as part of the team. This matches the Raccoons game (B-230) and the "IHT/ft" naming (B-231).
- **References.** `TeamDashboard.tsx:62` and `App.tsx:380` (name match); `App.tsx:783` to `:808` (import skips the open game); Setup's "Playing for" list (`Setup.tsx:154`).

### IA-03 A teammate's finished game looks device-only (Observed, Code; B-222 reproduced)

- **Goal.** A Captain or Viewer opens, checks or discards a game the Scorer finished on another phone.
- **Route and state.** Probes E and F. The Final game was downloaded by sync onto the Captain's laptop and the Viewer's phone.
- **Expected.** The copy says it is the team's game, saved in the cloud and followed here. The Captain is offered "Discard for the whole team" (D-25).
- **Actual.**
  - Opened through "View Game Summary", the status pill reads "● Saved on this device" (E08), the same words as a signed-in device-only game (B05).
  - The Captain's "Games in the cloud" reads "No games in a cloud team on this device yet. Choose a cloud team under 'Playing for'…" while the device holds the team's Final game (E, captain games in cloud).
  - Stats → Games → Discard game, Captain and Viewer: "Discard @ Owls (Dec 27, 2026)? It is deleted from this device and is not counted in your stats. This cannot be undone." No team option (F C1, V1).
  - **New:** while the same game was still in progress, the Captain *was* offered "Discard … for the whole team?" and the Viewer "Remove … from this device only? … It stays in the cloud for the team" (earlier F run). The copy state flips when the game becomes Final.
- **Consequence.** A Captain cannot discard a teammate's duplicate for the team after it ends (the Dec 21 case needed SQL). "Cannot be undone" is false: the game comes back (IA-04).
- **References.** `Cloud.tsx:83` (no pill without a snapshot entry); `engine.ts:296` (snapshot candidates are uploads and assignments) and `:522` (only in-progress rows are added); `App.tsx:739` (team option only for snapshot games).

### IA-04 Removed and discarded games return or linger (Observed; B-223, B-224 reproduced)

- **Goal.** Remove a game from one device, or discard it for the team, and have it stay gone.
- **Route and state.** Probe F, after the Captain removed its copy, and after the Scorer discarded for the team.
- **Expected.** A removed copy stays removed on that device; a team discard reaches every device after sync.
- **Actual.** The dashboard's Started card stays after Final and offers "Open game" (A20a, E05, F02). Tapping it downloads the removed game again, and the Captain's record returns to 0–0–1 (F03). Teammates keep counting a game discarded for the team after they sync (IA-01 table).
- **References.** `Teams.tsx:330` (every started, undeleted plan is listed); `engine.ts:891` (`latest` checks neither `discarded_at` nor the hidden list).

### IA-05 Finished games have no single home (Observed, Code)

- **Goal.** From another device, find a finished game's box score, play-by-play and a file that can be restored.
- **Route and state.** Probe E. Captain on a laptop, Viewer on a phone, both synced after the Final.
- **Expected.** One place per game, the same for every role.
- **Actual.**

| Entry | Captain | Viewer | Offers |
|---|---|---|---|
| Home → Recent scores | listed | listed | Nothing to tap (E03) |
| Team Overview → Recent results | listed | listed | Nothing to tap (`TeamDashboard.tsx`, recent list) |
| Team → Games → Saved games | plain text | plain text | Nothing to tap (`Teams.tsx:331`) |
| Team Overview primary action | "Start Scoring" or "Schedule Game" | "View Game Summary" | Viewer: the game loads into the scoring slot; Scorebook and CSV exports reachable; status "● Saved on this device" (E07 to E10) |
| Stats → Games → game | box score | box score | "Download JSON backup" and "Discard game"; no play-by-play (E06) |
| Team → Games → Started → Open game | yes | no (needs Scorer) | Loads the game into the scoring slot (A20) |

- **Consequence.** A Captain or Co-Captain never sees "View Game Summary", because the rule ranks schedule actions before it (`teamActions.ts:212`). Their only in-app route to a teammate's play-by-play is the Started card that IA-04 shows to be unsafe. The game file is "Save game file (JSON)" under Game ⋯ in the game shell, or "Download JSON backup" in Stats, under different file names (B-230).

### IA-06 "Resume" points at games the person cannot score (Observed, Code)

- **Goal.** On game day the Captain opens Home or the team and taps the main button.
- **Route and state.** Probes A, B and D. The Scorer is scoring on a phone; the Captain is on a laptop.
- **Expected.** "Resume" only for a game this device scores; otherwise the live game is shown as followed and today's game stays the main action.
- **Actual.** With the Scorer scoring on a phone, the Captain's Home shows "Resume" on the game (A18, D04a) and the team Overview's primary action is "Resume Scoring" (A19). Both open a read-only Score view with "Take over scoring" (A20, D04). A same-name device game produces "Resume Scoring" on the cloud team (B08).
- **Code.** `teamActions.ts:188` and `:212`: any non-Final game of the team, matched by name, makes "Resume" the primary action before "Start Scoring". So an abandoned test game or a teammate's live game hides today's scheduled game. `teams.ts:159`: a plan stays "Upcoming" until it is started or cancelled, whatever its date, so a missed game stays "Next game".
- **Consequence.** On game day the captain's first tap goes to the wrong game, and a scorer may start a second game for the same opponent instead (D-26 warns but does not block).

### IA-07 Team management depends on the way in (Observed); Access by entry path

**Held constant:** the team's Owner (also Captain), team `Riverside 3`, the same laptop, online, team Cloud Saved, one teammate's game open read-only. **Varied:** the entry path only. Row G02 comes from probe G: same role and device type, another team, no game open.

| # | Entry path | Screen reached | Sections | Invite and members | Bottom nav after |
|---|---|---|---|---|---|
| P5 | TEAMS → Edit | Team dashboard, Overview | Overview, Roster, Games, Access | Access tab | App_Nav |
| P4 | Home → My Teams → Open | Team dashboard, Overview | same | Access tab | App_Nav |
| P6 | ACCOUNT → Teams → Team access | Team dashboard, Access | same | shown | App_Nav |
| P8 | Deep link in a new tab | Team dashboard, Access | same | shown | App_Nav |
| G02 | ACCOUNT → League Admin → Open team | Older "Edit team" editor at `#/teams` | Roster, Lineups, Games | **none** | App_Nav |
| P2 | Game shell → Teams → Edit | Older "Edit team" editor at `#/game/teams` | Roster, Lineups, Games | **none** | Game_Nav |
| P3 | Game shell → More → Account & sync → Team access | Team dashboard, Access | 4 sections | shown | App_Nav; the game shell is gone. Browser Back → `#/game/account` (no nav) → More |

**Varying one factor at a time:**

| Factor changed | Result |
|---|---|
| Offline (P9) | Access shows an empty member list and the full invite form, with "Members could not be loaded. The cloud cannot be reached." below the form, so the form looks usable. The header still says "Cloud Saved" for the open teammate game. |
| Captain who is not the Owner (G) | Access shown; "Invite as" omits Captain. Correct per D-43. |
| Co-Captain, Scorer, Viewer (G, S1) | No Access tab and no member list anywhere. A deep link to Access shows Overview without explanation. |

**Explanation.** These are two different screens, not one screen with conditional controls. The team dashboard (`TeamDashboard.tsx`) and the older editor (`Teams.tsx:63`, opened by `openTeamId` at `:104` or by the in-game list at `:175`) both embed `TeamGames` and `TeamLineups` but differ in sections. Inside the dashboard, Access is a conditional control from `permissions.ts` (`TeamDashboard.tsx:207`) and behaves consistently. There is one Access implementation (`TeamAccess`, `Cloud.tsx:207`). Nothing is stale context.

**Consequence.** A Captain who opens the team from Account or from the game cannot invite anyone, and a Co-Captain or Scorer cannot see who is on the team or whether an invitation was accepted.

### Discard by entry path, role, copy state and connectivity (Observed, Code)

**Held constant:** one team game vs Owls on 2026-12-27, the same three devices. Prompts were dismissed unless stated. Rows C0 and V0 come from an earlier run of probe F in which the game was still in progress.

| # | Who | Copy on this device | Game state | Path | Prompt shown |
|---|---|---|---|---|---|
| S1 | Scorer of the game | Uploads from here | Final | Stats → Games → Discard game | "Discard … for the whole team?" then "Remove … from this device only? … It stays in the cloud for the team." |
| S2 | Scorer of the game | Uploads from here | Final, **offline** | same | Device-only prompt plus "(Discarding it for the whole team needs a connection.)" |
| C1 | Captain | Downloaded | Final | same | "Discard …? It is deleted from this device and is not counted in your stats. **This cannot be undone.**" |
| C0 | Captain | Downloaded | **In progress** | same | Team-wide prompt, then device-only prompt |
| V1 | Viewer | Downloaded | Final | same | Same as C1 |
| V0 | Viewer | Downloaded | **In progress** | same | "Remove … from this device only? … It stays in the cloud for the team." |
| E10b | Viewer | Downloaded | Final | View Game Summary → Game ⋯ | "Discard this game" **disabled** |
| C3 | Captain | Downloaded | Final, accepted | Stats | Removed; it returned through the Started card (F03) |

**Explanation.** One function handles every path (`App.tsx:722`). Its prompt depends on whether the game is in the sync snapshot (`App.tsx:739`), which stands in for "is this a cloud game". The snapshot drops downloaded Final copies (C-3), so the same Captain gets different powers for the same game before and after the last out. The Game ⋯ button is disabled by scoring authority (`scoringDisabled`), not by discard permission, while the Stats path is not. This is incomplete context, not duplicate screens.

**The same pattern elsewhere.** Home "Resume" (role checked, scoring authority not); "Resume Scoring" (IA-06); the header's "team · role", which follows the open game even on another team's dashboard (`App.tsx:874`); import from a dashboard, which skips the open game (IA-02); and Account's "Team access", which appears only once the team reads Cloud Saved or unverified (`Cloud.tsx:632`).

### IA-08 Leaving and returning to a game (Observed)

- **Goal.** During a game, check the roster, Stats or Account, then return to the batter.
- **Route and state.** Probe C, a Co-Captain scoring on a phone; probe A, the Captain following a game on a laptop.
- **Expected.** A visible way out and back; Back returns to where the person came from.
- **Actual.**
  - Inside the game shell there is no tab for Home or the team dashboard; Stats sits under More. The brand mark is the only way to Home (P4a, C08). Browser Back from Home returns to Score (C09), and Home → Resume works (C10).
  - The header avatar opens `#/game/account` with no bottom navigation. Its "← Back" lands on More, not on Score where it was opened (C06, C07; `App.tsx:1026`).
  - Account → Team access from inside the game swaps Game_Nav for App_Nav (P3).
  - In-game Teams is the device-wide "Teams & rosters" list with the older editor and "← Back to score" (P1, P2), not the game's team.
- **Consequence.** Mid-game errands (roster, stats, account) work, but the person cannot predict where Back goes, and the in-game route to Access does not exist.

### IA-09 Hidden setup state (Observed, Code)

- **Route and state.** Probe H. The Captain taps Start Scoring for a scheduled game vs Owls, leaves through the brand mark, then taps Home → Start Quick Game.
- **Actual.** The "quick" setup opens with the abandoned plan's opponent, "Owls" (H01). After I changed the opponent and started, the plan stayed "Scheduled" in this run. I did not establish why, so whether such a game can be linked to the abandoned plan is **unverified**. Start Quick Game also skips the "This game stays in Stats → Games" confirmation that in-game "Set up a new game" asks (C13a; `App.tsx:969`).
- **References.** `App.tsx:1063` (Home's `onQuickGame` does not clear `basics`); `App.tsx:1141` (Setup stays mounted, keyed by the scheduled plan ID).

### IA-10 Account & sync carries too many jobs (Observed, Code)

- **Goal.** A new Scorer signs in on a phone and joins the team.
- **Route and state.** Probe A, Scorer's phone, first sign-in.
- **Expected.** The first screen leads to joining the team.
- **Actual.** Right after signing in, a Scorer's Account page opens with a "League Admin" section and "Request League Admin access" above games and teams (A10). Join a team is the last form on the page and the only place to accept an invitation. The invitation is a 64-character hex code (A07; `v090_functions.sql`, two UUIDs without hyphens) that has to travel through another app. The status pill right after sign-in reads "● Local-only scorebook" (A01, A10), then "● Signed in".
- **Consequence.** The first screen a new teammate sees talks about league administration, and joining depends on copying a long code accurately.

### IA-11 Take-over during an outage (Observed)

- **Goal.** Both people can tell whose plays were saved and recover any unsent work.
- **Route and state.** Probe D. The Scorer goes offline with one unsent play. The Captain opens the game, taps "Take over scoring", accepts, and records a walk.
- **Expected.** Both devices show that one play was left behind and who can reconcile it.
- **Actual.** On reconnect the Scorer's pill reads "▲ Conflict". The Score view is read-only and Account explains "Scoring was taken over by another device while this device was scoring offline", with Download my version, Use the cloud game and Keep my game (D07, D08). The Captain's Account still shows "Cloud Saved · Scoring on this device" and nothing about the stranded play (D, captain account text). After "Use the cloud game", the Scorer's play exists only in the downloaded file (D10).
- **Consequence.** No one is told to reconcile. The take-over prompt warns the Captain once, but the Captain cannot later see that something was left behind.

### IA-12 to IA-14 (Code, Observed)

- **IA-12 Version label.** `BUILD = 'v1.0.0'` in `App.tsx:74` at both tag `v1.0.0` and `9c73f76`. D-72 says older app versions cannot open a game with an opponent-run correction. Two devices of one team can run builds with different capabilities, and About shows the same version on both, so field reports cannot tell them apart.
- **IA-13 Permission mirror.** Besides `permissions.ts`, rules live in `gameIntegrity.ts:7` (discard, reopen), `App.tsx` (`canEditTeam`, `canStartTeam`, `notScorer`) and inline in `Cloud.tsx` (take-over at `:150` and `:625`, C10 re-send at `:612`, Team access at `:632`). All matched the matrix in my runs. AGENTS.md asks for one mirror. The Discard asymmetry above shows how two gates on one action diverge.
- **IA-14 Setup-era chrome.** Signed-in TEAMS shows "← Back to setup", "Account & sync" and "Restore / open JSON backup" (A03, G). After saving a cloud team the message says "Saved Riverside 3 on this device." while the pill reads "Cloud Saved" (A04). Rule profiles belong to ACCOUNT in the navigation (`appRoute.ts`) but are reachable only from Setup.

### What people believe happens to their data

Status wording seen in the header (Observed) against what is true (Code):

| Situation | Header shows | What is true | Can a label alone fix it? |
|---|---|---|---|
| Signed out, game open | "Not signed in · this device only", "● Saved on this device" | Only on this device | Already right |
| Signed in, own device-only game (field fallback) | "● Saved on this device" (B05) | Only on this device; teammates cannot see it | Partly. A distinct "Device only" label helps, but adding it to the team needs K1 and decision Q2. |
| Signed in, a teammate's Final game opened | "● Saved on this device" (E08) | Complete in the cloud; this is a followed copy | Partly. The words need the copy state (K4), which the snapshot lacks (C-3). |
| Signed in, a teammate's live game opened, **offline** | "Cloud Saved" (P9) | This device is not connected and saves nothing; the label describes the other device's game | Mostly. "Following · updated hh:mm" plus the offline state would be accurate, but it needs the copy state (K4). |
| Signed in, own cloud game, offline | "● Local Saved" + "Cloud unavailable · Upload pending" (D01) | Saved here, waiting to upload | Already right |
| Signed in, no game | "● Signed in", "Cloud Saved" or "● Offline · changes saved on this device" | Summary of team uploads | Already right; "● Local-only scorebook" right after sign-in is a transient mislabel |

**Signed out versus offline.** The app separates them well: signed out says "this device only", offline says "Cloud unavailable". **Local original versus downloaded copy.** The app does not separate them for finished games (IA-03). **Saved versus visible to teammates.** "Cloud Saved" is accurate for the scoring device. Teammates see plays within about 30 seconds only while their app is open (polling, `docs/cloud/sync.md`). The Captain needed "Sync now" in my runs for an immediate view.

**Where a label change cannot solve it:** team totals (IA-01) and field fallback games (IA-02) come from what the library holds; discard propagation (IA-04) is sync behaviour; the followed-copy state (IA-03) is missing from the snapshot and the game binding.

### Untested cases

- The live development site and the real Supabase project. Simulator results assume `tests/cloud-sim/server.ts` matches the database, which the contract tests check in CI.
- Safari, iPadOS and Android; installed PWAs; the offline service worker. A reload while offline, app backgrounding and iPhone's lack of background sync were not exercised.
- Two tabs on one device; a member removed during a game; a Viewer joining mid-game.
- Ownership transfer, App Admin reassignment, a Co-Captain take-over (the code does not allow it: `Cloud.tsx:150`), "Keep my game" and C10 re-send.
- Typed today-only players (B-231), call-up tracking (B-233) and the scoring items B-225 to B-229.
- Accounts on more than two teams, where team switching matters more.
- 200% text and the 360px layout (out of scope under D-58; no screens were changed).

---

## 5. Recommended sequence

### 5.1 Decisions that unlock several fixes

| Key | Decision | Unlocks | Layer | Approval needed |
|---|---|---|---|---|
| K1 | A team's games are the games the cloud lists for its team ID and does not mark discarded, plus this device's games for that team ID that have not uploaded yet. Name matching stays only for device-only teams and guests. A device-only game whose name matches a cloud team is shown as "On this device only". | IA-01, IA-02, IA-03, IA-04, IA-06; B-222, B-223, B-224; Roll Previous Lineup picks the right game | Read model in `src/domain/library.ts`, `teamActions.ts`, the sync snapshot and the downloaded-copy binding. No server change and no stored-format change. | Changes what Stats counts: Giovanni's approval and a D- entry |
| K2 | One read-only Game page per game ID, opened from Home, the dashboard and Stats, without replacing the open game | IA-05, a home for IA-03's copy state and IA-04's actions, B-230 (one game file action) | Navigation and presentation. It reuses `BoxScore`, `Scorebook` in read-only mode and the existing exports. | Spec (navigation restructuring) and a D- entry extending D-61 |
| K3 | The team dashboard is the only team screen for every entry path. The older editor is no longer a destination, the in-game Teams tab shows the game's team, and Members is visible to every role. | IA-07, IA-08 (part), IA-14 | Navigation. Members for all roles also needs the server's member list without emails for non-Captains (D-32). | Spec; D- entry for the in-game Teams tab (D-61) |
| K4 | Four copy states with fixed words: Scoring here, Following, Device only, Discarded for the team | IA-03, IA-11 messaging, the status pill, the Discard prompt | Sync snapshot and wording. Downloaded copies already carry a team binding with `upload: false` (B-222); the snapshot ignores it. | Visible change: baseline approval (D-58) |

K1 comes first because K2 to K4 display its answer.

### 5.2 Material tradeoffs

- **K1 and offline scoring.** Offline, the scoring device must still count its own unsent plays, so totals include "this device's unsent work" with a visible note. A field fallback game drops out of the team's totals until someone adds it to the team. That is correct, but it needs the explicit "Add to team" offer (Q2) or it will feel like data loss.
- **K1 and guests.** Name matching is useful for signed-out users with typed team names. Keep it for device-only teams so guest Stats do not change.
- **K2 and the single slot.** A second viewer means two copies of a game can be on screen. Read-only viewing avoids write conflicts; the one-scorer rule and the active slot stay as they are.
- **K3 and guests.** Guests use the older editor today through Setup → Manage teams & rosters. The dashboard already supports Device_Teams (`deviceOnly`), so guests can move too, but that changes the guest baseline. Moving signed-in entry paths first is the lower-risk option.
- **Hiding discarded games on sync (B-223).** Hiding is reversible and keeps plays (invariant 3). A copy with plays the cloud lacks must become a Conflict, not disappear.

### 5.3 Safe to do now

These are small, keep stored formats, and do not depend on K1 to K4. Visible ones need baseline approval under D-58.

| Change | Layer | Finding |
|---|---|---|
| Give every build its own version label (`BUILD`) | Build | IA-12 |
| League Admin "Open team" opens the team dashboard | Navigation (one handler) | IA-07 |
| Account's "← Back" returns to the screen it was opened from | Navigation (`back()` allow-list) | IA-08 |
| Home "Start Quick Game" clears a leftover scheduled setup | Navigation state | IA-09 |
| `latest()` refuses a discarded or hidden game and says why (part of B-224), with its test | Sync | IA-04 |
| Make Home Recent scores and team Recent results open the existing read-only Stats box score | Navigation | IA-05 (interim) |
| Drop "← Back to setup" and the restore picker from signed-in TEAMS | Presentation | IA-14 |
| Show Access's offline state before the form | Presentation | IA-07 |

### 5.4 What should wait for K1 and K2

- B-222's display choice ("Following · Cloud Saved", or a Followed games group in Account) should wait for K4 and the Game page, which give it a natural home.
- B-223's sync rule and any change to Stats counting should land as part of K1, not as a separate rule on top of name matching.
- The primary-action rule (IA-06) should be rewritten against K1's team game list and the scorer facts, not patched for one case.

### 5.5 Isolated fixes likely to be undone

- A "Followed games" group in Account & sync. Once Home lists live games and the Game page exists, Account's list becomes diagnostics only.
- Adding Access or Members to the older editor. K3 retires that editor as a destination.
- Rewording the Discard prompt without fixing its source. The wording would still flip at the last out (C-3).
- More buttons on the Final panel to reach play-by-play or files. The Game page replaces them.
- A one-off dedupe of same-name teams in "Playing for". K1 and Q2 decide whether the device team should be offered at all.

### 5.6 Which layer each change touches

| Layer | Changes in this plan |
|---|---|
| Navigation and presentation | Game page, single team screen, Live game bar, Back rules, Home sections, Members tab, labels |
| Permissions mirror | Consolidate `gameIntegrity.ts` and the inline rules in `Cloud.tsx` and `App.tsx` into `permissions.ts` (IA-13). No server rule changes. |
| Storage (`src/storage/`) | Hide, not delete, discarded copies (B-223). Downloaded copies already record `upload: false`, so K4 needs no new stored field. No persisted game format change. |
| Sync (`src/sync/`) | Snapshot includes followed copies from their existing binding; `latest()` checks discard and hidden; if Q7 is approved, a restore unhides the game on every device that hid it because of the team discard. |
| Server | None required for K1 to K4. An invitation link (Q6) needs no server change if it carries today's code. A member list for every role may need an RLS check (Q5). |

---

## 6. Next pilot: pass criteria

One Captain (laptop, device L), one Scorer (phone, device P), one cloud team, two scheduled games on one date. Use a disposable team; record the build label on both devices first. These are target criteria: on the reviewed build, steps 3, 7 and 9 are expected to fail (IA-06, IA-05, IA-03 and IA-04), and they become the acceptance checks for K1 to K4.

| # | Step | Pass when (both devices unless stated) |
|---|---|---|
| 1 | Captain invites the Scorer | The Scorer joins from what the Captain sent without retyping it. The join preview names the team and "Scorer". The Captain sees the Scorer in the member list within 60 s. |
| 2 | Captain schedules game 1 with a lineup | P shows game 1 under Home's upcoming games within 60 s of opening the app, with no Sync now. |
| 3 | Scorer starts game 1 from Home | The Scorer reaches the first pitch from Home's upcoming game without help and without a Sync step. L shows the game as live (not "Resume") and names the Scorer's role. |
| 4 | Connection loss: P in airplane mode for two half-innings | P shows "Local Saved" and "Upload pending" and never blocks a play. Within 60 s of reconnecting P shows Cloud Saved, and L shows the same score and play count (Sync details: plays here = plays in the cloud). |
| 5 | Captain checks the roster mid-game on L and returns | L returns to where it was with Back each time. P is not interrupted. |
| 6 | Scorer leaves the game for Stats and Account, then returns | P returns to the same batter and runners by one obvious control. Back never lands somewhere unexpected. |
| 7 | Finish game 1 | Within 60 s, L and P show the same team record, the same Stats game count and the same season line for three named players. Both open the box score and the play-by-play from Home or the team without loading the game for scoring. Both download one game file named by date and opponent. |
| 8 | Start game 2 with one changed call-up | The person can say beforehand which lineup will appear (plan, rolled or default) and it does. The changed call-up has the same player ID in both games (B-231). |
| 9 | Discard a disposable duplicate test game for the team | The Captain can discard it from either device. After sync it is gone from both devices' Home and Stats. A restore brings it back on both. |
| 10 | Sign in on a fresh browser as the Captain | The team record equals L's and P's. |

**Signed-out check (third phone or P signed out, network off before opening).** The app opens at Game Setup. A quick game starts and three innings are scored with no prompt mentioning the cloud. A refresh mid-inning keeps every saved play, the batter and the runners. After signing in, the game is labelled "Device only", is not silently counted in the cloud team's totals, and (if Q2 is approved) can be added to the team with one confirmed action. The time from opening the app to the first pitch screen is no longer than in the current build.

---

## 7. Decisions that need Giovanni's judgment

| # | Question | Recommendation |
|---|---|---|
| Q1 | Should a cloud team's record and stats on every device be its cloud game list plus this device's unsent plays (K1), with device-only and name-matched games shown separately and not counted? | **Yes.** It matches your B-223 direction ("team statistics should reflect the cloud's team games") and ends per-device totals. Needs a D- entry because it changes what Stats counts. |
| Q2 | When a signed-out or device-only game matches a cloud team the account can score for, should the app offer "Add this game to <team>", including for the game that is open? | **Yes, explicit and confirmed, never automatic.** The confirmation names the team and says teammates will see it. This extends D-67 to games with no account binding; today's rule skips the open game. |
| Q3 | Approve a read-only Game page that opens any game without replacing the open game (K2)? | **Yes.** It extends D-61's read-only box score with play-by-play, files and role actions. Navigation restructuring, so it needs a spec and a D- entry. |
| Q4 | Should the team dashboard be the only team screen for signed-in users, with the in-game Teams tab showing the game's team (K3)? | **Yes for signed-in users now.** Keep the guest flow until a later spec. The in-game tab change touches D-61. |
| Q5 | Should every member see the team's member list (names and roles, no emails, per D-32)? | **Yes, read-only.** Scorers and Co-Captains today cannot see who is on the team. Invite and role changes stay with Captains and the Owner. |
| Q6 | Should invitations travel as a link instead of a 64-character code? | **Yes.** The link carries today's code, so the email binding and one-time use stay. Pair it with B-220's pending list. |
| Q7 | After "Discard for the team", should every device hide its copy on the next sync, and should a restore bring it back on every device, including the one that discarded? | **Yes to both.** Hiding is reversible and keeps plays. A copy with plays the cloud lacks becomes a Conflict. Needs a D- entry (B-223). |

---

## Appendix A. Method and probe index

**Isolation.** The reviewed commit was exported with `git archive 9c73f76` into `/tmp/sk-audit`, outside every checkout and worktree. No branch, stash or worktree was created or changed. The cloud build was built with the simulator's address and served on 127.0.0.1:4174; the simulator ran on 127.0.0.1:54399. Every account, team and game was created in the in-memory simulator and discarded when it stopped. The live development site and real Supabase were not contacted.

**Probes.** Eight Playwright scripts in `/tmp/sk-audit/probe/` (not committed, per the brief that this report is the only deliverable). They reuse the helpers in `tests/browser/cloud-support.ts` and `support.ts`. Each step records visible headings, buttons, navigation state, status pills and dialog texts to `/tmp/sk-audit/probe/out/<scenario>.log`, with screenshots in `out/shots/<id>.png` (118 files). Re-run with the two servers started as in `playwright.config.ts`, then `npx playwright test -c probe/playwright.probe.config.ts`.

| Probe | Scenario | Devices and roles | Key IDs |
|---|---|---|---|
| A | Captain sets up a team, invites a scorer, schedules a game; the scorer joins and starts it; Access by entry path | Laptop Owner; phone Scorer | A01 to A20, P1 to P9, S1 |
| B | Signed-out game for a same-name device team, then sign-in and join | Laptop Owner; phone Scorer | B01 to B12 |
| C | Mid-game Teams, roster, Stats, Account, Back, brand, Resume and reloads | Laptop Owner; phone Co-Captain | C01 to C14 |
| D | Offline plays and reconnect; take-over while the scorer is offline | Laptop Owner; phone Scorer | D00 to D12 |
| E | Finish; box score, play-by-play and files on other devices; doubleheader game two | Laptop Owner; phones Scorer and Viewer | E00 to E12 |
| F | Discard, remove and restore by role, copy state and connectivity; totals on every device; fresh browser | Laptop Owner; phones Scorer and Viewer | S1, S2, C0 to C3, V0, V1, F01 to F05 |
| G | One team seen by the Owner, a second Captain, a Co-Captain and a Viewer; League Admin "Open team" | Laptop Owner; three phones | G01, G02, G-<role>-* |
| H | Start Quick Game after an abandoned scheduled setup | Laptop Owner | H01, H02 |

**Limits of the method.** Chromium only. Service workers were blocked, so offline means the network dropped with the page loaded. Polling intervals were shortened in practice by "Sync now". The simulator implements the database rules but is not the real stack.

**Probe deviations.** Some probe steps failed on selector or timing issues and were re-run after fixing the probe, not the app. Steps that never completed are listed as untested in Section 4 (typed batter at Setup) or as unverified (IA-09 plan linking).

**Repository guidance followed.** `AGENTS.md`, `.kiro/steering/` (agents, project-state, cost-discipline, authorization, design-system, delivery), `docs/project/decisions.md` and `docs/project/backlog.md` on the pilot branch, `docs/cloud/sync.md` and `client.md`. Cost-discipline asks that multi-step workflows live in `scripts/ops/`; the brief limited persistent output to this file, so the probes stayed in `/tmp`.

## Appendix B. Source references (build `9c73f76`)

| Area | Reference | What it shows |
|---|---|---|
| Routes and navs | `src/appRoute.ts` (`resolveAppRoute`, `navFor` at :57), `src/useAppRoute.ts:22` (`back`), `src/components/BottomNav.tsx:21` | Route table, which nav shows, Back allow-lists |
| Screen selection | `src/App.tsx:1026` to `:1142` | Which component renders for each route; Account's Back targets; Setup kept mounted |
| Team identity by name | `TeamDashboard.tsx:62`, `Teams.tsx:331`, `library.ts:70` and `:116`, `App.tsx:380`, `rollingLineup.ts:13` | Games joined to a team by normalized name |
| Primary action | `teamActions.ts:188`, `:212`; `teams.ts:159` | Resume first; plans upcoming regardless of date |
| Game opening | `App.tsx:890` (`openGame`), `:910` (`resumeHomeGame`), `:928` (`openScheduledPlan`) | Viewing loads the game into the active slot |
| Discard | `App.tsx:722` to `:772`; `gameIntegrity.ts:7`; `GameControls.tsx:110`; `StatsViews.tsx:64` | One function, snapshot-dependent prompts, two gates |
| Sync snapshot | `engine.ts:296` (`candidates`), `:485` (pull skips discarded), `:522` (in-progress rows), `:891` (`latest`), `:911` (`restoreGame`), `:929` (`forget`) | What the device counts as a cloud game |
| Status words | `Cloud.tsx:83` (`cloudPill`), `:92` (`accountPill`); `App.tsx:993` (local fallback) | Pill text per state |
| Team screens | `Teams.tsx:63`, `:104`, `:175`, `:196`; `TeamDashboard.tsx:207`; `Cloud.tsx:207` (`TeamAccess`), `:347` (League Admin Open team), `:632` (Team access) | Two editors; Access gating |
| Version | `App.tsx:74` | `BUILD = 'v1.0.0'` |
