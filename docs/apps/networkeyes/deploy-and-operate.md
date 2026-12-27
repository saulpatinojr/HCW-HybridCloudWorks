# Deploy and operate

!!! tip "Deploying to Azure? There is a ready-made way"
    [Deploy on Azure](deploy-on-azure.md) builds everything in one resource group with one script, and removes it with
    another. It picks the digests, checks the signatures (not the provenance attestation, the second half of step 2)
    and supplies the settings.

This page is for running the images any other way. The App repository's workflows build, scan, sign and publish the
images and deploy nothing: no workflow signs in to a cloud, calls another repository or tells anyone that a new image
exists. Whoever runs the images (a person or a separate project, called the deployer here) pulls them, verifies them
and supplies the settings, and looks after that deployment.

It covers where the images are, how to check them before running them, which settings they read,
and how a running deployment learns that a newer build exists.

## 1. Pick a digest

All images are in one public Docker Hub repository, `docker.io/hybridcloudworks/img-ne-appliance-app`. A tag is for
people; a digest (the `sha256:` fingerprint of the exact image) is what you deploy.

- For a **release**, the GitHub Release notes list the four version tags (`X.Y.Z` for the CLI image,
  `api-X.Y.Z`, `web-X.Y.Z` and `migrator-X.Y.Z`) with the digest of each. The current release is
  [`v0.9.2`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/releases/tag/v0.9.2).
