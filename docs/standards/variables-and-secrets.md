# Variables and secrets: naming and placement

[Naming-Convention](../standards/naming-convention.md) names *resources*. This page names
*values*: the variables, secrets, workspace settings and app settings that
resources are configured with, and decides where each one is stored.

Two questions, in this order:

1. **Placement.** Which of the four stores holds this value? Placement is a
   disclosure-boundary decision: it fixes who can read the value, what has to
   happen to rotate it, and which logs it can leak into. Get it wrong and no
   amount of naming discipline helps.
2. **Naming.** What is it called in that store? Naming is a legibility
   decision, and it is cheap only at creation: a name already set in HCP
   Terraform, GitHub or an app setting cannot be changed without a coordinated
   change across every consumer.

[Required inputs](../standards/required-inputs.md) is the *inventory*: what
exists, who consumes it, whether it is provisioned. This page is the *rule* that
decides where the next entry goes and what it is called. The two are meant to be
read together: the inventory records the fact, this page justifies it.

> **"CHECKLIST §n" below is a citation to a document that no longer exists.**
> `CHECKLIST.md` was the root required-input inventory until 2026-08-20, when it
> was merged into `REVIEW.md`; `REVIEW.md`'s Part 4 then became
> [Required inputs](../standards/required-inputs.md) on 2026-08-29, and
> `REVIEW.md` was deleted. Every `CHECKLIST §n` on this page is therefore a
> record of where a value was inventoried *at the time the placement was
> decided*, and it is kept for that reason rather than rewritten. **The section
> numbers do not carry across:** CHECKLIST was organised by consumer (§1
> Functions identity, §4 AI providers, §7 CI inputs) and Required inputs is
> organised by store (§4.1 the Terraform workspace, §4.2 GitHub variables, §4.6
> Key Vault). To find a value today, search Required inputs for its name.

> **This page contains no values, and must not acquire any.** It uses the
> inventory's placeholder format: `X` = letter, `0` = number, `!` = special
> character; GUIDs as `00000000-0000-0000-0000-000000000000`. That includes
> subscription, tenant and client IDs, which are identifiers rather than
> credentials but are still not published.

---

## The four stores

In precedence order. When more than one store could hold a value, the earlier
one wins.

| # | Store | Holds | Read by | Written by |
| --- | --- | --- | --- | --- |
| 1 | **Azure Key Vault** `kv-site-prod-cus-01` | Runtime application secrets | Function App managed identity, via `@Microsoft.KeyVault(SecretUri=…)` app settings. Nothing reads the vault at run time: `src/lib/secret-vault.js` can only write | A human, out-of-band, during a seeding window |
| 2 | **HCP Terraform workspace** `hcw-azure` | What Terraform needs to authenticate and to plan | The run environment and the `azurerm` / `cloudflare` providers | An operator in the workspace UI |
| 3 | **GitHub Actions variables** | Non-sensitive CI/CD configuration | `${{ vars.* }}` in workflows | `gh variable set`, or the repository settings UI |
| 4 | **GitHub Actions secrets** | Last resort: credentials to systems that offer no federation | `${{ secrets.* }}` in workflows | `gh secret set` |

The order is not arbitrary. It runs from *narrowest reader set and strongest
authentication* to *widest and weakest*:

- Key Vault values are readable only by a managed identity that must reach the
  vault over the Functions integration subnet: `network_acls.default_action`
  is `Deny` and the only VNet rule is that subnet. There is no credential to
  steal and no static reader.
- HCP Terraform workspace values are readable by anything that can start a run
  in that workspace, which is a small, named group.
- GitHub variables are readable by anyone who can read the repository: this
  one is public, and by any workflow, including ones added in a future PR.
- GitHub secrets are readable by any workflow with the right trigger. Masking
  is best-effort log redaction, not access control: a workflow that can read a
  secret can print it anywhere GitHub is not looking.

### Three outcomes that are not stores

A value that lands on one of these is *correctly placed nowhere*, and the
record of that decision is the artefact.

| Outcome | Meaning | Examples in this repository |
| --- | --- | --- |
| **Derived** | Terraform computes it from a resource it already manages, or a workflow fetches it after OIDC login. Nobody types it anywhere | `COSMOS_ENDPOINT`, `STORAGE_BLOB_ENDPOINT`, `STORAGE_ACCOUNT_NAME`, `KEY_VAULT_URI`: all set from resource attributes in `infra/functionapp.tf` |
| **Deliberately absent** | The value must *not* exist. Provisioning it changes behaviour for the worse | `COSMOS_KEY`, `AZURE_OPENAI_KEY`, `STORAGE_ACCOUNT_KEY`, `STORAGE_CONNECTION_STRING`, `COSMOS_CONNECTION_STRING` |
| **Generated in place** | The value is created on the host that consumes it and never moves | `LABS_AGENT_CERT_PATH`: the agent's private key is generated on the VPS by `lab-host/ansible` (role `labs_agent`), owned by root with group `hcw-labs-agent` and mode `0640` so the service user reads it and nobody else can, and only the public certificate is uploaded |

"Deliberately absent" is a placement outcome, not a gap, and it needs to be
written down as firmly as a real placement; otherwise the next person to see
an unset name provisions it to silence a linter. `COSMOS_KEY` is the worked
example: `connectCosmos()` uses a key only when the value is non-empty and
otherwise falls through to `DefaultAzureCredential`. An unset GitHub secret
interpolates to the empty string, so the workflow already takes the Entra path.
Setting it would switch the client to key authentication against an account
where `cosmos_local_auth_disabled = true`: key auth is off, so the "fix"
converts a working path into a rejected one. Two of the retired names
(`STORAGE_ACCOUNT_KEY`, `STORAGE_CONNECTION_STRING`) are additionally defended
by a test asserting the module cannot read them again, which is what
"deliberately absent" looks like when you want it to survive contact with a
future contributor.

### There is no fifth store

All workflows use GitHub-hosted runners. The repository has no Container Apps
runner job, runner image, Docker Hub dependency, or runner-specific secrets.

---

## Placement: the decision procedure

Ask these in order. The first question that answers `yes` decides the store;
stop there.

**Q1: Should this value exist at all?**
If the platform offers an identity-based path to the same capability, the
credential must not be created. Cosmos with `local_auth_disabled`, Azure OpenAI
with `DefaultAzureCredential`, Storage with user-delegation SAS, and Cosmos
change-feed bindings with `__credential = "managedidentity"` all remove a secret
rather than store one.
→ **Deliberately absent.** Record the name, the reason, and what breaks if
someone provisions it.

**Q2: Is the value generated on the machine that consumes it, and does it never
need to move?**
Private keys generated on their host are the case. Upload the public half only.
→ **Generated in place.** No store; record the file path and its permissions.

**Q3: Can Terraform compute it from a resource it manages, or can a workflow
fetch it at run time after OIDC login?**
Endpoints, hostnames, vault URIs, account names, connection targets. A value
that can be derived must not be stored, because a stored copy is a second
source of truth that goes stale silently, and it goes stale precisely when the
resource is replaced, which is when you are least able to notice.
→ **Derived.** It appears as a resource attribute, a Terraform output, or an
`az` lookup in the workflow.

**Q4: Is it read at run time by application code, and is it sensitive?**
→ **Store 1, Azure Key Vault.** The Function App gets it either as an app
setting holding a `@Microsoft.KeyVault(SecretUri=…)` reference, resolved by
the host before the process starts. There is no run-time read path: the
`getSecret()` route for multi-line values was deleted on 2026-08-29 (see below).
Terraform creates the vault, the RBAC and the *reference*; a human seeds the
*value*.

**Q5: Does Terraform need it to authenticate, or as a plan input?**
→ **Store 2, HCP Terraform workspace.** Authentication values are
**Environment** variables; configuration inputs are **Terraform** variables. The
distinction is mechanical, not stylistic: an Environment variable is exported
into the run's process environment where the provider's own credential chain
reads it; a Terraform variable is bound to a `variable` block by exact name and
is invisible to anything that is not that block.

**Q6: Does a GitHub workflow need it, and is it non-sensitive?**
Identifiers, hostnames, resource group names, public URLs, feature flags, runner
selection.
→ **Store 3, GitHub Actions variables.**

**Q7: Is it still here?**
Then it is a credential to a system that offers GitHub no federation path.
→ **Store 4, GitHub Actions secrets**, and the CHECKLIST entry must say which
system, why federation is unavailable, and what the rotation trigger is. An
entry without that justification is a defect, not an inventory item.

---

## The hard cases

### A value that is not secret but is needed at build time by the frontend

**Store 3, always. Never store 4.**

Vite inlines every `VITE_*` variable into the bundle at build time. The value
ships to the browser and is readable with view-source. Storing it as a GitHub
secret therefore buys exactly nothing in confidentiality, and costs two real
things:

- **Log legibility.** GitHub masks a secret's value everywhere it appears in
  workflow output. A masked API base URL turns build logs, npm error messages
  and failed-request diagnostics into `***`, which is precisely the information
  you need when the build is failing. If the value is a common substring, it
  mangles unrelated lines too.
- **A false expectation.** The next reader sees `secrets.` and concludes the
  value is confidential. It is in the bundle. Now there is a documented
  disagreement between the storage mechanism and the truth, and the mechanism
  usually wins the argument.

This was exactly the `AZURE_FUNCTIONS_URL` defect (CHECKLIST §7): a public API
base URL referenced as `${{ secrets.AZURE_FUNCTIONS_URL }}` and fed straight
into `VITE_AZURE_FUNCTIONS_URL`. Fixed 2026-08-18 while the value was still
unset everywhere: the workflow now reads `${{ vars.FUNCTIONS_URL }}`: a
repository variable alongside the `VITE_*` entries five lines below it, with
the provider prefix dropped per the naming rule.

**The rule:** if the value ends up in a public artefact; a JS bundle, a
container image layer, an HTML page, a public DNS record: it is not a secret,
whatever it looks like.

### A value needed by both Terraform and a GitHub workflow

**One writer, and everything else derives.** Terraform owns the value; the
workflow obtains it. In order of preference:

1. **The workflow fetches it at run time** after `azure/login` with OIDC
   `az functionapp show`, `az staticwebapp secrets list`, and so on. Nothing is
   stored, nothing goes stale.
