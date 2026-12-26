---
inclusion: fileMatch
fileMatchPattern: ["src/**/*.{css,ts,tsx}", "tests/browser/**/*.{ts,css}", "docs/ux/**", "index.html", "public/**/*"]
---
# Design system (durable UX guidance)

The current app is the visual and behaviour baseline. This file guides presentation and interaction changes; it does not authorize scoring, persistence, authorization or navigation changes. Restructuring navigation, setup, scoring layouts or dashboards needs an approved spec with updated tests (D-56).

Read before changing:
- Design tokens: `src/tokens.css`
- Shared styles and cascade-sensitive legacy rules: `src/styles.css`
- Current components, navigation, layouts and known exceptions: `docs/ux/design-system.md`
- Product invariants: `agents.md`. Account and team authority: `authorization.md`. Scoring, statistics and profile rules: `domain-rules.md`
- Test maintenance: `delivery.md` and `tests/browser/README.md`. Visual approval: `release-process.md`

## 1. Field-first and action-first
- Design for a scorer on a softball field: mobile first, readable in varying light, touch friendly and usable one-handed where practical.
- Make the next permitted scoring or team action immediately recognizable. Secondary settings, exports and administration belong in menus, disclosures or dedicated views.
- Follow D-84. Save each play on the device before upload. Never make scoring wait for connectivity. For shared records, distinguish pending saves from cloud acceptance. For example, show “Saved on this device” while pending and “Saved to team” only after server acceptance. Device-only and guest games need no upload prompt.

## 2. Progressive disclosure without loss of context
- Prefer compact, task-focused screens; reduce scrolling and navigation depth for frequent workflows.
- Handle storage, synchronization, safe reconciliation and routine recovery automatically. Keep save status visible without interrupting scoring. Put technical details and diagnostics behind a disclosure.
- Prompt only for a meaningful choice, such as resolving conflicting plays. Keep unaccepted plays recoverable. Explain what happened, what each option preserves or loses and what the user can do next. Keep actionable errors and consequences visible before the user decides.
- Use the same plain-language names for teams, games and actions everywhere. Say “Waiting to share with the team” instead of “Outbox pending”.
- Preserve entered state when moving between steps. A single-screen workflow is a preference, not a reason to hide a necessary decision or to build an overlong page.
- Hiding a destination or control is never an authorization control.

## 3. One component system, responsibility-aware experiences
- Open each team or game by its stable identity. Home, lists, search results and direct links must converge on the same destination and authoritative state. A cached copy is never a separate destination.
- For the same user and state, show identical information, permissions and actions regardless of entry point. Roles may change what users see and do. Verify each supported route for each affected role.
- Account level: App Admin, League Admin, Standard User, Guest. Team level: Owner (`teams.owned_by`), Captain (database role `owner`), Co-Captain, Scorer, Viewer. A Device_Team is local and has no Access section.
- Never confuse Owner with Captain: Owner powers come from `teams.owned_by`, never from the Captain role alone.
- Derive the actions offered from Server-provided facts through the capability mirror (`src/sync/permissions.ts`). The Server remains the authority. Components never carry their own permission logic.
- A role-specific variant needs requirements and tests for each role it serves.

## 4. Tokens and visual foundations
- Use semantic tokens for colour, typography, radius, elevation, spacing, touch sizes and motion. Read `src/tokens.css` before adding or changing one; names describe the role, never the hue.
- New or changed declarations use a token wherever one fits. Structural geometry may use the CSS unit that suits it. When a scale lacks a needed step, add a token or write a commented, focused exception.
- Do not rewrite unrelated legacy literals during a feature or layout change. Significant exceptions are listed in `docs/ux/design-system.md`.
- Use `--feature*` foreground and background tokens together. Approved dark surfaces: the live scoreboard and the season summary. Another use is a design decision.

## 5. Reuse and evolve components safely
- Reuse a current component or class when it expresses the interaction. Do not add a near-duplicate to avoid understanding the existing one.
- A legacy pattern may be replaced when it no longer fits: record the reason, update the inventory and migrate the tests without reducing coverage.
- `src/styles.css` is cascade-sensitive: later rules intentionally override earlier ones. Never reorder or move rules as part of unrelated work.
- Modularizing the CSS is a dedicated refactor with visual and functional regression evidence. Until then, follow the file's actual section and append conventions; its opening index is out of date.

