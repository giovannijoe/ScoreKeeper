# Scorekeeper design system: current implementation

Status: descriptive, v0.9.9 team management checkpoint. The durable rules are in `.kiro/steering/design-system.md`; this file records what the app looks like and how it is built today, so a change can be planned against the real baseline. It is not a ban on improvement: an approved UX change updates this file in the same commit (D-56).

History: UX Phase 1 (v0.7.0) introduced the tokens and fonts, v0.7.1 the live scoreboard and bottom bar, v0.7.2 setup, rosters, Teams and More, v0.8.0 Stats and the game library, v0.8.1 the field-feedback layout, and v0.9.6 Home, App_Nav and the Team Dashboard. Per-release screenshot notes: `docs/ux/<release>-visual-changes.md`. Visual reference: `docs/ux/Diamond Ledger UI Design Study.png`.

## Files
| File | Holds |
|---|---|
| `src/tokens.css` | Every design token (CSS custom properties) and the two `@font-face` rules. Imported by `src/main.tsx` before `styles.css`. |
| `src/styles.css` | Every style rule. The cascade order matters (see Legacy exceptions). |
| `src/assets/fonts/` | Self-hosted Inter (variable, Latin) and Barlow Condensed 700 (Latin), with OFL licences and provenance (`README.md`). A font change is a visual change. |
| `src/components/AppHeader.tsx` | Shared brand, account identity, game controls and save status. |
| `src/components/BottomNav.tsx` | `BottomNav` (Game_Nav) and `AppNav` (App_Nav), sharing the `.bottom-nav` classes and inline SVG icons. |
| `src/components/SetupParts.tsx` | `StepBar` (Game · Lineup · League rules), `Stepper` (number field with −/+), `SidePicker` (Away / Home pill). |
| `src/components/RosterParts.tsx` | `RowMenu` (⋮, or ⋯ for a Started scheduled game, on a `<details>`), `Monogram` (two-letter mark, `initials()`), `useDragReorder` (pointer and arrow-key reordering). |
| `src/components/Dialog.tsx` | Modal card or bottom sheet: focus trap, Escape, inert background, scroll lock, focus return. |
| `src/components/Home.tsx` | Signed-in Home dashboard. Sections come from the pure `homeSections` selector (`src/domain/teamActions.ts`). |
| `src/components/TeamRoster.tsx` | Team settings, team type, editable and read-only team rows. |
| `src/components/ScheduledGame.tsx` | The same saved plan summary on Home, Overview and Games. |
| `src/components/TeamDashboard.tsx` | Team Dashboard: Overview (record, Primary_Action, next game, recent results), Roster, Games (with Import games for Scorer or higher, D-67), Access. |
| `src/components/StatsViews.tsx` | `StatsScreen` opens Season and Games. A cloud team's season comes from `src/sync/teamSeason.ts` (D-87); figures come from `src/domain/library.ts`. |
| `src/components/BoxScore.tsx` | Shared matchup, line score and batting details for current, finished and saved games. |
| `src/domain/boxScore.ts` | Official game totals, extra-base summary and game and season strikeouts from replay. |
| `src/components/BattingTable.tsx` | Shared game and season box scores. Receives formatted values and pending flags from the owning view. |
| `src/components/ClutchTable.tsx` | `ClutchTable` (B-212): the Season players panel's Clutch category. Min RISP AB and Min 3B OPP selects, the sortable clutch table and the *About clutch stats* help. Presentation only: rows, cells, thresholds and sorting come from `src/domain/clutch.ts`. |
| `src/components/Cloud.tsx` | Account & sync, `TeamAccess`, `LeagueAdminPanel`, `AppAdminPanel`, the status pills. |

