# Deployment: the Azure appliance (upstream, not here)

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page was `docs/deployment/appliance.md` in the AddOn repository
    [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn). That day the owner moved the AddOn's
    long-form documentation to this site, so there is one place to read it. Its links were updated to point where each file is now,
    and its facts were checked against the code on 2026-12-21. A path such as
    `src/...` or `.github/workflows/...` is a path in the AddOn repository unless the page says otherwise.

The appliance edition (`edition: "appliance"`, live Resource Graph and Cost Management collectors under a user-assigned
managed identity with `Reader` and `Cost Management Reader`, one Consumption Container App, no upload route) is
built in the upstream repository, [HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App): its code is
`src/cloud_assessor_appliance`, its image is `docker.io/hybridcloudworks/img-ca-appliance-app` (published by that
repository's `publish-images.yml`), and its Azure deployment is the Terraform in `infrastructure/terraform/appliance-azure/`.
The plan it follows is [`REFACTOR_APP.md`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REFACTOR_APP.md)
(sections 7.3 to 7.11, 12 and 15), and the App's own pages are in the [Cloud Assessor App](../../apps/cloud-assessor/index.md)
section of this site. Nothing in this repository deploys to Azure.

Why the **lab** image refuses managed-identity endpoints: `src/cloud_assessment_lab/edition.py` checks, at import of
the application, that no cloud SDK is importable and that none of `IDENTITY_ENDPOINT`, `MSI_ENDPOINT`,
`AZURE_CLIENT_SECRET`, `AZURE_FEDERATED_TOKEN_FILE`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` is set, and exits non-zero
otherwise. A lab image started inside an Azure compute environment that offers an identity therefore never serves a
request: the edition boundary ([AddOn Integration Standard](../../standards/addon-integration-standard.md), section 19; [ADR-0008](../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md) by analogy) is enforced at runtime, not
only by the absence of packages. [`publish-images.yml`](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/.github/workflows/publish-images.yml) proves both: `import azure` fails inside the image, and a
container started with `IDENTITY_ENDPOINT` set exits.

The appliance runs one replica (`min_replicas = 1`, `max_replicas = 1` in that Terraform, following CONTRACT-DECISIONS
item 21); scale-to-zero is an owner option (the in-memory snapshot is lost on idle), not the default.
