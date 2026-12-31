# Cold rebuild runbook

A single ordered, top-to-bottom disaster recovery guide to rebuild the entire HybridCloudWorks platform from bare accounts.

!!! note "Disaster recovery objectives (PLAT-6 / ADR 0011)"
    - **RTO (Recovery Time Objective)**: 8 hours
    - **RPO (Recovery Point Objective)**: 24 hours (nightly Cosmos DB export)
    - **Prerequisites in escrow**: Owner Bitwarden vault holding cloud provider root credentials, domain registrar ownership, and generated shared secrets.

---

## Overview and execution phases

```mermaid
flowchart TD
    P0["Phase 0: Account Auth & Scopes"] --> P1["Phase 1: Bootstrap Custom Roles"]
    P1 --> P2["Phase 2: Entra ID App Registrations & OIDC"]
    P2 --> P3["Phase 3: HCP Terraform Workspace Setup"]
    P3 --> P4["Phase 4: Terraform Infrastructure Apply"]
    P4 --> P5["Phase 5: GitHub Repo Vars & Secrets Seeding"]
    P5 --> P6["Phase 6: Key Vault Secret Escrow Seeding"]
    P6 --> P7["Phase 7: Cloudflare Edge & DNS Configuration"]
    P7 --> P8["Phase 8: Code Deployments (Functions & Frontend)"]
    P8 --> P9["Phase 9: Cosmos DB State Restoration"]
    P9 --> P10["Phase 10: Hybrid Lab VPS & Arc Onboarding"]
    P10 --> P11["Phase 11: End-to-End Smoke Verification"]
```

---

## Phase 0: Identity, accounts and CLI sign-in

### 0.1 Prerequisites checklist
Ensure administrative access to the following upstream platforms:
- [x] **Azure Tenant** (`00000000-0000-0000-0000-000000000001`) with Global Administrator or Owner privileges across the four subscriptions:
  - Application Landing Zone: `sub-app-site-prod-cus` (`00000000-0000-0000-0000-000000000002`)
  - Platform Management: `sub-plat-mgmt-prod-cus` (`00000000-0000-0000-0000-000000000003`)
  - Platform Connectivity: `sub-plat-conn-prod-cus` (`00000000-0000-0000-0000-000000000004`)
  - Platform Identity: `sub-plat-ident-prod-cus` (`00000000-0000-0000-0000-000000000005`)
- [x] **Cloudflare**: Account managing zone `hybridcloudworks.com`.
- [x] **GitHub**: Organization owner of `saulpatinojr/HCW-HybridCloudWorks`.
- [x] **HCP Terraform**: Organization `hcw` access with admin rights.
- [x] **Hostinger**: VPS access for the Hybrid Lab host.
- [x] **Bitwarden**: Owner password manager holding escrowed secrets.

### 0.2 Azure CLI authentication
Sign in scoped to the tenant:

```powershell
az login --use-device-code --tenant "<ENTRA_TENANT_ID>"
```

Set subscription context to the Application Landing Zone:

```powershell
az account set --subscription "<SUBSCRIPTION_APP_ID>"
```

Verify the session:

```powershell
az account show -o json | ConvertFrom-Json | Select-Object name, id, tenantId
```

---

## Phase 1: Bootstrap Azure custom roles

HCP Terraform's run identity holds `Contributor` and `Role Based Access Control Administrator`, which intentionally lack permission to create role definitions (`Microsoft.Authorization/roleDefinitions/write`).

