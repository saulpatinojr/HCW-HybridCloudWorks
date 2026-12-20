# ADR-0009: Rules are data with Microsoft Learn provenance and a checksummed snapshot

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0009-rules-are-data-with-microsoft-learn-provenance-and-a-checksummed-snapshot.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§11: no permanent support assumptions only in code; versioned, evidence-backed, testable.

## Decision

JSON rules under `rules/azure` (authored via `scripts/author-rules.mjs`), organizational overlays by precedence, `rules/snapshots/current.json` checksum enforced by `amo rules validate`; rollback is `git revert` + re-snapshot.

## Consequences

Every decision cites rule ID/version; stale rules (past review date) surface as warnings.
