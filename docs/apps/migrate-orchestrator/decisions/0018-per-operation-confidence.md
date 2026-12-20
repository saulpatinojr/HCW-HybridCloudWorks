# ADR-0018: Per-operation confidence

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0018-per-operation-confidence.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context
A single confidence number hid that a VM is well understood for a resource-group move and less so for a region move or cross-tenant migration.

## Decision
`ResourceDecisionRecord.confidenceByOperation` carries a score/band for each of the six operations, derived from the rule's per-operation support state plus the shared evidence penalties and the unauthenticated cap. `confidence` remains the value for the requested operation.

## Consequences
Users can compare operations without re-running; reports and the UI show both; golden files regenerated.
