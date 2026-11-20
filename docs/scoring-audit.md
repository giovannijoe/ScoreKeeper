# v0.2 scoring logic audit

## Scope and decisions

This is a deep audit of the existing local scorekeeper's **supported scoring state transitions**, not a claim to implement every WBSC, MLB or league rule. The user examples were starting points, not the entire test plan. v0.1 could pass its native tests while accepting physically impossible or misclassified plays; its old tests encoded its intended prototype behavior rather than all scoring rules.

Baseline: three-out halves, standard **dead-ball slowpitch walks**, conventional over-fence HR, qualifying caught sacrifice fly, explicit scorer RBI, and league-configured hard caps/open last inning. Official slowpitch playing rules are primary; baseball scoring definitions supplement hit value, reverse DP and statistical definitions. The selected hard-cap attribution is a league-profile convention, not a universal official cap rule. League-specific exceptions remain unsupported.

**The initial assumption “FC requires a force” is false.** FC can arise when the defense tries to retire an existing preceding runner by a tag instead of retiring the batter, and a failed attempt with everyone safe can still be FC. Empty-base FC is invalid. A runner on second after a lead-off double can be targeted by a legal tag play at third while the batter reaches first. [2, 6.29; 1, Appendix 6(B)]

## Prioritized v0.1 defects and implemented correction

| Priority | Old accepted / missing behavior | Correct rule and v0.2 resolution |
| --- | --- | --- |
| Critical | R1 plus triple accepted an existing-runner force out; hit credit survived. | Hit and initial force putout cannot coexist. Hit-context force choices are gray and engine-rejected; initial-force-at-next-base cannot be disguised as TAG. A triple with a preceding runner put out at home is also not a triple even if the home out is a tag: reclassify hit credit plus throw/error advancement. [1, Appendix 6(B); 2, 16.2–16.3] |
| Critical | Caught ball could use FORCE on existing runners and mis-adjudicate the third out. | A catch retires the batter and removes all forces. Existing outs are tags or explicit supported retouch appeals, never force. Catch order is fixed before subsequent outs. With two outs before a catch, no subsequent advancement/runner out is legal; the routine catch becomes one tap and runner positions remain held until half finalization. [1, 5.1.20, 1.2.5] |
| Critical | Walk allowed forced-runner outs, multi-base advances, or a runner from first scoring. | Standard slowpitch BB is dead ball, exact one-base forced chain only. Existing unforced runners hold. RBI only for the forced-home runner. These restrictions apply to UI and replay. [1, 5.1.1, 5.9] |
| Critical | Following runner held at first while batter ended at second/third; reverse HR crossings could credit batter first under cap. | Supported conventional profiles enforce distinct occupied bases, no backward final destination, and preceding-runner crossing order. Global destination feasibility allows other participants to be edited instead of creating collision dead ends; final validation is strict. Dead-ball passing/HR cap-attribution exceptions in other profiles are **not** modeled. [1, 5.10.3(a)(vi); 2, 16.3] |
| Critical | Loaded, tied final-bottom double credited two winning-play runs and an unrestricted double. | Non-HR walk-off counts only runs through the winner; winning hit value cannot exceed what that winning preceding runner needed. Hard caps clamp score, R and RBI in eligible order. Over-fence HR counts eligible entire-play runs subject to the selected league hard cap. [1, 1.2.5; 2, 16.3] |
| High | Empty-base FC and FC batter-before-first could be confirmed without an existing attempted target. | FC requires a preceding target and scorer decision, with proposed explanation confirmed or edited. Batter reached safely; a later tag is possible, before-first out is not FC. Non-force and all-safe failed attempts remain supported. [2, 6.29] |
| High | No SF shortcut; fly out with a scoring R3 inflated AB. | SF button → Confirm proposes legal tag-up score/RBI, no extra RBI checkbox step. Any existing runner can qualify if actually tagging and scoring, including rare R1/R2 cases; not only R3. Fewer than two starting outs and at least one credited run are required. Qualifying outfield line catches can be SF. No run counted means choose Caught out, not a free no-AB SF. [1, Appendix 6(A)(1), (C)–(D); 2, 16.5.2; 3] |
| High | Ground double plays were cumbersome; manual RBI could wrongly count on force DP. | Dedicated GIDP with R1 and <2 outs defaults runner FORCE at second then batter before first. Reverse order removes force: runner TAG, not FORCE. Generic FC/Ground out can retire two other force runners while batter is safe; reverse-force recognition checks the full original chain, not only R1. All ground force/reverse-force DP suppress RBI and increment GIDP. The shared draft controller clears stale RBI and the UI grays the RBI checkbox for generic FC/Ground out patterns too, not only the GIDP shortcut. Ground tag DP without initial R1 force remains OTHER DP. [2, 6.23.2, 16.6.2] |
| High | Hit batter could be tagged trying third but still credited triple, or safe extra bases had no cause. | Batter must have reached credited hit base. Tagged trying third after a double remains a double; tag-at-next-base on batted ball is allowed without falsely requiring throw/error. Extra safe bases beyond credited hit need throw/error cause. Overslides at the credited hit base are not implemented and are disclosed. [2, 16.3.1–16.3.2] |
| High | Hit-value restrictions ignored preceding putouts / errors preventing those putouts. | No triple if preceding runner is put out at home or saved there by error. No double if R1 is put out at third or saved there by error. `outAt` and explicit `wouldBeOutAt` error metadata support those restrictions; known-invalid hit-credit options are gray. [2, 16.3.1.2] |
| High | No distinction between tag-up appeal and force / generic tag third out. | Explicit APPEAL means supported catch/retouch appeal only. Catch second, R3 scores before R2 appeal third: earlier R3 can count. Catch second, R2 scores before R3 appeal third: following R2 is nullified even if earlier. Timing selection must be an eligible crossing prefix and is gray where impossible. Other missed-base/fourth-out appeals are blocked by unsupported scope. [1, 1.2.5(c)(iv), 1.2.9, 5.9(g)] |
| Medium | Fly and line primary buttons differed without usable positional scoring; no strikeout or uncaught IFF path. | One Caught out primary, optional fly/line coding, separate Ground out and visible K. Advanced **declared infield fly** has its own immediate batter retirement and no forces whether caught or uncaught. Availability requires R1/R2 or loaded and fewer than two outs. [1, 5.1.26] |
| Data safety | Globally changing replay could reinterpret old AB or reject the saved slot before both load and new save. | Frozen legacy source/types replay schema 1 unchanged. Legacy games are read-only with backup/new-game banner; exports retain old fields and values. New games use strict schema 2 and official-v2; mismatched/unknown import policies reject without replacement. CAS, owned lock and append-only latest undo are retained. |

