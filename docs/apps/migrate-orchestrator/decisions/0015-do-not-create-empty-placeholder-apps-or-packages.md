# ADR-0015: Do not create empty placeholder apps or packages

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0015-do-not-create-empty-placeholder-apps-or-packages.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§6: 'Do not create meaningless empty files or directories.'

## Decision

`apps/enterprise-web`, `apps/worker`, `packages/ui` are not created in this build; the demo UI is static vanilla JS served by the API. They are listed as planned in the ledger.

## Consequences

Honest repository shape; adding them later is additive.
