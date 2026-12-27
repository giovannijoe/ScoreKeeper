# Live pilot acceptance

The **Pilot acceptance** workflow tests the deployed ScoreKeeper pilot at
`scorekeeper-dev.pages.dev`. It runs separately from Validate scorekeeper
and its simulated cloud. The pilot workflow must be on GitHub's default
branch before GitHub exposes **Run workflow**. Pull requests run only
typechecking, mailbox and diagnostic tests, and Playwright test discovery.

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

Open **Actions → Pilot acceptance → Run workflow**. Use **preflight** to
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
offline window. Check 6 attempts to re-invite the same Scorer afterward.
Check 8 blocks background game list refreshes while leaving the live
disposition check online. The Started card's known lifecycle limitation
is outside that assertion.

The workflow writes check results and short game IDs to the run summary
and saves masked screenshots for failed checks. It uses the QA mailbox
only to read codes. Raw traces, browser storage, mailbox content and
downloaded game files stay out of artifacts. The run leaves its labeled
QA plans and games as evidence. Check 7 deliberately leaves the old cloud
game for the Captain. If a job is interrupted during a role or membership
change, check the Scorer's access before running again. A clean full run
of the v1.2.3 plan on the specified build emits the pass phrase. The
workflow has read-only GitHub permissions.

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
`run(pilot)`. Register it in the applicable plan in `plan.ts`. Reuse
`app.ts` for UI, device, identity and cloud operations. Use
`pilot.opponent()` for isolation and `pilot.track(id)` when a game ID
becomes available. For a new plan, add a separate registry entry and
select it by ID from the workflow. Put cases that revoke access after the
cases that depend on that access, and restore roles in a `finally` block.
