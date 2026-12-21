# MigrateOrchestrator App

Every Azure move I planned started with the same week of reading: which
resource types can move, which tool moves them, and what breaks when they
do. I wanted that reading done once, written down as rules with their
Microsoft Learn sources, and applied the same way to every estate. So I
built MigrateOrchestrator.

MigrateOrchestrator looks at a list of Azure resources and says, resource by
resource, whether each one can be moved (to another resource group,
subscription, region or tenant), which tool to use, what has to be prepared
first and how sure it is. Every answer comes from a rule backed by Microsoft
Learn, never from a guess. For an Azure architect that means a migration
plan you can defend: a decision per resource across infrastructure,
configuration, identity and data, move waves, the dependencies that tie
resources together, and a bundle of reports, Terraform scaffolding,
dry-run scripts and runbooks to start from. This section is the long-form
documentation for the **App**, the repository
[saulpatinojr/HCW-MigrateOrchestrator_App](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App).
The latest release is `v0.4.3` (2026-11-23).

!!! tip "Try it without an Azure subscription"
    The [lab edition](lab-edition.md) runs the same engine on the website:
    upload a `resources.csv` export and get the plan back, with no cloud
    connection at all.

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the App repositories keep no wiki
    and no documentation folder of their own: "the wiki does not exist
    anymore and /docs should not [be] documentation". Their long-form
    documentation lives on this site instead. The App repository keeps only
    working files at its root (`README.md`, `CHANGELOG.md`, `WORKING-PLAN.md`,
    `VALIDATION.md`, `REQUIREMENTS.md` and a few others), and its
    [`check-docs-location.mjs`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/scripts/check-docs-location.mjs)
    check fails the build if Markdown comes back under `docs/`. The decision
    is in the [decision log](decision-log.md).

## Two repositories, one engine

MigrateOrchestrator comes in two editions that share one engine.

