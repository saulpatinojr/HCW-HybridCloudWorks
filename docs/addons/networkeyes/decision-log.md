# Decision log

The decisions about the NetworkEyes AddOn, newest first, followed by the list of the AddOn's decision records (an ADR,
short for architecture decision record, is a short page that writes down one choice and why it was made). Each row
links to where the decision is written down in full; when this page and that record disagree, the record wins.

## Decisions

| Date | Decision | Where it is recorded |
| --- | --- | --- |
| 2026-12-21 | **The documentation moves to this site.** The owner's decision of 2026-12-20 for the Apps ("the wiki does not exist anymore and /docs should not [be] documentation. update https://docs.hybridcloudworks.com/") was extended to the AddOns on 2026-12-21. The AddOn's guides and decision records moved here, the generated rule catalog is published here, and the AddOn keeps no `docs/` folder. Its working log of upstream changes stays in the repository as `UPSTREAM.md`, because agents read it and its workflows name it, and its website integration guide stays as `INTEGRATION.md`, because the website's guide-drift check reads it. The API description moved to `api/openapi.yaml`, because a test reads it. New decision records are written in this section. | This page; the AddOn's `CHANGELOG.md` |
| 2026-11-08 | **The engine wheel is the only engine.** The interim copy of the engine is deleted, and engine changes are made upstream only. | [0006](decisions/0006-the-engine-wheel-is-the-only-engine.md) |
| 2026-10-24 | **The website grants the pane `downloads` and `clipboard-write`**, exactly what the AddOn asked for, and drops `navigate`. | The AddOn's [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/INTEGRATION.md), "Sandbox and capabilities" |
| 2026-10-11 | **The guided workspace hand-off is always on**, with one-time bundle tokens. | [0005](decisions/0005-always-on-guided-workspace-handoff.md) |
| 2026-10-10 | **The App publishes the engine and this edition consumes it, never forks it.** | [0004](decisions/0004-upstream-downstream-for-this-addon.md) |
| 2026-10-10 | **The lab edition runs on the lab host; the appliance on Azure Container Apps.** | [0003](decisions/0003-lab-edition-on-the-lab-host-appliance-on-container-apps.md) |
| 2026-10-10 | **One shared skeleton convention across the Python AddOns, and no shared kit package yet.** Recorded first in the Cloud Assessor AddOn. | [0002](decisions/0002-shared-addon-skeleton-no-kit-yet.md) |
| 2026-10-10 | **The lab edition ports the App's engine as an interim measure**, until the wheel exists (partly superseded by 0006). | [0001](decisions/0001-interim-ported-engine.md) |

## Decision records

One page per decision, numbered in order; the **next number is 0007**. To write a new one, copy the shape of
[0006](decisions/0006-the-engine-wheel-is-the-only-engine.md) (a status line, then Context, Decision and Consequences),
add it to this site in a pull request in the website repository, and add a row here. A decision that replaces an
earlier one sets the earlier record's status to **Superseded by NNNN** rather than editing its content.

| ADR | Title | Status |
| --- | --- | --- |
| [0001](decisions/0001-interim-ported-engine.md) | The lab edition ports the Core's engine with provenance, as an interim measure until the wheel exists | Accepted 2026-10-10; partly superseded by 0006 |
| [0002](decisions/0002-shared-addon-skeleton-no-kit-yet.md) | One shared AddOn skeleton convention across the Python AddOns; no `hcw-addon-kit` package yet | Accepted 2026-10-10 (shared with the Cloud Assessor AddOn) |
| [0003](decisions/0003-lab-edition-on-the-lab-host-appliance-on-container-apps.md) | The lab edition runs on the lab host; the appliance on Azure Container Apps | Accepted 2026-10-10 |
| [0004](decisions/0004-upstream-downstream-for-this-addon.md) | Upstream/downstream for this AddOn: the Core publishes, this edition consumes and never forks | Accepted 2026-10-10 |
| [0005](decisions/0005-always-on-guided-workspace-handoff.md) | Always-on guided workspace handoff with one-time bundle tokens | Accepted 2026-10-11 |
| [0006](decisions/0006-the-engine-wheel-is-the-only-engine.md) | The engine wheel is the only engine; the interim port is deleted | Accepted 2026-11-08 |

"The Core" in the older records is the App, `saulpatinojr/HCW-NetworkEyes_App`: the owner merged the Core repository
back into the App on 2026-10-10.
