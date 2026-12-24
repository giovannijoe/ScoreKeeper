> **Archived 2026-12-23 (D-74).** v0.1 design context, kept as history. Planning now lives in the Diamond Ledger GitHub Project (`.kiro/steering/project-management.md`).

> Historical v0.1 design context. For implemented v0.2 rules and limits, see [scoring-audit.md](scoring-audit.md) and the root README.

# Roadmap

## Milestone A — Single-device prototype (this repository)

Pure replayable transition engine, immutable configuration/log, latest-event undo, team play confirmations and explicit third-out timing, required opponent QuickScore/Live, regulation flow, stats/CSV/JSON, local IndexedDB save with tab CAS, production offline shell, editable React/TypeScript source and repository CI/handoff. Browser field verification and a real dependency lock/build are required before use.

## A hardening — Validate before expanding

1. Resolve and commit the real package lock; pass typecheck/tests/Vite build in CI.
2. Execute the phone/browser field checklist: occupied-base edits, timing/cap, saves, two tabs, offline reload, worker upgrade and exports.
3. Confirm actual local league assumptions with the scorer; do not change a game's frozen rules.
4. Add real-browser storage/offline/UI automation once browser tooling is available.

## Milestone B — Rich single-device scorebook

General historical corrections with safe dependency re-adjudication; substitutions, skips, late arrivals and courtesy runner attribution; explicit sacrifice/HBP/advanced RBI policies; game library instead of one active slot; league-specific mercy, HR limits and walks; verified final-play cap overrides; optional unknown-position QuickCapture that cannot leak into confirmed state; extra-inning policies.

## Milestone C — Collaborative MVP (not delivered)

Explicitly authorized backend/auth connection, team access and invitations, multi-device conflict resolution, idempotent server events, versioned rules, hosted backups and recovery. Browser-local expectedVersion is not a substitute for this design. No Supabase connection exists now.

## Out of scope for this delivery

Remote GitHub push, Cloudflare deployment, zero-cost claims, auth-token discovery, license selection, official league certification, real personal roster data and silent automated run/RBI adjudication.
