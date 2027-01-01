# Live pilot acceptance

The **Pilot acceptance** workflow tests the deployed ScoreKeeper pilot at
`scorekeeper-dev.pages.dev`. It runs separately from Validate scorekeeper
and its simulated cloud. The pilot workflow must be on GitHub's default
branch before GitHub exposes **Run workflow**. Pull requests validate the
registry, diagnostics, mailbox parsing, types and test discovery. The
functional browser suite exercises the shared account and device helpers
against the simulated cloud without pilot credentials.

## Set up the live run once

1. In the repository, open **Settings → Environments → pilot-qa**. Limit
   deployments to `main`. Keep all credentials at the environment level.
2. Add the environment variable `PILOT_OTP_SENDER` with the exact From
   address for a ScoreKeeper sign-in message. Add `PILOT_TEAM` if the
   disposable team has a name other than `QA-TEAM`. Use the exact name
   and a `QA-` prefix.
3. Add environment secrets `PILOT_CAPTAIN_EMAIL`, `PILOT_SCORER_EMAIL`,
   and `PILOT_THIRD_EMAIL` for the three authorized QA sign-in addresses.
4. Use a dedicated Gmail inbox for the codes. Register its three plus
   aliases in ScoreKeeper or set Gmail to automatically forward only the
   existing QA aliases' sign-in mail. The original From and To headers
   must be preserved for matching. The mailbox is accessed with Google's
   Gmail API. Enable the Gmail API in a Google Cloud OAuth project,
   authorize the dedicated inbox with the
   `https://www.googleapis.com/auth/gmail.readonly` scope and
   `access_type=offline`, and obtain a refresh token. Add the resulting
   `client_id`, `client_secret` and `refresh_token` as fields of the
   single JSON secret `PILOT_GMAIL_OAUTH`. Google may expire refresh
   tokens after seven days for external apps with consent in Testing mode.
5. The Captain and Scorer must already belong to the same disposable
   cloud team, which should have at least three synthetic active players
   in its default lineup. The third account must lack access to that
   team. Its membership in an unrelated team is fine.

## Run

Open **Actions → Pilot acceptance → Run workflow** and keep **Use workflow
from** on `main`. Use **preflight** to
verify the exact About version and commit without sign-in. For a live run
select **live**, the plan ID and `all` or a comma-separated list such as
`2,4,7`. A run checks the expected build before touching the QA team.

The runner uses two independent mobile Chromium contexts. It confirms the
Scorer's membership before making changes, uses unique opponent labels
for every run, and uses the real app UI for writes. Cloud assertions use
read-only requests under the Captain's normal team access. Check 1 counts
matches for the run's opponent so repeated runs can share a QA team.
Check 2 verifies the cancelled plan's refusal in Account & sync. Check 3
blocks cloud data requests during fresh sign-in to reliably reproduce the
offline window. Check 6 runs last. On a fresh device the third account
opens Setup from Home. If a previous check left a game open, the app must
protect that scorebook after the account switch. The test verifies the
account warning and uses **Set up a new game**. Both paths require an empty
Setup without the previous opponent or date. Check 6 attempts to re-invite
the same Scorer afterward.
Check 8 blocks background game list refreshes but requires a live check
of the game's discard status. The sync that shows the Started card can
already put a copy in the library. The test checks that opening the card
leaves that record and the active game unchanged, downloads no file and
fetches no game config or plays. The Started card's known lifecycle
limitation is outside that assertion.

