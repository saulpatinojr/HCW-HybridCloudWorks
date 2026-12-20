# ADR-0004: PostgreSQL for enterprise persistence; in-memory TTL store for the demo

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0004-postgresql-for-enterprise-persistence-in-memory-ttl-store-for-the-demo.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context

Uploaded inventories are sensitive infrastructure metadata (§3.12); the demo must expire and delete quickly. The enterprise edition needs durable projects, waves and approvals.

## Decision

Demo: in-memory store, UUIDv4 IDs, owner token (hashed), TTL sweep, immediate delete, nothing on disk. Enterprise: PostgreSQL (compose file provisions it); repository layer to be added with the enterprise persistence work.

## Consequences

Demo restarts lose assessments by design; enterprise persistence is a tracked gap in VALIDATION.md.
