# Project state
Release facts only: tags, merge commits, deploys and pending typed approvals. Update this file in the same commit that changes one of them. Work in progress, open items, questions and evidence requests are GitHub issues in the Diamond Ledger Project (D-74, `project-management.md`). Keep it under 40 lines.
## Releases
- Last release: **v1.1.0**, pilot feedback part 1 (B-227 opponent-run correction #51 with migration `20261222000100`, the sync scroll-jump fix, the Final-game handoff fix, sync diagnostics, and the move to GitHub Issues, D-74, PR #66), merge commit `9589438` on `main`, annotated tag `v1.1.0`. PR #28 CI green (run 51671999767); main has no push CI (D-55). Previous: v1.0.0 (`d790659`).
- Development site: https://scorekeeper-dev.pages.dev, deployed from `deploy/development` (`v1.2.7` at `a9b3f0c`, branch `v1.2.7` before its merge: WP-8a plus the WP-5a review fixes, CI run 52802346173, deploy run 52806519647, 2026-12-30; applied migration `20261230000100_v127_late_arrival_events.sql`). Previous: `d050361` (v1.2.6).
- Production: no instance yet (D-14). `deploy/production` is never pushed without Giovanni's separate approval.
- In progress: **v1.2.0** on `feature/v1.2.0` (name confirmed 2026-12-24), milestone `v1.2.0`. D-85 restores the reconciliation sequence: complete the skipped Wave 1 tracks (WP-5a, WP-8a) before the minor close-out; version assignment is secondary. PR #115 to `main` is a draft. Production starts only at v2.0 after adoption is confirmed; `deploy/development` remains the live pilot. No spec after the fact; tag `v1.2.0`, About stays `v1.2.7` (D-88). `feature/v1.2.0` contains `main` (`a1d2a16`).
- v1.2.1 (WP-1: #89, #90, #91, part of #48; D-76) merged into `feature/v1.2.0` ("Merge v1.2.1", PR #92, merge commit `a3f7667`, CI run 51731280824). Deployed to development (see above); reconciliation pilot checks 8 (conflict) and 9 (privacy) passed on Giovanni's devices 2026-12-25. Its issues stay Awaiting release until v1.2.0 reaches `main`.
- v1.2.2 (WP-2: #94, #95, #96, #97, #60; D-81, D-82) merged into `feature/v1.2.0` ("Merge v1.2.2", PR #101, merge commit `3bdf640`, CI run 51900908480 on head `8c701cc`; visible changes approved by Giovanni, independent review waived by him). Deployed to development as `f74fac1` (same app code). Its issues stay Awaiting release until v1.2.0 reaches `main`.
- v1.2.3 (WP-1 and WP-2 audit fixes for #94, #95, #96, #89 and parts of #60 and #48) merged into `feature/v1.2.0` on 2026-12-27 (PR #102, merge commit `fc2eea4`, CI run 52059405451 on `ff3afa4`). Giovanni waived independent review on 2026-12-26. All nine live pilot checks passed on `df2ea3e` in run 52176618773. Preflight run 52178901837 verified About `v1.2.3 (df2ea3e)`; the later `e0d03c8` feature head changes only this file, so no new deployment was needed. Giovanni approved the merge. The patch awaits the minor release.
- v1.2.4 (WP-3a: #98, #99, #100, #110) merged into `feature/v1.2.0` on 2026-12-29 ("Merge v1.2.4", PR #109, merge commit `9b87880`, CI run 52597992395 on `ed9ad84`, all jobs green). Includes the independent-review remediation (`fd890eb`) and a test-only fix for the shell-recovery `skipWaiting` race; no server, migration or persisted-format change. Deployed to development as `2ba5f1c` (adds only a date fix to the #60 browser test). Its issues stay Awaiting release until v1.2.0 reaches `main`.
- v1.2.5 (WP-3b: #46, #84, #47; D-77) merged into `feature/v1.2.0` on 2026-12-30 ("Merge v1.2.5", PR #114, merge commit `263afc4`; CI run 52684654135 on `a5925fd`, all jobs green; deploy run 52686076513). Independent review (two rounds at `7636ca4`) found 2 Blocking, 3 Major and 1 Minor; all fixed in `1c63015`. No server, migration or persisted-format change. Its issues stay Awaiting release until v1.2.0 reaches `main`.
- v1.2.6 (WP-5a: #74, the #72 Account Back part, the #70 Open-team route, NEW-9 #116, #117, #118) is on `feature/v1.2.0` (direct commits, D-85 restored Wave 1; CI run 52698932504; approved visual baselines `d050361`; deploy run 52700133061). Its issues stay Awaiting release until the minor close-out.
- v1.2.7 (WP-8a: #45, #49, #54, #87, the #76 preview; D-86; plus the WP-5a independent-review fixes for #116 and #118, and pilot check 11) on branch `v1.2.7`, PR #119, CI run 52802346173 on `a9b3f0c` all jobs green; additive migration `20261230000100_v127_late_arrival_events.sql`, local `local-db-test.sh --reset --contract` passed. Deployed to development (see above); not yet merged into `feature/v1.2.0`. #76’s carry-forward rule stays later. Pilot workflow `test_ref` change: PR #120 to `main`.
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
- Local database stack installed (Colima, Docker CLI, Supabase CLI; no `psql`, scripts use the container's). `scripts/ops/local-db-test.sh --reset --contract` runs the database gates in about two minutes. System software installs are Giovanni's to run; Kiro blocks them.
- `docs/project/backlog.md` is archived in `docs/history/backlog-2026-12-23.md` (D-74); do not recreate it.
- `gh` needs the `project` scope for Project fields (`gh auth refresh -s project`).
