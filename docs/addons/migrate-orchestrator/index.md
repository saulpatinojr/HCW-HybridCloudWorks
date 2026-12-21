# MigrateOrchestrator add-on

**MigrateOrchestrator** answers the first question of every Azure migration: for each resource, how does it move? An
ARM move, Resource Mover, Azure Migrate, a database mechanism, recreate and move the data separately, or retain,
retire, replace or redesign, each answer with its evidence, a confidence band, prerequisites, risks, validation and
rollback steps, and example Terraform, scripts and runbooks. "Unsupported" is never the final answer. The full
[MigrateOrchestrator App](../../apps/migrate-orchestrator/index.md) works from a live, signed-in view of the estate.
This add-on is its **lab edition**, behind
[hybridcloudworks.com/tools/migration](https://hybridcloudworks.com/tools/migration), working on the inventory file
the Azure portal exports.

!!! tip "Looking for the full product?"
    The [MigrateOrchestrator App documentation](../../apps/migrate-orchestrator/index.md) covers the engine, the
    rules, the `amo` command-line tool and the Azure appliance: how it decides, its agents and rule coverage, and how
    to deploy and release it.

![The Migration Explorer pane after a run on the built-in sample: summary tiles, a notice that only an exported inventory was analysed and no Azure tenant was accessed, the "Download output bundle" and "Delete my data now" buttons, and the first rows of the resources table.](assets/migration-sample-result.png)

## What the App does for an architect

Working out a migration path resource by resource is slow, and the answer is only as good as the person's memory of
which service supports which move. The App puts that knowledge in data: versioned rules sourced from Microsoft Learn,
each with its provenance, applied by deterministic code. The rules decide the path, never an AI model
([ADR-0003](../../apps/migrate-orchestrator/decisions/0003-deterministic-rules-decide-llms-never-decide.md)). The appliance edition signs people in with Microsoft Entra ID, reads the estate through Resource Graph and
Resource Mover, and is read-only by default: planning and anything beyond it need an Entra app role and pass a human
approval gate.

## Why there is a lab edition

Before you let any tool sign in to a tenant, you want to see whether its answers are any good. The lab edition takes
the `resources.csv` the Azure portal exports (*All resources*, *Export to CSV*), answers a few optional questions, and
shows the plan, resource by resource, with the same engine and rules the App runs. Or press the built-in sample.

An inventory alone cannot prove much, so the lab caps every confidence score at **0.74**: inventory-only evidence
never yields high confidence. The appliance can go higher because it reads the live estate as a signed-in user.

The lab edition has **no cloud connection by design**: it cannot construct an Azure provider and cannot run anything.
The Azure clients are never published in the packages it installs. It is a lab, not for production, and the
bundle it produces says so in `LAB-NOT-FOR-PRODUCTION.md` (named `DEMO-NOT-FOR-PRODUCTION.md` until the App release that renames the edition reaches the lab).

## Lab edition vs full App

| | Lab edition (this add-on) | Full App |
| --- | --- | --- |
| Where it runs | The website's lab host, shown in a frame at `/tools/migration` | The `amo` command-line tool on your computer, or the appliance on Azure Container Apps (`img-mo-appliance-app`) |
| Input | The portal's `resources.csv`, plus optional answers | A signed-in, live read of the estate through Resource Graph |
| Sign-in | None | Microsoft Entra ID; every call except health and the agent list needs a token that carries an app role |
| Confidence | Capped at 0.74 | The same cap for inventory-only evidence; a signed-in read can go higher |
| Can it act? | No. Terraform, scripts and runbooks are examples to read | Read-only by default; planning and execution levels sit behind app roles and an approval gate |
| Results | In memory, shown only to your browser, deleted after two hours or on request | Kept in the appliance's PostgreSQL database |
| Status | Not production | Not production; never run against a live tenant |

The engine and the rules are not written in the add-on. They come from the App as two released packages,
`@hybridcloudworks/migration-core` and `@hybridcloudworks/migration-ui`, the tarballs attached to one App release and
pinned by address and integrity hash. The add-on's `core-update.yml` workflow tests each new release and opens the pull
request that adopts it.

## The lab's limits

<div class="grid cards" markdown>

-   **5 MB**

    ---

    The largest CSV you can upload.

-   **5,000 rows**

    ---

    The most resources one inventory may hold.

-   **2 hours**

    ---

    How long a result lives before it is deleted. You can delete it sooner.

-   **0.74**

    ---

    The highest confidence an inventory-only answer can reach.

-   **10 uploads per 10 minutes**

    ---

    Per visitor, after a human verification check.

-   **2 at once**

    ---

    Assessments running at the same moment.

</div>

The upload limits come from the engine's `API_LIMITS`; the rate and concurrency defaults are in the add-on's
[`config.ts`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/apps/lab-api/src/config.ts).

## The pages in this section

| Page | What it is for |
| --- | --- |
| [Site routes and names](routes.md) | Every name the website and the lab host use for this add-on: the site route, the add-on's address, the status route, the app setting, the container and the vault key |
| [Lab host deployment](lab-host.md) | How the add-on runs on the hybridcloudworks.com lab host: the image, the settings, the owner's one-time steps, releasing, health, logs and rollback |
| [Guided lab (Coder)](coder.md) | The optional browser lab a visitor could open with their results (built, not switched on) |
| [Operations runbook](operations.md) | Day-to-day commands for the running container: health, logs, restart, upgrade, rollback and the off switches |
| [Threat model](threat-model.md) | What the add-on protects, what could go wrong, and the control for each |
| [User guide](user-guide.md) | What a visitor does in the explorer, step by step |
| [Output bundle](output-bundle.md) | What is inside the zip a visitor downloads |
| [Decision records](decision-log.md) | The decisions that shape this edition, which live in the log it shares with the App |
| [MigrateOrchestrator App: lab edition](../../apps/migrate-orchestrator/lab-edition.md) | The App's own page about this add-on |

The Azure appliance is the App's, not this add-on's. Its deployment guide is
[Appliance deployment](../../apps/migrate-orchestrator/appliance-deployment.md); the boundary between the two editions
is recorded in
[ADR-0008](../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md)
and [ADR-0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md).

## What stays in the repository, and why

The code is in [saulpatinojr/HCW-MigrateOrchestrator_AddOn](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn),
which keeps no documentation folder (owner decisions of 2026-12-20 and 2026-12-21). A check there,
`scripts/check-docs-location.mjs`, run by `npm test`, fails the build if documentation comes back under `docs/`. A few
files are read by a test, a workflow or the people working on the code every day, so they stay in the repository.
Each has one home only; this site links to it rather than copying it.

| File | Why it stays |
| --- | --- |
| [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/INTEGRATION.md) | The integration guide: how the website frames the add-on as a pane (the catalogue row, the status read, the sandbox, the messages the pane sends, human verification, the settings, what a release hands the site). A weekly workflow compares the catalogue row pasted in it with the website's real one, so it has to be in the repository. It was `docs/website-integration/integration-guide.md` until 2026-12-21 |
| [`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/UPSTREAM.md) | The running note of what changed in the App and whether it reaches this edition. Anyone bumping the engine reads it first, and the App's working agreement asks for an entry there. It was `docs/whats-new-upstream.md` |
| [`apps/lab-api/openapi.yaml`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/apps/lab-api/openapi.yaml) | The API contract behind the pane. A test holds it and the code to each other in both directions. It was `docs/api/openapi.yaml` |
| [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/VALIDATION.md) and [`CHANGELOG.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/CHANGELOG.md) | What was run and what was not, the known limitations, and what changed in each version |
