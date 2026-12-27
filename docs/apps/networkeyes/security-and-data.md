# Security and data

This page says which secrets the NetworkEyes App holds and where, what data can leave a running appliance, how the
repository keeps itself standalone, and which identity signs its images. Anything a deployer controls (network rules,
the vault, the database) is out of the App repository's hands and is named as such.

## Credentials: what is stored where

| Credential | Where it lives | Who can see it |
| --- | --- | --- |
| The appliance's Azure identity | A user-assigned managed identity given by Azure to the running container; no password or key | Nobody: there is nothing to read |
| Bring-your-own AI keys (Anthropic, OpenAI), `byo-api` only | The application database, encrypted, as `AppSetting` rows `ai.byo.<provider>.apiKey` | Decrypted only on the server, by the web tier for its completions and by the API for chat. The admin page shows the last four characters, nothing more |
| AWS secret access keys for AWS discovery | The application database, encrypted with the same key | Decrypted by the web tier's server code when it starts an AWS discovery, and passed to the API's internal discovery route |
| `CREDENTIAL_ENCRYPTION_KEY` | The deployment's vault, handed to the containers as a container secret | The web tier always; the API in `byo-api` |
| `NETWORK_ASSESSMENT_API_TOKEN`, the NextAuth secret, the database password | The deployment's vault | The containers that need them |
| The Entra client secret for Microsoft sign-in | Not needed on Azure from 0.9.2: the app registration trusts the managed identity, and [Deploy on Azure](deploy-on-azure.md) creates no secret. A deployment that does use one keeps it in its vault | The web tier, when one is set |

**How the stored keys are encrypted.** AES-256-GCM with a 96-bit random nonce (a value used once, for one encryption)
and a full 128-bit integrity tag; a stored value is `nonce:tag:ciphertext`, each part in base64. A value with a short tag
is refused. The web tier
([`crypto.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/crypto.ts))
and the API
([`credential_crypto.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/network_assessment/core/credential_crypto.py))
are two copies of one scheme, and a test value made by Node proves the Python side reads it.

**The bring-your-own keys are the only secrets anyone types into the app.** They are never accepted through an
environment variable, Terraform or a workflow input. Beside each key the database keeps:

- `keyHint`: the last four characters, for the admin page;
- `model`: an optional model override;
- `acknowledgement`: who ticked "I understand what is sent", when, and which version of the wording;
- `history`: every save and removal of the key, with who and when. It never holds a key.

The **AI Engine** page (`/admin/ai-engine`) is for administrators only. In `saas` mode the server refuses to save a
bring-your-own key, never decrypts or uses a stored one, and sends nothing to Anthropic or OpenAI; removing a leftover
key stays allowed in every mode. The key list is in
[`ai-byo-credentials.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/ai-byo-credentials.ts).

The Azure identity cannot be swapped for a secret. In appliance mode the credential builder exits before any credential
exists when `AZURE_CLIENT_SECRET`, `AZURE_CLIENT_CERTIFICATE_PATH`, `AZURE_USERNAME`, `AZURE_PASSWORD`,
`AZURE_FEDERATED_TOKEN_FILE` or `AZURE_AUTHORITY_HOST` is set
([`auth.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/network_assessment/core/auth.py)). The scan is
read-only: the identity needs `Reader` and optional reader roles, never a write role.

## What leaves the appliance

```mermaid
flowchart LR
    app[NetworkEyes appliance]
    app -->|always: read-only queries| cloud[Azure or AWS APIs]
    app -->|saas: same cloud, workload identity| saas[Azure OpenAI or Bedrock]
    app -.->|byo-api only: assessment data| byo[api.anthropic.com<br/>api.openai.com]
    app -->|every mode: finding categories as search words| learn[learn.microsoft.com]
    app -->|update check: pull-only| reg[Docker Hub registry]
```

In **`saas`** mode the AI engine is the cloud provider's own service in the same cloud, reached with the deployment's
workload identity.

