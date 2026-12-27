# Deployment: the Azure appliance (upstream, not here)

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page was `docs/deployment/appliance.md` in the [HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn) repository. That
    day the owner moved the AddOn's documentation to this site, so this is now the only copy. A path the text
    names (such as `src/network_assessment/edition.py` or `.github/workflows/ci.yml`) is a file in that
    repository.

This AddOn is the lab edition only. The edition that runs inside a client's own Azure subscription (the
"appliance") is built in the App repository. This page explains the split and why the lab image refuses to start
where an Azure identity is offered.

The appliance edition is the App's: [`saulpatinojr/HCW-NetworkEyes_App`](https://github.com/saulpatinojr/HCW-NetworkEyes_App)
(the former Core, merged back on 2026-10-10); its documentation is the [NetworkEyes App](../../apps/networkeyes/index.md)
section of this site. Its plan is the `REFACTOR_APP.md` at the root of that repository (change set G and sections 12
and 15): **one Consumption Azure Container App** per client scope with a user-assigned managed identity holding `Reader`
on the allowlisted scopes (plus the optional reader roles and the custom `Network Assessment BGP Reader` role,
`docs/roles/network-assessment-bgp-reader.json` in the App, for the live-only rules), a Resource Graph snapshot
refreshed on a timer (one query set per refresh, never per visitor), cached results and no upload route. The App builds,
signs and publishes its images to `docker.io/hybridcloudworks/img-ne-appliance-app` (the old `cna` repository is
retired and never used) and its workflows deploy nothing: whoever runs the appliance pulls the images by digest. Since
2026-12-26 the App repository also holds a deployment that a person runs from their own computer; it is larger than
this plan (two Container Apps, a database and a vault), and [Deploy on Azure](../../apps/networkeyes/deploy-on-azure.md)
describes it. Nothing in this repository deploys to Azure.

Container Apps answer (validated in the program's design, not assumed): the appliance needs an Azure identity, scheduled
outbound Resource Graph and ARM calls and a public HTTPS endpoint, and nothing else; Container Apps provides identity,
TLS, scaling and logs with no VM or cluster, and the sibling App's Terraform is the template. Recommendation carried
from the program decisions (CONTRACT-DECISIONS item 21): `min_replicas 1`, `max_replicas 1`; scale-to-zero loses the
in-memory snapshot on idle and is an owner option (with a persisted last-good snapshot), not the default. The lab
edition stays on the lab host (ADR-0003): it needs no identity, and on the host "no identity reachable" is a
configuration fact.

Why the **lab** image refuses managed-identity endpoints: `src/network_assessment/edition.py` checks, at import of
the application, that no cloud SDK is importable and that none of `IDENTITY_ENDPOINT`, `MSI_ENDPOINT`,
`AZURE_CLIENT_SECRET`, `AZURE_FEDERATED_TOKEN_FILE`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` is set, and exits non-zero
otherwise. A lab image started inside an Azure compute environment that offers an identity therefore never serves a
request: the edition boundary (AddOn Integration Standard, section 19; ADR-0008 by analogy, ADR-0004) is enforced at
runtime, not only by the absence of packages. `publish-images.yml` proves both: `import azure` fails inside the image,
and a container started with `IDENTITY_ENDPOINT` set exits.
