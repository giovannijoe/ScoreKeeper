# v0.3 execution evidence

The existing editable v0.2 project was cloned into `working/slowpitch-scorekeeper-v0.3/`, excluding Git metadata, dependencies, build output and caches. Original v0.1/v0.2 folders were not edited. No package installs, version probes, dependency/config/lockfile changes, commits, pushes, deployment or output publication were performed. The archive is a working source artifact for independent review, not a certified build.

## Actual commands and outcomes

Commands were run from `working/slowpitch-scorekeeper-v0.3/` unless noted otherwise.

| Exact command | Actual result |
| --- | --- |
| `node --experimental-strip-types --test tests/review-v3.test.ts` | Initial run: 22 passed / 2 failed. One fixture accidentally created a shared base; one real reclassification bug left fixed HR RBI false. The fixture was corrected and outcome-required HR RBI metadata was fixed without moving runners. Targeted rerun: 24 passed, 0 failed. After independent source review, required-cause reachability, logical remount-safe focus restoration and hit-before-commit routing received three additional regression cases. After physical-appeal timing/eligibility separation, empty-base ROE routing and end-half recovery coverage, final targeted run: **31 passed, 0 failed**, exit 0. |
| `npm test` → `node --experimental-strip-types --test tests/*.test.ts` | **85 passed, 0 failed**, exit 0. Existing 54 tests/subtests remain unchanged; 31 new pure review/save regressions run alongside them. Includes two separate 312-context enumerations (old scoring and new review), each with 263 available proposals. These are native unit/controller tests, not browser interaction tests. |
| `npm run build` → `npm run typecheck && vite build` | **Failed, exit 127** at the first prerequisite: `tsc: command not found`. Semantic typecheck did not run; Vite build was not reached. The existing script was tried once. No packages were installed and no substitute type definitions/build were fabricated. |
| Existing Bun `Transpiler.transformSync` scan (command below) | **24 TypeScript/TSX modules syntax accepted**, exit 0. This does not resolve React dependencies, typecheck, bundle or render DOM. |
| Python byte comparisons with v0.2 | `package.json`, `index.html`, `tsconfig.json`, `vite.config.ts`; engine/controller; frozen legacy files; persistence/CAS, operation lock, restore, export and all original test files were **byte-identical**. Only additive optional play-note and physical-before crossing-prefix type/validation were added to the shared event/rules files; prior event semantics were retained. |
| `python3 scripts/package-source.py` and archive/source verification | Creates the working `../slowpitch-scorekeeper-v0.3.zip` with sole root `slowpitch-scorekeeper-v0.3/`. Repeated generation hashes and archive entries/contents are verified against current source. No output publication. |

Complete syntax command:

```sh
bun -e "const fs=require('node:fs');const files=[];function scan(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())scan(p);else if(/\.tsx?$/.test(p))files.push(p)}}scan('src');scan('tests');files.push('vite.config.ts');for(const p of files)new Bun.Transpiler({loader:p.endsWith('tsx')?'tsx':'ts'}).transformSync(fs.readFileSync(p,'utf8'));console.log('Syntax accepted for',files.length,'source and test modules')"
```

The package manifest retains package version `0.2.0` and exactly its existing dependency versions. v0.3 is the source/UI iteration. There is no `node_modules`, generated `dist`, newly resolved lockfile or completed production build in this handoff.

## New native review/save regression coverage

The 31 new cases exercise executable pure logic, not source-string assertions:

