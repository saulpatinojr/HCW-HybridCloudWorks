# Decision records

The architecture decision records (ADRs) of MigrateOrchestrator. An ADR is a
short note that records one design decision: the situation, what was
decided, and what follows from it. Once accepted, an ADR is not rewritten; a
later ADR amends or replaces it and says so at the top.

!!! note "One log for two repositories"
    This is the single, numbered log for **both** the App
    ([HCW-MigrateOrchestrator_App](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App))
    and the AddOn
    ([HCW-MigrateOrchestrator_AddOn](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn)).
    Until 2026-12-20 the records lived in the App's `docs/adr/` folder; the
    AddOn keeps copies of the few that shape it in its own `docs/adr/`
    folder. **New records are written here**, in this folder of the website
    repository, as `NNNN-short-title.md` with the next free number, and
    added to the site's navigation. The next number is **0036**. The site's
    own decisions, numbered separately, are under
    [Decisions](../../../decisions/index.md); ADR-0035 below answers one of
    them.

Records 0001 to 0026 were written on 2026-10-03 and 2026-10-04 while the
project was one repository; they name the lab edition "the demo". The
newest records come last.

| Record | Decision | Date | Status |
| --- | --- | --- | --- |
| [ADR-0001](0001-monorepo-with-npm-workspaces.md) | Monorepo with npm workspaces | 2026-10-03 | Accepted |
| [ADR-0002](0002-typescript-on-node-22-with-zero-runtime-dependencies.md) | TypeScript on Node 22 with zero runtime dependencies | 2026-10-03 | Accepted; Node version raised by [ADR-0029](0029-node-26-runtime-floor.md) |
| [ADR-0003](0003-deterministic-rules-decide-llms-never-decide.md) | Deterministic rules decide; LLMs never decide | 2026-10-03 | Accepted |
| [ADR-0004](0004-postgresql-for-enterprise-persistence-in-memory-ttl-store-for-the-demo.md) | PostgreSQL for enterprise persistence; in-memory TTL store for the demo | 2026-10-03 | Accepted |
| [ADR-0005](0005-authorization-levels-and-a-human-approval-gate-as-code.md) | Authorization levels and a human approval gate as code | 2026-10-03 | Accepted |
| [ADR-0006](0006-modular-monolith-plus-isolated-workers.md) | Modular monolith plus isolated workers | 2026-10-03 | Accepted |
| [ADR-0007](0007-entra-id-authentication-by-delegated-oidc-managed-identitywif-for-automation-no-client-secrets.md) | Entra ID authentication by delegated OIDC + managed identity/WIF for automation; no client secrets | 2026-10-03 | Accepted |
| [ADR-0008](0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md) | Hard edition boundary: the demo cannot construct an Azure provider | 2026-10-03 | Accepted |
| [ADR-0009](0009-rules-are-data-with-microsoft-learn-provenance-and-a-checksummed-snapshot.md) | Rules are data with Microsoft Learn provenance and a checksummed snapshot | 2026-10-03 | Accepted |
| [ADR-0010](0010-workspace-provider-abstraction-in-front-of-coder.md) | Workspace-provider abstraction in front of Coder | 2026-10-03 | Accepted |
| [ADR-0011](0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md) | Uploads are never persisted and every demo conclusion carries an evidence state | 2026-10-03 | Accepted |
| [ADR-0012](0012-terraform-generation-is-illustrative-scaffolding-never-production-ready.md) | Terraform generation is illustrative scaffolding, never 'production-ready' | 2026-10-03 | Accepted |
| [ADR-0013](0013-markdown-csv-json-reports-no-pdf-in-v01.md) | Markdown + CSV + JSON reports; no PDF in v0.1 | 2026-10-03 | Accepted |
| [ADR-0014](0014-structured-redacted-content-free-logging-with-otel-compatible-attributes.md) | Structured, redacted, content-free logging with OTel-compatible attributes | 2026-10-03 | Accepted |
| [ADR-0015](0015-do-not-create-empty-placeholder-apps-or-packages.md) | Do not create empty placeholder apps or packages | 2026-10-03 | Accepted |
| [ADR-0016](0016-mit-license.md) | MIT license | 2026-10-03 | Accepted |
| [ADR-0017](0017-three-deployables-and-the-planned-repository-split.md) | Three deployables and the planned repository split | 2026-10-03 | Accepted; refined by [ADR-0027](0027-two-public-repositories-app-and-addon.md) |
| [ADR-0018](0018-per-operation-confidence.md) | Per-operation confidence | 2026-10-03 | Accepted |
| [ADR-0019](0019-lab-edge-cloudflare-tunnel-on-hostinger.md) | Lab edge — Cloudflare Tunnel on a Hostinger VPS, no inbound ports | 2026-10-03 | Accepted |
| [ADR-0020](0020-iac-state-impact-hcp-ready-output-and-schema-validation.md) | IaC state impact, HCP-ready output, and provider-schema validation | 2026-10-03 | Accepted |
| [ADR-0021](0021-rule-refresh-from-microsoft-learn.md) | Rule refresh from Microsoft Learn | 2026-10-03 | Accepted |
| [ADR-0022](0022-appliance-authentication-discovery-and-gated-execution.md) | Appliance authentication, discovery, evidence and gated execution | 2026-10-03 | Accepted |
| [ADR-0023](0023-guided-lab-handoff-with-one-time-bundle-tokens.md) | Guided-lab handoff with one-time bundle tokens | 2026-10-03 | Accepted |
| [ADR-0024](0024-single-executable-cli-telemetry-and-organizational-overlay.md) | Single-executable CLI, opt-in aggregate telemetry, and the owner's organizational overlay | 2026-10-03 | Accepted |
| [ADR-0025](0025-lighthouse-aware-scopes-postgres-entra-auth-and-appliance-web.md) | Lighthouse-aware scopes, PostgreSQL Entra authentication, and the appliance web UI | 2026-10-03 | Accepted |
| [ADR-0026](0026-worker-for-long-running-operations-compiled-tailwind-and-browser-e2e.md) | Worker for long-running operations, compiled Tailwind, and browser e2e | 2026-10-03 | Accepted |
| [ADR-0027](0027-two-public-repositories-app-and-addon.md) | Two public repositories — `_App` (appliance) and `_Addon` (lab, UI package, core) | 2026-10-04 | Accepted; repository table replaced by [ADR-0028](0028-appliance-upstream-web-front-downstream.md) |
| [ADR-0028](0028-appliance-upstream-web-front-downstream.md) | The appliance is the upstream product; the web-front edition consumes published packages | 2026-10-04 | Accepted; the website consequence replaced by [ADR-0030](0030-web-front-edition-runs-as-a-site-pane.md) |
| [ADR-0029](0029-node-26-runtime-floor.md) | Node 26 is the runtime floor for both repositories | 2026-10-04 | Accepted |
| [ADR-0030](0030-web-front-edition-runs-as-a-site-pane.md) | The web-front edition runs as a site pane | 2026-10-10 | Accepted |
| [ADR-0031](0031-appliance-requires-an-entra-app-role-and-fails-closed.md) | The appliance requires an Entra app role and fails closed without one | 2026-10-25 | Accepted (owner decision 2026-10-25) |
| [ADR-0032](0032-appliance-subnet-firewalls-and-opt-in-database-hardening.md) | Appliance subnet firewalls, and database hardening that costs money stays opt-in | 2026-10-25 | Accepted, except the Container Apps subnet firewall, which is provisional |
| [ADR-0033](0033-cors-exact-origin-allow-list.md) | The appliance API allows cross-origin browser calls only from an exact-match allow-list | 2026-10-25 | Accepted |
| [ADR-0034](0034-release-pipeline-one-release-job.md) | One job creates the release; permissions per job; attested SBOMs; the tag guards everything | 2026-10-25 | Accepted |
| [ADR-0035](0035-build-provenance-attached-to-the-release.md) | The build provenance is attached to the release as a file | 2026-11-23 | Accepted |
