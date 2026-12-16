# Cost discipline
Every tool call and every line of output costs credits. Prefer fewer, larger, scripted steps.

1. **CI is the judge.** Run only the targeted local checks for what you changed (unit tests for the touched module, `npm run build`). Do not run the full browser, visual or database suites locally; push and let the PR CI run them.
2. **No polling.** Never check a CI run, deploy or workflow repeatedly from chat. Use `scripts/ops/ci-status.sh` (or another `scripts/ops/` script): it waits, then writes one log. Read the log once.
3. **Long workflows are versioned scripts.** Any sequence of more than about three dependent shell steps that may recur (baselines, deploys, merges, tagging, CI triage) belongs in `scripts/ops/`, committed and reviewed, writing to `${SK_LOG_DIR:-/tmp/sk-ops}/<name>.log`. Do not improvise multi-step `/tmp` scripts; if none fits, add or extend one in `scripts/ops/` in the same branch.
4. **Running a script:** start it once with a long timeout (up to 30 minutes), or in the background followed by a single blocking wait. Then read only its log. Never stream `gh run watch` or full CI logs into the conversation.
5. **Bound output.** Pipe searches and logs through `head`, `grep` or `tail`. Read files by range. Do not dump whole generated files, lockfiles or screenshots.
6. **Batch.** Make independent reads in one turn. Ask questions in one batch, each with a recommended option.
7. **Fix forward once.** When CI fails, read the failing test names and the first error, fix the cause, push once. If a second attempt fails the same way, stop and report instead of iterating.
8. **Do not re-verify** what a passing script or CI run already proved.
