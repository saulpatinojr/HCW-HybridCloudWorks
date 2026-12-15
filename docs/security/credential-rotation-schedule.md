# Credential rotation schedule

**What this is:** the formal rotation schedule and operating procedures for all external API keys, service credentials, identity tokens, and infrastructure secrets utilized by the HybridCloudWorks estate (`infra/functionapp.tf:397-638`, Key Vault, and platform components).

**Doctrine:** Credentials should be rotated on a predictable schedule to bound the exposure window of undetected leaks. High-privilege access keys are rotated every 90 days; integration keys every 180 to 365 days; and ephemeral tokens on demand or automatically.

---

## 1. Master rotation schedule table

| Credential Name | Service / Provider | Storage Location | Rotation Cadence | Rotation Procedure & Command | Service Impact |
| --- | --- | --- | --- | --- | --- |
| **`AWS-ACCESS-KEY-ID`** / **`AWS-SECRET-ACCESS-KEY`** | AWS Pricing API (`pricing:GetProducts`) | Key Vault | 90 days | Mint new IAM access key pair in AWS Console -> update Key Vault -> restart Function App. Delete old IAM key after 24h. | Function App restart |
| **`GCP-BILLING-API-KEY`** | Google Cloud Billing Catalog API | Key Vault | 180 days | Generate new API key in Google Cloud Console -> update Key Vault -> restart Function App. Delete old key after 24h. | Function App restart |
| **`CF-ORIGIN-SECRET`** | Cloudflare Origin Shielding | Key Vault | 90 days | Generate 32-byte hex secret -> update Key Vault -> update Cloudflare Transform Rule -> restart Function App. | Function App restart |
| **`CLIENT-IP-SALT`** | Anonymous Rate-Limit Hasher | Key Vault | 90 days | Generate 32-byte random hex string -> update Key Vault -> restart Function App. *Note:* resets rolling IP rate-limit windows. | Function App restart |
| **`GEMINI-API-KEY`** | Google AI (Gemini Text & TTS) | Key Vault | 180 days | Create new API key in Google AI Studio -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`ANTHROPIC-API-KEY`** | Anthropic Claude API | Key Vault | 180 days | Create new API key in Anthropic Console -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`OPENAI-API-KEY`** | OpenAI API | Key Vault | 180 days | Create new API key in OpenAI Platform -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`NVIDIA-API-KEY`** | NVIDIA API Catalog | Key Vault | 180 days | Mint new key in NVIDIA build catalog -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`REPLICATE-API-KEY`** | Replicate Image Models | Key Vault | 180 days | Create new API token in Replicate account -> update Key Vault -> restart Function App. Delete old token. | Function App restart |
| **`AZURE-SPEECH-KEY`** | Azure Cognitive Services | Key Vault | 365 days | Regenerate Key 2 in Azure Portal -> update Key Vault -> restart Function App -> regenerate Key 1. | Zero downtime |
| **`ELEVENLABS-API-KEY`** | ElevenLabs Voice Synthesis | Key Vault | 180 days | Generate new API key in ElevenLabs profile -> update Key Vault -> restart Function App. Delete old key. | Function App restart |
| **`FIRECRAWL-API-KEY`** | Firecrawl: blog listings, and the AI Engine's Firecrawl tool server (#1848) | Key Vault | 180 days. The vendor sets no expiry on a key ([Firecrawl for platforms](https://docs.firecrawl.dev/firecrawl-for-platforms), "Important Notes", read 2026-11-25), so this is the owner's rule for a key replaced by hand, and the register's reminder uses the same number | Make a new key at [firecrawl.dev/app/api-keys](https://www.firecrawl.dev/app/api-keys) -> paste it on Integrations → Keys -> press Test on the Firecrawl card -> delete the old key at Firecrawl. | Function App restart if the Keys tab says the value is not live yet |
| **`LINKIE-API-KEY`** | Linkie Enrichment API | Key Vault | 180 days | Generate new API key at [app.linkie.bio/playground](https://app.linkie.bio/playground) (avatar, Account Settings, API Keys, Generate new key) with exactly these permissions: **Linkie pages** Read Only, **Automated posts** Read & Write (the key screen labels it **Posts**, seen 2026-10-24), **Analytics** Read Only (the Link Hub, the admin Page named Linkie Hub until #1951, lists pages, changes posts and reads traffic; it never writes to a page; a key made with only the old `profiles` scopes gets 403 "Insufficient scope") -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`YOUTUBE-API-KEY`** | YouTube Data API v3 | Key Vault | 365 days | Generate API key in Google Cloud Console -> update Key Vault -> restart Function App. Revoke old key. | Function App restart |
| **`PUBLER-API-KEY`** | Publer Social Scheduler | Key Vault | 180 days | Generate new API key in Publer Settings -> update Key Vault -> restart Function App. Delete old key. | Function App restart |
| **`RESEND-API-KEY`** | Resend Mailing List & Email | Key Vault | 90 days | Generate new API key in Resend dashboard with Full Access -> update Key Vault -> restart Function App. Delete old key. | Function App restart |
| **`PODBEAN-CLIENT-SECRET`** | Podbean Developer App | Key Vault | 180 days | Reset client secret in Podbean Developer Portal -> update Key Vault -> restart Function App. | Function App restart |
| **`STREAMYARD-API-KEY`** | StreamYard On-Air Webinars | Key Vault | 180 days | Generate new API key in StreamYard Integrations -> update Key Vault -> restart Function App. | Function App restart |
| **`COMMUNITY-DAYS-API-KEY`** | Speaking page, Future Events (#1823) | Key Vault | 180 days. The key expires six months after it is made (read by the owner on the vendor's **Your keys** tab, 2026-11-24), so 180 days reminds a day or more early | Make a new key on the Community Days developers page -> paste it on Integrations → Keys -> press Test on the Community Days card -> delete the old key at the vendor the same day ([runbook](../runbooks/community-days-events.md)). | Zero downtime: the page keeps its last copy of the list |
| **`QLTY-API-TOKEN`** | Qlty Code Quality Platform | Key Vault | 90 days | Mint new Personal Access Token in Qlty settings -> update Key Vault -> restart Function App. Revoke old token. | Function App restart |
| **`AIKIDO-CLIENT-SECRET`** | Aikido security findings (Health page) | Key Vault | 180 days (Aikido states no expiry) | Make a new secret for the private API app in Aikido (Settings → Integrations → API) -> paste it on Integrations → Keys -> press Test on the Aikido card. Revoke the old secret. | None |
| **`TAILSCALE-CLIENT-SECRET`** | Tailscale card's Test (#2140) | Key Vault | 180 days (Tailscale sets no expiry on an OAuth client) | Make a new OAuth client with the Devices Core read scope (Tailscale admin console → Settings → Trust credentials) -> paste its client ID and secret on Integrations → Keys -> press Test on the Tailscale card. Revoke the old client. | None |
| **`PLAUD-EMBEDDED-API-KEY`** | Plaud Audio Transcription | Key Vault | 180 days | Generate client secret in Plaud Embedded Portal -> update Key Vault -> restart Function App. | Function App restart |
| **`TELEGRAM-BOT-TOKEN`** | Telegram Alerts Bot | Key Vault | 365 days | Re-issue token via `@BotFather` -> update Key Vault -> restart Function App. | Function App restart |
| **`TELEGRAM-WEBHOOK-SECRET`** | Telegram Inbound Webhook (SEC-6) | Key Vault / Env | 90 days | Generate random string -> update Key Vault / env -> re-register via `scripts/cutover/04-telegram-webhook.ps1 -WebhookSecret`. | Zero downtime |
| **`PREVIEW-SIGNING-SECRET`** | Staging Preview HMAC Signer | Key Vault | 90 days | Generate 32-byte hex string -> update Key Vault -> restart Function App. | Function App restart |
| **`CODER-STATUS-TOKEN`** | Hybrid Lab Coder Status Proxy | Key Vault | 90 days | Issue read-only status token in Coder CLI (`coder tokens create`) -> update Key Vault -> restart Function App. | Function App restart |
| **`CODER-BROKER-TOKEN`** | Hybrid Lab visitor session broker and its clean-up timer (#1403) | Key Vault | Not decided yet: the token's user, permissions and lifetime are the owner's choice ([#1403](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1403), item 4) | Mint a new token in Coder -> update Key Vault (Integrations → Keys) -> restart Function App if the page says the value is not live yet. Delete the old token in Coder only after the new value is live (the page's light is green), because a worker still holding the old value is refused once it is gone. | Function App restart; until it is picked up, visitor sessions and the timer keep using the old token |
| **Koda agent key** (`hcwk_…`, the Agent Content API, ADR 0037) | Koda, the owner's content agent in the Muse service | Cosmos `admin_config/agent_content_key:koda`, as a SHA-256 hash only; the plaintext lives in Muse's secure connector field | 180 days, and at once if Muse's handling of it is in doubt | On the Agents page's Koda tab (<https://hybridcloudworks.com/admin/agents?tab=koda>) press **Rotate key**, paste the new key into Muse's secure field, let Muse call `status` again; steps in [the runbook](../runbooks/agent-content-api.md#3-rotate-the-key). No vault, no app setting, no restart. | Zero downtime for the site; Koda gets `401` from the rotation until Muse holds the new key |
| **Claude Publisher agent key** (`hcwk_…`, the Agent Content API; record `agent_content_key:claude`) | Claude Publisher, which writes drafts | Cosmos `admin_config/agent_content_key:claude`, as a SHA-256 hash only; the plaintext lives in the secure field of the Claude that uses it | 180 days, and at once if its handling is in doubt | On the Agents page's Claude Publisher tab (<https://hybridcloudworks.com/admin/agents?tab=claude>) press **Rotate key** and put the new key in the same secure field; steps in [the runbook](../runbooks/agent-content-api.md#8-claude-publishers-key-a-second-agent-key). No vault, no app setting, no restart. | Zero downtime for the site; Claude Publisher gets `401` until it holds the new key |
| **Claude Network Guy agent key** (`hcwk_…`; record `agent_content_key:claude-network`, ADR 0047) | Claude Network Guy, which administers the Cloudflare zone through the site | Cosmos `admin_config/agent_content_key:claude-network`, as a SHA-256 hash only; the plaintext lives in the secure field of the Claude that uses it | 180 days, and at once if its handling is in doubt | On the Agents page's Claude Network Guy tab (<https://hybridcloudworks.com/admin/agents?tab=claude-network>) press **Rotate key** and put the new key in the same secure field; steps in [the runbook](../runbooks/cloudflare-admin.md#part-3-claude-network-guys-key). | Zero downtime for the site; Network Guy gets `401` until it holds the new key |
| **Hermes agent key** (`hcwk_…`, the Agent Content API; record `agent_content_key:hermes`, #2149) | Hermes, a drafting agent the owner runs on their own computer | Cosmos `admin_config/agent_content_key:hermes`, as a SHA-256 hash only; the plaintext lives in the secure field of the agent that uses it | 180 days, and at once if its handling is in doubt | On the Agents page's Hermes tab (<https://hybridcloudworks.com/admin/agents?tab=hermes>) press **Rotate key** and put the new key in the same secure field; steps in [the runbook](../runbooks/agent-content-api.md#10-hermess-key-a-fourth-agent-key). No vault, no app setting, no restart. | Zero downtime for the site; Hermes gets `401` until it holds the new key |
| **`TFC_TOKEN`** (GitHub Actions secret; register row `gh-tfc-token`) | `tfc-plan-check.yml`, `deploy-functions.yml`'s check that no apply is running, `cloudflare-dns-audit.yml`, `monitor-deploy-drift.yml`, and once `terraform-state-copy.yml` | GitHub Actions secret | Today a user API token, `github-ci-plan-check`: one year, the expiry set when it was made (2026-08-30, expires 2027-08-30). It carries every right on the owner's HCP Terraform account | Make a new user API token with an expiry (User settings → Tokens, <https://app.terraform.io/app/settings/tokens>), save it as the `TFC_TOKEN` secret in the repository and, once the `terraform-apply` environment holds one, in that environment too (the state copy reads the environment's), and only then delete `github-ci-plan-check`. A team token for a team other than owners would carry fewer rights, but needs HCP Terraform's Teams feature, which the organisation does not have ([ADR 0005](../decisions/0005-github-terraform-delivery.md)) | None if the new value is saved before the old token is deleted |
| **HCP Terraform API token for Claude cloud sessions** (register row `claude-env-hcp-terraform-token`, 2026-12-15) | Claude Code cloud sessions on the Claude cloud environment `HCW Network Guy` (not the Claude Network Guy agent key), reading HCP Terraform runs, plans and logs | A network secret for `app.terraform.io` in that Claude cloud environment (claude.ai/code, environment settings). The environment's proxy adds it to each request, so no session holds the value; the site and the workflows never read it | 30 days: the expiry set when it was made (2026-12-15, expires 2027-01-14) | Make a new API token under the owner's HCP Terraform account (User settings → Tokens, <https://app.terraform.io/app/settings/tokens>), replace the value of the `app.terraform.io` network secret in the environment's settings, then delete the old token in HCP Terraform | None for the site; Claude cloud sessions get `401` from HCP Terraform until the new value is saved |
| **HCP Terraform API token on the owner's laptop** (register row `owner-laptop-terraform-login`, token name `laptop terraform login`) | The `terraform` command on the owner's laptop: plans and state reads against `hcw-azure` and `hcw-lab` | A file that `terraform login` writes on the laptop (Terraform's CLI credentials file); no site store, no GitHub secret | Made 2026-11-28, expires 2027-05-28. Recorded as 180 days so the reminder comes before the real expiry. It carries every right on the owner's HCP Terraform account | Run `terraform login` again on the laptop (it makes a new token and saves it over the old one), then delete the old token, `laptop terraform login`, in HCP Terraform (User settings → Tokens, <https://app.terraform.io/app/settings/tokens>) | None for the site or the workflows; only the laptop's `terraform` commands stop until it is renewed |
| **`CLOUDFLARE-ADMIN-TOKEN`** (ADR 0047) | The Networking page and Claude Network Guy, through `/api/cms/cloudflare/` | Key Vault, pasted on Integrations → Keys | One year: the owner sets that expiry when making it | Make a new account-owned token with the same permissions ([runbook, part 2](../runbooks/cloudflare-admin.md#part-2-the-token-the-site-uses)), paste it on Integrations → Keys, press **Test** on the Cloudflare card, then delete the old token in Cloudflare. | Zero downtime once the new value is live |
| **Organizer API keys** (`hcdk_…`, the Developer API, ADR 0042; one key per event organizer) | Each organizer's own server, calling `/api/developer/v1/` | Cosmos `admin_config/developer_api_key:<keyId>`, one document per organizer, as a SHA-256 hash only; the plaintext is shown once and lives with the organizer | 180 days per key, and at once if the organizer's handling of it is in doubt | On the AI Engine's Developer API tab (<https://hybridcloudworks.com/admin/ai-engine?tab=developer-api>) press **Rotate key** on the organizer's row, hand the new key to the organizer through a private channel, and hide it; steps in [the runbook](../runbooks/developer-api.md#4-rotate-a-key). The tab's list shows when each key was made and last rotated. No vault, no app setting, no restart. | Zero downtime for the site; that organizer gets `401` from the rotation until their server holds the new key |
| **SWA Deployment Token** | Azure Static Web Apps | ARM / JIT OIDC (Fallback Secret) | 90 days | Minted JIT via federated OIDC (T-727). Fallback token rotated on 90-day cadence via `az staticwebapp secrets reset-api-key`. | Zero downtime |
| **Cloudflare DNS Token** | Cloudflare DNS API | TFC / GitHub Secrets | 180 days | Re-create scoped custom API token in Cloudflare -> update Terraform Cloud / GitHub repository secrets. | Zero downtime |
| **GitHub App Private Key** | Manifest & Copilot Review Apps | Key Vault / GitHub Secrets | 365 days | Generate new private key PEM in GitHub App settings -> update Key Vault / secrets -> delete old key after 7 days. | Zero downtime |
| **`/etc/hcw/labs-agent.pem`** | Lab Host Heartbeat TLS Client | Lab Host Disk | 365 days | Issue new TLS client cert signed by CA -> deploy to `/etc/hcw/labs-agent.pem` -> restart `hcw-agent`. | Zero downtime |
| **`/etc/vault.d/tls/vault.crt`** | Lab Host Vault TLS Certificate | Lab Host Disk | 365 days | Re-issue TLS cert via certbot/Let's Encrypt or internal CA -> reload Vault (`systemctl reload vault`). | Zero downtime |

---

## 2. Standard rotation procedure (Key Vault reference)

Because Azure Functions caches versionless `@Microsoft.KeyVault(...)` app settings for the lifetime of the process, use this standard sequence:

```bash
# 1. Update the secret in Key Vault
az keyvault secret set \
  --vault-name "kv-hcw-prod-cus" \
  --name "<SECRET-NAME>" \
  --value "<NEW-VALUE>"

# 2. Restart the Function App to invalidate process cache
az functionapp restart \
  --resource-group "rg-hcw-prod-web-cus" \
  --name "func-hcw-prod-cus"

# 3. Verify resolution
node scripts/check-unresolved-secrets.mjs
```

---

## 3. Auditing and compliance checks

- **Weekly automation:** `.github/workflows/monitor-unresolved-secrets.yml` runs daily and verifies all Key Vault references resolve without failure.
- **Credential Age Verification:** Quarterly review of Key Vault secret metadata (`created` and `updated` timestamps) to ensure no credential exceeds its scheduled rotation cadence.

---

## 4. State readers and infrastructure access boundaries (SEC-6)

### A. Terraform state readers
Terraform state is stored exclusively in HCP Terraform (`hcw/hcw-azure` and `hcw/hcw-lab`). The state disclosure boundary is restricted to:
1. **Workload Owner**: Interactive access via HCP Terraform user authentication (MFA-enforced).
2. **GitHub Actions CI/CD (`TFC_TOKEN`)**: Scoped to plan verification (`tfc-plan-check.yml`), deploy concurrency checks (`deploy-functions.yml`), deploy drift monitoring (`monitor-deploy-drift.yml`), the DNS audit's read of the workspace's runs (`cloudflare-dns-audit.yml`), and once the one-time state copy (`terraform-state-copy.yml`, from the `terraform-apply` environment). Today it is a user token with every right on the owner's HCP Terraform account, so these are the workflows that use it, not a limit the token itself enforces.
3. **No External Storage Readers**: State is not backed by Azure Blob Storage or Amazon S3; no standing storage keys or data-plane reader identities exist for state inspection.

### B. Deny-by-default on storage and Key Vault
All data and secrets backends enforce strict deny-by-default:
- **Key Vault (`kv-site-prod-cus-01`)**: `network_acls.default_action = "Deny"`, admitting only the Functions integration subnet. Zero standing IP rules exist outside controlled maintenance windows.
- **Storage Accounts (`stsiteprodcus01`, `stsitefuncprodcus01`)**: `network_rules.default_action = "Deny"`, admitting only AzureServices and designated VNet subnets.
- **Verification**: `scripts/check-storage-keyvault-deny.mjs` verifies Key Vault and storage network postures and asserts 0 standing broad role grants (Owner, Contributor, or subscription-wide Reader).

