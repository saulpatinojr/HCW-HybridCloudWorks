# NetworkEyes App

I kept opening the same Azure networks at the start of an engagement and drawing the same hub, the same spokes and
the same list of "is this peering really doing what we think" by hand. So I built NetworkEyes to do the reading and
the drawing for me, and to say where every finding came from.

NetworkEyes is a cloud network assessment. It reads an Azure network (and, where the AWS option is installed, an AWS
one), builds a model of it, checks the model against typed security, resilience, cost and migration-readiness rules,
and writes a report and diagrams an analyst can share. Every finding names the observed fact it came from. This
section is the long-form documentation for the **App**, the repository
[saulpatinojr/HCW-NetworkEyes_App](https://github.com/saulpatinojr/HCW-NetworkEyes_App).

!!! note "Why these pages live here"
    The owner decided on 2026-12-20 that the App repositories keep no wiki and no documentation folder of their own:
    "the wiki does not exist anymore and /docs should not [be] documentation". The App's long-form documentation is
    written on this site instead
    ([`REVIEW.md` R-031](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-031--where-long-form-documentation-lives-now)).
    The App repository keeps a short list of root documents, and
    [`validate_documentation_model.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/scripts/validate_documentation_model.py)
    fails its build on any other document file.

!!! warning "Version 0.9.2, not 1.0"
    The current release is [`v0.9.2`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/releases/tag/v0.9.2) (2026-12-27). Version 1.0.0 is held for two things: the remaining security review
    of the bring-your-own AI key mode (the outbound firewall rule, which lives with whoever deploys the images), and
    closing the Critical and High rows of the 1.0 findings register
    ([`REVIEW.md` R-021 and R-022](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-021--byo-api-mode-scope-for-10)).
    The Resource Graph discovery path has not yet had its acceptance run against a real tenant with a Reader-only
    identity
    ([`TODO.md` T-726](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/TODO.md#t-726--resource-graph-discovery-acceptance-run-live-collectors-into-the-package-remove-the-arm-loop-change-set-d)).
    Treat results as a first draft for an architect to check.

## What it does

- **Discovers the network, read-only.** On Azure it runs one paged Azure Resource Graph query set per scope (Resource
  Graph is Azure's query service over every resource) and uses the Azure Resource Manager API only for BGP, metrics,
  diagnostics, cost and Log Analytics. It needs `Reader` on each assessed scope, never a write role; optional reader
  roles (Security Reader, Cost Management Reader, Log Analytics Reader, a custom Network Assessment BGP Reader role and
  Management Group Reader) let more of the live-only rules answer. On AWS, with the `aws` extra installed, the
  `network-assessment discover aws` command assumes a role you name.
- **Classifies the topology** (hub-spoke, Virtual WAN, mesh or isolated) and evaluates typed rules from the engine,
  `network-assessment-azure-engine`. A rule that the collected data cannot answer goes to a list of unknowns instead of
  being guessed.
- **Explains and reports.** An AI engine writes analysis and answers questions in a chat copilot; the report engine
  renders a long-form network report (HTML and PDF) and draw.io diagrams. Analysts share deliverables through a
  time-limited, signed-in portal.
- **Runs as a multi-user web app** behind Microsoft Entra ID sign-in, backed by PostgreSQL.

## Who runs it

You do, in your own cloud. The App repository's workflows build, sign and publish container images and deploy nothing.

- **On Azure**, two scripts in the App repository build everything in one resource group and remove it again. You run
  them from your own computer: [Deploy on Azure](deploy-on-azure.md).
- **Anywhere else**, pull the images by digest from Docker Hub, verify their signatures and run them with your own
  settings: [Deploy and operate](deploy-and-operate.md).

## The images

All images live in one public Docker Hub repository, `docker.io/hybridcloudworks/img-ne-appliance-app`, told apart
by tag:

| Component | Tag prefix | What it is |
| --- | --- | --- |
| `web` | `web-` | The Next.js web app: the step-by-step assessment workflow, the admin pages, the report orchestration |
| `api` | `api-` | The FastAPI service: metrics, chat, reports, diagrams, discovery jobs and publishing |
| `migrator` | `migrator-` | A one-shot job that applies the database migrations (Prisma) before the web app starts |
| CLI | none (`sha-<7>`, `latest`, `X.Y.Z`) | The `network-assessment` command-line tool, the full Python package |

```mermaid
flowchart LR
    analyst([Analyst's browser]) -->|Entra sign-in| web[web image<br/>Next.js]
    web -->|internal bearer or Entra token| api[api image<br/>FastAPI]
    migrator[migrator job<br/>Prisma] -->|schema| db[(PostgreSQL)]
    web --> db
    api --> db
    api -->|read-only, managed identity| azure[Azure Resource Graph<br/>and ARM]
    api -.->|AWS option| aws[AWS APIs]
    web -->|saas or byo-api| ai[AI engine]
    api -->|chat| ai
```

## The pages in this section

| Page | What it is for |
| --- | --- |
| [Architecture](architecture.md) | The tiers, how data flows, the Python package and the engine wheel, the two AI modes |
| [Deploy on Azure](deploy-on-azure.md) | Building it in one resource group with a script, what it costs, removing it again |
| [Deploy and operate](deploy-and-operate.md) | Pulling and verifying images, the runtime settings, the image-update check |
| [Security and data](security-and-data.md) | Credentials, what leaves the appliance, the standalone boundary, the signing identity |
| [Releases and images](releases-and-images.md) | Tags, the four publishing workflows, cutting a release, the engine wheel's provenance |
| [Lab edition](lab-edition.md) | The upload-only version the website runs, and how it differs |

The App's [README](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/README.md) carries the quick start
for local development, and its [`.env.example`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.env.example)
is the complete list of runtime settings. Work in progress is in
[`TODO.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/TODO.md) and decisions waiting on a person in
[`REVIEW.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md).

## Related pages on this site

- [NetworkEyes AddOn](../../addons/networkeyes/index.md): the lab edition on the website.
- [App-to-AddOn program: Network Assessment](../../architecture/app-to-addon/network-assessment.md): where NetworkEyes
  stands in the program that moves each App's engine to a lab edition.