## Tokens
| Group | Names |
|---|---|
| Surfaces | `--bg --panel --soft --sunken --tint --accent-soft --highlight --panel-alt --control-bg --scrim` |
| Text | `--ink --muted --ink-faint --on-fill` |
| Lines | `--line --line-strong --line-accent` |
| Accent | `--accent --accent-2` |
| Status | `--out --out-bg --out-line · --safe --safe-ink --safe-bg --safe-line · --amber --amber-ink --amber-bg --amber-line --amber-soft` |
| Focus / disabled | `--focus · --disabled-bg --disabled-ink --disabled-line` |
| Coed tag | `--cat-f-bg --cat-f-line --cat-f-ink` |
| Feature (dark) | `--feature --feature-ink --feature-muted --feature-line --feature-raised --feature-out`. Used by the live scoreboard and the season summary (`.season-card`) only |
| Elevation | `--shadow-card --shadow-thumb --shadow-overlay --shadow-nav` |
| Radius | `--radius-xs 6 · --radius-sm 10 · --radius-md 12 · --radius-lg 16 · --radius-pill` |
| Spacing | `--space-1 4 · -2 8 · -3 12 · -4 16 · -5 20 · -6 24 · -8 32 · -10 40` |
| Touch | `--tap-min 44 · --tap 48 · --tap-lg 64 · --tap-xl 84` |
| Motion | `--dur-fast 120ms · --dur-base 200ms · --ease-standard` |
| Type | `--font-body --font-display · --text-3xs (scoreboard tile labels only) --text-2xs … --text-2xl · --display-sm … --display-xl · --weight-* · --leading-* · --tracking-*` |

On a white panel, ink measures 17.6∶1, muted text 8.1∶1, blue primary actions 6.5∶1 and input borders 3.7∶1. The selected navigation item pairs a pale blue surface with a heavier icon and text (5.4∶1). Check rendered text against WCAG 2.1 AA using `tests/browser/structural.ts`.

Typography: body Inter; h1, h2, `.eyebrow` and numeric displays in Barlow Condensed Bold with tabular numerals. Form inputs use `--text-md` (16px at default size) so iOS does not zoom on focus.

## Shared primitives
| Kind | Classes and components |
|---|---|
| Containers | `.panel` (radius 16, card shadow), direct child panels without a second border or shadow, `.setup-card` with `.card-label`, `Dialog` |
| Buttons | `.primary .secondary .quiet .danger`; sizes `.small` (44) · default (48) · `.big` (64) · `.full`; `.file-picker`; `.avatar-btn` |
| Choices | `.seg` option groups; `.seg.side-pill` segmented pill (also `.stats-tabs` for Stats views and Team sections); `.chip` toggles in `.chip-row`; `.check.switch` for settings and `.check.rule-choice` for team rule selection (D-65); `Stepper` |
| Status and labels | `.badge`, `.status-chip`, `.status-pill` (`.is-ok .is-warn .status-bad`, `.calm-status`), `.notice .info .error`, `.eyebrow`, `.section-heading` |
| Lists and data | `.roster-row`, `.home-list`, `.info-list`, `.summary-list`, `.leader-list`, `.game-list`/`.game-row`, `table.line-score`, `table.season-table`, `.table-scroll`, `.sort-header` sortable column headers |
| Layout | `.button-row`, `.form-grid`, `.stepper-grid`, `.sticky-actions`, `.filter-row` |
| Identity | `Monogram`, `.team-identity`, `.team-card`, `.team-heading` |

Invisible hit-area extensions (`::after`) keep compact controls at the 44px floor: `.brand`, `.check`, `.last-inning`.

Sortable table header (B-212, `table.clutch-table`): each column header is `<th scope="col" aria-sort="ascending | descending | none">` containing `<button type="button" class="sort-header">` with the column label; activating it sorts by that column, and activating the current column reverses the direction. `.sort-header` inherits the header's font and colour, has no border or background, and keeps `min-block-size` and `min-inline-size` at `--tap-min` (44px). Focus is a 3px `--focus` outline at `:focus-visible`; the `--sunken` hover background sits inside `@media (hover: hover)` so touch screens show no sticky hover. A visually hidden `<caption>` names the current sort. The rules are the B-212 block at the end of `styles.css`.