- Full original action-context matrix: 8 occupancies × 3 outs × 13 outcomes = 312; all 263 available proposals validate and authoritative preview credited IDs match accepted engine results.
- Stable batter/third/second/first ordering, holding actors, immutable proposals and participant identities.
- Named same-base conflicts remain editable and non-destructive, block Save/preview and can be explicitly repaired.
- FC initial force proposal is Save-ready; generated confirmed facts, target switching without movement changes and all-safe failed attempts.
- Routine SF proposed tag-up/RBI is ready after one proposal plus Save; credited run, added out, SF and AB stats match engine.
- Complete validated conventional/reverse DP selection sets order/kinds/RBI atomically and retains other runner states. Reverse no longer asks whether the awarded base was reached after the batter already removed the force; active conventional force still offers the observation.
- Generic sequence edit retains an invalid force rather than relabeling; explicit classification repair is required.
- Temporary out-location/kind incompatibilities remain repairable; reached-base Yes does not automatically choose Tag.
- Explicit one-crossing Before/After timing, multiple named crossing prefixes, relevant destination/out-location/catch-coding invalidation; note and RBI edits do not fabricate a new timing answer.
- Changing an answered third-out tag to a fixed preceding retouch appeal clears stale counted IDs and physical observation/acknowledgment, preserves other movements and is Save-ready at zero without a hidden timing question.
- Physical-before prefixes and credit-eligible appeal prefixes are distinct: an R2 crossing nullified by preceding R3 appeal needs no false After answer; both R3/R1 physically before R2 appeal remain representable with only R3 credited. New optional physical observation metadata round-trips in schema2 and rejects wrong types, duplicate/non-prefix IDs and inconsistent credit.
- Supported retouch appeals permit only legal leading credit prefixes; unsupported following-prefix counts, non-catch appeals and wrong retouch bases do not enable review credit.
- Force/catch third-out suppression without timing questions.
- Every hit and Ground ROE (including empty-base batter-only plays) routes through Review before acceptance. Native routing checks retain one-tap fixed outs and prove double → third on throw keeps double credit. Engine proposal/replay semantics remain unchanged.
- Selected required hit-batter Out cause stays editable from batted-ball to throw/error while retaining Out destination, location and hit credit.
- Logical focus target resolution ignores detached previous nodes, resolves the remounted edited runner/control and offers connected actor/global fallbacks. This pure descriptor test is not a browser focus measurement.
- Hit credit versus final base and preserved throw attribution/notes; meaningful SF → Caught out and FC → hit/ROE reclassification keeps observations and flags incompatible kinds.
- Sole legal destination after reclassification offers an explicit per-actor repair rather than an uneditable invalid plain-text value; HR required RBI metadata is also restored, without changing other destinations.
- Exact authoritative cap/walk-off run/RBI/hit credits and HR exception; third-out tag with all crossings before the out but cap trimming reports inning cap despite final `stopReason=three-outs`.
- Optional schema2 play note strict type/300-character validation; existing schema2 backups import and remain writable.
- First Save validates/transitions once, accepts an in-memory event, then persistence rejects. Original draft/base snapshot remains; pure UI availability locks edits/Cancel and exposes backup/retry. Retry writes the identical accepted state; event count is exactly original +1 and no new ID/transition is applied.
- Rapid second Save is refused while first persistence is unresolved, both when first succeeds and when it rejects; shared OperationLock ownership stays intact.
- Stale/CAS failure retains a valid backup and blocks retry/edit/new scoring; expectedVersion conflict accepts no event or persistence attempt.
- Retry refuses a replaced in-memory state rather than overwriting it, and blocked operations cannot release another lock owner.
- End-half acceptance-before-persist failure retains the original-half snapshot, blocks next-half events and retries the identical end event exactly once. Source inspection additionally verifies that the end-half modal closes into a blocked Backup/Retry banner on accepted persistence failure; no actual DOM behavior was measured.

The preserved storage suite uses its existing deterministic IndexedDB protocol double: concurrent CAS, quota failure, corrupt history and legacy load/replacement are native adapter tests. They do not establish actual browser durability or real two-tab behavior.

## Independent source review and follow-up

An independent read-only review of the preceding draft reported 78 native tests passing, 2,921 enabled outcome-change probe pairs and 23 syntax parses. It found required selected batter-out cause editing inaccessible and focus return pointing at detached actor nodes. Both were fixed, and empty-base hit routing was made explicitly review-before-commit. Subsequent review also clarified appeal physical timing versus credit eligibility and recovery after an accepted end-half failure. These were corrected with additive optional physical-observation metadata, ROE review routing, blocked recovery UI and three further native cases. The final native cases and 24-module syntax scan cover the pure corrections. Those earlier independent numbers describe the earlier draft, not final DOM/browser certification; final independent review of the completed archive remains a separate step.

## Evidence boundary and remaining acceptance

**Not run:** dependency-resolved semantic TypeScript validation; Vite production build; React/DOM rendering; browser/mobile touch tests; measured 360px target sizes or viewport fit; four rows plus Save/no-scroll; 200% text layout; focus trap/return or inert/scroll behavior in a real browser; screen readers; virtual keyboard/safe areas; real IndexedDB/two-tab concurrency; PWA install, cache/update and offline reload. No browser engine was used. CSS declarations and native controller action counts must not be presented as measured accessibility/tap/geometry results.

The source declares minimum 44×44 targets and 16px default review text, with wrapping and overflow paths. W3C labels 44×44 **Enhanced/AAA**, with exceptions: [Target Size (Enhanced)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html). This is a design reference, not a WCAG compliance claim.

Before field use, an independent recipient should back up old games, extract separately, install dependencies on their own machine, retain a real lockfile, run native tests/typecheck/build and perform the [review acceptance checks](review-play-v0.3.md#accessibility-and-design-targets--not-measured-certification). Validate actual React behavior, scrolling at large text, keyboard/focus and browser save failure/retry/CAS before relying on the scorebook. Unsupported ruling categories remain explicitly unsupported.

Source packaging is reproducible; the unresolved dependency tree is not lockfile-reproducible. The filename exclusion policy removes known environment/credential/key files and symlinks, but is not a general secret-content scanner: inspect any personal files before packaging. Current editable sources/tests/documentation are in the working archive for independent review; no publication was performed.
