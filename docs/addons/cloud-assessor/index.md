# Cloud Assessor AddOn

The Cloud Assessor AddOn is the **lab edition** of the Cloud Assessor. A
visitor to
[hybridcloudworks.com/tools/cloud-assessment](https://hybridcloudworks.com/tools/cloud-assessment)
uploads an export of their Azure resources (a Resource Graph export: a file
listing each resource and its settings), and the AddOn scores it against a
catalogue of cost, resilience and Zero Trust criteria. It never connects to
Azure, never asks for a password, keeps the upload in memory only and
forgets it after two hours. This section is the long-form documentation for
the repository
[saulpatinojr/HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn).

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the repositories keep no wiki and no
    documentation folder of their own: "the wiki does not exist anymore and
    /docs should not [be] documentation". The Apps moved that day, and on
    2026-12-21 the owner approved moving the AddOns' own documentation the same
    way. The AddOn repository now keeps only the Markdown its code, its
    workflows or GitHub itself reads (its `README.md`, `CHANGELOG.md`,
    `VALIDATION.md`, `UPSTREAM.md`, `INTEGRATION.md` and a few files GitHub
    reads), and its
    [`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/scripts/check-docs-governance.py)
    check holds it to that. The decision is in the
    [decision log](decision-log.md).

## How it fits with the App

The assessment engine (`cloud-assessor-core`: the part that reads
resources, checks them against the criteria and scores the result) is
written and released in the App repository,
[HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App).
Each App release attaches the engine as a wheel (a ready-to-install Python
package), and this AddOn installs that exact file, pinned by its address and
its checksum. Engine and criteria changes are made in the App first and
reach the AddOn through a pull request that the AddOn's `core-update.yml`
workflow opens. The App's pages are in the
[Cloud Assessor App](../../apps/cloud-assessor/index.md) section of this
site.

## Pages in this section

For a visitor or a reviewer:

- [User guide](user-guide.md): how to make the export, what the pane does,
  and what an export cannot show.
- [Output bundle](output-bundle.md): the four files a visitor downloads.
- [Criteria catalog](criteria-catalog.md): every criterion the engine
  checks, generated from the engine the AddOn pins.
- [Threat model](threat-model.md): what is protected, from what, and how.

For whoever runs it:

- [Website integration](website-integration.md): how the website frames the
  AddOn, and the one site route.
- [Lab-host deployment](lab-host.md): how the website's lab host runs the
  container, its settings, and the owner's one-time steps.
- [Operations runbook](operations-runbook.md): health, logs, restarts,
  keeping the base image current, adopting an engine release by hand, and
  releasing a version.
- [The Azure appliance](appliance.md): why the appliance is not deployed
  from here, and why the lab image refuses to start where Azure offers an
  identity.

Decisions:

- [Decision log](decision-log.md): the owner's decisions about the AddOn
  and the list of its decision records.

## What stays in the AddOn repository

These files are read by code, workflows or agents, so they stay in the
repository rather than on this site:

| File | Why it stays |
| --- | --- |
| [`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/UPSTREAM.md) | The working log of what the App released and what reaches the AddOn. Agents read it before changing behaviour, and whoever adopts an engine release adds an entry. It was `docs/whats-new-upstream.md` until 2026-12-21. |
| [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/INTEGRATION.md) | The website integration guide. The weekly `guide-drift.yml` check reads the catalogue row pasted in it and compares it with the website, so it must stay in the repository. It was `docs/website-integration/integration-guide.md` until 2026-12-21. |
| [`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/api/openapi.yaml) | The API contract. A contract test checks it against the code in both directions. |
| [`.github/assets/cloud-assessment-sample-result.png`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/.github/assets/cloud-assessment-sample-result.png) | The screenshot the repository's `README.md` shows. |
| [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/VALIDATION.md) | What each change ran, what it did not run, and the known limitations. |

## Related pages on this site

- [Cloud assessment](../../architecture/app-to-addon/cloud-assessment.md) in
  the App-to-AddOn program: the website's side of this AddOn.
- [AddOn integration standard](../../standards/addon-integration-standard.md):
  the rules every add-on follows.
- [Add-on guide drift runbook](../../runbooks/addon-guide-drift.md): the
  check that compares `INTEGRATION.md` with the website.
