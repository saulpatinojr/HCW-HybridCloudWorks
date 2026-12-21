# ADR-0002: TypeScript on Node 22 with zero runtime dependencies

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0002-typescript-on-node-22-with-zero-runtime-dependencies.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

> Runtime floor raised to Node 26 on 2026-10-04 — see ADR-0029. The zero-runtime-dependency decision stands.

**Status:** Accepted · **Date:** 2026-10-03

## Context

The demo runs on a VPS exposed to the public internet; every dependency is attack surface and supply-chain risk. Python offered no concrete advantage for the analysis components.

## Decision

TypeScript everywhere; Node built-ins for HTTP, crypto, testing (`node --test`), ZIP (own STORE writer). Zod/Fastify/Next.js deferred until a concrete need.

## Consequences

Smaller image and audit surface; hand-written validators (`validateRule`, `parseCreateAssessmentRequest`) mirrored by a JSON Schema for external tooling.
