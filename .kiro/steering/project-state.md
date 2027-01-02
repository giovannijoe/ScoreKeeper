# Project state
Release facts only: tags, merge commits, deploys and pending typed approvals. Update this file in the same commit that changes one of them. Work in progress, open items, questions and evidence requests are GitHub issues in the Diamond Ledger Project (D-74, `project-management.md`). Keep it under 40 lines.
## Releases
- Last release: **v1.2.0**, reconciliation Waves 1 to 3 (WP-1, WP-2, WP-3a, WP-3b, WP-5a, WP-8a; D-76 to D-88) plus #93 and #129, merge commit `ef8a5d2` on `main` ("Merge v1.2.0", PR #115), annotated tag `v1.2.0` (About reports `v1.2.7`, D-88). CI run 52825629844 on head `50559bd`, all jobs green; main has no push CI (D-55). Migration `20261230000100_v127_late_arrival_events.sql` (additive). Previous: v1.1.0 (`9589438`).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` at `7cce118` (v1.3.3 WP-7 team screen, Home and Return to scoring, with the independent audit fixes and the approved baselines; PR #143 merged to `feature/v1.3.x` as `55f5192`; About `v1.3.3 (7cce118)`), CI run 53098664201, deploy run 53099740012, 2027-01-01; no pending migrations. Previous: `d7fb382` (v1.3.2).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval. Production starts only at v2.0 after adoption is confirmed (D-85).
- v1.2.0 sub-releases, all on `feature/v1.2.0` before the merge: v1.2.1 (PR #92, `a3f7667`), v1.2.2 (PR #101, `3bdf640`), v1.2.3 (PR #102, `fc2eea4`), v1.2.4 (PR #109, `9b87880`), v1.2.5 (PR #114, `263afc4`), v1.2.6 (direct commits, baselines `d050361`), v1.2.7 (PR #119, `437927d`); then #93 (`91c7b71`) and #129 (`50559bd`). No v1.2.0 spec (D-88).
- Next: **v1.3.x** "Team and game navigation" (WP-4, WP-6, WP-7; D-83, D-87). v1.3.1 merged to `feature/v1.3.x` (PR #135, merge `bd31abb`); v1.3.2 (WP-4, review fixes, D-106, #141) merged (PR #142, merge `c5da75b`); v1.3.3 (WP-7, #70, #72, #85, #71, #131 and #144) merged (PR #143, merge `55f5192`). Branch `feature/v1.3.x` (D-90), milestone `v1.3.x`; the release is tagged with its latest version (D-90).
## Pending approvals
- None.
## Waiting on Giovanni
- Issues with Status "Needs decision" or "Needs evidence", or the label `gate:pilot-data` (pilot data corrections to confirm).
## Where things live
- Backlog, planning, progress and handoffs: GitHub Issues and the Diamond Ledger Project (`project-management.md`); legacy IDs: `docs/project/github-migration-map.md`
- Decisions (normative, append-only): `docs/project/decisions.md`
- Slowpitch scoring rules: `docs/project/domain-rules.md`
- Release specs: `.kiro/specs/vX.Y.Z-<name>/`
- Release scripts: `scripts/ops/` (see `release-process.md`)
- UX design system: `docs/ux/design-system.md`
## Environment notes
- Giovanni's checkout is on Google Drive and may hold a stash: never switch branches, stash, clean or reset there. Do release work in a separate `git worktree` from a verified `origin/...` ref.
- CI (`ci.yml`) runs only on ready-for-review PRs to `main` that change more than docs, and by hand; never on pushes, including `main` (D-55, README "When CI runs"). `deploy/development` is the live pilot: deploy only with `deploy-dev.sh`.
- Local database stack installed (Colima, Docker CLI, Supabase CLI; no `psql`, scripts use the container's). `scripts/ops/local-db-test.sh --reset --contract` runs the database gates in about two minutes. System software installs are Giovanni's to run; Kiro blocks them. Kiro Web has no container stack: its database gate is the CI `database` job (D-108, `.kiro/steering/web-environment.md`).
- `docs/project/backlog.md` is archived in `docs/history/backlog-2026-12-23.md` (D-74); do not recreate it.
- `gh` needs the `project` scope for Project fields (`gh auth refresh -s project`). In Kiro Web use `--repo giovannijoe/ScoreKeeper`; GraphQL-backed `gh issue`, `gh pr` and `gh project` commands are unavailable, so use `scripts/ops/web-gh.sh` and the GitHub UI.
