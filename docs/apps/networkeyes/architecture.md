# Architecture

This page shows how the parts of the NetworkEyes App fit together: the tiers, how an assessment flows through them,
where the rules live, and how the AI engine is chosen. A path written like `apps/network-assessment-web/` is a folder in
the [App repository](https://github.com/saulpatinojr/HCW-NetworkEyes_App).

## The tiers

| Tier | Where it lives | What it does |
| --- | --- | --- |
| **Web** | [`apps/network-assessment-web/`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/tree/main/apps/network-assessment-web) | Next.js app. Microsoft Entra ID sign-in, the step-by-step assessment workflow, the admin pages (AI Engine, Updates), AI analysis and report orchestration. Stores its data in PostgreSQL through Prisma. |
| **API** | [`apps/network-assessment-api/`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/tree/main/apps/network-assessment-api) | FastAPI service. Public routers for metrics, chat, reports and diagrams; internal routes (`/intake`, `/publish`, `/discovery/*`) behind a bearer check. Answers `/health` and `/ready`. |
| **Migrator** | the `migrator` stage of the web Dockerfile | Runs the Prisma migrations once, then exits. It carries only the Prisma CLI and its own trimmed set of packages. |
| **CLI and Python package** | [`network_assessment/`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/tree/main/network_assessment) | Discovery, analysis, AI, report and diagram engines, and the delivery portal. Installed as the `network-assessment` command; the API imports the same package. |
| **Engine** | [`packages/network-assessment-azure-engine/`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/tree/main/packages/network-assessment-azure-engine) | The topology model, the typed rule registry, the classifier, the Resource Graph normalizer and the renderers. Released on its own as a wheel. |

When the web tier calls the API, it presents either a shared bearer secret (`NETWORK_ASSESSMENT_API_TOKEN`) or an
Entra token issued to the web tier's managed identity for the API's app registration, carrying the role named in
`NETWORK_ASSESSMENT_ENTRA_REQUIRED_ROLE` (default `Discovery.Run`). When `NETWORK_ASSESSMENT_APPLIANCE_CLOUD` is set
(appliance mode), the API refuses to start without a database URL and at least one of those two checks.

## How an assessment flows

```mermaid
sequenceDiagram
    participant A as Analyst (browser)
    participant W as Web tier
    participant P as API
    participant C as Azure (Resource Graph, ARM)
    participant D as PostgreSQL
    participant M as AI engine
    A->>W: sign in with Entra ID, start a discovery
    W->>P: POST /discovery/start (bearer or Entra token)
    P->>C: read-only queries under the managed identity
    P->>D: topology, findings, unknowns
    W->>D: read findings
    W->>M: analysis and report sections
    A->>W: ask the chat copilot
    W->>P: chat request
    P->>M: grounded question with findings
    W-->>A: report, diagrams, shared deliverable link
```

Discovery is read-only. On Azure, `NETWORK_ASSESSMENT_DISCOVERY_BACKEND=resource-graph` (the default) runs one paged
Resource Graph query set per scope to build the model and uses Azure Resource Manager only for BGP, metrics,
diagnostics, cost and Log Analytics; the older `arm` backend keeps the per-subscription list loop for one more release.
`NETWORK_ASSESSMENT_SCOPES` lists the subscriptions or resource groups to assess; left blank it falls back to the
subscriptions given on the command line, then to every subscription the identity can list. The settings and the role
list are in [`.env.example`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.env.example) ("AZURE
DISCOVERY").

On AWS the same flow runs through `boto3`, which is an optional extra (`pip install ".[aws]"`). Without it the
`/discovery/*-aws` routes answer `501 aws_not_installed`. The appliance images install the extra. The AWS permission
list is
[`module.aws.yaml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/network_assessment/modules/network/module.aws.yaml).

!!! warning "Not yet run against a tenant"
    The Resource Graph discovery code has not had its acceptance run with a Reader-only identity; no cloud was
    reachable from the sessions that wrote it
    ([`TODO.md` T-726](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/TODO.md#t-726--resource-graph-discovery-acceptance-run-live-collectors-into-the-package-remove-the-arm-loop-change-set-d)).

## The package and the engine wheel

The `network_assessment` package is the application side: discovery modules for Azure and AWS, the AI engine, the
report engine (the long-form network report, an executive report, a knowledge-transfer pack, PDF through WeasyPrint),
the diagram engine (draw.io and Mermaid) and the delivery portal (Azure Blob Storage or Amazon S3).

The engine, `network-assessment-azure-engine`, is the part that decides what is true about a network. It is a separate
package in the same repository, version `0.1.6` today, and its base install depends on `pydantic` only, with no cloud
SDK. Live discovery sits behind its `azure` extra. The application imports it for the model, the classifier and the
rules. Because the base wheel cannot reach Azure, the website's [lab edition](lab-edition.md) installs that exact wheel
and still proves it has no way to build an Azure credential.

```mermaid
flowchart TB
    subgraph app [App repository]
        pkg[network_assessment<br/>discovery, AI, reports, diagrams, portal]
        eng[network-assessment-azure-engine<br/>model, rules, classifier, normalizer]
        pkg --> eng
    end
    eng -->|engine-v* release: wheel| addon[NetworkEyes AddOn<br/>lab edition]
```

Each `engine-v*` tag releases the wheel and the source archive on GitHub
([Releases and images](releases-and-images.md)). Publishing to PyPI was withdrawn on 2026-12-20; the engine is
released on GitHub only.

## The AI engine: two modes

One setting, `NETWORK_ASSESSMENT_AI_MODE`, picks the family of AI providers. The mode is `byo-api` only when the value is
exactly `byo-api`; unset, blank or any other word means `saas`.

| Mode | Engines | How it signs in | Who sets it up |
| --- | --- | --- | --- |
| `saas` (default) | `azure-openai` on Azure, `bedrock` on AWS, chosen by `NETWORK_ASSESSMENT_APPLIANCE_CLOUD` | The deployment's workload identity (managed identity or task role); no key | The deployer provisions the cloud AI resource |
| `byo-api` | `anthropic` and/or `openai` | An API key an administrator pastes on the **AI Engine** admin page, stored encrypted | An administrator, in the app |

The engine ids are exactly `azure-openai`, `bedrock`, `anthropic` and `openai`. In `byo-api`, when only one key is
stored that provider wins; when both are stored, the saved choice (`ai.activeEngine`) wins, and
`NETWORK_ASSESSMENT_AI_ENGINE_DEFAULT` breaks the tie when nothing is saved. The rules are written twice, in
[`ai-engine-rules.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/ai-engine-rules.ts)
for the web tier and
[`chat_agent.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/network_assessment/ai_engine/chat_agent.py)
for the API, and one shared table of test cases holds the two together.

```mermaid
flowchart TD
    mode{NETWORK_ASSESSMENT_AI_MODE<br/>is exactly byo-api?}
    mode -->|no| cloud{APPLIANCE_CLOUD}
    cloud -->|azure| aoai[azure-openai]
    cloud -->|aws| bed[bedrock]
    mode -->|yes| keys{keys stored}
    keys -->|one| that[that provider]
    keys -->|both| pick[saved choice, else AI_ENGINE_DEFAULT]
```

Model ids are settings with code defaults, not literals at call sites: a model saved on the AI Engine page wins over
`NETWORK_ASSESSMENT_ANTHROPIC_MODEL` and `NETWORK_ASSESSMENT_OPENAI_MODEL`, which win over the defaults in code. What the
`byo-api` mode sends out, and how the keys are kept, is on [Security and data](security-and-data.md).
