# Editions

*Moved from `docs/product/editions.md` in the App repository on 2026-12-20. The App keeps no documentation folder of its own; see the [section index](index.md).*

| | Azure Migration Orchestrator (enterprise) | Hybrid Cloud Works Migration Explorer (lab) |
|---|---|---|
| Input | Authenticated Azure Resource Graph discovery (implemented over REST in `packages/azure-arm`, tested with fakes, not yet run against a live tenant) | `resources.csv` export |
| Authentication | Entra OIDC + managed identity / WIF; app roles → authorization levels | None; opaque per-assessment owner token |
| Max authorization level | destructive-execution (gated per operation, explicit approval) | planning, hard-coded |
| Confidence | rule confidence, uncapped | capped at 0.74 (medium) |
| Persistence | PostgreSQL with Entra token sign-in (`PostgresRepository` in `apps/appliance-api`; the Terraform creates the server) | in-memory, TTL, immediate delete |
| Output | same bundle + `VALIDATION-STATUS.md` | same bundle + `LAB-NOT-FOR-PRODUCTION.md` (`DEMO-NOT-FOR-PRODUCTION.md` up to release v0.4.3) |
| Execution | Resource Mover steps, approval-gated (implemented in `packages/azure-execution`, tested with fakes, never run against a live tenant) | technically impossible |
| Hosting | Azure Container Apps: one app serves the API and the web from the same origin, a second runs the worker (same appliance image) | Site pane: framed at hybridcloudworks.com/tools/migration from migration.lab.hybridcloudworks.com on the lab host, run by the downstream edition (ADR-0030) |

The 14 questions every resource must answer (section 1 of the master implementation prompt; requirement R-02 in the App's [`REQUIREMENTS.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/REQUIREMENTS.md)) map onto `ResourceDecisionRecord`: 1 to 5 → `nativeMoveSupport`, `regionalRelocationSupport`,
`recommendedTool`, `dataDisposition`; 6 to 8 → the four dimension dispositions; 9 → `disposition` (retain/retire/replace/
redesign/unknown); 10 → `evidence`; 11 → `missingInformation`; 12 → `confidence`; 13 → `prerequisites`, `risks`,
`validationMethod`, `rollbackMethod`; 14 → `generatedArtifacts` and the bundle.
