# Cloud Crawler AddOn

Cloud Crawler compares two things: **what is built** (an export of Azure resources, or a Terraform state or plan) and
**what was decided** (an architecture decision, written as claims a program can check). It says, resource by
resource, where the two agree and where they have drifted apart. This section is the long-form documentation for the
**AddOn**, the lab edition that the website shows at
[`/tools/cloud-crawler`](https://hybridcloudworks.com/tools/cloud-crawler), built from the repository
[saulpatinojr/HCW-CloudCrawler_AddOn](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn).

!!! note "Why these pages live here"
    On 2026-12-20 the owner decided that a repository's `docs/` folder is not the place for documentation: "the
    wiki does not exist anymore and /docs should not [be] documentation". The App repositories moved first (the
    [Cloud Crawler App](../../apps/cloud-crawler/index.md) section). On 2026-12-21 the owner approved moving the
    add-ons' own documentation the same way, so the AddOn's guide pages and its decision records are now here and
    nowhere else. The AddOn repository keeps its Markdown to a short list of files, and its
    `scripts/check-docs-governance.py` check holds it to that (see "What stays in the repository" below).

!!! warning "Not production, and no cloud connection by design"
    The lab edition is a demonstration. It never asks for credentials and never connects to a cloud: it cannot
    even build an Azure credential, and it refuses to start where Azure offers one. What a visitor uploads is held in
    memory and expires after two hours. Every result says it is not an audit.

## Two editions, one engine

The **engine** (`cloud-crawler-core`) is the part that reads the evidence, runs the rule-based checks (the
**detectors**) and works out the verdicts. It is written and released in the App repository,
[HCW-CloudCrawler_App](https://github.com/saulpatinojr/HCW-CloudCrawler_App), and the AddOn installs the App's release
wheel (a ready-to-install Python package) unchanged, pinned by its address and checksum. Engine and detector changes
are made in the App first; the AddOn owns only the lab application, its boundary, its pane (the page the website shows
in a frame), its limits and its deployment on the website's lab host. The App's side is described in the
[Cloud Crawler App](../../apps/cloud-crawler/index.md) section; its decision records are not copied here.

The AddOn keeps a running note of what reached it from the App:
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/UPSTREAM.md) at the root of the
repository (until 2026-12-21, `docs/whats-new-upstream.md`). It stays in the repository, not here, because the
repository's agents read it before every change and its `core-update.yml` workflow names it.

A path written like `src/cloud_crawler_lab/edition.py` on these pages is a file in the AddOn repository, and "this
repository" means the AddOn repository.

## The pages in this section

**Use it**

- [User guide](user-guide.md): for a visitor. What to upload, how to choose a decision, how to read the four
  verdicts, and how to take the report away and delete the result.
- [Output bundle](output-bundle.md): the three report files a result carries, `NOT-AN-AUDIT.md` among them.
- [HTTP API](api.md): the lab's routes, the upload request, the limits and the errors.

**Run it**

- [Lab host deployment](lab-host.md): how the website's lab host runs the image, the environment settings, update
  and rollback.
- [The Azure edition](appliance.md): a pointer to the App, and why this image refuses to start where Azure offers an
  identity.
- [Operations runbook](runbook.md): keeping the base image on the website's pin, keeping Dependabot's Python updates
  working, and releasing a version.

**Connect it to the website**

- [Website integration guide](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/INTEGRATION.md) (in the repository, as `INTEGRATION.md`): how hybridcloudworks.com shows this
  AddOn: catalogue row, origin, status proxy, pane messages, sandbox, environment and copy rules. It stays in the
  repository because the weekly `guide-drift.yml` check reads its pasted catalogue row.
- [Website routes](website-routes.md): the one site route, `/tools/cloud-crawler`.

**Trust it**

- [Threat model](threat-model.md): what is protected, what could go wrong, and the control and test for each.
- [Decision log](decision-log.md): the AddOn's own decision records (0001 to 0004) and how to add the next.

## Where each file went

| Until 2026-12-21, in the AddOn repository | Now |
| --- | --- |
| `docs/README.md` (the index) | This page |
| `docs/demo/user-guide.md` | [User guide](user-guide.md) |
| `docs/demo/output-bundle.md` | [Output bundle](output-bundle.md) |
| `docs/api.md` | [HTTP API](api.md) |
| `docs/deployment/lab-host.md` | [Lab host deployment](lab-host.md) |
| `docs/deployment/appliance.md` | [The Azure edition](appliance.md) |
| `docs/operations/runbook.md` | [Operations runbook](runbook.md) |
| `docs/security/threat-model.md` | [Threat model](threat-model.md) |
| `docs/website-integration/integration-guide.md` | Stayed in the repository, as [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/INTEGRATION.md) at its root, because the weekly `guide-drift.yml` check reads its pasted catalogue row |
| `docs/website-integration/routes.md` | [Website routes](website-routes.md) |
| `docs/adr/README.md` | [Decision log](decision-log.md) |
| `docs/adr/0001-…` to `docs/adr/0004-…` | [Decision records](decision-log.md#decision-records) 0001 to 0004 |
| `docs/adr/template.md` | [Decision record template](decisions/template.md) |
| `docs/assets/cloud-crawler-sample-result.png` | Moved in the repository to `.github/assets/` (the README shows it); a copy sits beside these pages for the user guide |
| `docs/whats-new-upstream.md` | Stayed in the repository, as `UPSTREAM.md` at its root |

## What stays in the repository

Only what code, tests, workflows or GitHub itself read, plus the repository's front page and records:
`README.md`, `CHANGELOG.md`, `VALIDATION.md`, `UPSTREAM.md`, `INTEGRATION.md`, `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`,
`CODE_OF_CONDUCT.md`, the files under `.github/` (the security policy, the pull request template, the Copilot
instructions, the issue forms, the authoring templates and the README's picture), and the short READMEs of
`infrastructure/` and `samples/`. There is no `docs/` folder and no wiki. A change in the repository that makes one of
these pages wrong (a setting, a route, an error code, a release step) comes with a pull request in the website
repository that corrects the page.
