# Cloud Crawler App

Every architecture team I have worked with writes good decisions and then
loses track of whether the estate still matches them. I wanted a tool that
reads a decision as a claim, checks it against what Azure says today, and
tells me plainly when the two have drifted apart. So I built Cloud Crawler.

Cloud Crawler keeps an architecture team honest. The team writes down a
decision, for example "our production databases are zone-redundant", as a
claim a program can check. Cloud Crawler compares each claim with the
evidence (a Resource Graph export, a Terraform state or plan, or what Azure
MCP Server reports) and says whether the claim is `supported`,
`contradicted` or `unknown`. For an Azure architect that turns decision
records from documents into checks: fifteen fixed detectors (zone redundancy,
public access, private endpoints, managed identity, tags, SKUs, regions,
Advisor findings, retirements, policy assignments, and from the first release
after 0.3.0 also resource types, names, TLS versions, encrypted connections
and encryption keys) decide every verdict, never a language model, and a contradiction opens a review proposal for a
person to decide. This section is the long-form documentation for the
**App**, the repository
[saulpatinojr/HCW-CloudCrawler_App](https://github.com/saulpatinojr/HCW-CloudCrawler_App).
The latest release is
[`v0.3.0`](https://github.com/saulpatinojr/HCW-CloudCrawler_App/releases/tag/v0.3.0)
(2026-12-26).

!!! note "These pages are a step ahead of the release"
    What is marked "first release after 0.3.0" is built but not published
    yet: the larger web page, keeping the records across a restart, and
    reading Azure on a timer.

!!! tip "Try it without an Azure subscription"
    The [lab edition](lab-edition.md) runs the same engine on the website:
    hand it evidence and claims, and read the verdicts, with no cloud
    connection at all.

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the App repositories keep no wiki
    and no documentation folder of their own: "the wiki does not exist
    anymore and /docs should not [be] documentation". Their long-form
    documentation lives on this site instead. The App repository keeps its
    Markdown to a short list of files (its `README.md`, `CHANGELOG.md`,
    `VALIDATION.md` and a few files GitHub itself reads), and its
    [`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/scripts/check-docs-governance.py)
    check holds it to that. The decision is in the
    [decision log](decision-log.md).

!!! warning "Not production"
    The program reports `"production": false` on `GET /api/health`, sign-in
    is off by default, and its records are lost when it restarts unless you
    choose where to keep them. Read [Known limitations](known-limitations.md)
    before relying on any answer.

## Two editions, one engine

Cloud Crawler comes in two editions. They share one engine: the part that
holds the evidence, the decision records and the rule-based checks (the
**detectors**), and works out the verdicts.

| | The App (this section) | The lab edition (the add-on) |
| --- | --- | --- |
| Repository | [HCW-CloudCrawler_App](https://github.com/saulpatinojr/HCW-CloudCrawler_App) | [HCW-CloudCrawler_AddOn](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn) |
| What it is | The upstream product, the reference implementation and the proving ground | The edition the website frames at `/tools/cloud-crawler` |
| How it sees Azure | Through Microsoft's Azure MCP Server 3.0.0 (a separate program that answers questions about Azure), either started on a developer's computer or, hosted, over HTTP under a managed identity (an Azure identity with no password to keep) | Never: evidence is handed to it, and it cannot even build an Azure credential |
| Where evidence lives | In memory, lost on restart; from the first release after 0.3.0 also in a file or in Azure Storage, if you choose so | In memory, for at most two hours |

The engine (`cloud-crawler-core`) is written and released in the App
repository. Each release attaches the engine as a wheel (a ready-to-install
Python package), and the lab edition installs that exact file, pinned by its
address and checksum. Engine changes are made in the App first and then
adopted by the lab edition, never the other way round
([decision 0002](decisions/0002-engine-moves-downstream-unchanged.md)). The
lab edition keeps a running note of what reached it,
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/UPSTREAM.md).

The App is an HTTP API and an MCP server (a service AI assistants and other
programs call through the Model Context Protocol). Since version 0.3.0 it
also serves a web page of its own
([decision 0010](decisions/0010-the-appliance-serves-its-own-web-page.md)); [Using the web page](using-the-web-page.md)
is its guide. The App's
[README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md)
is the full reference for releasing, signing in with Microsoft Entra and the
repository's checks; its
[VALIDATION.md](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/VALIDATION.md)
records every check that was run and every one that was not.

A path written like `infrastructure/terraform/appliance-azure/` on these
pages is a folder in the App repository.

## The pages in this section

**Understand it**

- [Lab edition](lab-edition.md): the small version on the website, and how
  it relates to this App.
- [Product overview](product-overview.md): the idea in four steps, how to
  read a verdict, the detectors and the tools other programs call.
- [Architecture](architecture.md): the parts, the four ways the App reaches
  Azure MCP Server, and how a check flows.
- [Security overview](security.md): who can call the appliance, what it
  refuses to do and how the build is protected.
- [Known limitations](known-limitations.md): what is not built or not
  tested yet, in plain words.

**Run it**

- [Quick start](quick-start.md): run it on your own computer in about five
  minutes, with made-up Azure data.
- [Using the web page](using-the-web-page.md): read Azure, make decisions,
  answer reviews and get a report, step by step.
- [Installation](installation.md): from the source code or as a container
  image you build yourself.
- [Configuration](configuration.md): every setting, real Azure data, the
  hosted connection and turning on sign-in.
- [Deployment](deployment.md): a container on a lab server.
- [Deploy to Azure](deploy-to-azure.md): the owner's runbook for Azure
  Container Apps, and how to remove it again.

**Look after it**

- [Operations](operations.md): check it, read its log, restart, update and
  roll back.
- [Testing](testing.md): run the project's checks on your own computer.
- [Troubleshooting](troubleshooting.md): what you see, and what to do.

**Decisions**

- [Decision log](decision-log.md): the owner's decisions, newest first, and
  the list of decision records.
- [Decision record template](decisions/template.md): how to write the next
  one (number 0012).

## Related pages on this site

- [Azure Architecture MCP Appliance on Azure MCP Server 3.0](../../architecture/azure-architecture-mcp-appliance.md):
  the analysis and design the owner approved before the two repositories
  were opened. Its status line still reads as a proposal; the decision
  records here say what was decided.
- [App-to-AddOn program: Cloud Crawler](../../architecture/app-to-addon/cloud-crawler.md):
  where Cloud Crawler stands in the program that moves each App's engine to
  a lab edition.
