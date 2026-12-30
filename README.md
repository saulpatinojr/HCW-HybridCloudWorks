![Hybrid Cloud Works banner: the name over a dark grid with a small network of connected nodes, the tagline "Labs, blueprints and assessment tools for cloud architects", and tags for Cloud Assessor, Cloud Crawler, MigrateOrchestrator and NetworkEyes](docs/assets/brand/banner.svg)

[![CI](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml)
[![CodeQL](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/codeql.yml)
[![IaC Validation](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/iac-validate.yml/badge.svg?branch=main)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/iac-validate.yml)
[![Docs site](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/docs-pages.yml/badge.svg?branch=main)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/docs-pages.yml)
[![License: Apache-2.0](https://img.shields.io/github/license/saulpatinojr/HCW-HybridCloudWorks)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/LICENSE)
[![Node.js 26](https://img.shields.io/badge/node-26-339933?logo=nodedotjs&logoColor=white)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/package.json)
[![hybridcloudworks.com](https://img.shields.io/website?url=https%3A%2F%2Fhybridcloudworks.com&label=hybridcloudworks.com)](https://hybridcloudworks.com)
[![Docs](https://img.shields.io/website?url=https%3A%2F%2Fdocs.hybridcloudworks.com&label=docs)](https://docs.hybridcloudworks.com)

# Hybrid Cloud Works

Hybrid Cloud Works is my platform for cloud architects, live at
[hybridcloudworks.com](https://hybridcloudworks.com): hands-on labs,
architecture blueprints for each cloud, the Landing Zone Builder, and four
assessment tools that are small lab editions of four full Apps.

I kept doing the same first-day work on Azure projects: sketching a landing
zone, reading an exported estate, checking the network, asking whether what
got built still matched what was decided. So I built a tool for each of
those, put them on one site, and wrote down how every piece works.

**Where to go**

| You want to | Go to |
| --- | --- |
| Use the site | [hybridcloudworks.com](https://hybridcloudworks.com) |
| Read how everything is built and run | [docs.hybridcloudworks.com](https://docs.hybridcloudworks.com) |
| Try an assessment tool | [Tools](https://hybridcloudworks.com/tools) |
| Plan an Azure landing zone | [Landing Zone Builder](https://hybridcloudworks.com/tools/landing-zone) |
| Run a lab | [Labs](https://hybridcloudworks.com/education/labs) |
| See the code behind a tool | The eight repositories in [the product table](#the-four-products) |
| Report a problem or suggest something | [Open an issue](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/new/choose) |

## What is on the site

- **Labs.** Hands-on [labs](https://hybridcloudworks.com/education/labs) you
  run in the browser, or on your own machine with one `docker run` line.
- **Blueprints and study material.** Each cloud has its own hub with
  architecture blueprints, articles and learning paths, and the
  [certification index](https://hybridcloudworks.com/education) lays out the
  certification tracks level by level.
- **Landing Zone Builder.** Assemble an Azure landing zone part by part, read
  what each part is for, watch the diagram redraw, and download the Terraform
  it becomes. It follows HashiCorp's validated pattern for an Azure landing
  zone and the Azure Verified Modules that pattern uses.
- **Pricing comparison.** [List prices](https://hybridcloudworks.com/tools/comparison)
  for the same service shape on AWS, Azure and Google Cloud, refreshed daily.
- **Four assessment tools.** Upload an export, get a report back. They read
  the file you upload, never your cloud account, and keep nothing beyond two
  hours.

## The four products

Each product is a full App in its own repository, plus a lab edition (an
AddOn) that the site shows in a framed pane at `/tools/<id>`. The App owns the
engine and its rules; the lab edition installs the App's released package and
adds only the web front, the upload limits and the security boundary.

| Product | Full App | Lab edition on the site | What it does | Cloud |
| --- | --- | --- | --- | --- |
| Cloud Assessor | [HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App) | [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn), [try it](https://hybridcloudworks.com/tools/cloud-assessment) | Scores an Azure Resource Graph export against a catalogue of FinOps, Well-Architected cost and Zero Trust criteria. The App reads a client's own Azure scope under a user-assigned managed identity. | Azure |
| Cloud Crawler | [HCW-CloudCrawler_App](https://github.com/saulpatinojr/HCW-CloudCrawler_App) | [HCW-CloudCrawler_AddOn](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn), [try it](https://hybridcloudworks.com/tools/cloud-crawler) | Compares what is built (a Resource Graph export, or a Terraform state or plan) with your architecture decisions and reports drift, with draft decision records. The App observes Azure through Azure MCP Server 3.0.0. | Azure |
| MigrateOrchestrator | [HCW-MigrateOrchestrator_App](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App) | [HCW-MigrateOrchestrator_AddOn](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn), [try it](https://hybridcloudworks.com/tools/migration) | Turns an exported inventory into a staged migration assessment with example automation and runbooks. The App adds the `amo` CLI, the rule corpus and an Azure appliance. | Azure |
| NetworkEyes | [HCW-NetworkEyes_App](https://github.com/saulpatinojr/HCW-NetworkEyes_App) | [HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn), [try it](https://hybridcloudworks.com/tools/network-assessment) | Assesses network topology, segmentation and exposure from the `microsoft.network/*` rows of a Resource Graph export, against typed network rules. | Lab: Azure. App appliance: Azure or AWS |

The lab editions share the same limits, set in each one's configuration:

| Upload size | Rows per upload | Kept for |
| --- | --- | --- |
| 5 MB | 5,000 | 120 minutes, then deleted |

The lab editions cannot sign in to a cloud at all. None of them ships a
cloud SDK or the App's Azure modules, and a security test in each fails if one
comes back. The three Python editions also refuse to start when they find
managed-identity or client-secret settings in their environment. They are
labelled "not production" on purpose.

Documentation for each lab edition is on the docs site:
[Cloud Assessor](docs/addons/cloud-assessor/index.md),
[Cloud Crawler](docs/addons/cloud-crawler/index.md),
[MigrateOrchestrator](docs/addons/migrate-orchestrator/index.md) and
[NetworkEyes](docs/addons/networkeyes/index.md). The full Apps are documented
there too: [Cloud Assessor](docs/apps/cloud-assessor/index.md),
[Cloud Crawler](docs/apps/cloud-crawler/index.md),
[MigrateOrchestrator](docs/apps/migrate-orchestrator/index.md) and
[NetworkEyes](docs/apps/networkeyes/index.md).

```mermaid
flowchart LR
    APP["Full App repository<br/>engine, rules, appliance"] -->|"tagged release:<br/>wheel or npm tarball"| ADDON["Lab edition repository<br/>web front, limits, boundary"]
    ADDON -->|"hardened container"| HOST["Lab host"]
    HOST -->|"framed pane"| SITE["hybridcloudworks.com/tools"]
```

## Architecture

The public pages are React, pre-rendered at build time and served by Azure
Static Web Apps. One Azure Functions app serves the site's data and runs its
background jobs, keeps data in Cosmos DB and Azure Storage, and reads secrets
from Key Vault, all through its managed identity. The lab editions and the
browser labs run on a separate lab host outside Azure, which reports to Azure
through Azure Arc. The docs site is built from [`docs/`](docs/index.md) and
served by GitHub Pages.

```mermaid
flowchart TB
    U["Browser"] --> CF["Cloudflare<br/>DNS and proxy"]
    CF --> SWA["Azure Static Web Apps<br/>pre-rendered React site"]
    CF --> FN["Azure Functions, Flex Consumption<br/>Node.js 26: routes, timers, queue worker"]
    FN --> COS[("Cosmos DB<br/>serverless")]
    FN --> ST[("Storage<br/>blobs and queues")]
    FN --> KV["Key Vault"]
    FN --> AI["Microsoft Foundry and<br/>other model APIs"]
    FN --> MON["Application Insights<br/>and Log Analytics"]
    ENTRA["Microsoft Entra ID<br/>admin sign-in"] -.-> FN
    SWA -->|"framed panes under /tools"| LAB["Lab host<br/>Caddy, Coder, lab job runner,<br/>four lab-edition containers"]
    LAB -.->|"Azure Arc"| MON
    DOCS["docs.hybridcloudworks.com<br/>MkDocs on GitHub Pages"]
```

The full picture, with the draw.io diagram, every component and a map of this
repository, is in
[How Hybrid Cloud Works is built](docs/architecture/how-it-is-built.md). The
reasons behind each choice are in the
[architecture decision records](docs/decisions/index.md).

## Tech stack

| Layer | Technology |
| --- | --- |
| Website | React 19, Vite, Tailwind CSS, React Router, pre-rendered at build time |
| Hosting | Azure Static Web Apps |
| API and background jobs | Azure Functions (Flex Consumption) on Node.js 26 |
| Data | Azure Cosmos DB (serverless), Azure Blob and Queue Storage |
| Identity and secrets | Microsoft Entra ID, managed identities, Azure Key Vault |
| Edge | Cloudflare DNS and proxy, and a Worker that probes the API's health |
| Observability | Application Insights, Log Analytics, Azure Monitor alerts |
| Infrastructure as code | Terraform, planned and applied in HCP Terraform |
| Lab host | Ubuntu on a VPS, configured with Ansible: Docker, Caddy, Coder, Azure Arc |
| Delivery | GitHub Actions on GitHub-hosted runners, signing in to Azure with OIDC |
| Documentation | MkDocs with the Material theme, on GitHub Pages |

## Run it locally

You need Git and Node.js 26 (npm 10 or later) for the website. In bash or
PowerShell:

```shell
git clone https://github.com/saulpatinojr/HCW-HybridCloudWorks.git
cd HCW-HybridCloudWorks/frontend
npm ci
npm test
npm run dev
```

Vite prints the local address to open. The API in `functions/` runs on
Node.js 26: `npm ci`, then `npm test`, and `npm start` (which runs
`func start` and needs Azure Functions Core Tools and a
`local.settings.json` copied from `local.settings.json.example`). Every other
part of the repository, and what each needs, is in
[Run it locally](docs/architecture/how-it-is-built.md#run-it-locally).

## Quality gates

Every pull request runs these workflows on GitHub-hosted runners. Five checks
are required before anything merges: `gate`, `Validate root and documentation
policy`, `dependency-review`, `fmt, validate, tflint` and `Trivy IaC
misconfiguration scan`.

| Workflow | What it checks |
| --- | --- |
| [CI](.github/workflows/ci.yml) | Lockfile-strict installs and tests for every Node.js package, lint and build, ansible-lint and role tests for the lab host, workflow and Dockerfile linting, Playwright browser tests; one `gate` job stands for all of it |
| [CodeQL](.github/workflows/codeql.yml) | Code scanning for JavaScript and TypeScript, GitHub Actions and Python |
| [IaC Validation](.github/workflows/iac-validate.yml) | `terraform fmt`, `terraform validate`, TFLint and a Trivy misconfiguration scan |
| [Design Terraform](.github/workflows/design-terraform.yml) | `terraform fmt` and `terraform validate` on the Terraform that the architecture design pages offer |
| [Repository Policy](.github/workflows/repository-policy.yml) | The layout and documentation rules, and the PowerShell script tests |
| [Dependency review](.github/workflows/dependency-review.yml) | New dependencies with known vulnerabilities |
| [Docs site](.github/workflows/docs-pages.yml) | The redaction gate and `mkdocs build --strict` |

## Security, in plain words

- **No stored cloud passwords in delivery.** GitHub Actions signs in to Azure
  with OIDC (a short-lived token GitHub issues per run), not a saved secret.
- **The API uses its own identity.** The Functions app reaches Cosmos DB,
  Storage and Key Vault with its managed identity; its other secrets live in
  Key Vault.
- **A person approves every server deploy.** The website deploys when a
  change merges; the API deploys only from a manual run that waits for the
  owner's approval, and Terraform applies only after its plan is reviewed.
- **Admins sign in with Microsoft Entra ID**, and the API checks the token on
  every admin call.
- **A strict content security policy.** The site's policy has no
  `'unsafe-inline'`; inline styles are hashed at build time.
- **The lab editions cannot reach a cloud**, as described above, and they
  keep uploads for two hours at most.
- **No real identifiers in public files.** A redaction gate fails the docs
  build on a tenant or subscription id that is not a placeholder.

To report a vulnerability, follow [SECURITY](.github/SECURITY.md) and report
it privately, never in a public issue.

## Contributing

Contributions and suggestions are welcome. Read
[CONTRIBUTING](.github/CONTRIBUTING.md) before your first pull request. Work
is tracked as [GitHub issues](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues)
and on the [HCW Work Board](https://github.com/users/saulpatinojr/projects/6).
Narrative documentation goes under `docs/`, not beside the code;
[CHANGELOG.md](CHANGELOG.md) records completed work (a new entry is a file in
[changelog.d/](changelog.d/README.md)) and [TODO.md](TODO.md)
the accepted risks. For questions, see [SUPPORT](.github/SUPPORT.md).
Everyone taking part follows the [code of conduct](.github/CODE_OF_CONDUCT.md).

## Licence

The code is licensed under the Apache License, Version 2.0; the text is in
[LICENSE](LICENSE). [NOTICE](NOTICE) carries the copyright line and explains
that third-party names, logos and marks, such as the vendor logos under
`frontend/public/icons/providers/` and `frontend/src/assets/brands/`, belong
to their owners and are not licensed under Apache-2.0. Other third-party
material, such as the fonts under `frontend/public/fonts/`, keeps its own
licence terms.