2. **The Terraform output feeds a GitHub variable or secret**, and the two
   names mirror each other exactly, per the IaC Repository Standard: output
   `app_hostname` → variable `APP_HOSTNAME`; output `client_id` → secret
   `CLIENT_ID` (a secret since #1618, for the reason under "Subscription,
   tenant and client IDs"). The GitHub copy is a **cache**, not a source; when the resource is replaced, the
   cache is stale and the CHECKLIST entry is what tells the next person which
   side to trust.

What must not happen is the same value being typed independently into two
stores. `COSMOS_ENDPOINT` was the example: a runtime app setting derived from
the resource *and* a hand-set GitHub secret holding the same string. Since
2026-08-20 the GitHub side is the variable `vars.COSMOS_ENDPOINT`, written by
`scripts/set-github-variables.ps1` from the Terraform output, so the resource
is authoritative and the variable is its cache.

### Subscription, tenant and client IDs

**Store 4, GitHub Actions secrets, since 2026-11-09**, for the masking alone:
the two subscription ids (`secrets.SUBSCRIPTION_ID`,
`secrets.SUBSCRIPTION_MGMT_ID`, #1610) and the tenant id and the six client ids
the workflows sign in with (`secrets.TENANT_ID`, `secrets.CLIENT_ID`,
`secrets.READER_CLIENT_ID`, `secrets.MANIFEST_WINDOW_CLIENT_ID`,
`secrets.COPILOT_REVIEW_CLIENT_ID`, `secrets.ARC_RUN_CLIENT_ID`,
`secrets.ALERT_READER_CLIENT_ID`,
[#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)).
They were stored as variables until then; the reason they moved is below. A
seventh client id, `FRONTEND_DEPLOY_CLIENT_ID`
([#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617)),
was a secret from the start, and so was the eighth, `STATE_BACKUP_CLIENT_ID`
(the daily copy of the Terraform state).

Under workload identity federation these are identifiers, not credentials.
Possession of a client ID grants nothing. The trust decision is made by the
federated identity credential, which pins **issuer + subject + audience**
`https://token.actions.githubusercontent.com`, `repo:<org>/<repo>:ref:…` or
`repo:<org>/<repo>:environment:<name>` (`production`, `production-backend`,
`copilot`, `lab-host-arc` or `terraform-state-backup`), and
`api://AzureADTokenExchange`. A token that does not match all three is refused
with AADSTS70021 no matter who is holding the client ID.

Note the deliberate asymmetry with Terraform, where the same values are marked
`sensitive`:

| Mechanism | What it is | Why it is set the way it is |
| --- | --- | --- |
| Terraform `sensitive = true` | A log-hygiene flag: redacts the value from plan output and CI logs | Keeps subscription IDs out of run logs that get pasted into issues |
| GitHub `secrets` | A storage-and-masking mechanism with a different reader set from `vars` | Chosen for the subscription, tenant and client ids (below) because the masking is the point: this repository's logs are public. The cost is that a GUID in an error message shows as `***`, so diagnosis reads the id from Azure instead |

The two do not have to agree, and treating `sensitive` as a synonym for "must be
a GitHub secret" is how identifiers end up in the last-resort column.

**The subscription, tenant and client ids are secrets, for the log (2026-11-09, [#1610](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1610) and [#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)).**
This repository is public, so its Actions logs are public, and GitHub prints a
step's `env:` and `with:` values in the log: a variable as it is, a secret as
`***`. A job-level `SUBSCRIPTION_ID: ${{ vars.SUBSCRIPTION_ID }}` therefore put
the real Application subscription id in every step of a public run, which
the repository's own rule (no real tenant, subscription or application id in
anything public) does not allow, even though a subscription id grants nothing
by itself. The tenant id and the client ids were printed the same way, in
`azure/login`'s `with:` block on every run that signs in. So all ten are
repository secrets: `SUBSCRIPTION_ID`, `SUBSCRIPTION_MGMT_ID`, `TENANT_ID`,
`CLIENT_ID`, `READER_CLIENT_ID`, `MANIFEST_WINDOW_CLIENT_ID`,
`COPILOT_REVIEW_CLIENT_ID`, `ARC_RUN_CLIENT_ID` and `ALERT_READER_CLIENT_ID`
(and, since then, `FRONTEND_DEPLOY_CLIENT_ID` and `STATE_BACKUP_CLIENT_ID`).
Every workflow reads `secrets.`, with no fallback to `vars.`, and
`scripts/azure-ids-secrets.test.mjs` fails on a `vars.` read of any of them.
They are still identifiers: the store is chosen for the masking, not because
the value is a credential, which is the same reasoning as the Agents copies
below.
[`scripts/Set-SubscriptionSecrets.ps1`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/Set-SubscriptionSecrets.ps1)
sets any of them without printing a value, and `scripts/set-github-variables.ps1`
seeds them as secrets.

Two things follow from GitHub's rules for secrets. A job's `if:` cannot read
`secrets` ([GitHub Docs, "Example: Using
secrets"](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-secrets)),
so the five workflows that test their client-id secret first, and fail when it is empty
(`monitor-functions-registered.yml`, `monitor-unresolved-secrets.yml`,
`checks-weekly.yml` (its alert check), `publish-content-manifest.yml`,
`remove-ci-access-windows.yml`) each have a small `armed` job that reads the
secret into `env` and answers true or false, and the Azure job needs it. And a
secret cannot be read back, so a runbook that once copied one of these ids with
`gh variable get` now reads it from Azure (`az account show`, `az identity
show`) instead.

**Not moved, on purpose:** `VITE_ENTRA_CLIENT_ID` and `VITE_ENTRA_TENANT_ID`
are built into the public website's JavaScript for sign-in, so anyone can read
them from the site and masking them in a log would hide nothing.
`MANIFEST_APP_ID` and `COPILOT_REVIEW_APP_ID` are numeric GitHub App ids, and
the `CLOUDFLARE_*` values are Cloudflare's; none is an Azure id.

**One documented exception: the Agents store for Copilot's runner.** The job
GitHub runs before a Copilot code review or cloud-agent session replays
`copilot-setup-steps.yml` in Copilot's own runner, and that runner resolves
no `vars.*`: observed on the first review session, PR #378, 2026-09-06,
where `azure/login` printed a `with:` block with every variable input empty.
The only store it exposes is **Agents**, and GitHub's own Azure example reads
its inputs from it with `secrets.`. So the client, tenant, subscription and
App identifiers are mirrored there as well (`COPILOT_REVIEW_CLIENT_ID`,
`COPILOT_REVIEW_TENANT_ID`, `COPILOT_REVIEW_SUBSCRIPTION_ID`,
`COPILOT_REVIEW_APP_ID`: owner step 2b, issue #381, done 2026-09-06 and
listed in [Required inputs §4.3](required-inputs.md)), and the workflow
prefers them, falling back to the repository's own secrets (the client id has
the same name in both stores, so one `secrets.COPILOT_REVIEW_CLIENT_ID` read
finds whichever the runner has). They are still identifiers,
still not credentials; the store is chosen by what the reader can see, not by
what the value is. A rotation changes both copies.

### Why OIDC federation means zero long-lived cloud credentials in GitHub

Both cloud handshakes in this estate are federated, and neither has a secret:

| Handshake | Identity | Trust anchor | Created by |
| --- | --- | --- | --- |
| HCP Terraform → Azure | `id-plat-terraform-prod-cus-01` | `TFC_AZURE_PROVIDER_AUTH=true` plus federated credentials `tfc-plan` / `tfc-apply`, issuer `https://app.terraform.io` | `scripts/bootstrap-terraform-oidc.ps1`, once, outside Terraform state. Since 2026-11-23 the identity also holds one permission outside Azure resources: the Microsoft Graph application permission `Application.ReadWrite.OwnedBy` (create app registrations, and change or delete only the ones it owns), given by the owner by hand so Terraform can manage Muse's app registration ([runbook](../runbooks/muse-azure-reader.md), "Turn it on" step 1; [ADR 0043](../decisions/0043-muse-azure-reader.md)). It adds no secret: the sign-in is the same federated one |
| GitHub Actions → Azure (backend deploy) | the `github_deploy` user-assigned identity | Federated credentials on issuer `https://token.actions.githubusercontent.com`, subject-pinned to the `production-backend` environment only, in both the name and immutable-ID forms: two credentials. That environment has required reviewers, so every sign-in waits for a reviewer to approve the run, or for an administrator of the repository to start it without an approval (the owner keeps that bypass on, [#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)). `deploy-functions.yml` alone signs in as it. Until [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617) it was pinned to `production` instead and both deploys signed in as it, so the frontend deploy held the Function App and storage rights too; #1617's first pull request added the `production-backend` pair beside the `production` one, and its second moved the backend deploy there, moved the frontend to its own identity (next row) and removed the `production` pair and this identity's role on the site. The deploy-ref pair it also held was retired on 2026-10-06 (SEC-2) | `infra/oidc.tf` |
| GitHub Actions → Azure (frontend deploy) | the `github_frontend_deploy` user-assigned identity ([#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617)) | The same issuer, pinned to the `production` environment, both forms: two credentials. *HCW Static Web App Deployer* on the one Static Web App and nothing else, so a frontend run, which no one approves since #1613, can read the site's deployment token and cannot reach the Function App or its storage. Client id `FRONTEND_DEPLOY_CLIENT_ID`; `deploy-azure-frontend.yml` signs in as it since #1617, and it is the only identity that trusts `production` | `infra/oidc.tf` |
| GitHub Copilot → Azure (read-only) | the `github_copilot_review` user-assigned identity | The same issuer, pinned to `…:environment:copilot` only, both forms: two credentials, no ref subject, so no branch-triggered workflow can assume it. Reader on the four workload groups and nothing else; the Azure MCP Server runs `--read-only` with fourteen hand-picked tools on top | `infra/oidc.tf` |
| GitHub Actions → Azure (read-only) | the `github_reader` user-assigned identity | The same issuer, but pinned to the deploy **ref only**, in both forms: two credentials, no environment subject. That asymmetry is load-bearing: a reader workflow that declares `environment:` presents `…:environment:<name>` instead of `…:ref:<ref>` and is refused with AADSTS700213, which is why `checks-weekly.yml` (above its alert check) and `monitor-functions-registered.yml` each carry a note saying not to add one | `infra/oidc.tf` |
| GitHub Actions → Azure (one job each) | the `github_alert_reader` (#1053) and `github_manifest_window` (#1098) user-assigned identities | The reader's trust exactly: the deploy ref only, both forms, two credentials each. The client-id a job sends picks the identity. The alert reader reads alert rules and action groups; the manifest window writes the Function App's config and lists nothing, so the reader no longer holds a write beside its app-settings read | `infra/oidc.tf` |

Neither mints anything longer-lived than a per-run token. So the **correct count
of Azure credentials in GitHub Actions secrets is zero**, and that is a
falsifiable property of the repository rather than an aspiration: any Azure
client secret, storage key, Cosmos key or deployment token appearing in store 4
is a defect by definition, because a federated path to the same capability
already exists and is already wired.

What that implies for store 4: it may only hold credentials to systems that are
**not Azure** and offer **no federation from GitHub**. Today that is HCP
Terraform and Firebase: two external systems, each with a named reason.
Qlty Cloud's coverage upload (the `coverage (qlty)` job of
`.github/workflows/ci.yml`, #568, moved there by #1545) stores nothing: it
authenticates with GitHub OIDC (`oidc: true`), so there is no
`QLTY_COVERAGE_TOKEN` secret.
`AZURE_STATIC_WEB_APPS_API_TOKEN` fails this test on its first word.

### Secrets that must never transit Terraform state, and why Key Vault is seeded out-of-band

Terraform state is a **plaintext record of every value the configuration
touched**. `sensitive = true` redacts console output; it does not encrypt state.
Two consequences:

- **Never manage a secret value with `azurerm_key_vault_secret`.** The value
  would be written into state, and state lives in HCP Terraform: a third-party
  SaaS. That widens the disclosure boundary from "Azure RBAC on one vault" to
  "Azure RBAC + everyone who can read state + every plan diff + every run log".
- **Never read a secret back with `data.azurerm_key_vault_secret`.** The read
  value lands in state too, so using Key Vault as Terraform's secret source
  moves the secret *into* the place you were trying to keep it out of. This is
  why `cloudflare_api_token` is an HCP Terraform workspace variable rather than
  a vault lookup: as a provider argument it is never persisted to state, and a
  data-source read would be.

The vault's network posture makes the same point independently. `network_acls`
is `default_action = "Deny"` with one VNet rule, for the Functions integration
subnet. HCP Terraform's runners are neither in that VNet nor a trusted Azure
service, so the `Key Vault Secrets Officer` assignment on the Terraform executor
**cannot actually write a secret from a run**. The seeding path is the one the
configuration is built for: populate `admin_ip_rules`, apply, run
`az keyvault secret set` as a human, empty `admin_ip_rules`, apply again. Empty
is the correct steady state.

The division of labour is therefore fixed: **Terraform owns the vault, the RBAC,
the network rules, and the `@Microsoft.KeyVault(…)` references. A human owns the
values.** Rotation does not require a Terraform run at all.

**Since 2026-08-29 a human owns them through the admin portal.** Admin →
Integrations → Keys (it was Platform → API Keys then) lists every declared
secret in sections, with a light each, and writes a pasted value straight to
the vault. The app is inside the
integration subnet the vault already admits, so nothing has to open a firewall.
It writes through a custom role with one data action, `setSecret`: a new
version and nothing else, so the page can neither delete nor purge. The same
identity also holds *Key Vault Secrets User* (read), because Azure uses it to
fill in the app settings. So "a pasted key cannot be read back" is a promise
the code keeps, not one the role enforces: no route returns a value, and the
one file that reads a saved key (`secret-activation/vault-reader.js`, used only
while "Immediate activation" is on, [ADR 0059](../decisions/0059-activate-a-saved-key.md))
hands it to the check and to the running server only. `az keyvault secret set` from
a desktop, through `scripts/cutover/06-seed-secret.ps1`, remains the break-glass
route for when the app itself is the thing that is broken. It accepts only a
name some app setting in the `infra/` module references, read from every `.tf`
file there. From the split of `main.tf` (#269) until 2026-09-29 it read
`main.tf` alone, found none, and stopped before doing anything (#814). CI now
runs its tests, so a file move cannot break it silently again.

**One secret is made by Terraform and kept in state, by the owner's decision
(#1763, [ADR 0043](../decisions/0043-muse-azure-reader.md)).** Muse's
read-only Azure sign-in, `azuread_application_password.muse_reader` in
`infra/muse-reader.tf`, exported as the sensitive output
`muse_reader_client_secret`. It is an exception to the rule above, made with
the rule in view: the rule keeps *Key Vault* values out of state because the
site reads them and a human can own them; this secret is read by nothing in
the estate, only by Muse, which runs outside Azure and GitHub Actions and
cannot use a federated (OIDC) sign-in, so there is no keyless path and no
vault of ours it belongs in. What keeps the wider disclosure boundary
acceptable is what the secret can do: built-in Reader, no data action, no
`listKeys`, no Key Vault secret value. It still widens who can read the
estate to whoever can read the `hcw-azure` state, and that is written down in
the ADR as the accepted risk. The value is copied once into Muse's own vault
and rotated on a 180-day reminder; each secret works for 210 days, so the
reminder comes 30 days before Muse would be locked out
([runbook](../runbooks/muse-azure-reader.md)). The site holds no copy and has
no way to read one, so the secret is not on Admin → Integrations → Keys; it is
listed on the **Microsoft Azure and Entra ID** card on
[Integrations → Services](https://hybridcloudworks.com/admin/integrations?tab=services&group=platform),
which says where it is kept, what it costs (nothing), how to check and replace
it and when it expires.
The alternative the ADR records, if the owner later wants the value out of
state, is Terraform keeping the app and its grants while the owner mints the
secret with `az ad app credential reset`.

### Multi-line and oversized secrets

**There are none left, and the run-time read path was deleted with them
(2026-08-29).** This section used to describe two: the GCP service-account JSON
(~2.3 KB, multi-line) and `GITHUB-APP-PRIVATE-KEY` (an RSA PEM). App settings
are visible in the portal and in `az webapp config appsettings list`, and
multi-line values survive that round trip badly, so both were read at run time
through `functions/src/lib/key-vault.js`: a vault SDK client, a `KEY_VAULT_URI`
setting and a data-plane RBAC grant, serving two callers.

Then one of them stopped being multi-line and the other turned out to have no
caller at all. GCP pricing reads the Cloud Billing Catalog API, which Google
documents as API-key authenticated: a single string, now the app setting
`GCP_BILLING_API_KEY` holding an ordinary vault reference. `GITHUB-APP-PRIVATE-KEY`
is read by nothing in the ported code. `key-vault.js` had zero call sites after
the first change, so it is gone, and with it `@azure/keyvault-secrets`,
`google-auth-library` and `KEY_VAULT_URI`. `KEY_VAULT_URI` came back later
so that the Keys tab can write through `secret-vault.js`, which only sets a
secret, and, since [ADR 0059](../decisions/0059-activate-a-saved-key.md), so
that "Activate now" can read the one key being activated.

The rule that remains is simpler than the one it replaces: **every secret is an
app setting holding a `@Microsoft.KeyVault(SecretUri=…)` reference, resolved by
the host before the process starts.** "Activate now" changes when a running
server learns of a new value, not where it is kept. No exceptions, which is what makes
`app-settings-secrets.test.js`'s allowlist empty. A value too large or too
multi-line for an app setting is a reason to reconsider the value (as it was
here, twice) before it is a reason to reintroduce a run-time vault client.

---

## Placement matrix: every value in CHECKLIST, classified

### Store 1: Azure Key Vault

Seeded by hand; referenced from `infra/functionapp.tf` app settings as
`@Microsoft.KeyVault(SecretUri=…)`.

| Value | CHECKLIST | Why store 1 |
| --- | --- | --- |
| `CF-ORIGIN-SECRET` | §3 | Runtime shared secret proving a request came via Cloudflare; the anonymous submission path depends on it |
| `CLIENT-IP-SALT` | §3 | Runtime salt for quota keys; rotating it resets live counters, so rotation must not need a Terraform run |
| `SPEAKING-INTAKE-SECRET` | not inventoried | Shared secret the inbound mail service sends in the `x-hcw-intake-secret` header when it forwards a speaking email to `POST /api/speaking-intake/email` ([#2163](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2163)). **Why a stored secret and not a keyless sign-in:** the caller is an outside mail service, not a person or an Azure identity, so it cannot sign in with Entra ID; a header it repeats on each call is what such services offer. Store 1: the Function App reads it at run time, Terraform never needs its value, and the owner replaces it on Integrations → Keys without a Terraform run. Unseeded, the intake answers 503 and writes nothing |
| `AWS-ACCESS-KEY-ID`, `AWS-SECRET-ACCESS-KEY` | not inventoried | Third-party static credentials: AWS offers the Function App no federation here. Scope the IAM policy to `pricing:GetProducts` only |
| `GEMINI-API-KEY` | §4 | Public Generative Language API, NOT Vertex: Vertex needs GCP ADC the Function App cannot hold. Used by nothing by default since 2026-12-26 (ADR 0055): text work moved to Claude, reading aloud to ElevenLabs and interview transcripts to Plaud. Kept as a choice on the AI Engine page, never a default. Unseeded resolves to the literal `@Microsoft.KeyVault(...)`, which the router reads as no key |
| `ELEVENLABS-API-KEY` | not inventoried | Reads the podcast, Listen & Learn and, when asked, a live article aloud (ADR 0056), makes the intro music, and turns a YouTube video into text for an episode built from one (ADR 0055). **Why a stored secret and not a keyless sign-in:** the vendor's API takes a key in a header (`xi-api-key`), and the server needs it at run time with nobody at a browser. Restricted to four permissions, listed in [required inputs](required-inputs.md) |
| `PLAUD-EMBEDDED-CLIENT-ID`, `PLAUD-EMBEDDED-API-KEY` | not inventoried | Turn an uploaded recording, or an interview's, into text (ADR 0055). Plaud's transcription API takes the pair as two headers and offers no keyless sign-in, so a stored secret is the only way in. The `-ID` is an identifier that travels with its key |
| `PREVIEW-SIGNING-SECRET` | not inventoried | A secret this site made for itself. It signs two kinds of link that must work without a sign-in: a draft preview, and the link through which Plaud downloads one interview recording (ADR 0055). There is nobody to sign in to, so there is no keyless choice; each use signs with its own key made from this one |
| `ANTHROPIC-API-KEY`, `OPENAI-API-KEY`, `REPLICATE-API-KEY` | §4, partially | Third-party SaaS keys. Distinct from Azure OpenAI, which is keyless. `REPLICATE-API-KEY` is a media key, not a text one: image generation reads it (`MEDIA_KEY_ENV` in `functions/src/lib/ai/router.js`), and so does the Replicate MCP policy (`mcp-policy.js`). `PERPLEXITY-API-KEY` was retired on 2026-10-09 (#1029): nothing read it, so its app setting, catalogue entry and Integrations card went, and the secret is the owner's to delete (below) |
| `FIRECRAWL-API-KEY` | not inventoried | The key for Firecrawl, a paid service that reads a web page and returns what is on it ([#1848](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1848)). Two things read it, both on the server: the blog listings timer (`functions/src/lib/timers/blog-listings.js`), which sends each blog listing page to `https://api.firecrawl.dev/v2/scrape` and gets back the articles on it, and the Firecrawl tool server on the AI Engine page when it is switched on (`https://mcp.firecrawl.dev/v2/mcp`). The key travels only as a Bearer header (a line of the request, never part of the address), and only to those two hosts (`INTEGRATION_KEY_HOSTS` in `functions/src/lib/ai/mcp-policy.js`). **Why a stored secret and not a keyless sign-in:** the vendor's API takes a bearer key ([scrape reference](https://docs.firecrawl.dev/api-reference/endpoint/scrape)); the browser sign-in its tool server also offers needs a person at a browser, which a timer does not have. Store 1 by Q4: application code reads it at run time and it is sensitive; Terraform never needs it, and the browser never needs it. The vendor sets no expiry on a key ([Firecrawl for platforms](https://docs.firecrawl.dev/firecrawl-for-platforms), under "Important Notes"), so it is replaced by hand every 180 days and the register reminds the owner (`kv-firecrawl-api-key`) |
| `LINKIE-API-KEY`, `YOUTUBE-API-KEY` | not inventoried | Third-party SaaS keys |
| `PUBLER-API-KEY`, `PUBLER-WORKSPACE-ID` | not inventoried | The `-ID` value is an identifier rather than a credential, but it travels with its key and splitting them across stores buys nothing |
| `RESEND-API-KEY` | not inventoried | Newsletter list and sending (ADR 0030), and the Speaking email intake's receipt to a listed sender when the owner switches it on (#2163), replacing Klaviyo's two secrets. A Full access key; a sending-access key cannot manage contacts or broadcasts |
| `PODBEAN-CLIENT-ID`, `PODBEAN-CLIENT-SECRET` | not inventoried | Podcast publishing to Podbean (ADR 0029 §1c, #437), from a developer app at `https://developers.podbean.com/`. The `-ID` is an identifier that travels with its secret, as above; the server exchanges the pair for a short-lived access token and never sends either to a browser. They replaced the two RSS.com secrets on 2026-10-13, which were never seeded, so the vault holds nothing of RSS.com's to delete |
| `TELEGRAM-BOT-TOKEN`, `TELEGRAM-CHAT-ID` | not inventoried | As above |
| `QLTY-API-TOKEN` | not inventoried | Qlty personal access token for the Health page's Code and Security summary (#569, `lib/code-quality/qlty-summary.js`). Sent only as a Bearer header to `api.qlty.sh`; the summary route returns counts and paths, never finding text |
| `AGENT-NOTES-SITE-KEY` | not inventoried | The Agent Vault page's key to the agents' notes on the lab host (ADR 0057, `lib/agent-notes/client.js`). A stored secret is justified because the site's own server reads it and the lab host's guard is a small program that knows keys, not Entra tokens; the key can read notes, write in one folder and pause an agent, and delete nothing. The lab host holds the same value in its own vault |
| `BEE-API-TOKEN` | not inventoried | The owner's Bee, read by the Second Brain (ADR 0058, `lib/bee/client.js`). A stored secret is justified because the site's own server reads it on a timer and Bee offers no keyless sign-in. It is not read-only and Bee has no read-only one, so `lib/bee/only-read-calls.test.js` holds the code to GET calls on three lists. Sent only as a Bearer header to the address in `lib/bee/api.js`; redirects are not followed |
| `TAILSCALE-CLIENT-ID`, `TAILSCALE-CLIENT-SECRET` | not inventoried | Read-only Tailscale OAuth client for the Tailscale card's Test (#2140, `lib/integrations/connection-probe.js`, probe `tailscale`). A stored secret is justified because the site's own server code reads it and Tailscale offers no keyless sign-in an Azure Function can use: its federated identities need a trust relationship with a supported identity provider, and none is set up here. An OAuth client rather than an API access key, because an access key lasts 90 days at most while an OAuth client works until it is revoked ([OAuth clients](https://tailscale.com/docs/features/oauth-clients), read 2026-12-05). Scope `devices:core:read` only; exchanged server-side for a one-hour token; the card is told counts and the lab host's state, never a device name |
| `AIKIDO-CLIENT-ID`, `AIKIDO-CLIENT-SECRET` | not inventoried | Aikido private API app for the Health page's Security findings tab (`lib/security-findings/aikido-summary.js`). Aikido's API supports only OAuth client credentials, so a stored secret is the only way in; it is exchanged server-side for a one-hour token sent as a Bearer header to the workspace's region. Scopes `issues:read` and `basics:read` only; the route returns counts and names, never finding text |
| `GITHUB-APP-INSTALLATION-ID`, `HOSTINGER-API-TOKEN` | not inventoried | **Read by nothing** (#1029, 2026-10-09): no app setting in `infra/` references either, and no code reads them. They were named for a site rebuild trigger and VPS control that never arrived here; Hostinger is reached through its hosted MCP server's OAuth connection (`hostinger-mcp`, `functions/src/lib/ai/mcp-oauth.js`), whose tokens live on its `mcp_servers` record, not in the vault. Whether they exist in the vault is unconfirmed, because a session holds no data-plane role; if they do, the owner deletes them (below) |
| `GCP-BILLING-API-KEY` | not inventoried | Cloud Billing Catalog API key for the public GCP price list: Google's documented auth for it. Replaced a ~2.3 KB service-account JSON on 2026-08-29 |
| `GITHUB-APP-PRIVATE-KEY` | not inventoried | Multi-line PEM. **Not referenced by any app setting in `infra/` and read by nothing**: it has no app setting and no seeding path, deliberately. Like the two above, unconfirmed in the vault, and the owner's to delete if it is there (below) |
| `TURNSTILE-SECRET-KEY` | not inventoried | Cloudflare Turnstile secret key for the Landing Zone Builder's "Validate on the lab" ([ADR 0032](../decisions/0032-learner-labs-platform.md), amendment of 2026-09-28), sent only to Cloudflare's siteverify. Its site key is public and is store 3 (`VITE_TURNSTILE_SITE_KEY`). The widget is created in the Cloudflare dashboard rather than as `cloudflare_turnstile_widget`, because that resource's read-only `secret` attribute would put this value in state, the rule in the next section |
| `CLOUDFLARE-ANALYTICS-TOKEN` | not inventoried | Read-only Cloudflare API token (Account → Account Analytics → Read, the HybridCloudWorks account only) the `ambassadorAudienceMonthly` timer reads the previous month's page views with (#1302), sent only as a Bearer header to Cloudflare's GraphQL endpoint. Store 1 and not store 2: the workspace's `cloudflare_api_token` writes DNS and account settings, and the Function App must never hold that one, so a second token that can only read is the least the read can run on. The site tag and account id beside it are identifiers Terraform writes as plain app settings, not secrets |
| `CLOUDFLARE-ADMIN-TOKEN` | not inventoried | The zone-limited, account-owned Cloudflare API token the Cloudflare admin routes read and change the site's zone and, since #1911, the lab zone `hybridcloudinsights.com` with (one token for both: one value to rotate, and no second secret) (`functions/src/lib/cloudflare/`, [ADR 0047](../decisions/0047-cloudflare-admin-and-network-agent.md), #1905), and that the daily rate limit check (`checkCloudflareRateLimit`, `functions/src/lib/timers/cloudflare-rate-limit.js`, #1918) reads the site zone's rate limiting rules with, read only, sent only as a Bearer header to `api.cloudflare.com`. **Why a stored secret and not a keyless sign-in:** Cloudflare's API signs a service in with an API token only; it has no federated sign-in that trusts an Azure managed identity. Store 1 by Q4: application code reads it at run time and it is sensitive; Terraform never needs it (Terraform has its own `cloudflare_api_token`, which the Function App must never hold), so it is not store 2, and the browser never needs it, so it is not store 3. It can change zone settings, DNS records and rules in the two managed zones, which is why the site refuses any other zone, the apex, `www`, Terraform's records and rule phases, every `_acme-challenge` name, the lab zone's apex, `lab` names, `_` names and wildcards, and every delete (Cloudflare applies the token's permissions to both zones alike, so the code, not the token, narrows the lab zone), why each kind of change is its own agent-key switch, and why a change by an agent key is sent to Telegram |
| `CODER-BROKER-TOKEN` | not inventoried | The Coder API token the visitor session broker acts in Coder with (`functions/src/lib/labs/visitor-session.js`, [ADR 0032](../decisions/0032-learner-labs-platform.md), amendment of 2026-10-17), and that the `sweepVisitorSessions` timer deletes with (#1403). Store 1 by Q4: application code reads it at run time and it is sensitive; Terraform never needs it, so it is not store 2. A token of its own and not `CODER-STATUS-TOKEN`: that one can only read, the code refuses to fall back to it, and one secret serving both would put a token that can make and delete workspaces where a read-only one is expected. Unlike the status token it can change things, so it is the Coder secret that matters most if it leaks |
| `CODER-BROKER-TOKEN-2` | not inventoried | The same for the second visitor place: the token of the Coder account `hcw-visitor-2` ([ADR 0065](../decisions/0065-visitor-lab-sign-in.md)). Store 1 for the same reasons. A second token and not the first one again, because each reaches one account's workspaces only: two visitors at once then have different owners, so a fault in one key's limit does not open the other's lab |
| `COMMUNITY-DAYS-API-KEY` | not inventoried | The Community Days developer key the Speaking page's Future Events tab reads with (`functions/src/lib/community-days/client.js`, [ADR 0045](../decisions/0045-community-days-events.md), #1823), sent only as a Bearer header to `api.communitydays.org`. **Why a stored secret and not a keyless sign-in:** the vendor's API offers one way to sign in, a bearer key made on its developers page; it has no federated or OAuth sign-in for a server to use. Store 1 by Q4: application code reads it at run time and it is sensitive; Terraform never needs it, so it is not store 2, and the browser never needs it, so it is not store 3. It matters more than its use suggests if it leaks: the key is not read-only at the vendor and could change or delete the owner's events and profile there, while the site itself only ever reads with it (two `GET` calls, held by `only-read-calls.test.js`) |

`infra/functionapp.tf` declares **34** `@Microsoft.KeyVault` references and no
run-time reads (2026-11-24: 29 on 2026-10-09 after #1029 removed the Perplexity
one, thirty on `main` before #1302 once the StreamYard and Podbean names had
arrived (#1101, #1117), thirty-one with `CLOUDFLARE-ANALYTICS-TOKEN`, thirty-two
with `CODER-BROKER-TOKEN` (#1403), thirty-three with `COMMUNITY-DAYS-API-KEY`
(#1823), thirty-four with `CLOUDFLARE-ADMIN-TOKEN` (#1905), and one more with
`CODER-BROKER-TOKEN-2` (ADR 0065); setting lines only, since comments in the
module mention the form too, and `secret-catalog.test.js` holds the catalogue to
the same set).
CHECKLIST §1 to §8 inventories a handful of them. That gap is recorded below
rather than papered over.

**Deleting a secret nothing reads (#1029).** Four names above are read by
nothing: `PERPLEXITY-API-KEY`, `GITHUB-APP-INSTALLATION-ID`,
`HOSTINGER-API-TOKEN` and `GITHUB-APP-PRIVATE-KEY`. Deleting one is the
owner's, from an account with a data-plane role on the vault, and comes after
the `hcw-azure` run that drops the Perplexity reference, never before, so no
app setting ever points at a deleted secret. One line per name, PowerShell:

```powershell
az keyvault secret delete --vault-name kv-site-prod-cus-01 --name PERPLEXITY-API-KEY
```

```powershell
az keyvault secret delete --vault-name kv-site-prod-cus-01 --name GITHUB-APP-INSTALLATION-ID
```

```powershell
az keyvault secret delete --vault-name kv-site-prod-cus-01 --name HOSTINGER-API-TOKEN
```

```powershell
az keyvault secret delete --vault-name kv-site-prod-cus-01 --name GITHUB-APP-PRIVATE-KEY
```

Success prints the deleted secret's JSON, with a `recoveryId`. `SecretNotFound`
means it was never seeded, which is just as good. The vault keeps a deleted
secret for its soft-delete period, so `az keyvault secret recover` undoes a
mistake until then.

### Store 2: HCP Terraform workspace

> **Moving, not yet moved (2026-12-11, [ADR 0048](../decisions/0048-terraform-from-github.md), [#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171)).**
> HCP Terraform has been suspended since 2026-12-09. At the cutover the
> values below move to the two GitHub environments `terraform-plan` and
> `terraform-apply`, as **environment** secrets and variables, so that only a
> job admitted into one of those environments, on `main`, can read them. That
> keeps them in the same kind of place as here: stored with the runner, not in
> Key Vault, and never in state. The environment names come from
> `.github/workflows/terraform-github.yml`, which maps them to Terraform's
> `TF_VAR_` names one root at a time, so the two roots' Cloudflare tokens
> cannot cross. `TFC_AZURE_PROVIDER_AUTH` and `TFC_AZURE_RUN_CLIENT_ID` have
> no successor: GitHub's OIDC token replaces HCP Terraform's, and the
> identity's client id moves to `TF_ARM_CLIENT_ID`. Until the cutover pull
> request merges, this section describes where the values are.

**Environment** variables: how the run authenticates. All four names are
dictated by HashiCorp and Microsoft and are contractual.

| Value | CHECKLIST | Kind | Why store 2 |
| --- | --- | --- | --- |
| `TFC_AZURE_PROVIDER_AUTH` | §8 | Environment | Switches the workspace to dynamic provider credentials; absent, no OIDC token is minted at all |
| `TFC_AZURE_RUN_CLIENT_ID` | §8 | Environment | The identity HCP Terraform assumes. Distinct from §7 `CLIENT_ID`, which is the GitHub Actions identity |
| `ARM_TENANT_ID` | §8 | Environment | Read by the `azurerm` credential chain, not by a `variable` block |
| `ARM_SUBSCRIPTION_ID` | §8 | Environment | Provider fallback only: `providers.tf` sets `subscription_id` explicitly on all four provider blocks, and the explicit value wins |

**Terraform** variables: plan inputs, bound by exact name to
`infra/variables.tf`. These are the ones with no default:

| Value | Why store 2 | `sensitive` |
| --- | --- | --- |
| `subscription_app`, `subscription_mgmt`, `subscription_conn` | Provider targets. No defaults on purpose: a wrong guess deploys the workload into a platform subscription, so an unset value must fail the plan. There is deliberately no `subscription_ident`: the Identity zone is empty, so an alias for it would be an unused declaration and one more value that has to be right before a plan can run | yes (log hygiene) |
| `entra_tenant_id` | Feeds the `ENTRA_TENANT_ID` app setting and JWT validation | yes (log hygiene) |
| `entra_api_audience` | Validated as the JWT `aud`. Empty silently disables audience validation, hence the non-empty validation block | no |
| `cloudflare_api_token` | A genuine credential, and the reason it is here rather than in Key Vault: as a provider argument it never enters state, whereas a vault data-source read would put it there. The value is the **account-owned** Cloudflare token `hcw` (Manage account → Account API tokens), not the user token `hcp-terraform-cloudflare-dns` that earlier docs named ([#1927](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1927); that one is `hcw-lab`'s, confirmed 2026-11-28); an account-owned token keeps working whoever signs in, and the owner renews it by hand every 180 days (the credential register's reminder) with `scripts/roll-cloudflare-tokens.mjs`, which rolls it through Cloudflare's account route ([DNS token runbook](../runbooks/dns-token-stolen.md), "Routine renewal"). Since #1302 it also carries Account → Account Settings → Read and Write (both: the API accepts only Read for the site's read and only Write for its update), for the Web Analytics site (imported since [#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923); it manages no Web Analytics rules, because the zone's Free plan allows none); the token the Function App reads the figures with is a different, read-only one in store 1 (`CLOUDFLARE-ANALYTICS-TOKEN`) | yes |
| `cloudflare_zone_id` | Identifier | no |
| `budget_alert_email` | Notification target | no |
| `admin_ip_rules`, `cosmos_admin_ip_rules`, `functions_storage_admin_ip_rules` | Populated only for a seeding or inspection window; empty is the steady state | no |

Most of the rest of `infra/variables.tf` has a default and needs no workspace
entry. Ten are the exception, and they are the ones an operator actually
reaches for. Each but one carries the *safe* value as its default, so the
unsafe or armed value is a deliberate workspace edit and the default is the
rollback. The one is `labs_public_submission_enabled`, which carries the
posture the owner decided, the way `functions_origin_lock_enabled` does; its
rollback is `false` in the workspace:

| Value | Default | Why it is a workspace entry |
| --- | --- | --- |
| `schedulers_master_enabled` | `false` | Master kill switch for every catalogued timer: it is what `FEATURE_FLAG_SCHEDULERS` is set from. A hardcoded literal until 2026-08-24, which meant no timer could be armed without a code change and nothing said so |
| `newsletter_sending_enabled` | `false` | Whether approving a weekly newsletter issue sends it through Resend: it is what `NEWSLETTER_SENDING_ENABLED` is set from. Off, approval is refused before Resend is called ([ADR 0030](../decisions/0030-newsletter-provider.md) §2a), and so is moving an approved issue to a new send time (§2c) |
| `labs_public_submission_enabled` | `true` | Whether the Landing Zone Builder's "Validate on the lab" may queue a public job: it is what `LABS_PUBLIC_SUBMISSION_ENABLED` is set from ([ADR 0032](../decisions/0032-learner-labs-platform.md) decision 6, revised 2026-09-28). Even on, nothing is taken until `TURNSTILE-SECRET-KEY` resolves, and only from the site's pane. `false` is the kill switch |
| `labs_visitor_sessions_enabled` | `false` | Whether visitors outside the GitHub organisation may start a 60-minute Coder lab from the site: it is what `LABS_VISITOR_SESSIONS_ENABLED` is set from ([ADR 0032](../decisions/0032-learner-labs-platform.md) amendment of 2026-10-17; declared since [#1400](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1400) and [#1403](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1403), before which a copy set by hand would have gone on the next apply). `false` is the closed door and the kill switch for new sessions; running ones finish and the sweep timer keeps cleaning up. Even `true`, nothing opens until `TURNSTILE-SECRET-KEY` and `CODER-BROKER-TOKEN` resolve. The owner opens it only after the functions are deployed and item 5 of #1400 is checked live |
| `enabled_timers` | `[]` | Which timers are armed, by flag suffix. Arming one needs **both** this and the master switch. An unrecognised name fails the plan rather than silently arming nothing |
| `availability_test_enabled` | `false` | Runs the `/api/health` availability test. Off until the Cloudflare side is settled: Bot Fight Mode serves datacenter clients a 403, so arming it first would create a permanently-firing alert |
| `availability_probe_alert_enabled` | `false` | The alert on the Cloudflare Worker reachability probe ([ADR 0024](../decisions/0024-edge-availability-probe.md)). It fires on *missing* probe successes, so flipping it before the Worker is deployed and observed writing `success == 1` rows creates a rule that fires immediately and permanently |
| `cosmos_export_enabled` | `false` | Arms the Cosmos exporter timer (`FEATURE_FLAG_COSMOS_EXPORT`) and creates its two missing-run alert rules in one flip ([ADR 0028](../decisions/0028-cosmos-out-of-account-export.md)). One variable for both so the alert cannot exist without the exporter. Flip it Monday to Saturday, after the exporter code is deployed and has been seen emitting `cosmosExportCompleted` |
| `storage_shared_access_key_enabled` | `false` | Shared-key auth on the content and Functions host accounts. False is the intended posture (both consumers use Entra) and `true` is the one-variable rollback if a key path turns out to be needed |
| `cloudflare_account_id` | `null` | The Cloudflare account that owns the zone, an identifier (#1302). With `cloudflare_web_analytics_site_tag` (next row) it brings the Web Analytics site Cloudflare made for the zone under Terraform by import ([#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)); with either unset, nothing of Web Analytics is planned, the site's two outputs read null and the `CF_WEB_ANALYTICS_SITE_TAG` app setting stays empty, so the monthly audience read stays off. The `CF_ACCOUNT_ID` app setting follows this variable alone and is filled whenever it is set. Defaulted rather than required because a required variable would fail every plan until typed in, for something no visitor-facing path depends on. The same value as the `CLOUDFLARE_ACCOUNT_ID` repository variable (store 3) |
| `cloudflare_web_analytics_site_tag` | `null` | The tag of that existing Web Analytics site, an identifier in the Cloudflare API path and not a credential ([#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)): the import needs it, because Cloudflare refuses to create a second site for the zone. Read from the Cloudflare dashboard's Web Analytics section; never written in this repository |

Everything else there is a default nobody is expected to override.

### Store 3: GitHub Actions variables

| Value | CHECKLIST | Why store 3 |
| --- | --- | --- |
| `COPILOT_REVIEW_APP_ID` | none | App ID of the read-only GitHub App Copilot code review reads GitHub with. An identifier, exactly like `MANIFEST_APP_ID`; the key is in store 4 |
| ~~`SUBSCRIPTION_ID`~~ | §7 | Moved to store 4 on 2026-11-09 (#1610), with `SUBSCRIPTION_MGMT_ID`: an identifier, but a variable is printed in the public logs and a secret is masked |
| ~~`TENANT_ID`~~, ~~`CLIENT_ID`~~, ~~`READER_CLIENT_ID`~~, ~~`ALERT_READER_CLIENT_ID`~~, ~~`COPILOT_REVIEW_CLIENT_ID`~~, ~~`MANIFEST_WINDOW_CLIENT_ID`~~, ~~`ARC_RUN_CLIENT_ID`~~ | §7 | Moved to store 4 on 2026-11-09 ([#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)), for the same reason as the subscription ids |
| `APP_HOSTNAME` | §7 | Public DNS name. Mirrors the `function_hostname` output |
| `RESOURCE_GROUP` | §7 | Resource group name for the T-503 firewall window. Must equal the `resource_group_name` Terraform value |
| `FUNCTIONS_STORAGE_ACCOUNT` | §7 | An account name, not a key. Three words to break the collision with the content storage account, which the standard permits |
| `VITE_ENTRA_CLIENT_ID`, `VITE_ENTRA_TENANT_ID` | §6, §7 | Public-client registration values that ship in the bundle |
| `VITE_SOCIAL_X_URL`, `VITE_SOCIAL_LINKEDIN_URL`, `VITE_SOCIAL_GITHUB_URL` | §6, §7 | Public URLs |
| `VITE_TRANSLATIONS`, `VITE_DEFAULT_LANGUAGE` | §6 | Feature flags in a public bundle (`VITE_NEWS_ENABLE_INSIGHTS` was retired with the insights panel on 2026-09-05, T-765) |
| `VITE_TURNSTILE_SITE_KEY` | none | The Cloudflare Turnstile site key for "Validate on the lab". Public by construction (Cloudflare renders it into the page), so store 3 by the rule above; the matching secret key is store 1, `TURNSTILE-SECRET-KEY`. Set by hand from the Cloudflare dashboard, since Terraform does not manage the widget |
| `CF_WEB_ANALYTICS_TOKEN` | none | The Cloudflare Web Analytics site token the frontend build puts in every page's beacon as `VITE_CF_WEB_ANALYTICS_TOKEN` (#1302). Public by nature (it ships in the page, and the Cloudflare API authenticates with an API token, which this is not), so store 3 by the rule above; the read-only token that reads the figures back is store 1, `CLOUDFLARE-ANALYTICS-TOKEN`. A Terraform output (`web_analytics_site_token`), once copied by hand. **Must stay unset** ([#1929](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1929)): on 2026-11-27 the hand-placed beacon was shown not to work for the DNS-only apex and `www` (Cloudflare answers its report with no `Access-Control-Allow-Origin` header, so the browser blocks it), the variable was deleted, and once Cloudflare proxies those names its automatic setup injects the beacon itself, so a hand-placed one would count every view twice |
| `DOCKERHUB_CONNECTION`, `DOCKERHUB_ENABLED` | none | The ID of the Docker OIDC connection `publish-lab-image.yml` signs in to Docker Hub through, and the switch that runs that job (#779). An identifier and a flag, so store 3: the connection trusts one GitHub subject, so the ID grants nothing on its own, which is the same reasoning as `CLIENT_ID`. Two words each, `DOCKERHUB` naming the system as `COPILOT_REVIEW_` does. The workflow maps the first onto `DOCKERHUB_OIDC_CONNECTIONID`, the contractual environment variable `docker/login-action` reads. Set by hand, since Docker Home, not Terraform, creates the connection ([Required inputs](required-inputs.md) §4.11) |
| `TF_STATE_BACKUP_ENABLED` | none | The switch for the daily backup copy of the Terraform state (`terraform-state-backup.yml`). A flag that says nothing private, so store 3 |

### Store 4: GitHub Actions secrets, with justification

Every entry states which system it authenticates to and why federation is not
available. An entry that cannot answer both belongs in store 3 or nowhere.

| Value | CHECKLIST | Target system | Justification | Verdict |
| --- | --- | --- | --- | --- |
| `GITHUB_TOKEN` | none | GitHub | Injected per-run by GitHub, scoped by `permissions:`, expires with the job. Not stored by us at all | Correct, and contractual |
| `COPILOT_REVIEW_APP_PRIVATE_KEY` (Agents store, not Actions) | none | GitHub, read-only, this repository | Authenticates GitHub → *GitHub* for the MCP server Copilot code review uses, to reach the Actions, code-scanning, Dependabot and discussions toolsets the built-in per-review token cannot be given. The same shape as `MANIFEST_APP_PRIVATE_KEY`: a GitHub App's key, from which `copilot-setup-steps.yml` mints a one-hour installation token per session. The App holds eight **read** permissions on one repository and nothing else, so the key's ceiling is read-only: a leaked key mints nothing a leaked token would not already grant. **No personal access token, classic or fine-grained, is used**: those are user-bound and long-lived, and store 4 holds none | Justified: the one stored key in the Copilot configuration, and it can only ever produce read-only, one-hour tokens |
| `SUBSCRIPTION_ID`, `SUBSCRIPTION_MGMT_ID` | §7 | Azure (names a subscription; authenticates nothing) | Not a credential, so federation is not the question. Stored as secrets so that GitHub masks them as `***` in this public repository's logs, which it does not do for a variable (#1610). Set with `scripts/Set-SubscriptionSecrets.ps1`, which never prints the value | Justified, for the masking alone |
| `TENANT_ID` | §7 | Azure (names the Entra tenant; authenticates nothing) | Same as the row above ([#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)). Every `azure/login` passes it as `tenant-id` | Justified, for the masking alone |
| `CLIENT_ID`, `FRONTEND_DEPLOY_CLIENT_ID`, `READER_CLIENT_ID`, `ALERT_READER_CLIENT_ID`, `COPILOT_REVIEW_CLIENT_ID`, `MANIFEST_WINDOW_CLIENT_ID`, `ARC_RUN_CLIENT_ID`, `STATE_BACKUP_CLIENT_ID` | §7 | Azure (names a managed identity; authenticates nothing under WIF, which needs a token matching a federated subject) | Same as the rows above ([#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)). The identities: `github_deploy` (the backend deploy; both deploys until #1617), `github_frontend_deploy` (the frontend deploy since #1617, the Static Web App's deployment token and nothing else), `github_reader` (the two monitors), `github_alert_reader` (alert rules), `github_copilot_review` (Copilot code review), `github_manifest_window` (`publish-content-manifest.yml`'s origin window and `remove-ci-access-windows.yml`, #1098, #1463), `github_state_backup` (`terraform-state-backup.yml`: add a blob to one container) and `github_arc_run` (`lab-host-arc-run.yml`, whose control is the `lab-host-arc` environment's reviewers and main-only branch rule, #1590). Seeded from the Terraform outputs by `scripts/set-github-variables.ps1`, which never prints them | Justified, for the masking alone |
| `TFC_TOKEN` | §7 | HCP Terraform | Authenticates GitHub → *Terraform*, the reverse direction from §8. The HCP Terraform API has no inbound GitHub OIDC path. Read by `tfc-plan-check.yml`, which holds a plan to the permanent diff; by `terraform-drift.yml`, which asks for a plan-only run each day (one that cannot be applied) and holds it to the same diff; by `deploy-functions.yml`, which refuses to deploy while an apply is in flight (#454); by `checks-daily.yml` (the DNS audit) and `monitor-deploy-drift.yml`, which read the workspace's runs; by `terraform-state-backup.yml`, which reads the state of both workspaces once a day for the backup copy; and once by `terraform-state-copy.yml`. **Today it is a user token** (`github-ci-plan-check`, made 2026-08-30, expires 2027-08-30, read from HCP Terraform's token list on 2026-12-15), which carries every right on the owner's account. A team token would survive the user leaving and, for a team other than owners, carry fewer rights, but it needs HCP Terraform's Teams feature, which the organisation does not have ([ADR 0005](../decisions/0005-github-terraform-delivery.md), amendment of 2026-10-07). Until the owner decides on that, a rotation makes a new user token with an expiry (credential register row `gh-tfc-token`) | Justified |
| `MANIFEST_APP_PRIVATE_KEY` | none | GitHub, this repository | A GitHub App's key, with `vars.MANIFEST_APP_ID`. `scripts/github-app-token.mjs` mints a one-hour installation token from it and revokes it after use, for the seven workflows that push a branch and open a pull request (`cloudflare-ranges.yml`, `lab-supply-chain.yml`, `publish-content-manifest.yml`, `publish-lab-image.yml`, `update-avm-versions.yml`, `update-learn-catalogue.yml` and `update-version-floors.yml`). The App is what lets those pull requests run CI, which a `GITHUB_TOKEN`-opened one does not | Justified |
| `CLAUDE_CODE_OAUTH_TOKEN` | none | Anthropic (Claude Code) | Authenticates GitHub → *Claude Code* for `claude.yml`, the `@claude` mention workflow (#1727). A subscription token from `claude setup-token`, not an API key: there is no federated (OIDC) path from GitHub to a Claude subscription, so a stored secret is the only way. It expires a year after it is made, and the credential register carries the date and the reminder. The workflow's own job token is read-only and the job starts only for the owner, a member or a collaborator, so a stranger's comment never reads it | Justified |
| `CLOUDFLARE_AUDIT_LOG_TOKEN` (a secret of the `automation` environment) | none | Cloudflare, read-only, the one account | Authenticates GitHub → *Cloudflare* for the DNS audit job of `checks-daily.yml`, which reads the account's audit log once a day. Cloudflare's API takes an API token and has no federated (OIDC) path from GitHub, so a stored secret is the only way. It holds one permission, *Account Settings Read*, so a leak reads the audit log and changes nothing. Only that job reads it, so it stays in GitHub: the site holds no copy and cannot write it. It is made with an end date at most a year out, and the credential register's row `gh-cloudflare-audit-log-token` carries the date and the reminder. A repository-level secret of the same name is a leftover the job does not use; removing it is the owner's step | Justified |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | §7 | Google Cloud | Source-side credential for the one-shot Firestore export, for a system being decommissioned | **Deleted**: the migration completed and `migrate-data.yml` went with it (`59e471b`); the repository holds no such secret |
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | §7 | **Azure** | None needed: see below | **Resolved 2026-08-30**: minted from ARM per run, secret deleted 2026-08-31 (T-727) |
| `AZURE_FUNCTIONS_URL` | §7 | none | A public API base URL | **Resolved 2026-08-18**: now `vars.FUNCTIONS_URL`, store 3 |
| `COSMOS_ENDPOINT` (GitHub-side) | §7 | none | A public hostname; with `local_auth_disabled = true` it grants nothing | **Resolved 2026-08-20**: now `vars.COSMOS_ENDPOINT`, store 3 |
| `COSMOS_KEY` | §7 | none | Must stay unset | Correctly absent |

### Not in any store

| Value | CHECKLIST | Outcome |
| --- | --- | --- |
| `COSMOS_ENDPOINT`, `COSMOS_DATABASE`, `STORAGE_ACCOUNT_NAME`, `STORAGE_BLOB_ENDPOINT`, `STORAGE_QUEUE_ENDPOINT`, `KEY_VAULT_URI` (app settings) | §2, §4 | Derived: set from resource attributes in `infra/functionapp.tf` |
| `AZURE_OPENAI_ENDPOINT` | §4 | Deliberately absent. Every model call goes to a provider's own API with a key from Key Vault, and there is no Azure OpenAI account (`infra/functionapp.tf`, the AI generation comment) |
| `NODE_ENV`, `REGION_NAME`, `WEBSITE_SITE_NAME` | §5 | Host-provided, or a literal in `infra/functionapp.tf` |
| `FEATURE_FLAG_SCHEDULERS` and the per-timer flags | §5 | Derived from store 2 Terraform variables: `schedulers_master_enabled` for the master flag, `enabled_timers` for the per-timer flags via `local.timer_flags`. The live value of each is whatever the latest `hcw-azure` apply set: a timer runs only when the master flag is on and its name is in `enabled_timers`. Until 2026-08-24 the master flag was a **literal** in `main.tf`, as this row used to say; that is what made all 18 timers permanent no-ops regardless of `enabled_timers` |
| `ENTRA_TENANT_ID`, `ENTRA_API_AUDIENCE` (app settings) | §1 | Derived from store 2 Terraform variables |
| `CF_WEB_ANALYTICS_SITE_TAG`, `CF_ACCOUNT_ID` (app settings) | none | Derived: the first from `cloudflare_web_analytics_site.hcw[0].site_tag`, the second from the store 2 variable `cloudflare_account_id` (#1302). Each is empty on its own terms: `CF_ACCOUNT_ID` follows `cloudflare_account_id` alone, so it is empty only while that variable is null, and `CF_WEB_ANALYTICS_SITE_TAG` stays empty until both `cloudflare_account_id` and `cloudflare_web_analytics_site_tag` are set and the site is managed ([#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)). Identifiers in the Cloudflare API path, not credentials |
| `CF_ZONE_ID` (app setting) | none | Derived from the store 2 variable `cloudflare_zone_id` (#1905): the zone the Cloudflare admin routes act on. An identifier in the Cloudflare API path, not a credential |
| `STORAGE_ACCOUNT_KEY`, `STORAGE_CONNECTION_STRING`, `COSMOS_CONNECTION_STRING` | §2 | Deliberately absent; two are test-enforced |
| `COSMOS_KEY` | §7 | Deliberately absent |
| `AZURE_OPENAI_KEY` | §4 | Deliberately absent: see below |
| `LABS_AGENT_CERT_PATH` | §2b | Generated in place on the VPS |
| `vault_tailscale_auth_key` (lab host Ansible Vault) | none | Outside all four stores, on purpose (#2140): only the lab host reads it, to join the Tailscale network, so it lives in the host's own vault and is never copied to Key Vault, where nothing would read it. A one-off auth key that is spent on use and needed again only for a re-join; replaced with `hcw-vault-set` (`docs/standards/required-inputs.md` §4.7) |
| `vault_addon_migration_turnstile_secret`, `vault_addon_network_assessment_turnstile_secret`, `vault_addon_cloud_assessment_turnstile_secret`, `vault_addon_cloud_crawler_turnstile_secret` (lab host Ansible Vault) | none | Outside all four stores, on purpose ([ADR 0035](../decisions/0035-addon-pane-model.md)): only each add-on's own container reads its key, so a copy in Key Vault would be read by nothing. A keyless sign-in is not possible: Cloudflare Turnstile checks a visitor's answer with the widget's secret key and offers no other way. None expires; each is replaced in the widget's settings and then with `hcw-vault-set` (`docs/standards/required-inputs.md` §4.7) |
| `vault_agent_notes_server_token`, `vault_agent_notes_claude_secret`, `vault_agent_notes_koda_key`, `vault_agent_notes_obsidian_password`, and the optional `vault_agent_notes_site_key` (lab host Ansible Vault) | none | Outside all four stores, on purpose (ADR 0032, amendment of 2026-12-28): only the lab host's `agent_notes` role reads the first four, so a copy in Key Vault would be read by nothing. The site key is the exception: the site's server reads the same value from `AGENT-NOTES-SITE-KEY` in Key Vault (ADR 0057). A keyless sign-in is not possible: the two agents and Obsidian Sync are outside services that hold no identity in the owner's Entra directory. None expires; each is replaced with `hcw-vault-set` (`docs/standards/required-inputs.md` §4.7) |
| `vault_agent_notes_claude_bell_address`, `vault_agent_notes_claude_bell_key` (lab host Ansible Vault) | none | Outside all four stores, on purpose (ADR 0032, amendment of 2026-12-28, item 7): only the guard in front of the agents' notes reads them, to start one of Claude's scheduled tasks, so a copy in Key Vault would be read by nothing. A keyless sign-in is not possible: Anthropic starts a scheduled task only with that task's own key ([its page](https://platform.claude.com/docs/en/api/claude-code/routines-fire)). Anthropic states no expiry; it is replaced when it may have leaked. Register row `lab-agent-notes-claude-bell-key` |
| `vault_agent_notes_koda_bell_key` (lab host Ansible Vault) | none | Outside all four stores, on purpose (ADR 0032, amendment of 2026-12-28, item 7): the guard in front of the agents' notes compares it with what the script on Koda's computer sends, so a copy in Key Vault would be read by nothing. A keyless sign-in is not possible: Koda is an outside service with no identity in the owner's Entra directory. It opens one address that answers yes or no. It doesn't expire; it is replaced when it may have leaked. Register row `lab-agent-notes-koda-bell-key` |
| `vault_agent_notes_gemini_secret` (lab host Ansible Vault) | none | Outside all four stores, on purpose (ADR 0032, amendment of 2026-12-28, item 8): only the notes server on the lab host reads it, to approve Gemini's connector, so a copy in Key Vault would be read by nothing. A keyless sign-in is not possible: Gemini is an outside service with no identity in the owner's Entra directory. It lets an app read the notes and write in Gemini's folder. It doesn't expire; it is replaced when it may have leaked, which also signs Gemini out. Register row `lab-agent-notes-gemini-secret` |
| The agent keys (Koda's, Claude Publisher's, Claude Network Guy's and Hermes's, `agent_content_key:<id>` in Cosmos `admin_config`) | none | Generated in place by the site, on each key's tab of the Agents page (`/admin/agents`). The site does not use these keys, it only checks them, so there is no value for it to read back and no reason for Key Vault: it keeps a SHA-256 hash and shows the key once, for the owner to paste into what will use it. Copying a key into Key Vault would add a readable copy that nothing needs. The list of keys is `functions/src/lib/agent-content/agent-keys.js`; each has a row in the credential register (`agent-key-<id>`) |
| The Agentic AI worker token (`agentic-worker-token-<hash>` in Cosmos `admin_config`, [ADR 0052](../decisions/0052-agentic-ai-local-worker.md)) | none | Generated in place by the site for the worker program on the owner's own computer, by a super admin through `POST /api/cms/agentic/workers/{workerId}/token`. As with the agent keys, the site only checks it and never sends it anywhere, so there is nothing for it to read back and no reason for Key Vault: it keeps a SHA-256 hash and shows the token once, for the owner to store with the worker's `store-token` command, which keeps it in Windows Credential Manager and never in a settings file ([runbook](../runbooks/agentic-ai-worker.md)). A keyless sign-in is not possible because the worker runs on the owner's own computer, not in Azure, so it has no managed identity. The token opens only the four `/api/agentic/v1/` worker routes, expires after 180 days and is refused to every agent key. Register row `agentic-worker-token` (Admin → Integrations → Credentials), which gives it a reminder |
| The owner's Outlook sign-in (`admin_config/outlook_calendar`, a Microsoft refresh token) | none | Made when the owner signs in at Microsoft from Admin → Calendar → Your other calendars ([runbook](../runbooks/outlook-calendar.md)). A personal Microsoft account has no keyless way for a server to write to its calendar, so a stored sign-in is the only way in. It is not in Key Vault because the Function App may only write there, and this value is read and replaced by the site at each check, the same reason the MCP servers' OAuth tokens live in Cosmos. The app registration has no client secret. Register row `outlook-calendar` |
| The owner's business sign-in (`admin_config/work_bookings`, a Microsoft refresh token) | none | Made when the owner signs in at Microsoft from Admin → Calendar → Your other calendars → Business account ([runbook](../runbooks/work-bookings.md)). It can only read that account's own calendar, without the text of a meeting. The Function App's managed identity cannot be used, because the calendar is in another Microsoft Entra directory than the server. It is not in Key Vault for the same reason as the Outlook sign-in above. The app registration has no client secret. Register row `work-bookings` |
| The HCP Terraform API token in the Claude cloud environment `HCW Network Guy` (network secret for `app.terraform.io`; not the Claude Network Guy agent key) | none | Outside all four stores, on purpose (2026-12-15). Only Claude Code cloud sessions on that environment use it, to read HCP Terraform runs and logs; the environment's proxy adds it to each request for that host, so the session never holds the value. Neither the site nor a workflow reads it, so a copy in Key Vault or GitHub would be an orphan. It carries every right the owner's HCP Terraform account has, confirming an apply included: sessions only read with it, but that is their practice, not a limit the token enforces. It expires 30 days after it is made and goes away with HCP Terraform at the cutover (ADR 0048). Register row `claude-env-hcp-terraform-token` (Admin → Integrations → Credentials), which gives it a reminder before it expires |
| The HCP Terraform API token on the owner's laptop (`laptop terraform login`, saved by `terraform login`) | none | Outside all four stores, on purpose (2026-12-15). Only the `terraform` command on the owner's laptop reads it, from the credentials file `terraform login` writes. Neither the site nor a workflow uses it. It carries every right on the owner's HCP Terraform account, expires 2027-05-28 and goes away with HCP Terraform at the cutover (ADR 0048). Register row `owner-laptop-terraform-login`, which gives it a reminder |
| `DOCKERHUB_PERSONAL_TOKEN` in `saulpatinojr/HCW-NetworkEyes_App` (a GitHub Actions secret of that repository, not this one) | none | Outside this repository's four stores, on purpose (owner decision 2026-12-20 to keep it). Only that repository's `370-registry-cleanup.yml` reads it, to delete old image tags on Docker Hub; the site never reads it, so a copy in Key Vault would be an orphan. A stored token rather than a keyless sign-in because the Docker Hub API refuses the OIDC connection and organisation tokens for deleting tags (the comment block in [`370-registry-cleanup.yml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.github/workflows/370-registry-cleanup.yml); [`REVIEW.md` R-026](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-026--owner-steps-after-the-governance-and-ci-hygiene-change)). Its permission covers every repository the Docker account can reach, so the register asks for an expiry at each renewal. Register row `gh-networkeyes-dockerhub-personal-token`, which gives it a reminder. Justified |
| `LABS_AGENT_*` (the rest), the `LabAgent` app role, `lab_agents/{agentId}` | §2b | Host-local configuration and Entra/Cosmos objects, outside all four stores. The agent holds no database credential by design |
| `production-infra` | §7b | A GitHub Environment: a protection gate, not a value. `data-migration` was listed here too, described as an OIDC subject that could not be renamed without breaking login with AADSTS70021. That stopped being true on 2026-08-26 (T-524), when its two federated credentials were removed after `migrate-data.yml` was deleted in `59e471b`; the environment itself was deleted on 2026-08-30. Nothing in Azure trusts the subject and nothing in the repository declares the environment |

---

## Placement errors in the current configuration

Five, ranked by how much they mislead a reader, found in August. **None is open
any more** (re-checked 2026-09-29, #819): 1, 2 and 3 were resolved, 4 never
applied, and 5 is moot. Each entry keeps its reasoning, because the rule it
illustrates still holds.

**1. `AZURE_STATIC_WEB_APPS_API_TOKEN` was a long-lived Azure credential in
store 4: resolved 2026-08-30 (T-727).** `deploy-azure-frontend.yml` now
fetches the token with `az staticwebapp secrets list` after `azure/login` on
each run, the secret was deleted on 2026-08-31, and the `swa_token` output is
retired (`infra/outputs.tf`). The original finding: by the zero-credentials rule this cannot be right: it is an Azure
deployment key, statically stored, with no expiry and no subject pinning, in the
store with the widest reader set. The workflow already authenticates to Azure
with OIDC elsewhere. Correct placement is **derived**: fetch the token at
deploy time with `az staticwebapp secrets list` after `azure/login`, and store
nothing. Two notes on the current state: the pinned
`Azure/static-web-apps-deploy` action takes only a deployment token as input, so
the fetch-then-pass shape is what removes the stored copy; and `infra/outputs.tf`
exposes the same token as the `swa_token` output, which means the value is also
in Terraform state: if the run-time fetch lands, that output has no remaining
consumer and should go with it.

**2. `AZURE_FUNCTIONS_URL` was a public URL in store 4: resolved 2026-08-18.**
It fed `VITE_AZURE_FUNCTIONS_URL`, which is inlined into the public bundle, so
nothing was being protected, and masking it made every build-time API failure
read as `***`. The workflow now reads `${{ vars.FUNCTIONS_URL }}` (store 3,
provider prefix dropped per the naming rule). The rename was safe-now: the
value was unset everywhere when it happened. The variable itself remains to be
provisioned (CHECKLIST §7).

**3. `COSMOS_ENDPOINT` was in store 4 on the GitHub side: resolved
2026-08-20.** It is now the variable `vars.COSMOS_ENDPOINT` (store 3), and
`migrate-data.yml`, named below, is deleted. The original finding: an account endpoint
is a public hostname, derivable from the account name, and with
`cosmos_local_auth_disabled = true` it grants nothing to whoever reads it.
Correct placement is **derived**: `heal-computed-properties.yml` and
`migrate-data.yml` both run after `azure/login`, so
`az cosmosdb show --query documentEndpoint` removes the entry entirely. Store 3
is the acceptable fallback if a lookup is judged too slow.

**4. Docker Hub runner credentials are not used.** The runner-image workflow and
the Container Apps runner job were removed; no Docker Hub secrets belong in this
repository. Publishing the lab images to Docker Hub (#779) keeps that true: it
signs in through a Docker OIDC connection, so the only Docker values stored
are the connection's ID and an on/off switch, both store 3.

**5. `AZURE_OPENAI_KEY` was inventoried in CHECKLIST §4 as `Required: Yes`,
source Key Vault: now moot.** Under T-506 the configuration decided the
opposite: Azure OpenAI was keyless, with only an endpoint set. Since then Azure
OpenAI has gone entirely. Every model call goes to a provider's own API with a
key from Key Vault, there is deliberately no `AZURE_OPENAI_ENDPOINT`
(`infra/functionapp.tf`), and `lib/openai-client.js` no longer exists. The
placement stands: **deliberately absent**, in the same category as
`COSMOS_KEY`.

Two record-keeping gaps, which are not misplacements but do make the inventory
unusable as a seeding checklist:

- **The Key Vault contents are under-inventoried.** The Function App's
  settings declared 21 `@Microsoft.KeyVault` references on 2026-08-29, then in
  `main.tf` and in `infra/functionapp.tf` since the split (#269); CHECKLIST
  §1 to §8 lists only a few of them.
  Every one of those resolves to empty until seeded, and an unseeded reference
  fails at *first invocation in production*, not at deploy: the failure mode
  the vault seeding runbook exists to prevent. `/api/health` now reports
  `unresolvedSecrets` as a count, which turns that class of failure into one
  number, but nothing alerts on it yet. **The inventory gap itself closed on
  2026-08-29**: `functions/src/lib/secret-catalog.js` lists every one with a
  section, a label and a description, CI asserts it against the `infra/`
  module pair by pair, and the portal's API Keys page renders it with a live status per
  secret, so the inventory this section calls missing now exists, in code,
  where it cannot go stale without failing a build.
- **There is no longer a second way in.** This entry used to record that
  `functions/src/lib/key-vault.js` had exactly one call site: `gcp.js`, for the
  service-account JSON, and that its failure mode was different from every
  other secret's: an app-setting reference fails the whole app at startup,
  whereas that one path failed only GCP pricing, and only when that tool was
  invoked, so a missing value was invisible until a specific feature was used.
  That asymmetry is gone. The module was deleted on 2026-08-29 when its one
  caller moved to an API key, so every secret now has the same, louder failure
  mode.

Nothing in this section renames a value that is currently set. `CLIENT_ID`,
`TENANT_ID`, `SUBSCRIPTION_ID`, `APP_HOSTNAME` and `RESOURCE_GROUP` are set and
keep their names; everything proposed for a move is `Missing` today.

---

## Naming

### The core rules

Carried from the [IaC Repository Standard](../standards/iac-repository-standard.md), and
unchanged by this page:

| Rule | Example |
| --- | --- |
| **Max 2 words.** A third only to break a real collision | `CLIENT_ID`, `TENANT_ID`, `APP_HOSTNAME`; `FUNCTIONS_STORAGE_ACCOUNT` vs the content account |
| **Casing follows the store; the word count does not** | `CLIENT_ID` (GitHub) ↔ `client_id` (Terraform output) |
| **No provider prefixes.** One platform, so say what the value *is* | `client_id`, not `azure_deploy_client_id` |
| **A name that crosses stores mirrors itself** | output `app_hostname` → variable `APP_HOSTNAME` |
| **Apply at creation.** Renaming a set value is a coordinated one-PR change across the setting and every consumer | none |

One rule this page adds: **name the value, not its plumbing.** `COSMOS_ENDPOINT`
describes what it is; `MIGRATION_COSMOS_TARGET_ENDPOINT_SECRET` describes how it
got there, and stops being true the moment the plumbing changes.

### Per store

| Store | Casing | Separator | Example | Platform limits that bite |
| --- | --- | --- | --- | --- |
| Terraform variable / output | `lower_snake_case` | `_` | `client_id`, `entra_api_audience` | Must be a valid HCL identifier |
| HCP Terraform, **Terraform** kind | Identical to the `variable` block name | `_` | `subscription_app` | A key that matches no `variable` block is **silently ignored**: no error, just an unset variable and a confusing plan |
| HCP Terraform, **Environment** kind | `UPPER_SNAKE_CASE` | `_` | `ARM_TENANT_ID` | Must match exactly what the tool reads; all four are contractual |
| Azure Key Vault secret | `UPPER-KEBAB-CASE` | `-` | `CF-ORIGIN-SECRET` | 1 to 127 characters, **alphanumerics and hyphens only**: no underscores, ever |
| Function App app setting | `UPPER_SNAKE_CASE`, matching `process.env.X` | `_` | `CF_ORIGIN_SECRET` | `__` is a **reserved hierarchy separator** (`COSMOS_CONNECTION__accountEndpoint`): never use it for word separation |
| GitHub Actions variable | `UPPER_SNAKE_CASE` | `_` | `APP_HOSTNAME` | Alphanumerics and `_` only; must not start with a number; must not start with `GITHUB_`; names are case-insensitive |
| GitHub Actions secret | `UPPER_SNAKE_CASE` | `_` | `TFC_TOKEN` | Same restrictions as variables, and a secret and a variable must not share a name |
| Container Apps job secret | `lower-kebab-case` | `-` | `gh-app-private-key` | Lowercase alphanumerics and `-`; must start and end alphanumeric |
| GitHub Environment | `lower-kebab-case` | `-` | `production` | Not a value, but load-bearing WHILE a federated credential pins it: the environment name appears verbatim in the OIDC subject, so renaming one that is pinned breaks login with AADSTS70021. `production` and `production-backend` are pinned today (`infra/oidc.tf`). `data-migration` was the example here until 2026-08-30, by which point nothing pinned it and it had been deleted: an environment is immutable only for as long as a credential names it |

### The Key Vault ↔ app setting transform

Key Vault secret names cannot contain underscores. Application code reads
`process.env.CF_ORIGIN_SECRET`. Both constraints are fixed, so the mapping is
mechanical and there is no per-secret decision to make:

```
app setting name    CF_ORIGIN_SECRET
                    │  uppercase; underscores → hyphens
                    ▼
Key Vault secret    CF-ORIGIN-SECRET
                    │
                    ▼
app setting value   @Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/CF-ORIGIN-SECRET)
```

State it once and every future secret names itself. The alternative: deciding
per secret: produces `CF_ORIGIN_SECRET` next to `cfOriginSecret` next to
`cf-origin-secret` in the same vault, and a `getSecret()` call that 404s in
production while every test passes.

Omitting the version from the `SecretUri` is deliberate: the app picks up a
rotated value without a Terraform run, which is what makes rotation an
`az keyvault secret set` rather than a deployment.

### Contractual names: exempt, and never renamed

A name is contractual when **something outside this repository decides it**.
Renaming it does not produce a differently-named working system; it produces a
broken one, usually silently.

| Name | Dictated by | What breaks if renamed |
| --- | --- | --- |
| `TFC_AZURE_PROVIDER_AUTH`, `TFC_AZURE_RUN_CLIENT_ID` | HashiCorp | HCP Terraform never mints an OIDC token; the provider finds no credential |
| `ARM_TENANT_ID`, `ARM_SUBSCRIPTION_ID` | Microsoft / `azurerm` | The provider credential chain does not see them |
| `ARM_CLIENT_ID`, `ARM_OIDC_TOKEN`, `ARM_USE_OIDC` | Microsoft / HashiCorp | Injected into the run environment automatically: never set these by hand |
| `VITE_*` prefix | Vite | Without the prefix the value is not inlined; the bundle reads `undefined` and the build still looks fine |
| `GITHUB_TOKEN` | GitHub | Injected per-run; the name is reserved and cannot be created as a secret anyway |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | The AWS SDK | The SDK reads these exact names from the environment |
| `NODE_ENV`, `WEBSITE_SITE_NAME`, `REGION_NAME` | Node / the Functions host | Host-provided |
| Any app setting read as `process.env.X` by shipped code | This repository's own code | The read returns `undefined`, which most code treats as "feature off" rather than as an error |
| `GatewaySubnet`, `AzureFirewallSubnet`, `AzureBastionSubnet` and the other reserved subnet names | Azure | Covered in [Naming-Convention](../standards/naming-convention.md); listed here so nobody applies the 2-word rule to them |

Note what is **not** contractual, because that is where the mistakes are made:

- `AZURE_STATIC_WEB_APPS_API_TOKEN`: the *action input* is
  `azure_static_web_apps_api_token`; the secret name feeding it is ours, and
  five words long. Unset today, so it is a safe rename if it survives at all.
- `FUNCTIONS_URL`: ours. Renamed 2026-08-18 from `AZURE_FUNCTIONS_URL`
  (three words, provider prefix) while unset everywhere: the safe-now case
  below, exercised.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: ours, four words, and the `_JSON` suffix
  encodes an encoding rather than a meaning.
- `VITE_AZURE_FUNCTIONS_URL`: the `VITE_` prefix is contractual, the rest is
  ours. But `frontend/src/lib/functionsBase.js` reads it and a test enforces
  that it is the only reader, so this one is *coordinated*, not safe-now.
- `CF_WEB_ANALYTICS_TOKEN`, `CF_WEB_ANALYTICS_SITE_TAG`, `CF_ACCOUNT_ID`
  ours, and each carries the provider prefix the core rules refuse, which
  `VITE_TURNSTILE_SITE_KEY` (another Cloudflare value) does not. Recorded as
  the exception rather than renamed (#1302), on the `CF_ORIGIN_SECRET`
  precedent in the per-store table above: shipped code reads all three
  (`frontend/scripts/cf-web-analytics.mjs` through `VITE_CF_WEB_ANALYTICS_TOKEN`,
  `functions/src/lib/timers/ambassador-audience.js` the two app settings), so
  each is *coordinated*, and the prefix is what tells the public site token
  apart from `CLOUDFLARE-ANALYTICS-TOKEN`, the read-only API credential that
  sits beside it. The account id is **one value spelled three ways**
  `cloudflare_account_id` (Terraform variable), `CF_ACCOUNT_ID` (app
  setting), `CLOUDFLARE_ACCOUNT_ID` (repository variable, #948, named
  first), and a rename of any one is a coordinated change across the three.

### Which bucket a rename falls into

Every name sorts into exactly one:

| Bucket | Meaning | Currently |
| --- | --- | --- |
| **Safe now** | Unset everywhere, or read only by code changed in the same PR | `AZURE_STATIC_WEB_APPS_API_TOKEN`, `FIREBASE_SERVICE_ACCOUNT_JSON`: both `Missing`. (`AZURE_FUNCTIONS_URL` → `FUNCTIONS_URL` already exercised this path, 2026-08-18) |
| **Coordinated** | Already set in HCP Terraform or GitHub, or already read by shipped code. Report it; never rename silently | `CLIENT_ID`, `TENANT_ID`, `SUBSCRIPTION_ID`, `APP_HOSTNAME`, `RESOURCE_GROUP`, `VITE_AZURE_FUNCTIONS_URL` |
| **Contractual** | Never touched | The table above |

---

## Adding a new value: the short version

1. Run Q1 to Q7. Write the answer into CHECKLIST with the store and the reason.
2. Name it for the store it landed in: 2 words, no provider prefix.
3. If it is a Key Vault secret, apply the underscore→hyphen transform and add
   the `@Microsoft.KeyVault` reference to `app_settings` in
   `infra/functionapp.tf`: the reference, never the value.
4. If it landed in store 4, the CHECKLIST entry must name the external system
   and say why federation is unavailable.
5. If the answer was "deliberately absent", record it anyway, with what breaks
   if someone provisions it. An absent value with no record gets provisioned.

---

## Related

- [IaC Repository Standard](../standards/iac-repository-standard.md): the variable naming rule
  and the credential-free principle this page implements
- [Naming Convention](../standards/naming-convention.md): resource names, and the platform
  limits that override them
- [Deployment Runbook](../runbooks/deployment-runbook.md): §0 bootstrap, where the store 2
  environment variables are first entered
- Required-Inputs: the inventory: what exists, who consumes it, whether it is
  provisioned
- `infra/variables.tf`: the store 2 Terraform variables and their validations
- `infra/keyvault.tf`: the Key Vault, its network ACLs and RBAC
- `infra/functionapp.tf`: the app settings that reference it