| | Appliance (the App) | Lab edition (the AddOn) |
| --- | --- | --- |
| Repository | [HCW-MigrateOrchestrator_App](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App) | [HCW-MigrateOrchestrator_AddOn](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn) |
| Who runs it | Deployed into a client's own Azure subscription as Azure Container Apps | Runs on the lab host and is shown at [hybridcloudworks.com/tools/migration](https://hybridcloudworks.com/tools/migration) |
| How it sees Azure | Signs people in with Microsoft Entra ID and reads Azure Resource Graph (Azure's query service over every resource) under a managed identity (an Azure identity with no password to keep) | Never: a visitor uploads a `resources.csv` export, and the code cannot even build an Azure connection |
| What it may do | Plan, and run Azure Resource Mover steps only with a recorded approval ([ADR-0031](decisions/0031-appliance-requires-an-entra-app-role-and-fails-closed.md)); not yet tested against a real tenant | Plan only |
| Where results live | A PostgreSQL database that its Terraform creates ([Appliance deployment](appliance-deployment.md)) | In memory, for at most 120 minutes |

The **engine** (the packages under `packages/`, the rules under `rules/` and
the `amo` command-line tool) is written and released in the App repository.
Each release attaches two package files, `@hybridcloudworks/migration-core`
and `@hybridcloudworks/migration-ui`, and the AddOn installs those exact
files, pinned by address and checksum. Engine changes are made in the App
first and then adopted by the AddOn, never the other way round
([ADR-0028](decisions/0028-appliance-upstream-web-front-downstream.md)).

The App's [README](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/README.md)
is the quick start. Its "not production" labels still apply.

## The pages in this section

How it works:

- [Lab edition](lab-edition.md): the small version on the website, and how
  it relates to this App.
- [Architecture overview](architecture-overview.md): how a resource list
  flows through the engine, and the main ideas behind it.
- [Editions](editions.md): the appliance and the lab edition side by side.
- [Cross-tenant migration](cross-tenant.md): what changes when resources
  move to another Microsoft Entra tenant.
- [Agents](agents.md): the 19 migration agents, what each may and may not
  do. Generated from the code.
- [Rules](rules.md): how the move rules are written, sourced from
  Microsoft Learn, checked and rolled back.
- [Rules coverage](rules-coverage.md): which Azure resource types have a
  rule today. Generated from the rules.

Running it:

- [Appliance deployment](appliance-deployment.md): deploying the appliance
  into an Azure subscription with Terraform, its sign-in and roles, its
  network rules and what has been tested live. That guide is the full,
  experimental template. A smaller `appliance-project` profile (a read-only
  appliance in one subscription) is planned as Phase 4 of the App's
  [`WORKING-PLAN.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/WORKING-PLAN.md#phase-4--deploy-a-small-read-only-azure-appliance)
  and has not started.
- The lab edition (the upload-only explorer on the lab host, and the Coder
  guided lab) is deployed from the AddOn, not from here: see the AddOn's
  [lab-host deployment](../../addons/migrate-orchestrator/lab-host.md)
  page in the Add-ons section.
- [Azure Marketplace evaluation](marketplace-evaluation.md): whether and how
  the appliance could be listed.

Releasing it:

- [Release runbook](release.md): the owner's steps for cutting a release,
  the dry run that publishes nothing, and what to do when a step fails.
- [Docker Hub image publishing](docker-hub.md): how the appliance image
  reaches Docker Hub.
- [npm publishing](npm-publishing.md): the paused one-time npm set-up.
- [OpenSSF Best Practices answers](openssf-best-practices.md): the answer
  sheet behind the project's passing badge.

Decisions:

- [Decision log](decision-log.md): the owner's decisions, newest first.
- [Decision records](decisions/index.md): ADR-0001 to ADR-0035, the
  numbered architecture decision records (ADRs) shared by the App and the
  AddOn.

### History

Records kept for where things came from. They describe the state of the
repository when they were written and are not updated.

- [Existing-files review](history/existing-files-review.md): what was found
  and installed when the repository was set up on 2026-10-03.
- [Review pack validation report](history/review-pack-validation-report.md)
  and [agent and skill pack authoring prompt](history/agent-skill-pack-authoring-prompt.md):
  where the GitHub Copilot review pack under `.github/` came from.

## What stays in the App repository

Some files are read by tests or scripts, so they stay with the code:

- [`REQUIREMENTS.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/REQUIREMENTS.md):
  the requirement ledger and the traceability matrix. Tests check that
  every repository path they name still exists.
- [`WORKING-PLAN.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/WORKING-PLAN.md):
  the phased plan and its open boxes.
- [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/VALIDATION.md):
  what was run and what was not, change by change.
- [`CHANGELOG.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/CHANGELOG.md):
  finished work and releases.

The two generated pages here ([Agents](agents.md) and
[Rules coverage](rules-coverage.md)) are written by scripts in the App. To
refresh one, run the script from a clone of the App and point it at this
folder in a clone of the website repository, then open a pull request in the
website repository (bash, run from the App folder, with the website clone
beside it):

```bash
node scripts/generate-agent-docs.mjs --out ../HCW-HybridCloudWorks/docs/apps/migrate-orchestrator/agents.md && node scripts/generate-rules-coverage.mjs --out ../HCW-HybridCloudWorks/docs/apps/migrate-orchestrator/rules-coverage.md
```

Run `npm ci && npm run build` in the App first, because the scripts read the
built packages.

## Related pages on this site

- [Migration](../../architecture/app-to-addon/migration.md) in the
  App-to-AddOn program: how the website frames the lab edition, its image
  pin on the lab host and its row in the site's tool catalogue. These pages
  do not repeat it.
- [App-to-AddOn program](../../architecture/app-to-addon/README.md): the plan
  that split each tool into an App and an AddOn.
- [AddOn integration standard](../../standards/addon-integration-standard.md):
  the rules every AddOn follows (health check, pane messages, limits).

## Where the work is tracked

- Plan and open items: the App's
  [WORKING-PLAN.md](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/WORKING-PLAN.md)
  and its [issues](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/issues).
- Finished work and releases: the App's
  [CHANGELOG.md](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/CHANGELOG.md)
  and its [releases page](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/releases).
- What reaches the lab edition from the App: the AddOn's
  [UPSTREAM.md](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/UPSTREAM.md).
- The lab edition's own documentation (website routes, lab host, threat
  model, user guide, output bundle): the
  [MigrateOrchestrator add-on pages](../../addons/migrate-orchestrator/index.md)
  in the Add-ons section of this site.
