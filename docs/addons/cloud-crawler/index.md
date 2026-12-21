# Cloud Crawler add-on

**Cloud Crawler** checks whether what is built still matches what was decided. You write an architecture decision as
claims a program can check ("data stores have no public access"), and it tells you, resource by resource, where the
estate supports the claim, where it contradicts it, and where the evidence cannot say. The full
[Cloud Crawler App](../../apps/cloud-crawler/index.md) keeps that comparison running against what Azure itself
reports. This add-on is its **lab edition**, behind
[hybridcloudworks.com/tools/cloud-crawler](https://hybridcloudworks.com/tools/cloud-crawler), working on files you
upload.

!!! tip "Looking for the full product?"
    The [Cloud Crawler App documentation](../../apps/cloud-crawler/index.md) covers the appliance: the evidence
    ledger, the decision records, how to run, configure and deploy it, and the honest list of what is not built or
    tested yet.

![The Cloud Crawler pane after a run on the built-in sample: a note that the result is not an audit; six summary tiles (6 contradicted, 19 supported, 3 unknown, 24 not applicable, score 67.4, coverage 89%); a table of the four claims of the starter decision with the detector, severity and verdict counts of each; and a line saying the sample file was read into 13 resources.](assets/cloud-crawler-sample-result.png)

*What a run looks like:* the built-in fictional sample checked against the starter decision, not a real estate.

## What the App does for an architect

Architecture decisions are written once and then quietly drift away from the estate they describe. The App treats a
decision record as something to test. Each claim in it is bound to a **detector** (a fixed, rule-based check, never an
AI model), and each detector gives one of four verdicts against the current evidence: `supported`, `contradicted`,
`unknown` or `not-applicable`. Around that it keeps:

- an **evidence ledger**: what Azure reported, what an imported file says and what a decision states, each record
  hashed, redacted and carrying where it came from and when it expires;
- **contradictions**: open, dated records that a claim no longer holds, with the evidence behind them;
- **review proposals**: what a contradiction asks the architects to decide, with an approval trail.

The App reads Azure through Azure MCP Server 3.0.0, Microsoft's server that answers questions about Azure resources,
and never stores an Azure credential. As in every HCW tool, an `unknown` lowers coverage, never the score.

## Why there is a lab edition

The App is an API and an MCP server, with no screens of its own, meant to run inside a team's Azure estate. That is a
lot to set up before you know whether the idea fits your decisions. The lab edition lets you try the idea in a
browser: upload a Resource Graph export or a Terraform state or plan, pick the starter decision or
write your own claims, and read the verdicts.

The lab edition has **no cloud connection by design**. It cannot even build an Azure credential, it refuses to start
where Azure offers one, and it only ever reads what you hand it. It is a demonstration, not for production, and every
result says it is not an audit.

!!! warning "Remove secrets from a state file first"
    A Terraform state file can hold secrets in plain text. Remove them before you upload it.

## Lab edition vs full App

| | Lab edition (this add-on) | Full App |
| --- | --- | --- |
| Where it runs | The website's lab host, shown in a frame at `/tools/cloud-crawler` | A developer's computer today; a hosted run on Azure Container Apps is written but not yet deployed |
| Evidence | Files you upload: a Resource Graph export, a Terraform state or a Terraform plan | What Azure reports through Azure MCP Server 3.0.0, plus imported files |
| How it sees Azure | Never | Through Azure MCP Server: on a developer's computer with the developer's own sign-in; hosted, with a managed identity (built, off by default, not yet run against a real one) |
| Decisions | The starter decision, or claims you write, for this one check | Decision records kept with their claims, contradictions and review proposals |
| Interface | A small pane the website frames | None of its own: an HTTP API and an MCP server that other programs call |
| Results | In memory, shown only to your browser, deleted after two hours or on request | An in-memory ledger, lost when the program stops (a saved ledger is not built yet) |
| Status | Not production | Not production |

The **engine** (`cloud-crawler-core`) is the part that reads the evidence, runs the detectors and works out the
verdicts. It is written and released in the App repository,
[HCW-CloudCrawler_App](https://github.com/saulpatinojr/HCW-CloudCrawler_App), and the add-on installs the App's
release wheel (a ready-to-install Python package) unchanged, pinned by its address and checksum. Engine and detector
changes are made in the App first; the add-on owns only the lab application, its boundary, its pane, its limits and
its deployment on the website's lab host. What reached it from the App is noted in
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/UPSTREAM.md) at the root of the
add-on repository, which its agents read before every change.

## The lab's limits

<div class="grid cards" markdown>

-   **5 MB**

    ---

    All the files of one check together, up to 5 files.

-   **5,000 rows**

    ---

    The most resources one check may read.

-   **2 hours**

    ---

    How long a result lives before it is deleted. You can delete it sooner.

-   **200 results, 64 MB**

    ---

    The most the lab holds for all visitors at once; the oldest goes first.

-   **10 uploads per 10 minutes**

    ---

    Per visitor, after a human verification check.

-   **2 at once**

    ---

    Checks running at the same moment.

</div>

These are the defaults in the add-on's
[`config.py`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/src/cloud_crawler_lab/config.py); the
[HTTP API](api.md) page has the full table, including how much one visitor may hold.

## The pages in this section

A path written like `src/cloud_crawler_lab/edition.py` on these pages is a file in the add-on repository,
[saulpatinojr/HCW-CloudCrawler_AddOn](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn).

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

- [Website integration guide](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/INTEGRATION.md) (in
  the repository, as `INTEGRATION.md`): how hybridcloudworks.com shows this add-on. It stays in the repository
  because the weekly `guide-drift.yml` check reads its pasted catalogue row.
- [Website routes](website-routes.md): the one site route, `/tools/cloud-crawler`.

**Trust it**

- [Threat model](threat-model.md): what is protected, what could go wrong, and the control and test for each.
- [Decision log](decision-log.md): the add-on's own [decision records](decision-log.md#decision-records) (0001 to
  0004), the [decision record template](decisions/template.md) and how to add the next.

**See also**

- [Cloud Crawler App: lab edition](../../apps/cloud-crawler/lab-edition.md): the App's own page about this add-on.

## What stays in the repository

The add-on repository keeps no documentation folder: on 2026-12-20 the owner decided that a repository's `docs/`
folder is not the place for documentation, and on 2026-12-21 extended that to the add-ons, so their guides and
decision records are on this site and nowhere else. The repository keeps only what code, tests, workflows or GitHub
itself read, plus its front page and records: `README.md`, `CHANGELOG.md`, `VALIDATION.md`, `UPSTREAM.md`,
`INTEGRATION.md`, `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, the files under `.github/`, and
the short READMEs of `infrastructure/` and `samples/`. Its `scripts/check-docs-governance.py` check holds it to that.
A change in the repository that makes one of these pages wrong (a setting, a route, an error code, a release step)
comes with a pull request in the website repository that corrects the page.