Check 10 (#110) runs on the regression plan only. The Scorer starts a
game, records a strikeout and two walks (so the half stays open), hands off scoring and closes the game by
starting a second labelled game. The Captain claims the first game,
adds two walks and ends it. The Scorer then syncs twice, reloads and
syncs again. The check passes when the Scorer sends no
`append_game_events` request for that game, shows no Conflict for it,
and its library copy holds exactly the cloud's plays. On a build without
the #110 fix it is expected to fail. The explicit-download variant is #112.

Check 11 (WP-8a, #45) runs on the regression plan only and needs v1.2.7
or later with migration `20261230000100` applied. The Scorer starts a
planned game, records a strikeout, then moves the due batter down one
place in **Manage lineup / substitutes** and records another strikeout.
The check passes when the next batter follows the new order and the
team's cloud plays equal the Scorer's plays, including the `lineupMove`
play.
Check 12 (WP-4, #123, D-87) runs on the regression plan only and needs
v1.3.2 or later. The Captain and the Scorer each read the QA team's
season in Stats (games played, record and the first batting line) for the
year of its newest Final cloud game. The Scorer then imports a finished
game named like the QA team and keeps it on this device only. After a
sync, both phones show the same totals as before, equal to the team's
Final, not discarded cloud games read under the Captain's normal access,
and the dummy game is listed by itself as "On this device only". It is
never uploaded, so the run leaves no extra cloud game. On a build that
still groups seasons by team name, the Scorer's games played grows by one
and the check fails. Its CI version is in
`tests/browser/pilot-helpers.spec.ts`.
Check 6's re-join pastes the invitation code with spaces (#74) and
reads the membership back on Account, because a join opens the team
(#116).
The workflow writes check results and short game IDs to the run summary
and saves masked screenshots for failed checks. It uses the QA mailbox
only to read codes. Raw traces, browser storage, mailbox content and
downloaded game files stay out of artifacts. The run leaves its labeled
QA plans and games as evidence. Check 7 deliberately leaves the old cloud
game for the Captain. If a job is interrupted during a role or membership
change, check the Scorer's access before running again. A clean full run
of the v1.2.3 plan on the specified build emits the pass phrase. The
workflow has read-only GitHub permissions.

## Choose the code to test

The workflow definition and the `pilot-qa` environment stay on `main`.
**Test ref** chooses whose pilot tests (and app code) run. It defaults to
`deploy/development`, the branch the pilot site is deployed from, so the
tests match the deployed app. **Build** defaults to `auto`, which expects
About to show the `BUILD` label in `src/App.tsx` and the short commit of
**Test ref**, for example `v1.2.7 (f15d450)`. The run summary names the
ref, the commit and the expected build.

| Purpose | Test ref | Build |
| --- | --- | --- |
| Accept what is on the pilot site now | `deploy/development` | `auto` |
| New or fixed pilot tests on a branch, against the deployed build | `v1.3.1`, `feature/v1.3.x` or `automation/<name>` | The exact About value |
| Repeat the v1.2.3 release acceptance | `main` | `v1.2.3 (df2ea3e)` with plan `v1.2.3` (that build must be deployed) |

Accepted refs are `deploy/development`, `main`, `feature/vX.Y.x` (D-90), `feature/vX.Y.Z`,
`vX.Y.Z`, `automation/<name>` and commit SHAs in this repository. A live
run gives that code the QA secrets, so run only refs you have reviewed.

## Choose coverage for a patch

Keep **Build** equal to the exact version and commit in About. Use the
**Plan** and **Checks** fields to reuse scenarios on a later build.
Preflight lists the selected scenarios in the summary without executing
them. Live mode runs preflight automatically.

| Purpose | Plan | Checks |
| --- | --- | --- |
| Original release acceptance on `v1.2.3 (df2ea3e)` | `v1.2.3` | `all` |
| Investigate just the two discard failures on that build | `v1.2.3` | `8,9` |
| Quick scoring and cloud save on another build | `regression` | `smoke` |
| Patch affecting removal or discard | `regression` | `smoke,discard` |
| Patch affecting permissions and draft privacy | `regression` | `smoke,access,setup` |
| Patch affecting handoff or follower sync | `regression` | `smoke,conflict,handoff` |
| Patch affecting in-game lineup changes | `regression` | `smoke,lineup` |
| Patch affecting season statistics or team game lists | `regression` | `smoke,season` |

Groups are **smoke** (1), **prepared** (1, 2), **access** (3, 4),
**setup** (5, 6), **conflict** (7), **discard** (8, 9), **handoff** (10), **lineup** (11) and **season** (12);
handoff, lineup and season are on the regression plan only. Overlapping
checks run once. Check 6 temporarily removes team membership and runs last.
The regression plan's `all` runs the current catalog. Only the full original
release plan on its pinned build can print the v1.2.3 pass phrase.

Choose groups from the user-visible changes in the patch. A new behavior
still needs its own acceptance criteria. Cover deterministic cases in
regular CI and add a live scenario when it needs the deployed app or real
services. A test fix takes effect on its branch: run it with that
**Test ref**. Re-running an old job reuses its old inputs and test code.

## If a live run stops during setup

Open the **pilot** job and expand **Run selected live pilot checks**.
The job summary names the failed stage, such as Gmail authorization,
Captain sign-in, or opening the QA team. For a sign-in failure it can
also show the Supabase Auth HTTP status. Look at the failed stage before
changing settings. An expired or revoked Gmail grant needs a new
refresh token. If the workflow reached team access, verify the exact
team name and that the two QA accounts hold the expected roles on the
same cloud team.

## Add a scenario

Implement a `Scenario` in `scenarios/` with a check number, title and
`run(pilot)`. Add it to the catalog and its group in `plan.ts`, then extend
`plan.test.ts`. Reuse `app.ts` for UI, device, identity and cloud operations. Use
`pilot.opponent()` for isolation and `pilot.track(id)` when a game ID
becomes available. Add a separate release entry only if its scope needs to
be pinned. Put cases that revoke access after the cases that depend on that access, and restore roles in a `finally` block.