## Navigation contexts (v0.9.6)
| Context | Navigation | Notes |
|---|---|---|
| Any `game/*` route | **Game_Nav** (`Game views`): Score · Box Score · Scorebook · Teams · More | Buttons with `aria-pressed`. Fixed to the bottom edge; `.app.has-nav` reserves its height. Below 28em of its own text the labels are visually hidden and stay the accessible names |
| Signed in, outside a game | **App_Nav** (`App views`): HOME · TEAMS · STATS · ACCOUNT | Links with `aria-current="page"`. A Team Dashboard keeps TEAMS current; Rule profiles sits under ACCOUNT |
| Setup, Lineup, Confirm Game | None | Guest and signed-in alike |
| Any screen without Game_Nav while this device scores an unfinished game (v1.3.3, D-95 (1)) | **Return to scoring** bar above the bottom navigation, or at the bottom edge where there is none | One `button.return-bar` named "Return to scoring · <team> vs <opponent> · <Top or Bottom> <inning>". It opens Score with the same batter, runners, outs and plays, and closes a previous-version preview. Not shown for a followed game, a Final or after a handoff; with Game_Nav the Score tab returns. Its height is the `--return-bar` token; `.app.has-return` reserves it, and the sticky Next and Save team bars stop 8px above it |

Route selection is pure (`src/appRoute.ts`: `resolveAppRoute`, `navFor`, `appDestinationFor`). A guest without an open game lands on Game Setup; a signed-in account lands on Home; a bare launch returns to Score only while this device scores an unfinished game (D-93). Hiding a navigation bar is presentation, never security.

**Back (v1.3.3, Requirement 20).** Opening a team records where it was opened from (`goHref`); a section change replaces the address and keeps that origin (`replaceHref`). The team screen's "← Back" follows history to Home, TEAMS or Account, and opens `#/teams` from a link with no in-app origin (`backTarget`). The Game page follows the same rule with its own fallbacks. In-game Teams keeps its section in the `game/teams` history entry, so Back from a Game page opened there returns to the same section.

## Screens
**Shell (v0.9.7).** The Return to scoring bar (v1.3.3) uses the primary fill, `--tap` height, `--radius-md` and `--shadow-nav`, sits 8px above the bottom navigation and never covers it; its matchup line truncates on a narrow phone while the accessible name stays whole. The white header uses a 48px brand row above a 28px minimum status row. The account button still opens Account & sync. The ellipsis opens Game controls during play. Both navigation contexts share the 65px bar plus the bottom safe area. The selected tile includes the icon and label. Large text keeps accessible labels when the bar switches to icons.

**Differences from the study.** SK-06 requires the actual signed-in email, plus team and role during cloud play. These can wrap and the account shortcut stays visible. The Captain role does not imply ownership. The local-only build omits account identity. B-113 reserves a consistent space for ordinary sync transitions, while long warnings and pending uploads can take extra lines to stay readable. D-06 and B-206 preserve both navigation contexts. The game keeps its 14 direct actions and the existing score and Undo content. Screen-specific redesigns are outside this checkpoint.

**Home (signed in, v1.3.3, D-95 (2), D-103).** Cards in this order: In progress (Resume only beside a game this device controls; any other in-progress game shows Follow, which opens the Game page), Scheduled games (Start scoring for a Scorer or above, View schedule; a scheduled game whose date has passed lists after today's and future ones as "Not started · <date>" and stays startable), Recent scores (View game opens the Game page), My Teams with Owner or Team_Role badges (the team's name is the button, "Open <team>", with a chevron), Join a team (the same `JoinTeam` form as Account), and Quick game (Start Quick Game). Home lists the same games as the team's Games: a live team game removed from this device, or not downloaded, stays In progress with Follow, and a Final of the team record stays in Recent scores.