## Complete occupancy × starting-outs availability matrix

This is **necessary state-level availability**, not permission for every possible runner edit. “Y” means the action can produce at least one lawful supported confirmation. Hits combines 1B/2B/3B/HR: each is tested separately. Air = Caught out, GO = Ground out, K = Strikeout, ROE = ground reached-on-error, IFF = declared infield fly. FC still requires actual defense/scorer decision, SF actual legal credited score, and GIDP exact supported DP sequence. Every Y proposal is confirmed against the strict engine in native tests.

| Bases occupied | Outs | Hits | BB | Air | GO | K | ROE | FC | SF | GIDP | IFF |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Empty | 0 | Y | Y | Y | Y | Y | Y | — | — | — | — |
| Empty | 1 | Y | Y | Y | Y | Y | Y | — | — | — | — |
| Empty | 2 | Y | Y | Y | Y | Y | Y | — | — | — | — |
| 1B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | Y | — |
| 1B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | Y | — |
| 1B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 2B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 2B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 2B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 1B,2B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| 1B,2B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| 1B,2B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 3B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 3B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 3B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 1B,3B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | Y | — |
| 1B,3B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | Y | — |
| 1B,3B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 2B,3B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 2B,3B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | — | — |
| 2B,3B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |
| 1B,2B,3B | 0 | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| 1B,2B,3B | 1 | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| 1B,2B,3B | 2 | Y | Y | Y | Y | Y | Y | Y | — | — | — |

Native enumeration is **8 × 3 × 13 = 312** action contexts: twelve primaries plus advanced IFF. **263** are available and their default confirmations pass; **49** disabled actions are rejected both in proposal and attempted transition. Routine FC's proposed decision is confirmed, not silently inferred from a hit. Availability does not override detailed hit credit, third-out timing, force removal or runner-order checks.

### Original force chain before retirements

| Initial bases | Forced existing targets on an uncaught fair ground play |
| --- | --- |
| Empty | None |
| 1B | R1 → 2B |
| 2B | None; legal non-force FC tag attempt possible |
| 1B,2B | R1 → 2B, R2 → 3B |
| 3B | None |
| 1B,3B | R1 → 2B only |
| 2B,3B | None |
| Loaded | R1 → 2B, R2 → 3B, R3 → Home |

Forces are **not** a blanket classification copied from initial occupancy. The target must be the next forced base, the runner must not already have reached it, and no batter/succeeding runner may have been retired earlier in the explicit out order. Catch, strikeout and declared IFF have no existing-runner forces. Initial force outs cannot coexist with recorded hits. [1, 5.1.20, 5.10.3; 2, 6.23.2]

## Statistics, confirmation and history

New policy: BB and SF have no AB; FC/ROE/GIDP/K/Caught out/Ground out have AB and no hit unless a supported hit is selected. SF and GIDP are independent columns. AVG = H/AB, SLG = TB/AB, OBP = (H+BB)/(AB+BB+SF), OPS = OBP+SLG; zero denominators give zero. HBP is not implemented, so this is the supported-category simplification of the official denominator. R/RBI only accrue to **credited** crossings, not every physically proposed crossing. [2, 19.6.3; 3–4]

