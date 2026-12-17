---
inclusion: fileMatch
fileMatchPattern: ["src/**/*.{ts,tsx}", "tests/v0*/**", "tests/browser/**/*.ts", "scripts/browser-smoke.mjs"]
---
# Slowpitch domain rules (normative)
#[[file:docs/project/domain-rules.md]]

## Existing behaviour and where it lives (moved from design steering, D-56)
These are not new rules: they describe tested behaviour that screens must not re-derive. Change them only as a domain change, with Giovanni.
- **Fence limit.** The fence limit never removes HR(F). Over the limit, what a tap records (the league's automatic out, or the umpire's ruling) comes from `fenceTap` / `overLimitOut` in `src/domain/overLimit.ts` (`tests/v08/over-limit.test.ts`). With no fence, or when it is not our turn, HR(F) is unavailable.
- **Associations.** A league profile may name the association it is based on. `applyAssociation` (`src/domain/profiles.ts`) sets only the coed walk option, the over-limit penalty and `sacFly`, and keeps the league's own fence mode and limits. A game without `sacFly` keeps the outfield-only rule (`tests/v08/associations.test.ts`).
- **Statistics.** Game and season figures come from replay (`officialProjection` in `src/domain/export.ts`, `seasonView` in `src/domain/library.ts`), never from screen code and never stored. A season is one team name in one calendar year; a season player is one name plus jersey number, because player ids are reused by Setup's sample rows (`tests/v08/library.test.ts`).
- **Game library storage.** Library records live in the `snapshots` store under `game:<id>` keys and are written and deleted only by `src/storage/persistence.ts`: `saveGame` (in the same transaction as the active slot), `importLibrary` (never the active slot), `replaceLibraryGame`, `removeFromLibrary` (never the open game) and `discardGame`. Permission to discard is the matrix in `authorization.md`, not the storage function (`tests/v08/library-v081.test.ts`).
