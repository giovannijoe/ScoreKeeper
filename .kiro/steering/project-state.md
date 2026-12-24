# Project state
Release facts only: tags, merge commits, deploys and pending typed approvals. Update this file in the same commit that changes one of them. Work in progress, open items, questions and evidence requests are GitHub issues in the Diamond Ledger Project (D-74, `project-management.md`). Keep it under 40 lines.
## Releases
- Last release: **v1.0.0**, mobile UX (v0.9.7–v0.9.9 foundation, live scoring and team management, B-212 clutch hitting), merge commit `d790659` on `main`, annotated tag `v1.0.0`. PR #26 CI green (run 50699471653); main has no push CI (D-55).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` (v1.1 head `9c73f76` with B-227, deploy run 51200257296, 2026-12-22).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval.
- In progress: **v1.1.0** closing on `feature/v1.1-pilot-feedback`, PR #28, milestone `v1.1.0`. Contents: B-227 opponent-run correction (#51, D-72, migration `20261222000100`, applied to the development database), the sync scroll-jump fix, the Final-game handoff fix, sync diagnostics and the move to GitHub Issues (D-74, PR #66). CI green on `9c73f76` (run 51197053137). The call-up tracking spec was removed before the merge, to be regenerated for the next release (#58).
## Pending approvals
- v1.1 baselines approved and committed at `2957340`, deployed to the development site. Merge to `main` needs his exact "Merge v1.1.0".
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
- Local database stack installed (Colima, Docker CLI, Supabase CLI; no `psql`, scripts use the container's). `scripts/ops/local-db-test.sh --reset --contract` runs the database gates in about two minutes. System software installs are Giovanni's to run; Kiro blocks them.
- `docs/project/backlog.md` is archived in `docs/history/backlog-2026-12-23.md` (D-74); do not recreate it.
- `gh` needs the `project` scope for Project fields (`gh auth refresh -s project`).
