# ADR-0013: Markdown + CSV + JSON reports; no PDF in v0.1

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0013-markdown--csv--json-reports-no-pdf-in-v01.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

Reports must be diffable, greppable and git-friendly for golden tests.

## Decision

Markdown for narrative, CSV/JSON for data; PDF/HTML export deferred.

## Consequences

Golden tests are stable; PDF can be layered later.
