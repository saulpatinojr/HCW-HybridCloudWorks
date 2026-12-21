# Decision log

The owner's decisions about the Cloud Crawler AddOn that are written down on this site, newest first, followed by the
list of the AddOn's own decision records (an ADR, short for architecture decision record, is a short page that writes
down one choice and why it was made). Each row links to where the decision is written down in full; when this page and
that record disagree, the record wins.

## Owner decisions

| Date | Decision | Where it is recorded |
| --- | --- | --- |
| 2026-12-21 | **The AddOn's documentation moves to this site.** After the owner's decision of 2026-12-20 ("the wiki does not exist anymore and /docs should not [be] documentation. update https://docs.hybridcloudworks.com/"), the owner approved on 2026-12-21 moving the add-ons' own documentation too. The AddOn's guide pages and decision records 0001 to 0004 moved here; the AddOn keeps no `docs/` folder, and new decision records are written in this section. Its running note about the App, `docs/whats-new-upstream.md`, stayed in the repository as `UPSTREAM.md`, and its website integration guide, whose pasted catalogue row the weekly check reads, stayed as [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/INTEGRATION.md). | This page; the AddOn's `CHANGELOG.md` |

## Decision records

These are the AddOn's own decisions. The App's decisions (the engine, Azure MCP Server, the hosted run) are not copied
here: they are in the [Cloud Crawler App decision log](../../apps/cloud-crawler/decision-log.md), and the ones that bind
the AddOn most directly are the App's
[0002](../../apps/cloud-crawler/decisions/0002-engine-moves-downstream-unchanged.md) (the engine moves downstream
unchanged) and [0003](../../apps/cloud-crawler/decisions/0003-the-addon-never-calls-azure.md) (the AddOn never calls
Azure). The design both editions implement is the owner-approved proposal
[Azure Architecture MCP Appliance on Azure MCP Server 3.0](../../architecture/azure-architecture-mcp-appliance.md).

| ADR | Title | Status | Date |
| --- | --- | --- | --- |
| [0001](decisions/0001-lab-edition-never-calls-azure.md) | The lab edition never calls Azure: evidence is handed in or uploaded, and the engine is adopted from the App | Accepted | 2026-10-21 |
| [0002](decisions/0002-one-skeleton-shared-with-the-cloud-assessor-addon.md) | One skeleton shared with the Cloud Assessor AddOn; no shared kit yet | Accepted | 2026-10-21 |
| [0003](decisions/0003-runs-on-the-lab-host.md) | The lab edition runs on the website's lab host as one hardened container, pinned by digest | Accepted | 2026-10-21 |
| [0004](decisions/0004-the-upload-route.md) | The upload route: one verified request, evidence plus a decision, results in memory only | Accepted | 2026-10-26 |

**Next number: 0005.**

## Adding a decision record

1. Propose the decision with the **Architecture decision record** issue form in the
   [AddOn repository](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/issues/new/choose).
2. Once it is accepted, copy the [template](decisions/template.md) to a new file in this folder,
   `docs/addons/cloud-crawler/decisions/` in the website repository, named `NNNN-short-title.md` with the next number.
3. Add a row to the table above and an entry to the site menu (`mkdocs.yml`), in the same website pull request, and
   link the issue.

A decision that replaces an earlier one sets the earlier record's status to **Superseded by NNNN** rather than editing
its content.
