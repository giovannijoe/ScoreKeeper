# Project state
Update this file in the same commit that changes the state (release merged, release started, approval pending). Keep it under 40 lines; history belongs in git and `docs/project/decisions.md`.

## Releases
- Last release: **v1.0.0**, mobile UX (v0.9.7–v0.9.9 foundation, live scoring and team management, B-212 clutch hitting), merge commit `d790659` on `main`, annotated tag `v1.0.0`. PR #26 CI green (run 50699471653); main has no push CI (D-55).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` (v1.0.0 content, `877465b`, deploy run 50762430578, 2026-12-21).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval.
- In progress: **v1.1** on `feature/v1.1-pilot-feedback` (name confirmed 2026-12-22). Queued: the sync scroll-jump fix (`fix/sync-scroll-jump`), sync diagnostics and B-222 (`feature/sync-diagnostics`), B-221 late-arrival lineup (`fix/b-221-late-arrival-lineup`). v1.0 is merged and tagged.

## Pending approvals
- None. v1.0 baselines approved at `606642e` (D-66); `877465b` deployed to the development site for user testing before the merge.

## Open items waiting on Giovanni
- Q-10 (discard two duplicate games), evidence E-02 to E-05. Detail: `docs/project/backlog.md`.

## Where things live
- Decisions (normative, append-only): `docs/project/decisions.md`
- Backlog, open questions, requested evidence: `docs/project/backlog.md`
- Slowpitch scoring rules: `docs/project/domain-rules.md`
- Release specs: `.kiro/specs/vX.Y.Z-<name>/`
- Release scripts: `scripts/ops/` (see `release-process.md`)
- UX design system: `docs/ux/design-system.md`

## Environment notes
- Giovanni's checkout is on Google Drive and may hold a stash: never switch branches, stash, clean or reset there. Do release work in a separate `git worktree` from a verified `origin/...` ref.
- CI (`ci.yml`) runs only on ready-for-review PRs to `main` that change more than docs, and by hand; never on pushes, including `main` (D-55, README "When CI runs"). `deploy/development` is the live pilot: deploy only with `deploy-dev.sh`.
- Local database stack installed (Colima, Docker CLI, Supabase CLI; no `psql`, scripts use the container's). `scripts/ops/local-db-test.sh --reset --contract` runs the database gates in about two minutes. System software installs are Giovanni's to run; Kiro blocks them.