- For a **build between releases**, the step summary of each
  [`200-build-images.yml` run](https://github.com/saulpatinojr/HCW-NetworkEyes_App/actions/workflows/200-build-images.yml)
  has one row per component with its tags, its digest and whether it is signed.

Never deploy a floating `*-latest` tag: it moves with each build on `main`. Tag names are on
[Releases and images](releases-and-images.md).

## 2. Verify the digest before you run it

Every published digest is signed with cosign (keyless, under the build workflow's own GitHub identity) and carries a
SLSA provenance attestation. A digest that does not verify must not be deployed. bash, with `cosign` and `jq`
installed. These lines are for the person deploying the images: set `IMAGE` to the full digest you picked in step 1
(the 64 hexadecimal characters after `sha256:`):

```bash
IMAGE=docker.io/hybridcloudworks/img-ne-appliance-app@sha256:<64 hex>
ID=https://github.com/saulpatinojr/HCW-NetworkEyes_App/.github/workflows/200-build-images.yml@refs/heads/main
ISS=https://token.actions.githubusercontent.com
cosign verify "$IMAGE" --certificate-identity "$ID" --certificate-oidc-issuer "$ISS"
cosign verify-attestation "$IMAGE" --type slsaprovenance02 --certificate-identity "$ID" --certificate-oidc-issuer "$ISS" | jq -r '.payload | @base64d | fromjson | .predicate.builder.id'
```

What a good result looks like:

1. `cosign verify` exits 0 and prints the verified signature as JSON.
2. The last command prints one line that starts with
   `https://github.com/saulpatinojr/HCW-NetworkEyes_App/actions/runs/` (a run of the App repository). `cosign
   verify-attestation` does not check that line for you, so read it.

Anything else (a non-zero exit, or a builder id from somewhere else) means the image is not the one the App's workflow
built. These commands come from the App's
[README, "Verifying images"](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/README.md#verifying-images).
The release workflow makes the same checks, and also binds the digest to its commit through the image's
`org.opencontainers.image.revision` label, with
[`verify_signed_digest.sh`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/scripts/ci/verify_signed_digest.sh);
that script reads GitHub Actions variables and is written to run inside a workflow.

## 3. Supply the runtime settings

[`.env.example`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.env.example) at the root of the App
repository is the complete list of what the images read, each with a one-line comment. Secrets come from the
deployment's own vault (Azure Key Vault or AWS Secrets Manager) as container secrets, never from a command line or a
committed file. The settings that shape a deployment most:

| Setting | What it decides |
| --- | --- |
| `NETWORK_ASSESSMENT_APPLIANCE_CLOUD` | `azure` or `aws`: which cloud's AI engine applies in `saas`. Setting it turns on appliance mode, in which the API refuses to start without `DATABASE_URL` and an internal-call check |
| `NETWORK_ASSESSMENT_AI_MODE` | `saas` (default) or `byo-api`; see [Security and data](security-and-data.md) before choosing `byo-api` |
| `NETWORK_ASSESSMENT_AI_ENGINE_DEFAULT` | The engine that breaks a tie: `azure-openai`, `bedrock`, `anthropic` or `openai` |
| `AZURE_OPENAI_*` / `NETWORK_ASSESSMENT_BEDROCK_*` | The `saas` engine's endpoint, deployment or model id |
| `CREDENTIAL_ENCRYPTION_KEY` | Base64 32-byte key that encrypts stored AWS secret keys and bring-your-own AI keys. Read by the web tier always, and by the API in `byo-api` |
| `NETWORK_ASSESSMENT_API_TOKEN`, `NETWORK_ASSESSMENT_ENTRA_TENANT_ID`, `NETWORK_ASSESSMENT_ENTRA_AUDIENCE` | How the API checks calls from the web tier |
| `NETWORK_ASSESSMENT_SCOPES`, `NETWORK_ASSESSMENT_DISCOVERY_BACKEND` | What Azure discovery reads, and how |

!!! warning "The encryption key has one name inside the containers"
    In the containers the setting is `CREDENTIAL_ENCRYPTION_KEY`, with no prefix. A container variable called
    `NETWORK_ASSESSMENT_CREDENTIAL_ENCRYPTION_KEY` is ignored. Changing the key's value makes every stored key
    unreadable at once: the app fails closed until an administrator pastes each key in again. There is no
    re-encryption.

!!! note "Old setting names"
    Settings used to be called `CNA_<NAME>`. Current images still read the old name when the new one has no value, but
    an older image reads only the old names. While old and new images run side by side, or when rolling back, set both
    names to the same value.

Microsoft sign-in for people needs an Entra app registration: set `AZURE_AD_TENANT_ID` and `AZURE_AD_CLIENT_ID`. From
0.9.2, a deployment on Azure can leave out `AZURE_AD_CLIENT_SECRET`: when the web container has a user-assigned managed
identity (`AZURE_CLIENT_ID`) that the registration trusts through a
[federated credential](https://learn.microsoft.com/entra/workload-id/workload-identity-federation-config-app-trust-managed-identity),
the app signs in with that identity. When a secret is set, the secret is used. Earlier versions always need it.

The identity that reads Azure is a managed identity, never a secret. In appliance mode the startup refuses to run when any of
`AZURE_CLIENT_SECRET`, `AZURE_CLIENT_CERTIFICATE_PATH`, `AZURE_USERNAME`, `AZURE_PASSWORD`, `AZURE_FEDERATED_TOKEN_FILE`
or `AZURE_AUTHORITY_HOST` is set. Give that identity `Reader` on each scope to assess, plus any of the optional reader
roles listed in `.env.example`. The custom BGP reader role is the data file
[`docs/roles/network-assessment-bgp-reader.json`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/docs/roles/network-assessment-bgp-reader.json)
in the App repository.

Run the `migrator` image once per deployment, against the database. It applies pending Prisma migrations, creates or
updates the break-glass local administrator account when `LOCAL_ADMIN_PASSWORD` is set (it does nothing for that
account otherwise), and exits. The web image answers `/api/health` and the API answers `/health` and `/ready`; both
images use these for their container health checks.

## 4. Learn about newer builds: the image-update check

Each running web tier compares the build it runs with the newest build the registry carries under the same floating tag
(for the web image, `web-latest`), and shows the answer on the **Admin → Updates** page. It uses the pull-only registry
credential the deployment already has and contacts only the registry. Nothing updates itself: the deployer decides when
to roll out a newer digest.

| Setting | Set by | Meaning |
| --- | --- | --- |
| `NETWORK_ASSESSMENT_BUILD_SHA` | the build (baked into every image) | The commit the image was built from; never set by hand |
| `NETWORK_ASSESSMENT_WEB_IMAGE` | the deployer | The web image reference it deployed, tag and digest |
| `NETWORK_ASSESSMENT_IMAGE_REGISTRY_USERNAME` | the deployer | Registry pull user name |
| `NETWORK_ASSESSMENT_IMAGE_REGISTRY_TOKEN` | the deployer, as a container secret | Read-only registry pull token |
| `NETWORK_ASSESSMENT_IMAGE_UPDATE_CHECK_INTERVAL_MINUTES` | the deployer (default `60`) | How long an answer is cached; `0` switches the check off |

A missing value makes the page say "unknown", never a false "up to date". The code is
[`image-update.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/image-update.ts).

## Outbound connections a deployer must allow

- The cloud APIs the discovery reads (Azure Resource Graph and Resource Manager, or AWS).
- The `saas` AI engine in the same cloud, or, in `byo-api`, `api.anthropic.com` and `api.openai.com`. That outbound
  rule has not had its security review; it is the deployer's to review
  ([`REVIEW.md` R-011](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-011--security-review-of-the-bring-your-own-ai-key-path-and-provider-egress)).
- `learn.microsoft.com`, in every mode, when a report is generated: the categories of the findings are sent as search
  words to find documentation links.
- The container registry, for the image-update check.
