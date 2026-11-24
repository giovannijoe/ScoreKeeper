# Confirm Rules Screen Broken Bugfix Design

## Overview

On the "2 · Confirm game rules" screen, **Save as new profile** and **Start game →** do nothing when the app runs in a non-secure context, for example a phone opening `http://192.168.x.x:5173`. Browsers define `crypto.randomUUID` only in secure contexts, so the call throws an uncaught TypeError. Three modules call it directly: `src/App.tsx` (event ids), `src/components/Setup.tsx` (game id, profile id, player ids), and `src/components/ReviewPlay.tsx` (review ids).

The fix adds one small helper, `newId()`, in a new file `src/newId.ts`. It uses `crypto.randomUUID` when present. Otherwise it builds a UUID v4 from `crypto.getRandomValues` (available in non-secure contexts), and as a last resort from `Math.random` plus a timestamp and counter. The three local `id`/`uid` wrappers delegate to it. Persisted formats, id fields, and the `local-` profile prefix are unchanged.

## Glossary

- **Bug_Condition (C)**: The environment lacks `crypto.randomUUID` and the user performs SaveAsNewProfile, StartGame, RecordPlay, or ReviewPlay.
- **Property (P)**: The action completes with a unique id and no uncaught exception.
- **Preservation**: Behavior where `crypto.randomUUID` exists, and all profile, rules, and storage behavior, stays the same.
- **newId**: New helper in `src/newId.ts` that returns a unique string id.
- **Secure context**: HTTPS or localhost. Only there is `crypto.randomUUID` defined.
- **Fallback tiers**: (1) `randomUUID`, (2) `getRandomValues` UUID v4, (3) `Math.random` + time + counter.

## Bug Details

### Bug Condition

The bug manifests when `crypto.randomUUID` is undefined. `uid()` in `Setup.tsx` is called by `start()` (game id) and `save(true)` (`local-${uid()}`), and `id()` in `App.tsx` is called by `run`, play proposal, and undo/edit. Each call evaluates `crypto.randomUUID()` on an undefined property and throws inside an event handler, so nothing is shown.

**Formal Specification:**
```
FUNCTION isBugCondition(X)
  INPUT: X of type Environment + UserAction
  OUTPUT: boolean

  RETURN X.crypto.randomUUID IS undefined
     AND X.action IN {SaveAsNewProfile, StartGame, RecordPlay, ReviewPlay}
END FUNCTION
```

### Examples

- Phone at `http://192.168.1.20:5173`, default Confirm screen, tap "Start game →": expected scoring screen, actual no change and a TypeError in the console.
- Same page, tap "Save as new profile": expected "Saved … v1" message and a `local-…` profile, actual nothing.
- Same page after a game exists, record a play: expected the play recorded, actual TypeError from `id()` in App.
- Same page, add a bench player in Setup: `uid()` throws as well, so the fix covers this too.
- Edge: `crypto` itself missing (very old webview). Expected the tier 3 fallback returns a unique id.
- Localhost: `crypto.randomUUID` exists and is used as today.

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- With `crypto.randomUUID` available, ids come from it.
- "Save as {profile} v{N+1}" still adds a version and keeps older ones.
- Blocking problems still disable Start and list the problems.
- Schema 4, existing id fields, and the `local-` prefix are unchanged. Saved games and profiles still load.
- Ids stay unique within a game and across saved profiles.

**Scope:**
Everything outside id generation is untouched: scoring rules, storage, validation, layout, and styling. Generated ids keep the UUID v4 shape in tiers 1 and 2, so any consumer treating ids as opaque strings keeps working.

## Hypothesized Root Cause

1. **Secure-context-only API (confirmed by reproduction)**: `crypto.randomUUID` is undefined over plain HTTP on a LAN address, and three call sites assume it exists.
2. **Test blind spot**: Unit tests run in Node and browser tests run on localhost, both of which define `randomUUID`.
3. **Silent failure**: The throw happens inside click handlers with no error boundary or message, so the UI only appears frozen.

## Correctness Properties

Property 1: Bug Condition - Id generation works without crypto.randomUUID

_For any_ environment where `crypto.randomUUID` is undefined (with `getRandomValues` present, or with `crypto` absent) and the user performs SaveAsNewProfile, StartGame, RecordPlay, or ReviewPlay, the fixed code SHALL generate a non-empty unique id without throwing, save the profile with a `local-` id, create and save the game, and record the play.

**Validates: Requirements 2.1, 2.2, 2.3**

Property 2: Preservation - Behavior with randomUUID available and unrelated behavior

_For any_ input where the bug condition does NOT hold (`crypto.randomUUID` is available), the fixed code SHALL produce the same result as the original code, using `crypto.randomUUID` for ids and keeping profile versioning, blocking-problem handling, and persisted formats (schema 4, existing id fields) unchanged.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5**