`rules.ts` is shared by proposals, UI options, the pure confirmation controller and strict transition/replay. Context-invalid controls are gray with reason details; confirmation stays disabled while a draft is invalid. Destinations consider globally feasible edits to remaining participants rather than rejecting a temporary collision as if others were fixed. Final commands strictly validate every participant, all outs and all crossings. Scorer facts (catch/FC/error/timing) are still explicit human adjudication, not pitch or fielder tracking.

Legacy events are never “fixed” in place: their frozen v0.1 policy is preserved read-only. A fresh strict game is required to use new behavior. Unknown new policy or schema/policy mismatch cannot masquerade as legacy in ordinary scoring: `createGame`, `transition`, and schema-aware imports enforce boundaries. Latest-event undo still appends metadata and validates even later-undone original commands. The real persistence adapter is tested with a protocol double for legacy load and deliberate schema-2 replacement at the same CAS revision; actual browser IndexedDB checks remain unrun.

## Explicit limitations / unsupported paths

- **Not all real softball/baseball outcomes are modeled.** League configuration must be verified independently. No fielding positions, pitch tracking, HBP, bunts/other sacrifices, substitutions, courtesy runners, extras, HR-limit/penalty rules or general historical corrections.
- Dropped-fly SF is explicitly unsupported. The advanced disclosure warns not to use ROE and silently inflate AB instead; this version only models the qualifying caught SF path. [2, 16.5.2]
- Overslide-at-credited-hit-base is unsupported; tagged attempting the *next* base is supported. Do not substitute a triple for a double tagged trying third. [2, 16.3.2]
- Only catch-related tag-up / retouch appeals are supported, with the third-out preceding-runner rule above. Missed-base, fourth-out/advantageous appeal, interference and obstruction need different adjudication and must not be called TAG to bypass them.
- Existing-runner out locations before their starting base and unusual retreats/intervening independent plays are bounded out of the model. Later separate-play tags can use the no-crossing between-play control; that control cannot handle a simultaneous run/appeal.
- Conventional leading-first crossings and hard-cap attribution are the selected profile. WBSC's dead-ball passing exception, over-fence-HR ordering/cap-attribution variants and league play-completion cap overrides are **not** fully adjudicated. The app does not assert that live-ball overtaking prohibitions apply universally to dead balls. [1, 5.10.3(a)(vi)]
- Over-fence HR is the only HR shortcut; inside-the-park HR must not be inferred from it. No arbitrary HR RBI exclusions are accepted without a separate implemented penalty policy.
- Opponent QuickScore is an observed aggregate with outs untracked, not an individual-play scorer; individual opponent hit/appeal/HR adjudication is outside scope.
- Local native logic and pure-controller tests ran. **No browser, visual, accessibility interaction, real IndexedDB, service-worker, offline or production field test ran in this restricted environment.** Full typecheck/Vite build were attempted but unavailable dependencies blocked them. See [validation](validation.md).

## Official references

1. **WBSC Official Rules of Softball — Slow Pitch 2026–2029.** Sections 1.2.5 (runs/third-out exceptions), 1.2.9 (tag-up appeal run example), 5.1.1 (base on balls/dead ball), 5.1.20 (force removal), 5.1.26 (infield fly), 5.9 (awarded bases and retouch appeals), 5.10.3 (runner outs, force, passing and dead-ball exception), Appendix 6(A)(1), (B), (C), (D) (AB, hits, SF, RBI). https://static.wbsc.org/uploads/federations/0/cms/documents/5f45c5e4-54ed-3659-8116-4d7cb5051f69.pdf
2. **WBSC Baseball Rules 2025–2026.** Sections 6.29 (fielder’s choice), 6.23.2 (reverse-force double play), 16.2 (base hits), 16.3.1.2 (preceding runner putouts / error and hit value), 16.3.2 (overslide / tagged attempt), 16.5.2 (qualifying sacrifice flies including dropped variant), 16.6.2 (RBI exclusion for grounded force/reverse-force DP), 19.6.3 (OBP). Used for scoring definitions, not to claim the entire baseball playing code is the slowpitch baseline. https://static.wbsc.org/uploads/federations/282/documents/9cecec45-9da5-3be3-729e-c00ea2e42244.pdf
3. **MLB glossary: Sacrifice Fly.** SF qualification, no AB, and impact on OBP. https://www.mlb.com/glossary/standard-stats/sacrifice-fly
4. **MLB glossary: On-base Percentage.** Denominator includes sacrifice flies. The app omits HBP because that category is unsupported. https://www.mlb.com/glossary/standard-stats/on-base-percentage

The references establish the baseline and limits; they do not certify this software or a user's league. This document summarizes them in original prose rather than reproducing rulebook passages.