## 6. Colour, status and contrast
- Red means OUT or destructive; green means safe or success; amber means warning, proposed or unconfirmed; the navy accent means primary or selected. Focus and disabled states use their own tokens.
- Colour is never the only signal: pair it with a label, icon, shape or state.
- New and changed screens meet WCAG 2.1 AA text contrast (`tests/browser/structural.ts`). Do not infer contrast from a token name.

## 7. Touch, keyboard and focus
- Touch targets default to 48px (`--tap`); 44px (`--tap-min`) is the floor, measured as the real hit area including invisible extensions. Keep at least 8px between scoring targets; nothing overlaps or clips a control.
- Every pointer interaction has a keyboard and assistive-technology path. Reordering works by pointer and by keys; every roster action stays reachable with a player-specific accessible name.
- Menus, dialogs and step changes keep a logical focus order, close predictably and return focus. Never reuse a detached focus target after rows remount.
- Selected, pressed, current, expanded and disabled states are exposed semantically, not only visually.

## 8. Responsive text and reflow
- At 200% text, affected screens have no word broken inside itself and no page-level sideways scroll. Whole words may wrap; long user-entered values wrap or stay contained.
- Use intrinsic layouts, relative units and container queries where they help. Do not design around one screen size, an exact button count or a fixed column count.
- A component may scroll internally (a data table) when the page itself does not.
- Validation priority (D-58): 360px and 390px phone layouts at normal text size, for scoring speed and visual fidelity. `delivery.md` and `tests/browser/README.md` hold the current matrix.
- 200% text is a safeguard, not a layout target. Vertical scrolling and stacked controls are acceptable at enlarged sizes. Never compromise the normal-size scoring interface only to keep the 200% layout compact.
- The existing accessibility, touch-target and 200% suites keep running and must pass. Extend them to new screens, viewports or checks only after an observed usability failure, and then with a regression test for that failure.

## 9. Hover and motion
- Hover styles only inside `@media (hover: hover)`.
- Non-essential transitions and animation only inside `@media (prefers-reduced-motion: no-preference)`, using the motion tokens.
- Motion may use opacity, transform or other properties when it explains continuity or state. It is never needed to understand the screen, and reduced motion keeps every piece of information and every action.

## 10. Accessible and testable UI contracts
- Roles, accessible names, labels, state announcements, keyboard operation and focus behaviour are user-facing contracts. Keep them unless an approved change replaces them.
- Tests locate controls by role, name and observable behaviour rather than class, id, DOM position or styled `innerText`.
- Classes, ids and helpers may change when the tests change in the same task. Never delete, skip, weaken or loosen a test to get green.
- Visible text comes from real DOM content, not CSS-generated text. Styling such as `text-transform` never stands in for a clear label.

## 11. Domain, storage and authorization boundaries
- Screens present domain outcomes. They never re-derive scoring, fence-limit, association, statistics, season-identity or permission rules (owners: `domain-rules.md`, `authorization.md`).
- Statistics come from replay. Game-library writes and deletes go through `src/storage/persistence.ts`; screens never touch the `snapshots` store directly.
- Presentation work never changes frozen game formats, append-only history, player identities or imported records.

## 12. Current state and visual change control
- `docs/ux/design-system.md` describes the current inventory, navigation contexts, setup, scoring, roster and Stats layouts and the known legacy exceptions. Keep it current and descriptive; it is not a permanent ban on improvement.
- Until an approved change replaces them, these are regression baselines: Game_Nav and App_Nav, the Stats default views, and the live scoreboard on the Score view only.
- Intentional visual changes follow `release-process.md`. Never self-approve screenshot baselines or change comparison thresholds.
- Visual re-baselining is deferred to v1.0 (D-58). Interim checkpoints on `feature/v1.0-mobile-ux` do not regenerate baselines; the CI visual job reports their differences for information only.
- A UX change updates its requirements, tests, `docs/ux/design-system.md` and its expected visual differences together.
