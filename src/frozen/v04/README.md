# Frozen v0.4 (schema 3 / diamond-v3)

A verbatim copy of the v0.4 `src/domain` and `src/storage`, kept so that v0.4 games and backups replay exactly as v0.4 scored them. v0.5 uses it **read-only** (`src/domain/dispatch.ts`). The only edit is one import path in `domain/dispatch.ts` (`../frozen/v03/` → `../../v03/`). `tests/v04/` runs against this copy. Do not change scoring here; new behaviour goes in `src/domain` (schema 4).
