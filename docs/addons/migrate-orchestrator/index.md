# MigrateOrchestrator AddOn

The MigrateOrchestrator AddOn is the **lab edition** of MigrateOrchestrator: the
small web application a visitor uses at
[hybridcloudworks.com/tools/migration](https://hybridcloudworks.com/tools/migration).
A visitor uploads the `resources.csv` file the Azure portal exports
(*All resources → Export to CSV*), answers a few optional questions, and gets
back, resource by resource, how each one would move, with evidence, confidence,
prerequisites, risks and example Terraform, scripts and runbooks. It never
touches Azure, never asks for credentials and cannot run anything; an upload is
held in memory only and is gone after two hours.

The code is in the repository
[saulpatinojr/HCW-MigrateOrchestrator_AddOn](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn).
The engine and the rules it runs are not written there: they come from the
[MigrateOrchestrator App](../../apps/migrate-orchestrator/index.md) as two
released packages (`@hybridcloudworks/migration-core` and
`@hybridcloudworks/migration-ui`).

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the HCW repositories keep no wiki and
    no documentation folder of their own: "the wiki does not exist anymore and
    /docs should not [be] documentation". On 2026-12-21 the owner approved
    moving the AddOns' own documentation too, so the pages that were in the
    AddOn's `docs/` folder are now in this section. A check in the AddOn
    (`scripts/check-docs-location.mjs`, run by `npm test`) fails the build if
    documentation comes back under `docs/` or a `wiki/` folder appears.

## The pages in this section

| Page | What it is for |
| --- | --- |
| [Site routes and names](routes.md) | Every name the website and the lab host use for this AddOn: the site route, the AddOn's address, the status route, the app setting, the container and the vault key |
| [Lab host deployment](lab-host.md) | How the AddOn runs on the hybridcloudworks.com lab host: the image, the settings, the owner's one-time steps, releasing, health, logs and rollback |
| [Guided lab (Coder)](coder.md) | The optional browser lab a visitor could open with their results (built, not switched on) |
| [Operations runbook](operations.md) | Day-to-day commands for the running container: health, logs, restart, upgrade, rollback and the off switches |
| [Threat model](threat-model.md) | What the AddOn protects, what could go wrong, and the control for each |
| [User guide](user-guide.md) | What a visitor does in the explorer, step by step |
| [Output bundle](output-bundle.md) | What is inside the zip a visitor downloads |
| [Decision records](decision-log.md) | The decisions that shape this edition, which live in the log it shares with the App |

The Azure appliance (the edition that signs people in and reads their Azure
estate) is the App's, not this AddOn's. Its deployment guide is
[Appliance deployment](../../apps/migrate-orchestrator/appliance-deployment.md);
this AddOn is the upload-only, in-memory edition and has no cloud connection or
way to run anything, by design
([ADR-0008](../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md),
[ADR-0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md)).

## What stays in the repository, and why

A few files are read by a test, a workflow or the people working on the code
every day, so they stay in the AddOn repository rather than here. Each has one
home only; this site links to it rather than copying it.

| File | Why it stays |
| --- | --- |
| [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/INTEGRATION.md) | The integration guide: how the website frames the AddOn as a pane (the catalogue row, the status read, the sandbox, the messages the pane sends, human verification, the settings, what a release hands the site). A weekly workflow compares the catalogue row pasted in it with the website's real one, so it has to be in the repository. It was `docs/website-integration/integration-guide.md` until 2026-12-21 |
| [`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/UPSTREAM.md) | The running note of what changed in the App and whether it reaches this edition. Anyone bumping the engine reads it first, and the App's working agreement asks for an entry there. It was `docs/whats-new-upstream.md` |
| [`apps/lab-api/openapi.yaml`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/apps/lab-api/openapi.yaml) | The API contract behind the pane. A test holds it and the code to each other in both directions. It was `docs/api/openapi.yaml` |
| [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/VALIDATION.md) and [`CHANGELOG.md`](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/blob/main/CHANGELOG.md) | What was run and what was not, the known limitations, and what changed in each version |

The three new paths above exist on `main` once the pull request that moved the
documentation is merged.
