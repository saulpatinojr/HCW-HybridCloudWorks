# Deployment: the Azure edition (upstream, not here)

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/deployment/appliance.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below is unchanged apart from its
    links; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.

The edition of Cloud Crawler that reads a real Azure estate is the App, `saulpatinojr/HCW-CloudCrawler_App`. It runs
on Azure Container Apps beside an Azure MCP Server container, under a managed identity (an identity Azure gives a
running service, so no password is stored) or with a token passed on for the signed-in user
([ADR 0003](decisions/0003-runs-on-the-lab-host.md), "Context"). Deploying it belongs to that repository. Nothing in
this repository deploys to Azure, and there is no Terraform here (`infrastructure/README.md`).

Why the **lab** image refuses to start where Azure offers an identity: when the application is imported,
`src/cloud_crawler_lab/edition.py` checks that none of `IDENTITY_ENDPOINT`, `MSI_ENDPOINT`, `AZURE_CLIENT_SECRET`,
`AZURE_FEDERATED_TOKEN_FILE`, `AZURE_CLIENT_ID` and `AZURE_TENANT_ID` is set and that none of the cloud libraries
`azure`, `msal` and `boto3` can be imported, and refuses to start otherwise. It also blocks any later import of those
libraries. So a lab image started inside an Azure service that offers an identity never serves a request: the two
editions cannot be confused in deployment ([ADR 0001](decisions/0001-lab-edition-never-calls-azure.md)).

Both halves are proved on the built image, in `ci.yml` on every pull request and in `publish-images.yml` before
anything is published: `import azure` must fail inside the image, and a container started with `IDENTITY_ENDPOINT`
set must exit.
