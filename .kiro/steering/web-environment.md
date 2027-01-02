---
inclusion: always
---
# Kiro Web environment
These rules apply only when the session runs in Kiro Web. The IDE on Giovanni's Mac keeps the local toolchain in `project-state.md`. The Web sandbox has no Docker, Colima, Supabase CLI or `psql`, and its default Node may be 24. Both are covered here and in D-107.

## Start a session
1. Select the repository's Node 22 and install dependencies once:
   `source scripts/ops/web-bootstrap.sh --install`
   Later shells in the session can run `source scripts/ops/web-bootstrap.sh` without `--install`. It selects an installed Node 22 at or above `package.json`'s minimum. Do not install system software.
2. Check out the task branch. Use a separate worktree only when the sandbox needs another one; its disposable checkout is not Giovanni's Google Drive checkout. Commit and push work to share it with the IDE.
3. Read the issue through the REST helper below. `gh auth status` is misleading in Web when the sandbox supplies an enterprise token; a successful `gh api` read is the useful check.

## GitHub in Web
GraphQL pass-through is unavailable. `gh issue view`, `gh project`, `gh pr view`, `gh pr ready`, `gh pr list` and `gh pr merge` do not work. Use the scripts and always name the repository:

- Read an issue and its handoff comments: `scripts/ops/web-gh.sh issue-view <n>`.
- Post a handoff or other comment: `scripts/ops/web-gh.sh issue-comment <n> --body-file <file>`.
- Open a draft PR (or return the existing one): `scripts/ops/web-gh.sh pr-open --title <title> [--head <branch>] [--base <base>] [--body-file <file>]`.
- Dispatch CI: `scripts/ops/web-gh.sh ci-dispatch --ref <branch>`.

Set `GH_REPO=giovannijoe/ScoreKeeper` or pass `--repo giovannijoe/ScoreKeeper` to other `gh` commands. `gh run list/view`, `gh workflow run`, milestones and labels use REST and remain available. Projects v2 fields, marking a PR ready and merging stay in the GitHub UI or the IDE. `scripts/ops/gh-set-status.sh`, `merge-release.sh` and the Project migration scripts do not run in Web. Typed approvals for merge, tag, deploy and baselines are unchanged; Web must never use its repository token to bypass them.

## Database work in Web
There is no local database gate in Web. For a migration, RLS policy, trigger, database function or rollback change, push the branch and dispatch `ci.yml` with `scripts/ops/web-gh.sh ci-dispatch --ref <branch>`. The CI `database` job, including pgTAP, real-stack contract tests, the rollback proof and the clean migration apply, is the gate (D-107). Do not request review or call the work validated until that job is green. Read its result once with `scripts/ops/ci-status.sh` or the Actions log. The IDE still runs `scripts/ops/local-db-test.sh --reset --contract` before review.

## Secrets and state
- Never ask for or paste a database URL, Cloudflare token, service-role key or other credential into chat or a repository file. Cloud and database credentials stay in GitHub Actions secrets.
- `/tmp/sk-ops` is writable; read logs through bash when a file tool cannot access `/tmp`.
- The sandbox is disposable. Only pushed commits and GitHub comments persist for the next session.
