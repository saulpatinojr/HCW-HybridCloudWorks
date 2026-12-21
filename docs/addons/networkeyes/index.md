# NetworkEyes add-on

**NetworkEyes** maps a cloud network and checks what it finds. It works out the layout (hub-spoke, Virtual WAN, mesh
or isolated), runs typed rules for security, resilience, routing and cost, and names the fact behind every finding.
The full [NetworkEyes App](../../apps/networkeyes/index.md) is a multi-user web app that discovers Azure and AWS
networks itself and writes the reports an engagement needs. This add-on is its **lab edition**, the Network Assessment
behind [hybridcloudworks.com/tools/network-assessment](https://hybridcloudworks.com/tools/network-assessment), working
on an export you upload.

!!! tip "Looking for the full product?"
    The [NetworkEyes App documentation](../../apps/networkeyes/index.md) covers the web app: its architecture, how to
    deploy and operate it, how it handles security and data, and how its signed images are released.

![The Network Assessment pane after a run on the built-in sample: seven summary tiles (45 findings, of which 3 critical, 11 high, 19 medium, 10 low and 2 informational, and 11 rules the export cannot answer), a note that the topology is hub-spoke with two hubs and two spokes, and the start of the findings table.](assets/network-assessment-sample-result.png)

*What a run looks like.* The picture shows the built-in fictional sample, not a real estate: its subscriptions are
`00000000-0000-0000-0000-000000000001` and `…0002`, and every resource is named `hcw-sample-*`.

## What the App does for an architect

A network review means reading hundreds of virtual networks, peerings, gateways, firewalls and route tables, then
drawing the picture by hand. The App does the discovery for you, across Azure and AWS, classifies the topology, and
runs the rules. Analysts work through the results in a web app, use an AI engine for analysis, and produce
presentation-ready deliverables: a full network report, PDF output and draw.io diagrams. Deliverables are shared with
clients through a time-limited, signed-in portal. Sign-in is Microsoft Entra ID, and the data lives in PostgreSQL.

## Why there is a lab edition

Discovery needs read access to a tenant, and nobody should grant that just to see what a tool finds. The lab edition
needs none. You run one Azure Resource Graph query (Resource Graph is Azure's query service over every resource),
upload the rows it prints, and get the layout, a findings table, the rules the export cannot answer, and a zip of
results. Or press the built-in sample. After a run you can also open the results in a short-lived Linux workspace in
the browser, the [guided workspace](guided-workspace.md).

The lab edition has **no cloud connection by design**. It installs no cloud SDK, it refuses to start where Azure
offers an identity, and its container runs on its own bridge network with no host folders, so it cannot reach the
host's identity endpoint either. It is a demonstration, not for production, and every bundle carries a
`NOT-FOR-PRODUCTION.md`.

## Lab edition vs full App

| | Lab edition (this add-on) | Full App |
| --- | --- | --- |
| Where it runs | The website's lab host, shown in a frame at `/tools/network-assessment` | Wherever its operator deploys the signed container images (`img-ne-appliance-app` on Docker Hub): web and API containers plus a one-shot migration job, run by whoever deploys them, backed by PostgreSQL |
| Clouds | Azure only, from an export | Azure and AWS, by live discovery |
| How it sees the cloud | Never. A visitor uploads the `microsoft.network/*` rows of a Resource Graph export | Network discovery in the client's own cloud account |
| Rules | The pinned engine's 45 Azure rules: 34 answered from an export, 11 that need a live read, reported as unknown instead of dropped | The same Azure engine, plus the AWS analysis |
| AI | None | AI analysis from the cloud's own AI service, or from a key an administrator enters |
| Users | One anonymous visitor per result | Many signed-in users (Microsoft Entra ID), with a sharing portal for deliverables |
| Results | In memory, shown only to the browser that sent them, deleted after two hours or on request | Stored in PostgreSQL |
| Status | Not production | Version 0.9.0, released 2026-12-18; 1.0 waits until the Critical and High review findings are closed |

The **engine** is written and released in the App. Each `engine-v*` release attaches a Python package file (a
"wheel"), and the add-on installs that exact file, pinned by address and checksum. A scheduled workflow in the
add-on, `core-update.yml`, opens a pull request for each new release. Engine changes are made in the App first, never
patched in the add-on ([ADR-0004](decisions/0004-upstream-downstream-for-this-addon.md),
[ADR-0006](decisions/0006-the-engine-wheel-is-the-only-engine.md)). What changed upstream, and what the add-on did
about it, is kept in the add-on's own working log,
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/UPSTREAM.md), which its agents read
before changing anything.

## The lab's limits

<div class="grid cards" markdown>

-   **5 MB**

    ---

    The largest export you can upload.

-   **5,000 rows**

    ---

    The most rows one export may hold.

-   **2 hours**

    ---

    How long a result lives before it is deleted. You can delete it sooner.

-   **200 results**

    ---

    The most results the lab holds for all visitors at once; the oldest goes first.

-   **10 uploads per 10 minutes**

    ---

    Per visitor, after a human verification check.

-   **2 at once**

    ---

    Assessments running at the same moment; a third is asked to retry in two seconds.

</div>

These are the defaults in the add-on's
[`config.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/src/network_assessment/config.py).

## Pages in this section

| Page | What it is for |
| --- | --- |
| [User guide](user-guide.md) | For a visitor: the export commands (bash and PowerShell), what the pane does, what an export cannot show |
| [Output bundle](output-bundle.md) | The seven files in the downloadable results zip |
| [Rule catalog](rule-catalog.md) | Every rule, generated from the engine the add-on runs |
| [Website integration guide](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/INTEGRATION.md) (in the add-on repository) | How the website shows the add-on: catalogue row, address, status check, pane messages, sandbox, settings, copy rules. It stays in the repository as `INTEGRATION.md` because the website's guide-drift check reads its pasted catalogue row |
| [Website routes](website-routes.md) | The one website page, `/tools/network-assessment`, and where the website declares it |
| [Lab host deployment](lab-host-deployment.md) | How the website's lab host runs the container, its settings, and the owner's one-time steps |
| [Guided workspace](guided-workspace.md) | Opening a run's results in a short-lived Linux workspace in the browser |
| [Appliance](appliance.md) | Why the cloud-connected edition lives in the App, and why the lab image refuses Azure identities |
| [Runbook](runbook.md) | Health, logs, restart, upgrade and rollback, the daily base-image update, releasing a version |
| [Threat model](threat-model.md) | What could go wrong in the lab edition and what stops it |
| [Decision log](decision-log.md) | The owner's decisions and the add-on's decision records |
| [NetworkEyes App: lab edition](../../apps/networkeyes/lab-edition.md) | The App's own page about this add-on |

The code is in [saulpatinojr/HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn), which
keeps no documentation folder (owner decisions of 2026-12-20 and 2026-12-21, in the [decision log](decision-log.md));
its [`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/scripts/check-docs-governance.py)
check fails the build if documentation comes back under `docs/`. The API the pane calls is described by
[`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/api/openapi.yaml) in the add-on
repository; a contract test there keeps it and the code in step both ways. What was run, and what was not, is in the
add-on's [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/VALIDATION.md).
