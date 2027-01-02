# AGENTS.md — Diamond Ledger

## Project

Diamond Ledger is an existing, working, cloud-first slowpitch
softball scorekeeping application that supports offline scoring.

Maintain it incrementally. Preserve working functionality, historical
data, scoring behaviour and the current visual baseline.

Do not regenerate the application or undertake unrelated redesigns,
rewrites, dependency upgrades or refactors.

## Existing development instructions

The instructions in .kiro/steering/ remain applicable to Codex.

At the start of a task, read:

- .kiro/steering/agents.md
- .kiro/steering/project-state.md
- .kiro/steering/cost-discipline.md
- .kiro/steering/project-management.md
- The GitHub issue for the task, with its latest handoff comment
  (`gh issue view <n> --comments`; in Kiro Web use
  `scripts/ops/web-gh.sh issue-view <n>` because its GraphQL-backed `gh issue`
  commands are unavailable)

Read the relevant additional instructions before working:

| Work | Required guidance |
| --- | --- |
| Scoring, rules, statistics, domain tests | docs/project/domain-rules.md |
| Permissions, authentication, cloud teams | .kiro/steering/authorization.md |
| UI, CSS, components, browser tests | .kiro/steering/design-system.md and docs/ux/design-system.md |
| Database and synchronization | docs/cloud/ and .kiro/steering/authorization.md |
| Specifications | .kiro/steering/specs.md |
| Releases, merges, deployments, baselines | .kiro/steering/release-process.md |
| Completion reports | .kiro/steering/delivery.md |
| Backlog, planning, progress and handoffs | .kiro/steering/project-management.md |

Follow referenced documents directly. Resolve Kiro file inclusions
by reading their referenced files.

Preserve .kiro/ and its shipped specifications.

## Sources of truth

- Decisions: docs/project/decisions.md (stays in Git, D-74)
- Backlog, bugs, open questions and evidence requests: GitHub Issues
- Planning and tracking (status, priority, size, schedule): the
  private GitHub Project "Diamond Ledger"
- Release scope: GitHub milestones and .kiro/specs/
- Progress and handoffs: comments on the GitHub issue
- Legacy backlog IDs to issues: docs/project/github-migration-map.md
- Scoring requirements: docs/project/domain-rules.md
- Release facts (tags, merges, deploys, pending approvals):
  .kiro/steering/project-state.md
- Release specifications: .kiro/specs/
- Design implementation: docs/ux/design-system.md

