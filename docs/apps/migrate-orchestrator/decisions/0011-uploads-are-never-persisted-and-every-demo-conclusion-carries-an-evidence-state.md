# ADR-0011: Uploads are never persisted and every demo conclusion carries an evidence state

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§16 security and labelling requirements.

## Decision

In-memory processing, size/row limits, formula neutralisation on ingest and on CSV output, provenance per field, evidence states on every decision, confidence capped at 0.74 when unauthenticated.

## Consequences

Users can trust that 'observed' means the CSV said so and 'inferred' means we guessed from type.
