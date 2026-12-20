# ADR-0006: Modular monolith plus isolated workers

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0006-modular-monolith-plus-isolated-workers.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

Microservices would multiply deployment surface for a two-person platform.

## Decision

Apps are thin HTTP shells over shared packages; long-running copy/sync orchestration belongs in a separate worker process (not yet built) sharing the same packages.

## Consequences

Simple VPS deployment; worker added when controlled execution is implemented.
