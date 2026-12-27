# Decision log

The owner's decisions about the Cloud Crawler App, newest first, with the
date each was made, followed by the list of the App's decision records (an
ADR, short for architecture decision record, is a short page that writes
down one choice and why it was made). Each row links to where the decision
is written down in full; when this page and that record disagree, the record
wins.

## Owner decisions

| Date | Decision | Where it is recorded |
| --- | --- | --- |
| 2026-12-20 | **The documentation moves to this site.** In the owner's words: "the wiki does not exist anymore and /docs should not [be] documentation. update https://docs.hybridcloudworks.com/". The App's guide pages and decision records moved here, the App keeps no `docs/` folder, and new decision records are written in this section. The App's own GitHub Pages site, which rendered the same Markdown, was retired with them, so there is one place to read. The Cloud Assessor App moved the same way the same day. | This page; the App's `CHANGELOG.md` |
| 2026-12-18 | **Build the hosted run and a published appliance image next**, as decision record 0008 describes: two container apps in one Azure Container Apps environment, the appliance beside its own Azure MCP Server 3.0.0, each under its own managed identity. Accepted as written the same day. | [0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md) |
| 2026-12-18 | **Azure MCP Server's usage telemetry stays on**, and the deployment setting that turns it off stays too. | [0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md), "Consequences"; [Deploy to Azure](deploy-to-azure.md) |
| 2026-12-16 | **The `Protect main` ruleset asks for no approving review.** Pull requests are opened under the owner's own account, and GitHub never lets an author approve their own pull request, so the old rule could only be met with the administrator override. | The App's `CHANGELOG.md` |
| 2026-11-23 | **Each release carries its build provenance as a file** (a signed record of which workflow, tag and commit built it), `cloud_crawler_core-<version>.intoto.jsonl`. | The App's `CHANGELOG.md` |
| 2026-11-14 | **The repository and the engine are MIT-licensed**, and a decision record says so, like the sibling repositories. | [0007](decisions/0007-the-repository-is-mit-licensed.md) |
| 2026-11-14 | **Python 3.15.2 is the minimum**, as for every Hybrid Cloud Works Python repository (the latest stable 3.15 release). | The App's `CHANGELOG.md` and `VALIDATION.md` |
| 2026-11-14 | **Round five of the workflow runtime check is the last planned round.** After it, the check changes only when a real workflow trips it or would get past it, or when a reviewer shows a plausible way past it. | The App's `CHANGELOG.md` and `VALIDATION.md` |
| 2026-11-04 | **Dependabot's pull requests reuse the HCW Main Admin GitHub App** to regenerate the lockfile export (issue #70), rather than a new, dedicated App. | [0006](decisions/0006-dependabot-pull-requests-regenerate-the-lockfile-export.md) |
| 2026-10-26 | **Refuse to start without sign-in on a network address, and add an optional app-role check.** The container image does not carry the lab-only opt-out. | [0004](decisions/0004-entra-token-validation-on-api-and-mcp.md), "Amendment of 2026-10-26" |
| 2026-10-25 | **Four sign-in questions settled** ("go ahead" to the recommendations in pull request 34): `503` when the Entra signing keys cannot be fetched; sign-in stays off by default; the server listens on `127.0.0.1` by default; any valid token for the tenant and audience may call the model tools (narrowed on 2026-10-26). | [0004](decisions/0004-entra-token-validation-on-api-and-mcp.md), "Owner decisions" |
| 2026-10-24 | **Microsoft Entra sign-in** on every route except the health check, with the person taken from the token. | [0004](decisions/0004-entra-token-validation-on-api-and-mcp.md) |
| 2026-10-21 | **The design is approved and the first three decisions are recorded from it:** Azure MCP Server pinned to 3.0.0 and run as a separate program; the engine moves downstream to the lab edition unchanged; the lab edition never calls Azure. | [0001](decisions/0001-pin-azure-mcp-server-3-0-0.md), [0002](decisions/0002-engine-moves-downstream-unchanged.md), [0003](decisions/0003-the-addon-never-calls-azure.md); the [proposal](../../architecture/azure-architecture-mcp-appliance.md) |

## Decision records

One page per decision, numbered in order. Copy the
[template](decisions/template.md) to write a new one; the **next number is
0012**. Propose a decision with the **Architecture decision record** issue
form in the App repository
([new issue](https://github.com/saulpatinojr/HCW-CloudCrawler_App/issues/new/choose));
once accepted, write it here and link the issue. A decision that replaces an
earlier one sets the earlier record's status to **Superseded by NNNN**
rather than editing its content.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](decisions/0001-pin-azure-mcp-server-3-0-0.md) | Azure MCP Server is pinned to 3.0.0 and consumed as a separate process | Accepted (2026-10-21) |
| [0002](decisions/0002-engine-moves-downstream-unchanged.md) | The engine is seeded here and moves downstream to the AddOn unchanged | Accepted (2026-10-21) |
| [0003](decisions/0003-the-addon-never-calls-azure.md) | Only the App edition and the website call Azure MCP; the AddOn never calls Azure | Accepted (2026-10-21) |
| [0004](decisions/0004-entra-token-validation-on-api-and-mcp.md) | Validate Microsoft Entra access tokens on /api and /mcp, and take the actor from the token | Accepted (2026-10-24), amended 2026-10-26 |
| [0005](decisions/0005-terraform-evidence-is-read-through-a-provider-type-table.md) | Terraform state and plan are read through a provider-type table, and what Terraform cannot say stays unknown | Accepted (merged in #60, 2026-10-26) |
| [0006](decisions/0006-dependabot-pull-requests-regenerate-the-lockfile-export.md) | Dependabot edits uv.lock only, and a workflow regenerates the lockfile export on its pull requests | Accepted (merged in pull request 68), amended 2026-11-04 |
| [0007](decisions/0007-the-repository-is-mit-licensed.md) | The repository and the cloud-crawler-core engine are MIT-licensed | Accepted (2026-11-14) |
| [0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md) | The App runs hosted on Azure Container Apps beside its own Azure MCP Server 3.0.0, under managed identities | Accepted (2026-12-18), amended 2026-12-26 |
| [0009](decisions/0009-the-appliance-may-be-opened-to-listed-addresses.md) | The appliance may be opened to listed public addresses, and people sign in with a client of its own | Accepted (2026-12-26) |
| [0010](decisions/0010-the-appliance-serves-its-own-web-page.md) | The appliance serves its own web page | Accepted (2026-12-26) |
| [0011](decisions/0011-the-records-can-be-kept-and-azure-read-on-a-timer.md) | The records can be kept in a file or in Azure Storage, and Azure can be read on a timer | Accepted (2026-12-26) |

!!! note "Two statuses that did not agree in the App repository"
    Before the move, the App's own index listed 0006 as **Proposed**, while
    the record itself says **Accepted (merged in #68)**; this table follows
    the record. Record 0005 said it "becomes Accepted when the pull request
    that adds it is merged"; that pull request
    ([#60](https://github.com/saulpatinojr/HCW-CloudCrawler_App/pull/60))
    merged on 2026-10-26, so its status line was updated to Accepted when it
    moved here.