Run the bootstrap script to create every custom role. It takes no ids: with
the Application subscription set as the default in step 0.2, it reads that
subscription from `az account show` and finds the Management subscription in
`az account list` by its name, `sub-plat-mgmt-prod-cus`. The JSON files under
`infra/roles/` carry the placeholder `00000000-0000-0000-0000-00000000000N`
in their scopes on purpose (this repository is public,
[#1540](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1540));
the script fills in the real subscription ids at create time, so never
create a role straight from one of those files.

```powershell
pwsh scripts/bootstrap-roles.ps1
```

*POSIX alternative:*
```bash
scripts/bootstrap-roles.sh
```

Success looks like one "Created successfully" line per role and then a
read-back table listing every `HCW ...` role with real subscription ids in
its scopes. If the script stops saying a subscription id "is the repository
placeholder" or that it cannot see exactly one `sub-plat-mgmt-prod-cus`,
sign in again with an account that holds both subscriptions, or pass the
ids yourself: in PowerShell with `-SubscriptionId` and
`-ManagementSubscriptionId`; in bash as two positional arguments to
`scripts/bootstrap-roles.sh`, the workload (Application) subscription id
first and the Management subscription id second. Read the workload id from
step 0.2's `az account show` output, and the Management id from the row named
`sub-plat-mgmt-prod-cus` in `az account list -o table`, rather than typing
either id from memory.

**Created roles:**
1. `HCW Key Vault Secret Writer` (`infra/roles/keyvault-secret-writer.json`)
2. `HCW Function Config Refresh` (`infra/roles/function-config-refresh.json`)
3. `HCW Function Settings Reader` (`infra/roles/function-settings-reader.json`)
4. `HCW Static Web App Deployer` (`infra/roles/static-web-app-deployer.json`)
5. `HCW Alert Rule Reader` (`infra/roles/alert-rule-reader.json`)
6. `HCW Storage Firewall Writer` (`infra/roles/storage-firewall-writer.json`)
7. `HCW Arc Run Command Operator` (`infra/roles/arc-run-command-operator.json`)
8. `HCW State Backup Writer` (`infra/roles/state-backup-writer.json`)

---

## Phase 2: Entra ID app registrations and federated credentials

Run the Entra ID setup script or manually create the required service principals and federated identity credentials:

### 2.1 HCP Terraform run identity
- **App Name**: `id-plat-terraform-prod-cus-01`
- **Federated Credential**:
  - Provider: `app.terraform.io`
  - Subject: `organization:hcw:project:Site:workspace:hcw-azure:run_phase:*`
  - Audience: `api://AzureADTokenExchange`
- **RBAC Grants**:
  - `Contributor` on `sub-app-site-prod-cus` and `sub-plat-mgmt-prod-cus`
  - `Role Based Access Control Administrator` on `sub-app-site-prod-cus` and `sub-plat-mgmt-prod-cus`

### 2.2 GitHub Actions identities (OIDC)
The Terraform apply creates these managed identities (Azure identities that
GitHub jobs sign in as, with no stored password) and their federated
credentials (the records that say which GitHub job may sign in as each one)
from `infra/oidc.tf`. Each subject below is trusted in two forms, the name form
shown and the immutable-ID form with GitHub's numeric owner and repository ids:
- `id-site-github-deploy-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:environment:production-backend`), the backend deploy
- `id-site-github-frontend-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:environment:production`), the frontend deploy, which can only read the Static Web App's deployment token ([#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617))
- `id-site-github-reader-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:ref:refs/heads/main`)
- `id-site-github-alerts-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:ref:refs/heads/main`)
- `id-site-github-manifest-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:ref:refs/heads/main`)
- `id-site-github-copilot-review-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:environment:copilot`)
- `id-site-github-arcrun-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:environment:lab-host-arc`)
- `id-site-github-statebackup-prod-cus-01` (`repo:saulpatinojr/HCW-HybridCloudWorks:environment:terraform-state-backup`), the daily copy of the Terraform state

The GitHub environments those subjects name (`production`,
`production-backend`, `copilot`, `lab-host-arc`, `terraform-state-backup`) are settings in the repository, not in Terraform;
Required-Inputs §4.4 lists the rules each needs, and they must exist before
the first workflow run that names them.

### 2.3 HCWSite API and Lab Agent registration
- **App Name**: `HCWSite API` (`api://<HCWSite-Client-ID>`)
- Define App Role `LabAgent` with value `LabAgent`.
- Register Service Principal `sp-labs-agent-lab-hybrid-prod-cus-01` (managed in Phase 10).

---

## Phase 3: HCP Terraform workspace configuration

In HCP Terraform organization `hcw`, configure workspace `hcw-azure`:

### 3.1 Environment variables
Set category `Environment` (sensitive where indicated):
- `TFC_AZURE_PROVIDER_AUTH` = `true`
- `TFC_AZURE_RUN_CLIENT_ID` = `<Client ID of id-plat-terraform-prod-cus-01>`
- `ARM_TENANT_ID` = `<ENTRA_TENANT_ID>` (sensitive)
- `ARM_SUBSCRIPTION_ID` = `<SUBSCRIPTION_APP_ID>` (sensitive)