Decisions are append-only. Never reuse backlog or decision IDs.
Do not allocate new B-, JF-, Q- or E- IDs; cite new work by issue
number (#45). D- IDs continue in decisions.md.
Architecture, decision records and technical documentation stay in
Git; never move them into issues.
Historical documents describe their respective versions.

If requirements conflict, identify the conflict and obtain
clarification before changing protected behaviour.

## Architecture and product invariants

Apply D-84 to every implementation, regardless of release scope.

- **Cloud-first, offline resilient.** The cloud is the authoritative
  source for shared team records. Save every play locally before upload.
  Connectivity must never interrupt scoring. Synchronize and reconcile
  automatically wherever safe. Keep a device cache and an outbox for
  unaccepted plays (D-78). Distinguish local saves from cloud
  acceptance. Device-only and guest games remain supported and stay
  local until explicitly added to a team.
- **One entity, one consistent experience.** Each team and game has one
  identity, one authoritative state and one consistent user experience.
  For the same user and state, every entry point must lead to the same
  destination with the same information, permissions and available
  actions.
- **Minimum user intervention.** Manage storage, synchronization,
  routine recovery and technical complexity on the user’s behalf. Prompt
  only when a meaningful decision is required. Describe outcomes,
  consequences and available actions in plain language.

Keep these implementation boundaries in place.

- Keep scoring and statistics in src/domain/.
- Keep persistence and game-library writes in src/storage/.
- Keep synchronization and capability mirrors in src/sync/.
- Keep React screens focused on presentation and interaction.
- Preserve src/frozen/ and read-only historical replay.
- Preserve append-only, hash-chained cloud history.
- Derive statistics from plays. Never store derived statistics.
- Preserve player identities, imported records and team independence.
- Maintain one official scorer per team-owned game.
- Use additive database migrations and free-tier infrastructure.

Do not change persisted formats or data structures without approval.

Changing scoring, credit or counting behaviour requires Giovanni's
approval and a recorded decision. Clarifying already-tested behaviour
does not require a new behavioural approval.

## Authorization

The database is the permission authority.

Use src/sync/permissions.ts to mirror server capabilities.
Never implement independent permission rules in components.

Distinguish:

- Captain: database team role `owner`
- Owner: teams.owned_by
- League Admin: account-level team creation eligibility
- App Admin: global application administration

Follow the complete authorization matrix in the steering documents.

Keep a server rule, its pgTAP tests, fake gateway implementation and
contract tests together in the same task.

## UI and accessibility

Preserve the existing application as the visual baseline.

Use src/tokens.css, existing components and established CSS patterns.
Respect cascade ordering and avoid unrelated visual cleanup.

Maintain mobile-first interactions, accessible names, keyboard
operation, focus behaviour, contrast and 200% text reflow.

Use 48px default and 44px minimum touch targets with at least 8px
between scoring targets.

Prioritize 360px and 390px at normal text size. Keep the existing
200% and accessibility tests passing, but do not extend them without
an observed usability failure (D-58).

Navigation and major workflow restructuring require an approved spec.
Never change screenshot baselines or tolerances without approval.
Visual re-baselining is deferred to the v1.0 release (D-58).

## Development workflow

Before editing:

1. Inspect Git status and preserve existing work. Find or create
   the GitHub issue for the work and set its Project Status.
2. Identify the responsible files, functions and existing tests.
3. Read the applicable steering documents and decisions.
4. Establish the smallest change that satisfies the request.

For bug fixes, add a reproducing regression test first where practical.
For features, cover the main workflow and important edge cases.

Never delete, skip, weaken or loosen tests to make them pass.
Investigate flaky tests instead of retrying them to obtain green.

Use one specification per minor release and one for a patch when
needed (release-process.md). Every release spec must demonstrate
compliance with all three principles (specs.md).

## Environment and validation

Use Node.js >=22.13, preferably Node 22 to match CI.

Install dependencies with npm ci.

Standard commands:

    npm run dev
    npm run typecheck
    npm test
    npm run build
    npm run preview

Additional checks when applicable:

    bash scripts/ops/test-lib.sh
    node scripts/check-no-secrets.mjs
    node scripts/check-db-conventions.mjs
    bash scripts/ops/local-db-test.sh --reset --contract

Database work requires real-stack validation when available.
Rollback changes require their corresponding proof.

Follow cost-discipline.md for local versus CI validation.
Browser walkthroughs and functional and visual regression suites
normally run in CI. Visual baselines require the pinned CI image.

Report unavailable infrastructure and unexecuted checks explicitly.

A local-only build requires no cloud credentials.
Optional cloud builds use VITE_SK_CLOUD_URL and VITE_SK_CLOUD_KEY.

Never commit credentials, privileged keys or database passwords.

## Git, CI and release safety

Follow .kiro/steering/release-process.md in full.

Protect existing worktrees and stashes. Never clean, reset, switch
or overwrite Giovanni's checkout.

Use separate verified worktrees for release work.

Confirm release branch names before creation.
Use the established scripts in scripts/ops/.

CI runs on eligible ready-for-review pull requests to main and
manual dispatch. Draft and skipped runs do not count as tested.

Never merge, tag, deploy or update visual baselines without the
required explicit approvals and successful gates.

Preserve the exact approval phrases defined in release-process.md.

Never force-push, squash or rebase-merge releases.

The development deployment is a live pilot.
Production requires separate approval.

## Delivery

Read .kiro/steering/delivery.md before reporting completion.

Report:

- What changed.
- Files modified and why.
- Tests added, modified, removed, passed or failed.
- Important uncovered behaviour.
- Possible regressions and unverified checks.
- Relevant branch, commit, PR and CI references.
- The GitHub issues worked on, each with a handoff comment
  (.kiro/steering/project-management.md).

Explain why no test changes were needed when applicable.

Never claim validation that was not performed.