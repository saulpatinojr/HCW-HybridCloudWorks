# Architecture overview

This page explains the parts of the Cloud Assessor App, where each one's job
starts and stops, and how the appliance differs from the lab edition. The
website side (how `/tools/cloud-assessment` frames the lab edition and which
image the lab host runs) is on the
[Cloud assessment](../../architecture/app-to-addon/cloud-assessment.md)
page and is not repeated here.

## The parts

The App repository holds two Python packages and the infrastructure that
deploys one of them.

| Part | Folder | What it does |
| --- | --- | --- |
| The engine, `cloud-assessor-core` | [`packages/cloud-assessor-core`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/tree/main/packages/cloud-assessor-core) | Reads a Resource Graph export or live rows into one data model, checks them against the criteria catalog, scores the result and writes the reports. It uses `pydantic` only: no network calls, no cloud SDK, no files written. |
| The appliance | [`src/cloud_assessor_appliance`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/tree/main/src/cloud_assessor_appliance) | A FastAPI web application that collects from Azure, runs the engine, keeps the latest result in memory and serves it, with the pane. |
| The image | [`infrastructure/docker/Dockerfile`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/infrastructure/docker/Dockerfile) | One Dockerfile with two targets: `appliance` (the real image) and `lab`, a test target that proves the engine runs with no Azure library installed. |
| Azure deployment | [`infrastructure/terraform/appliance-azure`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/tree/main/infrastructure/terraform/appliance-azure) | Terraform for one Azure Container App (Azure's service for running a container without managing servers), its user-assigned managed identity, the two read-only role assignments, Log Analytics and an optional budget. |

## How one refresh works

A refresh runs on the timer, or when someone calls `POST /api/refresh`
(rate-limited, with a global cooldown). It goes like this
([`refresh.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/refresh.py)):

1. **Scope.** The appliance reads its allow-list, `CA_SCOPES`: whole
   subscriptions (`/subscriptions/<id>`) or single resource groups
   (`/subscriptions/<id>/resourceGroups/<name>`). It refuses to start
   without one
   ([`collectors/scope.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/collectors/scope.py)).
2. **Inventory.** The Resource Graph collector runs one paged query built
   only from the allow-list, backs off when Azure throttles it, stops at a
   row cap (`CA_MAX_ROWS`, 50,000 by default) with a warning, and checks
   every resource id that comes back against the allow-list
   ([`collectors/resource_graph.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/collectors/resource_graph.py)).
3. **Cost.** The Cost Management collector reads month-to-date actual cost
   by resource group and by the `costCenter` tag, plus budgets and anomaly
   alerts, and caches them for an hour. When Azure throttles it or the role
   is missing, it returns the last cached evidence, or nothing if there is none, and the cost criteria stay `unknown`
   instead of failing
   ([`collectors/cost_management.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/collectors/cost_management.py)).
   `CA_COST_ENABLED=0` turns it off.
4. **Assess.** The engine normalises the rows, evaluates every criterion,
   scores the pillars and builds the bundle.
5. **Swap.** The new result replaces the old one in memory in one step. If
   collection fails, the previous result stays current and the log records a
   code, never content.

## Where the collectors stop and the engine starts

The line between them is the main design rule of the App:

- **The collectors** are the only code that talks to Azure. They live in the
  appliance, need the `azure` extra (the optional set of Azure libraries),
  and turn Azure's answers into the engine's data model. The live inventory
  is marked `source.format = "arg-live"`, beside `arg-json` and `arg-csv` for
  uploaded exports.
- **The engine** never talks to anything. It takes rows and evidence in and
  gives findings, scores and reports out. That is what lets the lab edition
  run the same engine with no cloud access at all.

Inside the engine, each check in the catalog has a **kind** that names the
code that evaluates it
([`evaluate/evaluators.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/src/cloud_assessor_core/evaluate/evaluators.py)):
`tag-present`, `property-equals`, `property-exists`, `sku-in`,
`count-threshold`, `cross-resource` and `cost-evidence`. Kinds are only ever
added, never renamed, because the lab edition and saved catalogs depend on
the names. The data model carries a version number, `MODEL_VERSION` (1
today), which changes only when the shape of a resource changes
([`model.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/src/cloud_assessor_core/model.py)).

## The appliance's routes

From [`api.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/api.py):

| Route | What it answers |
| --- | --- |
| `GET /api/health` | A flat, content-free status (edition, version, scope count, flags). Always open, even with sign-in on |
| `GET /api/catalog` | The criteria catalog |
| `GET /api/assessments/current` and its `report.md`, `report.json`, `bundle.zip` | The latest result, behind the `CA_PUBLIC_RESULTS` release gate |
| `POST /api/refresh` | Asks for a refresh now (`202`), rate-limited, optionally behind human verification |

There is **no upload route** in the appliance: it only reads its own scope.
With sign-in on (`CA_AUTH_ENABLED=true`), every route except the health
check needs a Microsoft Entra ID token, the pane files included.

## The two editions side by side

| | Appliance | Lab edition |
| --- | --- | --- |
| Code | `src/cloud_assessor_appliance` in the App | `src/cloud_assessment_lab` in the [add-on](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn) |
| Input | Live Resource Graph and Cost Management | An uploaded Resource Graph export (JSON or CSV) |
| Azure access | A user-assigned managed identity with `Reader` and `Cost Management Reader` | None, by design: the image has no cloud SDK and refuses to start if an Azure identity endpoint or credential variable is present |
| Cost criteria | Judged from Cost Management evidence | Always `unknown` (an export carries no cost evidence) |
| Limits | Row cap, refresh rate limit and cooldown | 5 MB, 5,000 rows, 200 items, 120 minutes |
| Health `edition` | `appliance` | `lab` |

Both editions refuse to start in a state they cannot run safely. The
appliance refuses when the `azure` extra is missing, when `CA_SCOPES` does
not parse, or when a password-style Azure variable is set
([`edition.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/edition.py));
[Azure access requirements](azure-access-requirements.md) lists those
variables.

## Releases

The engine, the appliance and the image share one version number, and one
`vX.Y.Z` tag publishes all three: the engine wheel, the image
`docker.io/hybridcloudworks/img-ca-appliance-app` and the GitHub release. A
check refuses a tag that disagrees with the version in the code. The steps
are in the App's
[README, "Releasing and versioning"](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/README.md#releasing-and-versioning).
A published release is locked by GitHub
([immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases))
and is never deleted, because the tag of a deleted one can never be used for a
release again. If a release run fails, times out or is cancelled, the release
may still be public: look at the
[releases page](https://github.com/saulpatinojr/HCW-CloudAssessor_App/releases)
and delete only an entry marked **Draft**. The README says what to do next.
The lab edition then adopts a release through its own `core-update.yml`
workflow, which opens the pull request that moves its pin.