### 3.2 Required Terraform variables
Set category `Terraform`:
- `subscription_app` = `<SUBSCRIPTION_APP_ID>` (sensitive)
- `subscription_mgmt` = `<SUBSCRIPTION_MGMT_ID>` (sensitive)
- `subscription_conn` = `<SUBSCRIPTION_CONN_ID>` (sensitive)
- `entra_tenant_id` = `<ENTRA_TENANT_ID>` (sensitive)
- `entra_api_audience` = `api://<HCWSite-Client-ID>`
- `cloudflare_api_token` = `<CLOUDFLARE_API_TOKEN>` (sensitive; the account-owned token `hcw`, under Manage account → Account API tokens, see the [DNS token runbook](dns-token-stolen.md); Zone:Read, DNS:Edit, Transform Rules:Edit and, for the Web Analytics site, Account → Account Settings → Read and Account → Account Settings → Write, both)
- `cloudflare_zone_id` = `<CLOUDFLARE_ZONE_ID>`
- `cloudflare_account_id` = `<CLOUDFLARE_ACCOUNT_ID>` (optional, #1302, the same value as the repository variable of that name; set it with the next one, and while either is unset nothing of Web Analytics is planned and the site's outputs read null)
- `cloudflare_web_analytics_site_tag` = `<WA_SITE_TAG_FROM_DASHBOARD>` (optional, [#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923), the tag of the Web Analytics site Cloudflare keeps for the zone; set it with `cloudflare_account_id` at `https://app.terraform.io/app/hcw/workspaces/hcw-azure/variables`, not sensitive, HCL off). To find it: (1) open `https://dash.cloudflare.com/?to=/:account/web-analytics`; (2) open the `hybridcloudworks.com` site; (3) read the site's 32-character identifier from the browser's address bar (the exact spot on the current dashboard is not confirmed). The value inside the JavaScript snippet is the site *token*, a different value, and is not this. If the tag is not on the page, a session reads it with the Cloudflare connection: `GET /accounts/{account_id}/rum/site_info/list`, field `site_tag`. If the zone has no site at all, add one there first with automatic setup.
- `cloudflare_origin_secret` = `<CF_ORIGIN_SECRET>` (sensitive; from Bitwarden)
- `budget_alert_email` = `admin@hybridcloudworks.com`

---

## Phase 4: Terraform infrastructure apply

1. Trigger a plan in workspace `hcw-azure`.
2. Inspect the plan output:
   - Resource Groups: `rg-web-site-prod-cus`, `rg-db-site-prod-cus`, `rg-stor-site-prod-cus`, `rg-sec-site-prod-cus`, `rg-conn-site-prod-cus`, `rg-ai-site-prod-cus` (the `app_resource_groups` list in `infra/main.tf`), `rg-mgmt-plat-prod-cus`, `rg-conn-hub-prod-cus` (`infra/hub.tf`), `rg-lab-hybrid-prod-cus`.
   - Key Vault: `kv-site-prod-cus-01` (purge protection enabled).
   - Storage accounts: `stsiteprodcus01` (content), `stsitefuncprodcus01` (the Functions host).
   - Cosmos DB: `cosmos-site-prod-cus` (Serverless, periodic backup, datacenter sentinel).
   - Function App: `func-site-prod-cus-01` with `@Microsoft.KeyVault(...)` app settings.
   - Static Web App: `stapp-site-prod-cus-01`.
   - Observability: `log-plat-prod-cus-01`, Application Insights `appi-site-prod-cus-01`, alerting fabric.
   - Cloudflare Ruleset: `cloudflare_ruleset.origin_secret` stamping `x-hcw-origin-secret`.
   - Cloudflare Web Analytics: `cloudflare_web_analytics_site.hcw[0]` **imported** (the site Cloudflare keeps for the zone) and updated in place (`enabled` and `lite` from null to true), only when `cloudflare_account_id` and `cloudflare_web_analytics_site_tag` are both set (#1302, [#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)). A create of the site instead of an import means the tag is missing or wrong: stop and check it.
3. Confirm and apply the run.
4. Record all Terraform outputs.

---

## Phase 5: GitHub repository variables and secrets seeding

From a workstation with `gh` authenticated to the repository, seed variables from Terraform outputs:

```powershell
pwsh scripts/set-github-variables.ps1
```

**Do not set `CF_WEB_ANALYTICS_TOKEN`** ([#1929](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1929)). It used to put a hand-placed Cloudflare Web Analytics beacon into every page. On 2026-11-27 that beacon was shown not to work for the site: while the apex and `www` are DNS-only, Cloudflare answers the beacon's report with no `Access-Control-Allow-Origin` header, so the browser blocks it, and the variable was deleted that day. The site's pages are counted once Cloudflare proxies them (the `site_proxied_hosts` switch, [Proxying the site's own names through Cloudflare](proxy-site-hosts.md)), because Cloudflare's automatic setup then puts its own beacon into each page; a hand-placed one as well would count every view twice. `scripts/set-github-variables.ps1` does not seed it, and nothing else needs it. If a rebuild finds it set, delete it and deploy the frontend again:

```powershell
gh variable delete CF_WEB_ANALYTICS_TOKEN -R saulpatinojr/HCW-HybridCloudWorks
```

Set the required repository secrets:
- `TFC_TOKEN`: HCP Terraform user or team API token.
- `MANIFEST_APP_PRIVATE_KEY`: Private PEM key of the repository GitHub App.

Ensure GitHub Environment `production` is configured:
- Required Reviewers: none. The owner removed them on 2026-11-09 so the
  frontend deploy, which starts by itself on a frontend merge, finishes without
  an approval ([#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613)).
  Only the frontend deploy names it since [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617).
- Deployment branch policy: **Selected branches &rarr; `main` only**.

Ensure GitHub Environment `production-backend` is configured, before the
first apply (from that apply the backend deploy identity trusts its name,
and GitHub creates a missing environment with no protection the first time a
job names it). The backend deploy, `deploy-functions.yml`, names it
([#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617)):
- Required Reviewers: `saulpatinojr` and `hcw-architect`, the owner's two
  accounts (either one approves). Invite `hcw-architect` to the repository as
  a collaborator first: it was made one before it was added here, on
  2026-12-01.
- **Allow administrators to bypass configured protection rules**: ticked.
  Owner decision 2026-11-30
  ([#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)):
  the bypass stays on, on purpose.
- Deployment branch policy: **Selected branches &rarr; `main` only**.
- The steps and the read-back are in the
  [deployment runbook](deployment-runbook.md), the #1617 subsection, step 1;
  Required-Inputs §4.4 lists the environment.

---

## Phase 6: Key Vault secret escrow seeding

Using the authoritative **Where to Re-obtain** paths documented in [Required inputs §4.6](../standards/required-inputs.md#46-key-vault-secrets-kv-site-prod-cus-01), seed all 33 Key Vault secrets into `kv-site-prod-cus-01`:

```powershell
# Generated high-entropy secrets (retrieve from Bitwarden escrow, or generate fresh with `openssl rand -hex 32` and immediately escrow in Bitwarden):
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CF-ORIGIN-SECRET" --value "<FROM_BITWARDEN>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CLIENT-IP-SALT" --value "<FROM_BITWARDEN>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PREVIEW-SIGNING-SECRET" --value "<FROM_BITWARDEN>"

# Upstream API Keys & Tokens:
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "GEMINI-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "ANTHROPIC-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "OPENAI-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "NVIDIA-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "ELEVENLABS-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "AZURE-SPEECH-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "FIRECRAWL-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "REPLICATE-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PUBLER-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PUBLER-WORKSPACE-ID" --value "<ID>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "RESEND-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "LINKIE-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "TELEGRAM-BOT-TOKEN" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "TELEGRAM-CHAT-ID" --value "<ID>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PODBEAN-CLIENT-ID" --value "<ID>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PODBEAN-CLIENT-SECRET" --value "<SECRET>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "STREAMYARD-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "YOUTUBE-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PLAUD-EMBEDDED-CLIENT-ID" --value "<ID>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "PLAUD-EMBEDDED-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "AWS-ACCESS-KEY-ID" --value "<ID>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "AWS-SECRET-ACCESS-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "GCP-BILLING-API-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "QLTY-API-TOKEN" --value "<TOKEN>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "TURNSTILE-SECRET-KEY" --value "<KEY>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CLOUDFLARE-ANALYTICS-TOKEN" --value "<TOKEN>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CODER-URL" --value "https://coder.lab.hybridcloudworks.com"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CODER-STATUS-TOKEN" --value "<TOKEN>"
az keyvault secret set --vault-name "kv-site-prod-cus-01" --name "CODER-BROKER-TOKEN" --value "<TOKEN>"
# CODER-BROKER-TOKEN-2, the second visitor place (ADR 0065), the same way with its own token
```

The Community Days key (`COMMUNITY-DAYS-API-KEY`) is not set from a command
line. Paste it on
[Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys),
in the row "Community Days: API key", once the site is running. That key can
change and delete things at Community Days, so it goes in that one field and
nowhere else; the steps are in the
[Community Days runbook](community-days-events.md).

---

## Phase 7: Cloudflare Edge and DNS configuration

1. **DNS Apex and WWW Bindings**:
   - In Cloudflare DNS, configure CNAME records pointing `hybridcloudworks.com` and `www` to the Static Web App default hostname (`*.azurestaticapps.net`).
   - Validate custom domain binding in Azure Static Web App (`stapp-site-prod-cus-01`).
2. **API Subdomain**:
   - Verify `api-azure.hybridcloudworks.com` CNAME points to `func-site-prod-cus-01.azurewebsites.net` (Proxied = `true`).
3. **Turnstile Widgets**:
   - Create Turnstile widget for `hybridcloudworks.com` in Cloudflare dashboard (Managed mode).
   - Set site key in GitHub variable `VITE_TURNSTILE_SITE_KEY`.
   - Seed secret key in Key Vault `TURNSTILE-SECRET-KEY`.
4. **Availability Probe & Security**:
   - Enable Bot Fight Mode.
   - Deploy Edge Availability Probe Worker per [Availability probe runbook](availability-probe.md).
5. **Web Analytics** (#1302):
   - No dashboard step to create the site: Cloudflare keeps one for the zone, with automatic setup on, and the Phase 4 apply imports it once `cloudflare_account_id` and `cloudflare_web_analytics_site_tag` are set (Phase 3.2). Cloudflare refuses to create a second site for a domain that is a zone in the same account ([#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)). Automatic setup only reaches proxied names, so the site's own pages are counted once the apex and `www` are proxied (`site_proxied_hosts`, [proxy-site-hosts runbook](proxy-site-hosts.md)); until then they are not counted. No beacon is built into the pages: `CF_WEB_ANALYTICS_TOKEN` stays unset (Phase 5).
   - Nothing to check for the notes site or the API host. Cloudflare's automatic setup puts its beacon on every proxied name in the zone that serves HTML, which today is `notes.hybridcloudworks.com` and the landing page of `api-azure.hybridcloudworks.com`, so the Web Analytics dashboard shows their page views beside the site's own. Cloudflare can leave a host out with a Web Analytics rule (a per-host setting on the site), but the zone is on the Free plan, which allows none: an apply that tried was refused on 2026-11-27 with `409 Conflict`, code `10012`, `maxRulesError` ([Cloudflare Web Analytics limits](https://developers.cloudflare.com/web-analytics/limits/); [#1923](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1923)). The monthly audience figure is kept clean at the other end instead: the read asks Cloudflare only for page views on `hybridcloudworks.com` and `www.hybridcloudworks.com`. So the beacon on the notes site and on the API host is expected, and is not a fault to fix. Do not add a Web Analytics rule in the dashboard or in Terraform while the zone is on the Free plan.
   - One dashboard step to confirm it: the apply sets Cloudflare's lite option on the site, which asks Cloudflare not to measure visitors in the EU. That is documented for the snippet Cloudflare's proxy injects, which is the only beacon the site uses (the hand-placed one was removed on 2026-11-27), so open the site's Manage page in the Web Analytics dashboard at `https://dash.cloudflare.com/?to=/:account/web-analytics`, check that the EU option shows as applied, and record the date in the `cloudflare_account_id` row of [Required inputs §4.1](../standards/required-inputs.md#41-hcp-terraform-workspace-hcwhcw-azure-project-site). Until that date is recorded, the privacy policy says only that we have asked Cloudflare to exclude EU visitors.
   - Mint the read-only token for `CLOUDFLARE-ANALYTICS-TOKEN` (Phase 6) at `https://dash.cloudflare.com/profile/api-tokens`: Custom token, Account → Account Analytics → Read only, the HybridCloudWorks account only, an end date at most a year out, named `azure-functions-cloudflare-analytics-account`.
   - Arm the read only after the apex and `www` are proxied and a page view on each shows under the host names the read filters on ([#1929](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1929)), by adding `AMBASSADOR_AUDIENCE_MONTHLY` to `enabled_timers` ([Required inputs §4.1](../standards/required-inputs.md#41-hcp-terraform-workspace-hcwhcw-azure-project-site)).

---

## Phase 8: Application code deployments

1. **Deploy Azure Functions**:
   Trigger GitHub Actions workflow `deploy-functions.yml` on branch `main`.
   ```bash
   gh workflow run deploy-functions.yml --ref main
   ```
2. **Deploy Azure Frontend**:
   Trigger GitHub Actions workflow `deploy-azure-frontend.yml` on branch `main`.
   ```bash
   gh workflow run deploy-azure-frontend.yml --ref main
   ```
3. **Restart Function App**:
   Trigger reference refresh to bind all Key Vault secrets:
   ```powershell
   az functionapp restart --name "func-site-prod-cus-01" --resource-group "rg-web-site-prod-cus"
   ```

---

## Phase 9: Cosmos DB state restoration

Restore production database collections from the nightly out-of-account export storage account:

1. Identify the latest complete backup export in `stsiteprodcus01` (container `cosmos-export`):
   ```powershell
   az storage blob list `
     --account-name "stsiteprodcus01" `
     --container-name "cosmos-export" `
     --auth-mode login `
     --query "[?ends_with(name, '.json.gz')].name" -o tsv
   ```
2. Run dry-run restore validation:
   ```bash
   node scripts/restore-cosmos-export.mjs --dry-run
   ```
3. Execute restore to production Cosmos DB (`cosmos-site-prod-cus`):
   ```bash
   node scripts/restore-cosmos-export.mjs
   ```
4. Verify document counts against [Cosmos restore runbook](cosmos-restore.md).

---

## Phase 10: Hybrid Lab host (VPS) rebuild

Follow [Labs host runbook](labs-host.md) to reconstruct the Hostinger VPS:

1. **Provision VPS**: Hostinger hPanel &rarr; Ubuntu 26.04 LTS.
2. **Arc Onboarding**:
   ```powershell
   pwsh scripts/lab/Register-LabArc.ps1 -Connect
   ```
3. **Lab Agent Registration**:
   ```powershell
   pwsh scripts/lab/Register-LabAgent.ps1
   ```
4. **Run Ansible Configuration**:
   ```bash
   cd lab-host/ansible && ansible-playbook -i inventory.ini site.yml
   ```
5. **HashiCorp Vault Initialisation**:
   Initialize Vault, store recovery shares in Bitwarden, and configure Azure Key Vault auto-unseal.
6. **Caddy & TLS DNS-01**:
   Seed Caddy's Cloudflare API token into `/etc/caddy/env` and restart `caddy` to issue wildcard `*.lab.hybridcloudworks.com`.

---

## Phase 11: End-to-end verification and smoke testing

Run automated verification checks:

1. **Alerting Fabric State Verification**:
   ```bash
   node scripts/verify-alert-state.mjs
   ```
   Must exit `0` with all alert rules confirmed enabled.

2. **Secret Resolution Check**:
   ```bash
   node scripts/check-unresolved-secrets.mjs
   ```
   Must report `0` unresolved secrets.

3. **Public API Health Check**:
   ```bash
   curl -fsS -i "https://api-azure.hybridcloudworks.com/api/public/addons/migration/status"
   ```
   Must return `200 OK`.

4. **Frontend Reachability**:
   ```bash
   curl -fsS -I "https://hybridcloudworks.com"
   ```
   Must return `200 OK` with valid security headers (`Content-Security-Policy`, `Strict-Transport-Security`).
