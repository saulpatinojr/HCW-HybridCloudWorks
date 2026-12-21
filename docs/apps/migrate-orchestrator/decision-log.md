# Decision log

The owner's decisions about MigrateOrchestrator, newest first, with the date
each was made. This page is the short list. The full reasoning is in the
[decision records](decisions/index.md) (the numbered ADRs) and in the App's
[WORKING-PLAN.md](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/WORKING-PLAN.md)
and
[CHANGELOG.md](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/blob/main/CHANGELOG.md).
When this page and a record disagree, the record wins.

The decision records are shared by the App and the AddOn, so a decision
here can apply to both repositories.

## Decisions of 2026-12-20

| Decision | What it means |
| --- | --- |
| **The wiki is retired, and `docs/` is not for documentation.** | In the owner's words: "the wiki does not exist anymore and /docs should not [be] documentation. update https://docs.hybridcloudworks.com/". The App's long-form documentation and its decision records moved to this section on 2026-12-20. The requirement ledger and traceability matrix, which tests read, moved to the App's root as `REQUIREMENTS.md`. New decision records are written on this site ([how](decisions/index.md)). The same decision moved the Cloud Assessor App first ([its decision log](../cloud-assessor/decision-log.md)). |
| **The repositories stay under `saulpatinojr`.** | Moving the App and the AddOn to the `HybridCloudWorks` GitHub organization was declined. Package and image names follow the actual owner, as [ADR-0027](decisions/0027-two-public-repositories-app-and-addon.md) already said. |
| **The hardened release pipeline is done.** | The box for the release pipeline of [ADR-0034](decisions/0034-release-pipeline-one-release-job.md) is ticked in the working plan, because its dry run and the `v0.4.0` and `v0.4.1` releases passed. |
| **npm publishing stays paused.** | The two packages keep shipping as files attached to each GitHub Release, pinned by the AddOn by address and checksum ([ADR-0030](decisions/0030-web-front-edition-runs-as-a-site-pane.md)), until the owner reopens it. The set-up steps wait in [npm publishing](npm-publishing.md). |

## Earlier decisions

| Date | Where | Decision |
| --- | --- | --- |
| 2026-11-23 | [ADR-0035](decisions/0035-build-provenance-attached-to-the-release.md) | **Each release carries its build provenance as a file** (the owner's answer "apps: files" to the site's [ADR 0044](../../decisions/0044-signed-releases.md)). A release gains `amo-<version>.intoto.jsonl`, so anyone can check where the files were built without asking GitHub. |
| 2026-11-14 | [ADR-0016](decisions/0016-mit-license.md) | **`NOTICE` states the MIT licence without the old "may change before publication" caveat.** The licence itself is unchanged. |
| 2026-10-25 | [ADR-0033](decisions/0033-cors-exact-origin-allow-list.md) | **The appliance API accepts browser calls from other sites only from an exact list of origins** (`AMO_ALLOWED_ORIGINS`, empty by default, no wildcard, no cookies). Row C3 of [HCW-HybridCloudWorks#1373](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1373). |
| 2026-10-25 | [ADR-0031](decisions/0031-appliance-requires-an-entra-app-role-and-fails-closed.md) | **A signed-in person needs an app role, or the appliance refuses them.** A lowest role, `Migration.Read`, was added, and Entra "assignment required" is turned on. The same day the owner decided that **an approval only counts when someone other than the person executing recorded it** (two-person approval; one operator alone can opt out with `AMO_ALLOW_SELF_APPROVAL`). |
| 2026-10-25 | [ADR-0032](decisions/0032-appliance-subnet-firewalls-and-opt-in-database-hardening.md) | **The Container Apps environment is a workload-profile environment** (the owner answered "workload" on [issue 82](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/issues/82)). Not an owner decision yet: geo-redundant database backup, which costs money, is a variable that stays off by default until the owner chooses before the first apply (section 3 of the record). |
| 2026-10-25 | (CHANGELOG) | **The appliance image is named `docker.io/hybridcloudworks/img-mo-appliance-app`**, following the owner's convention `img-<short name>-<job>-<type>`. |
| 2026-10-24 | (CHANGELOG) | **The repositories were renamed** to `HCW-MigrateOrchestrator_App` and `HCW-MigrateOrchestrator_AddOn` (from `HCW-AzMigrateOrchestrator_App` and `HCW-AzMigrateOrchestrator_Addon`). GitHub redirects the old addresses. |
| 2026-10-10 | [ADR-0030](decisions/0030-web-front-edition-runs-as-a-site-pane.md) | **The website frames the lab edition as a pane** at `/tools/migration` instead of installing the UI package from npm (the owner generalised the pane model for every AddOn on 2026-10-09). The same day the appliance image moved from GitHub's registry to Docker Hub. |
| 2026-10-04 | [ADR-0029](decisions/0029-node-26-runtime-floor.md) | **Node 26 is the runtime floor** for both repositories. |
| 2026-10-04 | [ADR-0028](decisions/0028-appliance-upstream-web-front-downstream.md) | **The appliance is the upstream product.** The engine lives with the appliance in the App; the AddOn consumes released packages. |
| 2026-10-04 | [ADR-0027](decisions/0027-two-public-repositories-app-and-addon.md) | **Two public repositories**, split at first publication, both under the personal account `saulpatinojr`. |
| 2026-10-03 | [ADR-0016](decisions/0016-mit-license.md) | **MIT licence**, with a `NOTICE` crediting Microsoft documentation as the rule source. |