## Fix Implementation

### Changes Required

**File**: `src/newId.ts` (new, no imports, so Node `--experimental-strip-types` tests can import it)

**Function**: `newId(): string`

1. **Tier 1**: If `globalThis.crypto?.randomUUID` is a function, return `crypto.randomUUID()`. Check at call time, not module load, so tests can stub it.
2. **Tier 2**: Else if `crypto.getRandomValues` is a function, fill 16 bytes, set version (`b[6] = b[6] & 0x0f | 0x40`) and variant (`b[8] = b[8] & 0x3f | 0x80`), and format as 8-4-4-4-12 hex.
3. **Tier 3**: Else return a UUID-shaped string from `Math.random` mixed with `Date.now()` and a module counter, so two calls in the same millisecond differ.

**File**: `src/App.tsx` line 30: `const id = (): string => newId();` (or import `newId as id`). Add the import.

**File**: `src/components/Setup.tsx` line 9: `const uid = () => newId();` plus import.

**File**: `src/components/ReviewPlay.tsx` line 18: `const uid = () => newId();` plus import.

No call-site logic, types, or stored shapes change. Not in scope: showing an error when a handler throws.

## Testing Strategy

### Validation Approach

Write the regression tests first and confirm they fail on the unfixed code, then apply the fix and confirm they pass. Per workspace rules, existing tests are not weakened.

### Exploratory Bug Condition Checking

**Goal**: Demonstrate the bug before the fix.

**Test Plan**: Add the unit and browser tests below. Before `src/newId.ts` exists, the unit test cannot import it, so first run the browser test against the unfixed app. It must fail there.

**Test Cases**:
1. **Save profile without randomUUID (browser)**: `page.addInitScript(() => { delete (crypto as any).randomUUID; Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }); })` before load. Walk to Confirm, tap "Save as new profile", expect "Saved" message (fails on unfixed code).
2. **Start game without randomUUID (browser)**: Same init script, tap "Start game →", expect the scoring screen (fails on unfixed code).
3. **Record play without randomUUID (browser)**: Start a game, record one play, expect it in the log (fails on unfixed code).
4. **No crypto at all (unit)**: Stub `globalThis.crypto` as undefined, expect `newId()` returns a string (edge case).

**Expected Counterexamples**:
- Click handlers throw `TypeError: crypto.randomUUID is not a function`, screen unchanged.
- Cause is the direct call, as hypothesized. If the browser test passes on unfixed code, re-hypothesize.

### Fix Checking

**Pseudocode:**
```
FOR ALL X WHERE isBugCondition(X) DO
  result := fixed(X)
  ASSERT no_uncaught_exception(result) AND action_completed(result)
END FOR
```

### Preservation Checking

**Pseudocode:**
```
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT original(X) = fixed(X)
END FOR
```

**Testing Approach**: Property-style unit checks on `newId`, plus the whole existing suite (183 unit tests, 12 confirm-game browser tests, and the rest of the browser and visual projects) run unchanged on localhost, where tier 1 is used.

**Test Cases**:
1. **Tier 1 used when available**: Stub `randomUUID` to return a sentinel and assert `newId()` returns it.
2. **Profile versioning**: Existing "Save as v{N+1}" tests still pass.
3. **Blocking problems**: Existing confirm-game tests for disabled Start still pass.
4. **Persisted format**: Existing storage and fixture-load tests (schema 3 and legacy fixtures) still pass.

### Unit Tests

New file `tests/v05/new-id.test.ts` (picked up by `npm test`), using `node:test`:
- With `randomUUID` removed and `getRandomValues` present: result matches `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`.
- With both removed or `crypto` undefined: result is a non-empty string.
- Tier 1 is used when `randomUUID` exists.
- Stubbing restores globals in `finally` or `afterEach`, using `Object.defineProperty` since `globalThis.crypto` is a getter in Node.

### Property-Based Tests

No property-test library is in the project, so use a loop-based property test in the same file: generate 10,000 ids per tier and assert all are unique and non-empty. For tier 3, include a tight loop to cover same-millisecond calls.

### Integration Tests

New file `tests/browser/no-secure-context.spec.ts`, reusing helpers from `setup-helpers.ts` and `fixtures.ts`:
- Init script removes `crypto.randomUUID` before load.
- Save as new profile shows the "Saved … v1" message and the new profile is selectable (`local-` id in storage).
- Start game reaches the scoring screen, and a recorded play appears.
- Assert no `pageerror` events occurred.
- Run at the mobile viewports used by the functional project. No visual change is expected, so no screenshot baselines are touched.

Report in the completion summary: tests added, existing tests passed, and that real-device verification over HTTP on a LAN address was not performed unless done manually.
