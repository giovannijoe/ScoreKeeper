# Project state
Update this file in the same commit that changes the state (release merged, release started, approval pending). Keep it under 40 lines; history belongs in git and `docs/project/decisions.md`.

## Releases
- Last release: **v0.9.6**, authorization + information-architecture redesign (B-205, B-206), merge commit `8757ca2` on `main`, annotated tag `v0.9.6`. Main CI green (run 49996995662).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` (v1.0.0 mobile UX for user testing with D-67, D-68 and the table scroll fix, `f7fbd7b`, D-66).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval.
- In progress: v1.0.0 mobile UX on `feature/v1.0-mobile-ux`. v0.9.7 foundation and shell landed on the feature branch at `0c47e91`. v0.9.8 live scoring and play confirmation landed at `bd9c2eb` with screenshot approval. v0.9.9 team management landed at `50a9b85`. B-212 clutch hitting analytics merged into the feature branch at `6868276` (PR #25); not deployed to `deploy/development` (D-58). Open: B-213 (flaky browser test), B-214 (fence penalty default), B-219 (Resume tap ignored once in CI; PR #26 red on it).

## Pending approvals
- v1.0 baselines approved and committed at `606642e` (D-66); PR #26 CI green (run 50559876070). Giovanni is user-testing on the development site. Merge to `main` needs his exact "Merge v1.0.0".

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