**Team Dashboard (the one team screen, D-94).** Signed in, every path opens it: Home My Teams and TEAMS ("Open <team>"), Account (League Admin "Open team", Team access), in-game Teams (inside the game shell, for the game's team; a game with no saved team, and a guest's game, keep the team list), a link, and TEAMS → Create team. The older team editor is for guests only. "← Back" sits above the header. Header with season eyebrow and badge, then the Team sections pill: Overview, Roster, Games, and Access only when the capability mirror allows it (never for a Device_Team). A Co-Captain, Scorer or Viewer sees "Captains manage members and invitations." below the pill, also after a link to Access, which opens Overview. Overview shows the record of the team's season (its Final cloud games, D-87; a Device_Team shows the sentence "Season statistics are for cloud teams. This team is saved on this device only." instead, and the badge reads "On this device only", D-100), with "As of <time>, last sync" while offline, one Primary_Action (`primaryTeamAction`, first that applies: Resume Scoring for a game this device controls, Start Scoring or Prepare Lineup for the next scheduled game, Follow Live Game when another device scores, Schedule Game, View Game Summary for the latest Final as the lists show it, never a reopened game; D-95 (3), D-102) inside the first screen, the next game and recent results. There is no Quick links panel (#71). Games lists Upcoming games, Started (scheduled games already begun: Open game for one this device controls, Follow otherwise, both opening the Game page, D-104 (3). A Co-Captain or above also gets a ⋯ menu from `manageStartedSchedule`; a Scorer, Viewer or Device_Team does not. Remove from schedule confirms "The game and its plays stay in the team's games." and removes only that scheduled-game row, leaving the game and its plays in the team's games. Link to a different game opens a dialog with the team's cloud games, that date's games first, excluding discarded games, the current game and games already linked to another live started scheduled game. The audited action uses the Server-confirmed scheduled-game row version from sync. Offline, both items are disabled and `STARTED_SCHEDULE_OFFLINE` explains why.), In progress (every other unfinished game of the team, also one removed from this device: Follow opens the Game page, Resume only for a game this device controls, D-103, D-106) and Final games (View game). A Captain also sees Discarded games there (#85, D-94 (4)): "Discarded games are kept until a Captain restores them. Nothing is deleted automatically.", with View game (a read-only Game page whose only action is Restore) and Restore. Roster and saved-lineup edits share one Save team action and a device-only draft. Save scheduled game and Cancel game save the team at once (D-68), together with any draft changes, so the schedule uploads without a separate Save team.

**Team management (v0.9.9).** Team settings holds the name and type. In Roster, tap a player to edit their details, drag the jersey or use its arrow keys to reorder, or use ⋮ to move or remove. Done closes the fields. Save team commits the draft. Regular, Call-up and Inactive describe the team relationship. Starter, Bench and Not attending apply to a single game. The signed-in Home schedule links to Games without starting play.

**Differences from study screens 3 and 4.** B-206 keeps Overview and authorized Access in the dashboard, with saved lineups under Roster. The separate team editor retains its Lineups tab. The ⋮ controls preserve keyboard access and secondary actions. Games show the recorded date and local time, exact profile match and actual counts. Plans have no readiness flag or saved lineup name, so cards report Scheduled, Needs lineup, Started or the pending cloud link. Start scoring still opens Setup for a scheduled game. The role badge and navigation follow the signed-in, device or in-game context.

**Account & sync.** Sign-in state and sync, a Rule profiles link (v1.3.3, D-95 (4)), `LeagueAdminPanel` (status, allocation, owned teams, transfer), `AppAdminPanel` (rendered only for an App Admin), conflicts, games and teams in the cloud, Join a team, Team files (Export and Import teams, moved from signed-in TEAMS, D-94 (5)), then a collapsed **Sync details for troubleshooting** section (`src/components/SyncDetails.tsx`: per-game reason, Refresh details, Copy report, read-only Full report text area). `TeamAccess` offers Captain invitations and Captain role changes only to the team's Owner.

