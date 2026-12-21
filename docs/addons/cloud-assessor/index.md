# Cloud Assessor add-on

**Cloud Assessor** tells you where an Azure estate falls short on cost practice and Zero Trust, criterion by
criterion, with the evidence for every finding and a plain statement of what it could not see. The full
[Cloud Assessor App](../../apps/cloud-assessor/index.md) does that continuously, from inside a client's own Azure
scope. This add-on is its **lab edition**: the same engine, behind
[hybridcloudworks.com/tools/cloud-assessment](https://hybridcloudworks.com/tools/cloud-assessment), working on a file
you upload instead of a live connection.

!!! tip "Looking for the full product?"
    The [Cloud Assessor App documentation](../../apps/cloud-assessor/index.md) covers the appliance edition: what it
    assesses, how it is built, the Azure access it needs and how it handles client data.

## What the App does for an architect

A cost and security review usually starts with a spreadsheet of resources and a long afternoon. The App replaces the
afternoon. It reads Azure Resource Graph (Azure's query service over every resource) and Cost Management under a
user-assigned managed identity (an Azure identity with no password to keep), checks every resource against a catalogue
of paraphrased and credited criteria from three frameworks, and scores each framework by pillar:

- **FinOps**: allocation, budgeting, workload and rate optimisation, anomaly management.
- **Well-Architected cost optimisation**: scaling, monitoring, data and waste.
- **Zero Trust**: network, identity and visibility.

Two rules make the score worth reading. A failed check weighs by its severity (critical 4, high 3, medium 2, low 1).
And a check the evidence cannot answer is reported as **unknown**, which lowers the coverage figure, never the score,
so a thin export cannot make an estate look better or worse than it is.

## Why there is a lab edition

Giving a new tool read access to a subscription is a real decision, and nobody should have to make it just to see
what the tool says. So the website carries a lab edition that needs no access at all: you export your resources with
one `az graph query` line (or the portal's CSV), upload the file, and read the same scorecards the App would produce
from that evidence. Or press the built-in sample and see a full run on a fictional estate.

The lab edition has **no cloud connection by design**. It installs no cloud SDK, and it refuses to start if it finds
an Azure identity in its environment, so it cannot be turned into something that reaches Azure by accident. It is a
demonstration, not for production, and every report carries a `NOT-AN-AUDIT.md` that says what the assessment is and
is not.

## Lab edition vs full App

| | Lab edition (this add-on) | Full App |
| --- | --- | --- |
| Where it runs | The website's lab host, shown in a frame at `/tools/cloud-assessment` | A client's own Azure subscription, as the `img-ca-appliance-app` container image |
| How it sees Azure | Never. A visitor uploads a Resource Graph export (JSON or CSV) | Live Resource Graph and Cost Management, under a user-assigned managed identity with `Reader` and `Cost Management Reader` on an allow-listed scope |
| Criteria | The engine's catalogue: 25 criteria (FinOps 7, Well-Architected cost 7, Zero Trust 11) | The same catalogue and the same engine |
| What it cannot see | Spend and forecasts, budgets, role assignments, diagnostic settings, policy compliance and more: an export does not carry them, so those criteria answer `unknown` | Adds Cost Management data; anything still out of reach is reported as `unknown` the same way |
| Results | In memory, shown only to the browser that uploaded, deleted after two hours or on request | In memory, refreshed on a timer; the results routes stay closed until the owner opens them |
| Status | Not production | Not production |

The engine (`cloud-assessor-core`) is written and released in the App repository,
[HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App). Each App release attaches it as a
wheel (a ready-to-install Python package), and this add-on installs that exact file, pinned by its address and
checksum. Engine and criteria changes are made in the App first and reach the add-on through a pull request that its
`core-update.yml` workflow opens.

## The lab's limits

<div class="grid cards" markdown>

-   **5 MB**

    ---

    The largest file you can upload.

-   **5,000 rows**

    ---

    The most resources one export may hold.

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

    Assessments running at the same moment; a third waits up to two seconds, then is asked to try again.

</div>

These are the defaults in the add-on's
[`config.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/src/cloud_assessment_lab/config.py).

## Pages in this section

For a visitor or a reviewer:

- [User guide](user-guide.md): how to make the export, what the pane does, and what an export cannot show.
- [Output bundle](output-bundle.md): the four files a visitor downloads.
- [Criteria catalog](criteria-catalog.md): every criterion the engine checks, generated from the engine the add-on
  pins.
- [Threat model](threat-model.md): what is protected, from what, and how.

For whoever runs it:

- [Website integration](website-integration.md): how the website frames the add-on, and the one site route.
- [Lab-host deployment](lab-host.md): how the website's lab host runs the container, its settings, and the owner's
  one-time steps.
- [Operations runbook](operations-runbook.md): health, logs, restarts, keeping the base image current, adopting an
  engine release by hand, and releasing a version.
- [The Azure appliance](appliance.md): why the appliance is not deployed from here, and why the lab image refuses to
  start where Azure offers an identity.

Decisions:

- [Decision log](decision-log.md): the owner's decisions about the add-on and the list of its decision records.

## What stays in the add-on repository

The add-on repository, [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn), keeps no
documentation folder (owner decisions of 2026-12-20 and 2026-12-21, in the [decision log](decision-log.md)); its
[`check-docs-governance.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/scripts/check-docs-governance.py)
check holds it to that. These files are read by code, workflows or agents, so they stay there rather than on this
site:

| File | Why it stays |
| --- | --- |
| [`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/UPSTREAM.md) | The working log of what the App released and what reaches the add-on. Agents read it before changing behaviour, and whoever adopts an engine release adds an entry. It was `docs/whats-new-upstream.md` until 2026-12-21. |
| [`INTEGRATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/INTEGRATION.md) | The website integration guide. The weekly `guide-drift.yml` check reads the catalogue row pasted in it and compares it with the website, so it must stay in the repository. It was `docs/website-integration/integration-guide.md` until 2026-12-21. |
| [`api/openapi.yaml`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/api/openapi.yaml) | The API contract. A contract test checks it against the code in both directions. |
| [`.github/assets/cloud-assessment-sample-result.png`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/.github/assets/cloud-assessment-sample-result.png) | The screenshot the repository's `README.md` shows. |
| [`VALIDATION.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/VALIDATION.md) | What each change ran, what it did not run, and the known limitations. |

## Related pages on this site

- [Cloud Assessor App: lab edition](../../apps/cloud-assessor/lab-edition.md): the App's own page about this add-on.
- [Cloud assessment](../../architecture/app-to-addon/cloud-assessment.md) in the App-to-AddOn program: the website's
  side of this add-on.
- [AddOn integration standard](../../standards/addon-integration-standard.md): the rules every add-on follows.
- [Add-on guide drift runbook](../../runbooks/addon-guide-drift.md): the check that compares `INTEGRATION.md` with
  the website.
