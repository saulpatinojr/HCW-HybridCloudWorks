# Lab edition

The website carries a small, upload-only version of NetworkEyes: the **NetworkEyes AddOn**, at
[hybridcloudworks.com/tools/network-assessment](https://hybridcloudworks.com/tools/network-assessment). Its code is in
[saulpatinojr/HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn), and its own
documentation is the [NetworkEyes AddOn section](../../addons/networkeyes/index.md) of this site.

It exists so an architect can see what the engine makes of a real network in a couple of minutes, without deploying
anything and without giving the tool any access. A visitor runs an Azure Resource Graph query themselves, uploads the
export, and gets the topology, the findings and the rules the export cannot answer.

## Same engine, different edition

The lab edition installs the App's released engine wheel, `network-assessment-azure-engine`, unchanged: it is pinned in
the AddOn's `pyproject.toml` by its release address (the `# ENGINE_REF` line, `engine-v0.1.5` today) and by sha256 in its
lockfile. A scheduled workflow in the AddOn, `core-update.yml`, opens a pull request for each new `engine-v*` release.
Engine changes are made in the App and released; they are never patched in the AddOn. What reached the AddOn, and what
it did about it, is kept in its
[`UPSTREAM.md`](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/blob/main/UPSTREAM.md).

```mermaid
flowchart LR
    app[NetworkEyes App<br/>engine source] -->|engine-v* release| wheel[engine wheel<br/>pinned by sha256]
    wheel --> addon[NetworkEyes AddOn<br/>upload-only]
    visitor([Visitor]) -->|Resource Graph export| addon
    addon -->|findings, zip| visitor
    addon -. never .-> azure[Azure]
```

## What each edition can do

| | The App | The lab edition |
| --- | --- | --- |
| Input | Live, read-only discovery of Azure (and AWS with the `aws` extra) under a managed identity or an assumed role | An uploaded Azure Resource Graph export of `microsoft.network/*` rows; Azure only |
| Cloud access | Reads the scopes it is given `Reader` on | None by design: it refuses to start when an identity is offered |
| Rules | All of them, including the live-only rules (BGP, metrics, diagnostics, cost) when the optional roles are granted | The same rule registry; live-only rules stay listed as unknowns, because an export cannot answer them |
| AI analysis and chat | Yes, `saas` or `byo-api` | No |
| Output | Long-form report (HTML and PDF), draw.io diagrams, a shared deliverable portal | Findings in the page and a zip of results |
| Users and storage | Multi-user, Entra ID sign-in, PostgreSQL | No sign-in, nothing stored: results are in memory, visible only to the browser that sent the upload |
| Status | `v0.9.0`, not yet 1.0 | Not production |

## The lab edition's limits

| Limit | Value |
| --- | --- |
| Upload size | 5 MB |
| Rows per upload | 5,000 |
| Assessments the service holds at once | 200 |
| How long results live | 120 minutes, or until the visitor deletes them |

Uploads also need human verification, which fails closed: without its secret the upload route answers 503.

## Why the lab edition cannot reach Azure

The lab edition carries no cloud SDK, and its `edition.py` refuses to start when any of `IDENTITY_ENDPOINT`,
`MSI_ENDPOINT`, `AZURE_CLIENT_SECRET`, `AZURE_FEDERATED_TOKEN_FILE`, `AZURE_CLIENT_ID` or `AZURE_TENANT_ID` is set. The
engine wheel makes that possible: its base install depends on `pydantic` only, and live discovery is an optional extra
the AddOn never installs. So the website can run the engine on a visitor's export without the tool ever being able to
build an Azure credential. The [AddOn's appliance page](../../addons/networkeyes/appliance.md) explains the split from
the AddOn's side.

Every downloaded bundle carries a `NOT-FOR-PRODUCTION.md`. For anything beyond a first look, run the App.