**Prepared games (v1.2.2, #94, #60, #95).** Setup opened from a scheduled game shows its team, opponent, date and side as fixed (read-only fields on the sunken surface, a disabled Playing for and side pill). Below them: **Edit the scheduled game** (Co-Captain or above, through `teamCapabilities`) and **Start as an unscheduled game**, which clears the plan link after a confirmation. Today's lineup stays editable (D-24). The setup is kept as a local draft per account, team and plan (`src/storage/setupDrafts.ts`, D-82); a refresh restores it, or a notice says setup was lost. A plan whose game is on this device is not offered for a second start: its card shows **Start saved on this device · cloud link pending**, or **Not linked** with the reason in plain words and **Open game** and **Try the link again**. Home **Start Quick Game** always opens an empty setup. A team game the cloud has not accepted yet reads **Upload pending · Waiting for the team to confirm this game** in the header (D-81). In a team draft, the scheduled-game editor and the Upcoming list name the other draft changes that Save scheduled game or Cancel game also saves (#97, D-68).

**Setup.** Three stages on the `StepBar`: Game (cards: Team and league, This game, Format), Lineup (batting order, bench, not attending), League rules (Confirm Game). Game and Lineup are two pages of one form that stays mounted, so nothing typed is lost; Confirm Game is its own route. A returning user gets quick setup with a summary and Start game. Team configuration also happens outside Setup, on the Team Dashboard and in Teams.

**Live scoring (v0.9.8).** Only the Score view shows the dark scoreboard. On Deck and In Hole use the compact saved-play padding even before a play, keeping the ordinary single-name rows below 40px (F6). A single strip holds outs, runs this half and the cap. Call last inning stays one tap away in the header. Active fence limits, warnings and the running timer stay visible for game decisions. The inning table and routine fence information follow the controls. The opponent retains live and Quick Score entry.

The diamond shows the player who reached and a CR tag when applicable. Lineup & subs opens the existing lineup manager. Courtesy runner appears separately when permitted. The game line, coed indicators and absence markers remain in the batting order. When another device owns scoring, the read-only notice uses the existing claim and takeover rules.

**Scoring controls (D-62, D-63).** Use three equal columns at normal phone text size. Hits / Walks contains 1B, 2B, 3B then HR(I), BB, HR(F). Outs / Other plays contains K, Caught, Ground out then GIDP, FC, ROE. Hide the final cell of each group when the game has no fence or disables ROE respectively. Never move another action into that space. Use bold Inter with blue hit, walk and error buttons, neutral grey outs and amber over-limit warnings. Caught saves immediately with empty bases or two outs. With runners and fewer than two outs, go directly to runner review for holds, tag-ups, double-ups and appeals. Show the fielder selector only for a crossing under an outfield-only sacrifice-fly rule. Never prompt for fly, line or pop.

**Differences from the study.** HR(F) and ROE have dedicated positions. More retains explanations, umpire rulings and between-play outs. The saved-play bar retains Edit where supported and Undo. On a normal active turn at 360×800 and 390×844 the last scoring row must clear the fixed navigation, including after a strikeout. The saved state uses the 44px touch minimum. Large text, longer names and exceptional game prompts can increase height.

**Play confirmation (v0.9.8).** Plays that need review open a content-sized bottom sheet. Each row gives the player, origin, destination and SAFE or OUT. Multiple outs appear in recorded order in the summary. Edit runners & outs opens the complete editor with stable player order, including any available double-play presets. Required decisions stay exposed. The footer shows resulting outs, official credit and any pending statistics. The save button names the play so the scorer can verify what will be recorded. Cancel keeps the existing nested-panel and edit behavior. The sheet allows vertical scrolling for complex plays and enlarged text. Direct-save plays still bypass review.

**Supporting screens (v1.0.0).** Setup groups fields under display headings. The rules step keeps proposed and unconfirmed fields visible and shows the hashes together in the game snapshot. Rule templates show one current version per template. Account links App Admins and assigned publishers to the template editor, which publishes a new version. Game Setup describes edits as game-only. Team Settings holds the ROE default. A superseded scheduled version is displayed with an explicit update action. Account shows the session email, real sync phase and the returned allocation when available. Scorebook groups plays by half inning with the latest entry first.

**Game page (v1.3.1, #82, D-91, D-92, D-93).** One read-only page per game ID at `#/games/<id>/<view>`, with Summary (line score and Box Score), Play-by-play (read-only Scorebook) and Game file (Save game file and CSVs). The three views use the Stats tab pill (`.seg.side-pill.stats-tabs`) and fit on one row at 360px. Take over scoring and Score this game open the game in Score. A reopened team game reads "Reopened" and is listed as in progress until it is Final again (D-104). It never writes the scoring slot. The header pill follows a viewed team game's copy state. The game file is named `diamond-ledger-<date>-<opponent>.json`. A device-only game whose team name matches a cloud team the account can score for offers "Add this game to <team>" here and in Game ⋯ (D-100); it asks first, naming who will see the game, and links it without rewriting its plays.
**Game navigation (D-61, D-94 (2)).** Box Score opens the current or just-finished game directly at `#/game/box-score`. Show the matchup, date, status, inning scores and batting totals together. Scorebook keeps its role; signed in, Teams shows the game's team screen inside the game shell. More includes *Season stats & past games*, exports, Account, new game setup and Restore.

**Batting statistics (v1.0.0).** The info sheet holds explanations. Reverted projections, the scoring policy and pending credit remain visible. D-60 sets separate defaults. Box Score shows AB, R, H, RBI, BB and SO, a team total and a compact summary of doubles, triples, homers and total bases by player. The expanded totals retain PA, BB2 and each home run type; the separate breakdown disclosure is removed, and the batting summary lists HR(F) and HR(I) (#87). The box score lists the batting order and players who entered it: a substitute is marked, an unused bench player is left out, and a courtesy-only runner has no batting line (#54). Season shows GP, H, R, RBI, OBP and OPS. More columns sits above the list so full rosters cannot push it off the first screen at normal text size. It adds 2B, 3B, HR, SF, GIDP and TB for a game. Season groups AVG, OBP, SLG and OPS after the counting stats. The table scrolls independently with player names pinned.

**Stats (D-61, D-87).** App_Nav STATS, the Setup link and More → Season stats & past games open Season for a cloud team's season and Games otherwise. Games is the only other tab. The Team and season selector lists each cloud team's seasons by team ID and year, then this device's other games by team name and year, labelled "On this device only" when signed in (D-100). Only a cloud team's season has season figures: every Final game of its cloud record, ordered by date, then scheduled-game time, then game ID (D-99), on every device, including games removed from this one, whose accepted plays come from the sync cache (D-105); offline it reads "As of <time>, last sync". Games lists the team record's games, so a Captain can open any of them and discard it for the team. Signed in, Games also offers "Open a game file", which restores one game file as Restore does (it moved from signed-in TEAMS, D-94 (5)). Signed out and for device-only games the Season view and the Games list show one sentence instead ("Season statistics are for cloud teams. Sign in and add this team to the cloud to see them."), and More → Export offers no Season stats CSV. The season CSV's first row states the team, the year, the games filter and the number of games. In a game, `#/game/stats` keeps More selected and defaults to the active team and year. A Games row opens the read-only Game page (D-91); Back returns to Games. The Game page and Stats keep their Season/Games choice in history state, so Back lands on the same view.

**Season players: Batting / Clutch (B-212).** Leaders and the shared player filters sit above the Batting and Clutch tables and the season summary. Exclude Call-ups uses current roster status for players linked to a saved team. Batting starts sorted by OPS descending, with a stat selector and sort direction control. Player buttons in the leaderboard and batting table open a total and one line per opponent for the selected game window. Clutch shows the heading *Clutch hitting* and `ClutchTable`: Min RISP AB (Any, 5, 10, 20) and Min 3B OPP (Any, 3, 5, 10) selects in a `.filter-row`, a "N of M players" count, then Player, RISP AB, AVG/RISP, OPS/RISP, 3B OPP, SR3B and SR3B% in `table.season-table.clutch-table` inside `.table-scroll`, sorted by OPS/RISP descending at first. An undefined or below-minimum rate shows a dash with a visually hidden reason. A `<details class="clutch-help">` defines each term. The category, selects and sort are component state only. The Games pill opens the library. Home and browser history provide return paths from app-level Stats.

**Setup rosters.** A row is drag grip, order, jersey, name and a ⋮ `RowMenu` (move to the top / up / down / to the bottom, bench, remove, with names such as "Move Mike up"); M / F and call-up marks sit on a second line. One menu is open at a time; Escape or a tap outside closes it and focus returns to its ⋮.

### Restoring Game Setup (v1.2.3, #60 and #95)

After reload, Setup restores the selected prepared game only after checking
the current account and its access to the team. **Start Quick Game** clears
the selection, so it opens with the remembered team and settings and an empty
opponent after reload. The team's schedule still opens each saved draft.
Drafts saved before v1.2.3 can be reopened from the schedule to select them.

If a selected setup is unavailable, show a dismissible notice with no team,
opponent or date. Remove it when the account changes. Review the notice and
restored Lineup at 360×800 and 390×844 using the existing layout and controls.

### Start and recovery access (v1.2.3, #96)

Show a reason beside the schedule when the account cannot start a new
team game. For a roster role that needs verifying, explain that the
account must connect. For a Viewer, explain that a Scorer can start the
game. Quick Setup and Confirm Game show the same restriction when the
selected team becomes read-only.

A downgraded scorer can review the saved game in Account & sync and
download its plays. Account & sync hides that game and its actions after
membership removal. Check these notices and controls at 360×800 and
390×844 using the existing status and button styles.

### Opening a Started game (v1.2.3, #48)

A Started card uses the existing app notice to explain that a team game
was discarded, needs a connection to check, or changed while downloading.
Opening from the Upcoming dialog closes it so the notice can be read.
A game removed from this device needs confirmation before re-download.
Review the notice and prompt at 360×800 and 390×844.
**Teams (v1.3.3, D-94 (5), #131).** Signed-in TEAMS has no "← Back to setup", restore picker or team files. Every row's team name is the button that opens the team screen ("Open <team>"). Create team saves the team and opens it on Roster. An account without League Admin creates a team on this device only, with the line "Teams you create here are saved on this device only. League Admins create cloud teams."; when the account's answer has not loaded yet, the app asks the cloud before saving. Offline with no answer, the new team keeps its cloud intent, so a League Admin's team uploads on reconnect; if the cloud then refuses it because the account is not a League Admin, the team and its games stay on this device and the info notice says "<team> is saved on this device only. League Admins create cloud teams." (D-107). Resume draft continues a saved team's draft on its team screen, and a new team's draft fills Create team. Guests keep the previous screen.

### Copy states and Discard (v1.2.5, WP-3b: #46, #84, #47)
A copy this device follows (downloaded, scored elsewhere) shows the status
"Synced" with the cloud icon, or "◌ Updating" while newer plays
download. Stats → Games, the box score after the game ends
and Game ⋯ offer the same Discard, from one capability in
`src/sync/permissions.ts`. A Captain, Co-Captain or the game's scorer can
use "Discard for the team" on the Game page even before the first play
and without downloading the game. With no download, Cancel leaves the
game unchanged and ends the prompt. When discard is
unavailable, the reason is shown under the button in muted text. After a team
discard, sync removes clean copies on every device (D-77); an open game closes
with the existing info notice. A Conflict for a discarded game offers
Download my version and Keep my game, not Use the cloud game.
From v1.3.3 a Captain restores from the team's Games, not Access (#85).
Review at 360×800 and 390×844.

### Scheduled start recovery (v1.2.3, #94 and #96)

Home, the Team Dashboard and Games show the same pending or refused start.
**Open game** returns to the saved game. A refused link adds a notice on
Score with **Review in Account & sync**. The matching game row keeps the
reason visible even if the plan is gone. A scorer can **Try the link again**
when the plan is identifiable. **Share as an unscheduled game** asks for
confirmation because all plays will be shared and the team could end up
with two games. When another device wins the plan, use the existing
Conflicts choices. A pending link requires no decision.

Use the existing status pill, notice and wrapping button rows. Check these
states at 360×800 and 390×844 with normal text and retain the existing
large-text coverage. Unaffected games keep their existing layout.

## Large text
- `.scoreboard`, `.scoring`, `.bottom-nav`, `.rule-summary`, `.leader-list` and the game list are size containers; their queries use em of the container's own text.
- Rows of buttons size their flex bases in rem, so they wrap to fewer, wider columns as text grows. Buttons never hyphenate (`hyphens: manual`).
- Row menus sit above the sticky bar and the bottom bar; `html:has(.sticky-actions)` sets `scroll-padding-bottom`.
- The Return to scoring bar keeps one line: its label stays whole and the matchup truncates; the accessible name carries the full text (v1.3.3).

## Legacy exceptions (known, not to be copied)
- **Literals.** Older sections (shell, Setup and Confirm, scoring, Scorebook, Review) still hold font-size and spacing literals with no exact token (for example `.9rem`, `1.05rem`, 6 / 10 / 14px). Scoring field geometry and its 2 / 3 / 6px half-steps are intentional and commented. Shared tables keep their v0.6 padding. Convert them only as part of a planned change to that screen.
- **Cascade.** Later rules override earlier ones on purpose, for example `.button-row > button` (140px, then 8.75rem), `.roster-list li` and the `.scoring` grid spacing. The index at the top of `styles.css` lists eight sections; later releases appended their own sections after it.
- **Unused primitive.** `.tabs` still has CSS but no current component uses it; tabs are `.seg.side-pill.stats-tabs`.
- **Text transformation.** `.eyebrow` and `.status-chip` use `text-transform: uppercase`. Tests should not depend on the transformed `innerText`.
- **Comment drift.** The `--feature*` comment in `tokens.css` names only the scoreboard; the season summary also uses it.

## Dark mode (not implemented)
Add one `:root[data-theme="dark"] { … }` (or `@media (prefers-color-scheme: dark)`) block to `src/tokens.css` that overrides the same names, then change `color-scheme`. Literal exceptions above would need converting first.

## Visual changes
The approval rules are in `.kiro/steering/release-process.md`: baselines change only through the container workflow, only for the screens Giovanni reviewed, after his exact approval phrase, and thresholds never change. The screenshot mechanics (pinned image, projects, full-page stylesheet) are in `tests/browser/README.md`. Record each release's changed screens in `docs/ux/<release>-visual-changes.md`. v1.0 checkpoints are not re-baselined; the v1.0 release does it once (D-58).

v1.3.3 (WP-7) expects differences on `home-dashboard` (section order, Join a team, Quick game), `team-overview` (Back, no Quick links, the hidden-Access line where it applies) and the Account screens `cloud-account-unsynced` and `cloud-conflict` (Rule profiles, Team files). A screen captured while a game is scored here, outside the game shell, also shows the Return to scoring bar. The scoring screens, Setup and the guest screens without a game are unchanged.

### Rolling a scheduled lineup

In **Edit lineup** and the scheduled game's **Lineup** step, **Roll Previous Lineup** sits above the batting order. It shows the source date and opponent, or explains why rolling is unavailable. The latest readable final on this device through the game date supplies the next batting slot. Same-day games use the last recorded event time so download order cannot change the selection. The draft keeps only today's batters, preserves the circular order of returning players and appends newcomers for manual placement. Bench and attendance stay unchanged.

### Late-arrival and absent-batter controls (v1.2.7, WP-8a)
Manage lineup row menus offer **Move down one**, **Move to bottom** and **Add to bottom of order** only when the B-221 rules allow them. The engine owns those rules; the closed lineup sheet keeps its existing layout. The absent-batter card offers **He's here · bat now** first, with the profile's skip or auto-out as the alternative.

### Roll Previous Lineup preview (#76)
Before applying, Roll Previous Lineup names the source game and shows **Continues from**, **Carried**, **Dropped** and **Added**, so the result is predictable. It does not change the carry-forward rule.

Pregame batting rows add **Set as Leadoff Batter** to the ⋮ menu. It rotates the full order around that player. **Move to the top** still moves only one row. Review, drag or edit before saving the scheduled lineup or starting the game. These are the only expected visual changes. Saved presets and live scoring controls are unchanged.
