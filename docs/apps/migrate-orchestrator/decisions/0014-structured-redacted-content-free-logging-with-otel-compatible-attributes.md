# ADR-0014: Structured, redacted, content-free logging with OTel-compatible attributes

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0014-structured-redacted-content-free-logging-with-otel-compatible-attributes.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

§7 observability; §3.12 sensitivity.

## Decision

`@amo/observability`: JSON lines, secret redaction, objects never serialized (no raw rows), correlation IDs in generated scripts; exporter attachment deferred.

## Consequences

Logs are safe to ship to a shared collector.
