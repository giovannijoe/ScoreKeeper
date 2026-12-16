Status: shipped in v0.6.0 (fix commit 85e93de). All tasks done.

# Implementation Plan

- [x] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - Actions fail when crypto.randomUUID is unavailable
  - **CRITICAL**: This test MUST FAIL on unfixed code. Failure confirms the bug exists.
  - **DO NOT fix the test or the code when it fails**
  - **GOAL**: Surface counterexamples that demonstrate the bug
  - **Scoped approach**: The bug is deterministic, so scope the property to `crypto.randomUUID` being undefined
  - Create `tests/browser/no-secure-context.spec.ts`, reusing helpers from `setup-helpers.ts` and `fixtures.ts`
  - Use `page.addInitScript` to remove `crypto.randomUUID` before load (`Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })`)
  - Case A: walk to Confirm, tap "Save as new profile", expect the "Saved … v1" message and a `local-` profile id in storage
  - Case B: tap "Start game →", expect the scoring screen
  - Case C: start a game, record one play, expect it in the log
  - Collect `pageerror` events and assert there are none
  - Run on UNFIXED code: `npx playwright test tests/browser/no-secure-context.spec.ts`
  - **EXPECTED OUTCOME**: Tests FAIL (`TypeError: crypto.randomUUID is not a function`, screen unchanged)
  - If the tests pass on unfixed code, re-hypothesize the root cause
  - Document counterexamples found
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Write preservation checks (BEFORE implementing fix)
  - **Property 2: Preservation** - Behavior with randomUUID available is unchanged
  - **IMPORTANT**: Follow observation-first methodology
  - Run the existing baseline on UNFIXED code: `npm test` (183 unit tests), `npm run build`, and the 12 confirm-game browser tests
  - Observe that "Save as {profile} v{N+1}", disabled Start with blocking problems, and schema 4 and legacy fixture loading all pass on localhost
  - No new preservation test file is needed. The existing tests cover these behaviors, and the new unit tests in task 3.2 cover tier 1 use and uniqueness. Do not modify or weaken existing tests.
  - **EXPECTED OUTCOME**: Existing tests PASS on unfixed code
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 3. Fix for id generation failing without crypto.randomUUID

  - [x] 3.1 Implement the fix
    - Create `src/newId.ts` with no imports, exporting `newId(): string`
    - Tier 1: if `globalThis.crypto?.randomUUID` is a function at call time, return `crypto.randomUUID()`
    - Tier 2: else if `crypto.getRandomValues` is a function, fill 16 bytes, set version (`b[6] = b[6] & 0x0f | 0x40`) and variant (`b[8] = b[8] & 0x3f | 0x80`), format as 8-4-4-4-12 hex
    - Tier 3: else build a UUID-shaped string from `Math.random`, `Date.now()`, and a module counter
    - `src/App.tsx` line 30: `const id = (): string => newId();` and add the import
    - `src/components/Setup.tsx` line 9: `const uid = () => newId();` and add the import
    - `src/components/ReviewPlay.tsx` line 18: `const uid = () => newId();` and add the import
    - Do not change call-site logic, types, stored shapes, or the `local-` prefix
    - _Bug_Condition: isBugCondition(X) where X.crypto.randomUUID is undefined AND X.action IN {SaveAsNewProfile, StartGame, RecordPlay, ReviewPlay}_
    - _Expected_Behavior: action completes with a unique id and no uncaught exception_
    - _Preservation: tier 1 used when available; profile versioning, blocking problems, and persisted formats unchanged_
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 3.2 Add unit tests for newId
    - Create `tests/v05/new-id.test.ts` using `node:test`
    - With `randomUUID` removed and `getRandomValues` present: result matches `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`
    - With both removed, or `crypto` undefined: result is a non-empty string
    - With `randomUUID` present (stubbed to a sentinel): `newId()` returns the sentinel
    - Loop property check: 10,000 ids per tier are all non-empty and unique, including a tight loop for tier 3
    - Stub with `Object.defineProperty` on `globalThis.crypto` (a getter in Node) and restore in `finally` or `afterEach`
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.5_

  - [x] 3.3 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - Id generation works without crypto.randomUUID
    - **IMPORTANT**: Re-run the SAME test from task 1. Do NOT write a new test.
    - Run `npx playwright test tests/browser/no-secure-context.spec.ts`
    - **EXPECTED OUTCOME**: Test PASSES (confirms bug is fixed)
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 3.4 Verify preservation checks still pass
    - **Property 2: Preservation** - Behavior with randomUUID available is unchanged
    - **IMPORTANT**: Re-run the SAME checks from task 2. Do NOT write new tests.
    - Run the full unit suite (`npm test`), the production build (`npm run build`), and the full browser tests (`npx playwright test`)
    - **EXPECTED OUTCOME**: All pass, no regressions. Visual baselines are untouched.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure unit tests, production build, and browser tests pass. Ask the user if questions arise.
  - Report: files modified, tests added (`tests/browser/no-secure-context.spec.ts`, `tests/v05/new-id.test.ts`), tests modified or removed (none), and that real-device verification over HTTP on a LAN address was not performed unless done manually
