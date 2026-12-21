# Lab edition

The website carries a small **lab edition** of MigrateOrchestrator, the
[MigrateOrchestrator add-on](../../addons/migrate-orchestrator/index.md). Anyone can try it at
[hybridcloudworks.com/tools/migration](https://hybridcloudworks.com/tools/migration), with no Azure access and nothing
to install.

## What it is

The lab edition runs this App's engine and rules, installed as the two packages each App release attaches
(`@hybridcloudworks/migration-core` and `@hybridcloudworks/migration-ui`), pinned by address and integrity hash. A
visitor uploads the `resources.csv` the Azure portal exports (*All resources*, *Export to CSV*), answers a few
optional questions, and gets back, resource by resource, how each one would move, with evidence, confidence,
prerequisites, risks and example Terraform, scripts and runbooks in a downloadable bundle.

## What it cannot do

- **It cannot reach Azure or run anything.** The Azure clients (`azure-auth`, `azure-arm` and `azure-execution`) are
  never published in the packages it installs, so it cannot construct an Azure provider
  ([ADR-0008](decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md)).
- **Its confidence is capped at 0.74.** An inventory alone cannot prove much, so no answer from it reaches high
  confidence. The appliance, signed in to the estate, can go higher.
- **It keeps nothing.** An upload lives in memory for two hours (or until the visitor deletes it) and is never
  written to disk
  ([ADR-0011](decisions/0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md)).
- **It has hard limits**: 5 MB and 5,000 rows per upload, 10 uploads per visitor every 10 minutes, 2 assessments at
  once.
- **It is not production.** Its bundle carries `DEMO-NOT-FOR-PRODUCTION.md`, and its Terraform is illustrative
  scaffolding
  ([ADR-0012](decisions/0012-terraform-generation-is-illustrative-scaffolding-never-production-ready.md)).

How the two editions were split is recorded in
[ADR-0028](decisions/0028-appliance-upstream-web-front-downstream.md) and
[ADR-0030](decisions/0030-web-front-edition-runs-as-a-site-pane.md). The lab edition's own routes, deployment,
runbook, threat model, user guide and output bundle are in the
[MigrateOrchestrator add-on](../../addons/migrate-orchestrator/index.md) section.
