# Cost discipline
Every tool call and every line of output costs credits. Prefer fewer, larger, scripted steps.
1. **Run it locally, then let CI judge.** Run the targeted checks for what you changed: unit tests for the touched module and `npm run build`. A change to a migration, RLS policy, trigger or database function also runs `scripts/ops/local-db-test.sh --reset --contract` (all pgTAP and real-stack contract tests, about two minutes) before review or push; a change to a rollback also runs its proof script locally. Do not ask for review of database work until these pass. The local stack (Colima, Docker CLI, Supabase CLI) is installed on Giovanni's Mac; the script starts it. If it is unavailable, say so and let CI judge. **In Kiro Web there is no container stack: push the branch, dispatch `ci.yml` with `scripts/ops/web-gh.sh ci-dispatch --ref <branch>` and require the CI `database` job to pass before review; in Web, the CI database job counts (D-107, #145).** Do not run the browser or visual suites locally; CI runs them.
2. **No polling.** Never check a CI run, deploy or workflow repeatedly from chat. Use `scripts/ops/ci-status.sh` (or another `scripts/ops/` script): it waits, then writes one log. Read the log once.
3. **Long workflows are versioned scripts.** Any sequence of more than about three dependent shell steps that may recur (baselines, deploys, merges, tagging, CI triage, local database tests) belongs in `scripts/ops/`, committed and reviewed, writing to `${SK_LOG_DIR:-/tmp/sk-ops}/<name>.log`. Do not improvise multi-step `/tmp` scripts; if none fits, add or extend one in `scripts/ops/` in the same branch.
4. **Running a script:** start it once with a long timeout (up to 30 minutes), or in the background followed by a single blocking wait. Then read only its log. Never stream `gh run watch` or full CI logs into the conversation.
5. **Bound output.** Pipe searches and logs through `head`, `grep` or `tail`. Read files by range. Do not dump whole generated files, lockfiles or screenshots.
6. **Batch.** Make independent reads in one turn. Ask questions in one batch, each with a recommended option.
7. **Fix forward once.** When CI fails, read the failing test names and the first error, fix the cause, push once. If a second attempt fails the same way, stop and report instead of iterating.
8. **Do not re-verify** what a passing script or CI run already proved.
9. **No empty calls.** Every tool call reads, changes or verifies something. No placeholder commands and no status updates that change nothing.

## Sub-agents
Learned from v0.9.6 Phase 1, where split authorship and broad prompts caused most of the rework.
1. **One owner per behaviour.** The agent that changes a server rule also changes its pgTAP tests, the fake cloud (`src/sync/fakeGateway.ts`) and the contract cases in the same task, and runs them. Do not split SQL, its tests and the fake across agents: they re-derive the rules separately and drift apart.
2. **Narrow prompts.** Name the exact files and line ranges to read, the deliverable and the checks to run. Never "read every earlier version" or whole spec files. State terms precisely (Captain versus Owner: `authorization.md`).
3. **Fewer, larger delegations.** One sub-agent per independent set of files. Do not run several agents one after another on the same file when one agent could do all of it.
4. **Gate order.** Run a validation agent only after the task's own gates (checks green, review approved) are met.

## Reviews
1. **Run the code first.** Reviews judge design and risk; they must not stand in for running the SQL. Run the local database tests before asking for a review of database work, or the CI `database` job in Kiro Web (D-107).
2. **Give the reviewer this severity rule up front.**
   - Blocking: data loss or rewritten history, privilege escalation or cross-team access, a supported workflow broken, or a CI gate that will fail.
   - Major: a real failure in a supported flow that is unlikely but cheap to fix.
   - Minor: theoretical races in rare admin-only flows (Postgres aborts one transaction on a deadlock; nothing is corrupted), naming and docs.
3. **Pre-1.0: at most two review rounds.** After round two, fix only blocking findings and report the rest to Giovanni with a recommendation instead of starting round three. With the reviewer setting "Only when asked", show the findings and let Giovanni choose what to fix, unless a spec task requires fixes; then still report after round two.
4. **Review history** goes in `.agents/` or the commit message, not in `tasks.md`.
