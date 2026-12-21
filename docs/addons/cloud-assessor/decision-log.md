# Decision log

The owner's decisions about the Cloud Assessor AddOn, newest first, with the
date each was made, followed by the list of the AddOn's own decision records
(an ADR, short for architecture decision record, is a short page that writes
down one choice and why it was made). Each row links to where the decision
is written down in full; when this page and that record disagree, the record
wins. Decisions about the engine and the appliance are the App's, in the
[Cloud Assessor App decision log](../../apps/cloud-assessor/decision-log.md).

## Owner decisions

| Date | Decision | Where it is recorded |
| --- | --- | --- |
| 2026-12-21 | **The AddOn's documentation moves to this site.** Following the owner's decision of 2026-12-20 for the Apps ("the wiki does not exist anymore and /docs should not [be] documentation. update https://docs.hybridcloudworks.com/"), the owner approved on 2026-12-21 moving the AddOns' own documentation too. The guide pages, the generated criteria catalog and the AddOn's decision records moved here; new decision records are written in this section. The AddOn keeps no prose under `docs/`: the working log of upstream changes became `UPSTREAM.md` at the repository's root, the integration guide (which a check reads) became `INTEGRATION.md`, and the API contract and the README's screenshot moved to `api/` and `.github/assets/`. The three decision records the AddOn had copied from the MigrateOrchestrator App (ADR-0008, ADR-0011 and ADR-0028) were not copied again: they are linked below. | This page; the AddOn's `CHANGELOG.md` |
| 2026-11-14 | **Python 3.15.2 is the minimum**, as for every Hybrid Cloud Works Python repository. | The AddOn's `CHANGELOG.md` |
| 2026-10-31 | **The engine-update pull request merges on its own checks, not on the compatibility label** ([pull request 68](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/pull/68)). The decision in item 3 of [ADR-0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md) (updates flow downstream "if compatible") stands; how it is enforced changed. The `compatible` / `needs-adaptation` label comes from the bump job, which runs the new upstream code, so it is not trusted and no longer turns auto-merge on. With `CORE_AUTOMERGE=true`, auto-merge is turned on for every bump pull request, and GitHub merges only a bump whose required checks pass on that pull request; auto-merge waits for them. The required checks are that independent gate: they cover the compatibility check's suites and the repository's other required checks, and they run again on the pull request itself. A bump that really breaks this edition fails them and does not merge until it is fixed. The label can also say `needs-adaptation` after a one-off failure in the bump job (its compatibility step is allowed to fail), and such a bump merges once its own checks pass; select **Disable auto-merge** on the pull request to hold one. | This note was kept at the top of the AddOn's copy of ADR-0028 until 2026-12-21; the AddOn's `core-update.yml` header |
| 2026-10-26 | **The engine-update workflow's GitHub App key stays a repository secret**; the stronger options (an environment limited to `main`, or a separate App installation per repository) can be reopened if the key is ever suspected leaked ([HCW-HybridCloudWorks#1410](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1410)). | The AddOn's `VALIDATION.md` |
| 2026-10-25 | **The licence is MIT and the repository is public**, as decided upstream (R-003 in the App's `REVIEW.md`). | The AddOn's `NOTICE` and `CHANGELOG.md` |
| 2026-10-24 | **The website grants the pane `downloads` and `clipboard-write`, and nothing else** (website issues #1353 and #1354, merged in #1359). | [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/INTEGRATION.md), "Sandbox and capabilities" |
| 2026-10-10 | **The first three decision records are accepted:** the lab edition is upload-only and the engine is seeded here and handed upstream; one shared skeleton across the Python AddOns, with no shared package yet; the lab edition runs on the lab host and the appliance on Azure Container Apps. | [0001](decisions/0001-lab-edition-upload-only-and-python-engine-seed.md), [0002](decisions/0002-shared-addon-skeleton-no-kit-yet.md), [0003](decisions/0003-lab-edition-on-the-lab-host-appliance-on-container-apps.md) |

## Decision records

One page per decision, numbered in order. Copy the
[template](decisions/template.md) to write a new one; the **next number is
0004**. A decision that replaces an earlier one sets the earlier record's
status to **Superseded by NNNN** rather than editing its content.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](decisions/0001-lab-edition-upload-only-and-python-engine-seed.md) | The lab edition is upload-only; the Python engine is seeded here and handed upstream | Accepted, 2026-10-10 |
| [0002](decisions/0002-shared-addon-skeleton-no-kit-yet.md) | One shared AddOn skeleton convention across the Python AddOns; no `hcw-addon-kit` package yet | Accepted, 2026-10-10 |
| [0003](decisions/0003-lab-edition-on-the-lab-host-appliance-on-container-apps.md) | The lab edition runs on the lab host; the appliance on Azure Container Apps | Accepted, 2026-10-10 |

## Upstream decisions that apply by analogy

The AddOn used to keep copies of three decision records of the
MigrateOrchestrator App, because they shape this pair the same way. The
copies were identical to the records, which are now on this site, so they
were not moved; read them there:

| ADR | Title |
| --- | --- |
| [0008](../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md) | Hard edition boundary: the demo cannot construct an Azure provider |
| [0011](../../apps/migrate-orchestrator/decisions/0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md) | Uploads are never persisted; every conclusion carries an evidence state |
| [0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md) | Appliance upstream, web-front edition downstream |
