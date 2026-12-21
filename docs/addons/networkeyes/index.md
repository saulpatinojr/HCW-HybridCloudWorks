# NetworkEyes AddOn

The NetworkEyes AddOn is the **lab edition** of the Network Assessment: the version of the tool that the website shows
at [hybridcloudworks.com/tools/network-assessment](https://hybridcloudworks.com/tools/network-assessment). A visitor
uploads an export of their Azure network resources (the list that Azure Resource Graph, Azure's query service over every
resource, prints), and the AddOn checks it against a set of network, resilience and cost rules. It answers with the
network's layout (hub-spoke, Virtual WAN, mesh or isolated), a table of findings, the rules the export cannot answer,
and a zip file of results.

It never connects to Azure, never asks for a password and keeps nothing: the upload is processed in memory, shown only
to the browser that sent it, and deleted after two hours or when the visitor asks. It is not for production. The code
is in the repository [saulpatinojr/HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn).

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the repositories keep no wiki and no documentation folder of their own: "the
    wiki does not exist anymore and /docs should not [be] documentation". The Apps moved that day, and on 2026-12-21
    the owner approved moving the AddOns' own documentation too. So the AddOn's guides and decision records are here
    now. The AddOn repository keeps its Markdown to a short list of files (its `README.md`, `CHANGELOG.md`,
    `VALIDATION.md`, `UPSTREAM.md`, `INTEGRATION.md` and a few files GitHub itself reads), and its
    [`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/scripts/check-docs-governance.py)
    check fails the build if documentation comes back under `docs/`. The decision is in the
    [decision log](decision-log.md).

![The Network Assessment pane after a run on the built-in sample: seven summary tiles (45 findings, of which 3 critical, 11 high, 19 medium, 10 low and 2 informational, and 11 rules the export cannot answer), a note that the topology is hub-spoke with two hubs and two spokes, and the start of the findings table.](assets/network-assessment-sample-result.png)

*What a run looks like.* The picture shows the built-in fictional sample, not a real estate: its subscriptions are
`00000000-0000-0000-0000-000000000001` and `…0002`, and every resource is named `hcw-sample-*`.

## Two repositories, one engine

| | The App | The lab edition (this AddOn) |
| --- | --- | --- |
| Repository | [HCW-NetworkEyes_App](https://github.com/saulpatinojr/HCW-NetworkEyes_App) | [HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn) |
| What it holds | The engine (rules, model, classifier) and the appliance edition, which runs inside a client's own Azure subscription | The upload-only lab application, the pane the website frames, the container image |
| How it sees Azure | Reads Azure under a managed identity (an Azure identity with no password to keep) | Never: the code cannot even build an Azure connection |

The **engine** is written and released in the App. Each `engine-v*` release attaches a Python package file (a
"wheel"), and the AddOn installs that exact file, pinned by address and checksum. A scheduled workflow in the AddOn,
`core-update.yml`, opens a pull request for each new release. Engine changes are made in the App first, never patched
in the AddOn ([ADR-0004](decisions/0004-upstream-downstream-for-this-addon.md),
[ADR-0006](decisions/0006-the-engine-wheel-is-the-only-engine.md)). What changed upstream, and what the AddOn did about
it, is kept in the AddOn's own working log,
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/UPSTREAM.md), which its agents read
before changing anything.

## Pages in this section

| Page | What it is for |
| --- | --- |
| [User guide](user-guide.md) | For a visitor: the export commands (bash and PowerShell), what the pane does, what an export cannot show |
| [Output bundle](output-bundle.md) | The seven files in the downloadable results zip |
| [Rule catalog](rule-catalog.md) | Every rule, generated from the engine the AddOn runs |
| [Website integration guide](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/INTEGRATION.md) (in the AddOn repository) | How the website shows the AddOn: catalogue row, address, status check, pane messages, sandbox, settings, copy rules. It stays in the repository as `INTEGRATION.md` because the website's guide-drift check reads its pasted catalogue row |
| [Website routes](website-routes.md) | The one website page, `/tools/network-assessment`, and where the website declares it |
| [Lab host deployment](lab-host-deployment.md) | How the website's lab host runs the container, its settings, and the owner's one-time steps |
| [Guided workspace](guided-workspace.md) | Opening a run's results in a short-lived Linux workspace in the browser |
| [Appliance](appliance.md) | Why the Azure edition lives in the App, and why the lab image refuses Azure identities |
| [Runbook](runbook.md) | Health, logs, restart, upgrade and rollback, the daily base-image update, releasing a version |
| [Threat model](threat-model.md) | What could go wrong in the lab edition and what stops it |
| [Decision log](decision-log.md) | The owner's decisions and the AddOn's decision records |

The API the pane calls is described by
[`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/api/openapi.yaml) in the AddOn
repository; a contract test there keeps it and the code in step both ways. What was run, and what was not, is in the
AddOn's [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/VALIDATION.md).
