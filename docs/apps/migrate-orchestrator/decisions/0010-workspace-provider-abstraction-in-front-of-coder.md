# ADR-0010: Workspace-provider abstraction in front of Coder

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0010-workspace-provider-abstraction-in-front-of-coder.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§24: do not couple the engine to the Coder API.

## Decision

`WorkspaceProvider` interface with Disabled, InMemory and Coder implementations; artifacts reach the workspace through the template's startup script using a one-time owner token.

## Consequences

Coder can be replaced; demo UI hides the action when the provider is disabled.
