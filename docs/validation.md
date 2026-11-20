# v0.2 execution evidence

This iteration cloned the existing source into **slowpitch-scorekeeper-v0.2** without `.git`, dependencies or build output. Original v0.1 source/archive were not modified. No package-install command, version command, restriction workaround, GitHub push, deployment, Supabase connection or remote-machine operation was performed. No local Git commit was made in the new clone.

## Commands and actual results

Run from the new project directory. Final native test output was summarized with `tail` under `set -o pipefail`, so test failures could not be hidden by the output filter.

| Exact command | Actual outcome |
| --- | --- |
| `npm test` (script: `node --experimental-strip-types --test tests/*.test.ts`) | **54 passed, 0 failed**, exit 0. Includes 23 preserved legacy domain/export cases, 19 strict scoring/controller cases, 5 import/owned-lock cases, and the storage parent with 6 subtests. |
| `npm run typecheck` | **Failed**, exit 127: `tsc: command not found`. Semantic TypeScript typecheck was not completed. |
| `npm run build` | **Failed**, exit 127 at typecheck prerequisite: `tsc: command not found`. This is not a passed Vite build. |
| `vite build` (separate direct attempt) | **Failed**, exit 127: `vite: command not found`. No production output was generated. |
| Installed Bun `Transpiler.transformSync` scan over every `.ts`/`.tsx` under `src` and `tests`, plus `vite.config.ts` | Syntax accepted for **18 modules**, exit 0. This is syntax evidence only, not typechecking, a dependency-resolved bundle or a browser check. |
| `python scripts/package-source.py` | Deterministic source ZIP command, using fixed metadata/sorted entries. Archive entries are checked against source and repeated packaging hash. It does not publish, deploy or include build output. |

Complete syntax-scan command:

```sh
bun -e "const fs=require('node:fs');const files=[];function scan(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())scan(p);else if(/\.tsx?$/.test(p))files.push(p)}}scan('src');scan('tests');files.push('vite.config.ts');for(const p of files)new Bun.Transpiler({loader:p.endsWith('tsx')?'tsx':'ts'}).transformSync(fs.readFileSync(p,'utf8'));console.log('Syntax accepted for',files.length,'source and test modules')"
```

No lockfile was fabricated. Project dependencies were absent and installing them was prohibited here. Direct manifest versions remain exact; the recipient must resolve/install locally and retain the real lockfile before claiming transitive reproducibility.

## Enumerated and targeted logic coverage

- **312** contexts: 8 initial base occupancies × 3 starting out counts × 12 primary outcomes plus IFF. **263 available** default confirmations pass strict transition; **49 unavailable** actions reject in both proposal and attempted engine command. This is one exhaustive native enumeration, not hundreds of repeated hand-written examples.
- User R1/triple force rejection; tag-at-home hit reclassification; R2-only FC non-force tag and all-safe attempted FC; empty FC and missing scorer decision reject.
- Routine R3 SF controller button → confirm with proposed RBI, no extra toggle; rare R2/R1 SF; qualifying line catch; empty/two-out/zero-credit SF reject; SF AB/stat/OBP behavior.
- Generic FC/Ground out DP drafts clear stale RBI in the shared controller and show false/disabled RBI controls; ordinary non-force tag DP retains its scorer RBI option.
- GIDP at 0/1 outs, exact two outs/no RBI, conventional force sequence, reverse batter-first TAG, full original force chain R2→3 and R3→home, and non-force/beyond-force-base negative controls. Generic FC two-force-outs with safe batter and no RBI.
- Exact dead-ball BB chain for all occupancies, no existing outs/extra scoring; loaded forced-home RBI only. Over-fence HR fixed eligible RBI.
- Hit earned base versus safe extra throw/error advance; double tagged trying third remains double; unsupported credited-base overslide rejected; preceding actual/error-saved putout hit-value limits.
- Catch removes force; caught third holds existing runners and permits one-tap routine out. Tag-up appeal third permits earlier preceding run and nullifies following run; timing count/order options are shared with validation.
- Preceding-runner final bases, overtaking/out locations, ordered crossings, fourth-out rejection, mutable destination feasibility, hard-cap R/RBI clamping, non-HR winning-run/hit-value cap and HR exception.
- Legacy schema1 read-only, unchanged original AB and byte-identical JSON/legacy-field CSV; schema2 mismatch/unknown-policy rejection; strict new-game/transition cannot downgrade to legacy.
- Latest undo preserves original IDs/version and validates malformed originals even when later undone; real persistence adapter against deterministic protocol double includes legacy slot load and deliberate strict replacement with CAS.

## Independent review

A separate read-only semantic/source reviewer independently reran the final **54/54 native tests** and complete **18-module syntax scan**. Review findings about full-chain reverse-force DP, tag-up appeals and caught-third advancement were corrected and independently rechecked. The review found no significant unresolved core defect **within the declared baseline** and cleared a local-source handoff. This is **not production, browser or build certification**; publication remains a separate parent-controlled step.

## Evidence boundary and recipient acceptance

No browser engines were available. **Visual/mobile UI, actual React interaction/tap tests, screen-reader behavior, real browser IndexedDB durability/two-tab concurrency, PWA install/cache/update behavior and offline navigation were not run.** The pure controller test establishes the routine SF action-plus-confirm path without an extra RBI operation; it does not assert a browser was clicked. Bun syntax scanning does not replace React rendering or semantic typechecking.

On the recipient machine: back up v0.1 first, keep existing source/.git/lockfile/personal work intact, install dependencies in the separate v0.2 folder, run tests/typecheck/build, then use the [planned field checks](field-test.md). Use the exact same browser profile/origin to resume local data. Resolve all build/browser failures before field use. There is no generated `dist` and no first-ever-offline promise.

The source archive is **slowpitch-scorekeeper-v0.2.zip**, with sole root **slowpitch-scorekeeper-v0.2/**. It excludes `.git`, `node_modules`, `dist`, caches, syntax output and environment secrets. Its source packaging is reproducible; its unresolved dependency tree is not yet lockfile-reproducible.
