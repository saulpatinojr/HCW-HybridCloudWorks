# ADR-0012: Terraform generation is illustrative scaffolding, never 'production-ready'

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0012-terraform-generation-is-illustrative-scaffolding-never-production-ready.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§21: generated code is not approved until fmt/validate/scan/plan/approval.

## Decision

Generate modules by separation of concerns with TODO markers where the CSV lacks data; omit import blocks and drift detection until the destination is inspected; Safety Agent fails any bundle text claiming production readiness.

## Consequences

Honest output; the owner's own review pipeline remains the gate.
