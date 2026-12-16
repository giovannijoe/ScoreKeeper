# Project state
Update this file in the same commit that changes the state (release merged, release started, approval pending). Keep it under 40 lines; history belongs in git and `docs/project/decisions.md`.

## Releases
- Last release: **v0.9.5**, merge commit `2984992` on `main`, annotated tag `v0.9.5`. Main CI green (run 49687335720).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` (v0.9.5 content).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval.
- In progress: **v0.9.6**, authorization + information-architecture redesign (B-205 League Admin, B-206 dashboard and bottom navigation; D-40). Approved spec: `.kiro/specs/v0.9.6-auth-ia-redesign/`; branch `feature/v0.9.6` in a separate worktree. Phase 1 (tasks 2.x) implemented and reviewed, uncommitted; the database suites have not run yet. Next: task 3, the CI checkpoint.

## Pending approvals
- None.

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
- CI (`ci.yml`) runs only on pull requests to `main`, pushes to `main` and manual dispatch (D-37). Feature-branch commits are validated in the release PR.
- Local database stack: not installed yet (Colima, Docker CLI and Supabase CLI via Homebrew; Giovanni installs). Once present, `scripts/ops/local-db-test.sh` runs the pgTAP suite locally.