In **`byo-api`** mode the appliance sends assessment data over the internet to the provider whose key is in use, each
time someone runs an AI analysis or compliance check, generates a report or uses the chat copilot. In short: anything
the discovery collected about the network, anything in a finding, and the first part of any uploaded document can be
sent. That includes resource names, regions, settings, IP addresses and ranges, DNS servers, routes and network security
group rules; the last 24 hours of measurements and live state; monitoring set-up; Microsoft Defender for Cloud's
unhealthy network assessments; network egress spend and cost estimates; the findings; organization and engagement names,
report titles and, for reports, the tenant and subscription ids of each scanned credential; and the chat. Cloud
credentials and other stored secrets are never sent. An administrator must tick a box confirming the full wording
([`ai-byo-disclosure.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/ai-byo-disclosure.ts))
before a key can be saved.

In **every mode**, generating a report sends the categories of the findings (a few words each) to `learn.microsoft.com`
as search words, to find documentation links. Nothing else goes there.

The diagram editor is self-hosted inside the web image, so diagrams are not posted to a public editor
([`REVIEW.md` R-019](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-019--diagram-editor-sends-network-topology-to-embeddiagramsnet)).

!!! warning "The `byo-api` review is half done"
    The application half of the security review (key entry, storage, decryption, removal) was done on 2026-12-18 and
    found no Critical or High issue; its Medium and Low findings were fixed or recorded. The other half, the outbound
    firewall rule to `api.anthropic.com` and `api.openai.com`, cannot be reviewed in the App repository: its
    [Azure deployment](deploy-on-azure.md) uses the `saas` mode and has no outbound firewall. Until it is recorded, `byo-api` is not approved for 1.0
    ([`REVIEW.md` R-011](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-011--security-review-of-the-bring-your-own-ai-key-path-and-provider-egress),
    [R-021](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-021--byo-api-mode-scope-for-10)).

## The standalone boundary

NetworkEyes stands alone (owner decision 2026-10-25). The App repository builds, scans, signs and publishes its own
images and depends on nothing but itself and its Docker Hub repository:

- no workflow, script, Dockerfile, application code or live document names, calls, dispatches to or reads a setting from
  another product's appliance repositories;
- the build, release and cleanup workflows use no GitHub App; only the owner-approved, manual
  `390-repository-admin.yml` does;
- Docker Hub is reached through Docker's OIDC connection (a short-lived sign-in issued to the workflow run), so the
  publishing workflows hold no stored Docker Hub password. The one stored registry credential is the personal access
  token the weekly cleanup (`370`) uses to delete old tags.

Two tests fail when that comes back:
[`test_standalone_boundary.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/tests/security/test_standalone_boundary.py)
for the repository and
[`standalone-boundary.test.ts`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/apps/network-assessment-web/lib/standalone-boundary.test.ts)
for the web tier. They read files; they do not prove what a workflow does when it runs.

The one downstream build allowed to depend on the App is the [lab edition](lab-edition.md), which installs the engine
wheel. The App calls nothing in it.

## The signing identity

| What | Signed by | Verify with |
| --- | --- | --- |
| Each image digest | cosign, keyless, identity `https://github.com/saulpatinojr/HCW-NetworkEyes_App/.github/workflows/200-build-images.yml@refs/heads/main`, issuer `https://token.actions.githubusercontent.com`, plus a SLSA v0.2 provenance attestation | `cosign verify` and `cosign verify-attestation` ([Deploy and operate](deploy-and-operate.md)) |
| Each engine wheel and source archive, from the first `engine-v*` release after 2026-11-24 | GitHub artifact attestation from `320-release-engine.yml` | `gh attestation verify --bundle` ([Releases and images](releases-and-images.md)) |

The identity is tied to the repository name, the workflow file name and the default branch. Renaming or moving any of
them changes the identity and breaks verification for everyone who pinned the old one, so such a change is announced in
`CHANGELOG.md` and the release notes.
