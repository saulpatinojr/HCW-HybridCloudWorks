# Incident playbook: credential compromise

**What this is for:** an estate secret, API key, Entra admin credential, or operator token is suspected or confirmed leaked.

**Objective:** isolate compromised sessions within minutes, revoke affected tokens, rotate secrets in dependency order, restart affected services to clear runtime caches, and verify integrity.

---

## 1. Immediate containment: invalidate admin sessions

If an administrator's account or credential is compromised, act immediately before rotating downstream keys.

The commands below carry two values to fill in, because they depend on the incident: `<ADMIN_USER_OID>` is the
compromised administrator's object id (Microsoft Entra admin center, **Users**, the user's **Object ID**), and
`<SUPER_ADMIN_TOKEN>` is a bearer token from a different, uncompromised super admin's signed-in session. Never paste
either into a ticket or chat.

### A. Revoke Entra ID user refresh tokens
Revoking refresh tokens invalidates existing Azure AD / Entra ID sessions across all browsers and devices:

```bash
# Using Azure CLI signed in with Privileged Role Administrator or User Administrator
az rest --method POST \
  --uri "https://graph.microsoft.com/v1.0/users/<ADMIN_USER_OID>/revokeSignInSessions"
```

PowerShell equivalent:
```powershell
Revoke-MgUserSignInSession -UserId "<ADMIN_USER_OID>"
```

### B. Deactivate the administrator in the site's admin list
Deactivate the administrator in Cosmos DB so the API refuses their tokens from the next request on. The route is `DELETE /api/cms/admins/{id}` (`functions/src/functions/admin-identity-http.js`); it marks the record `active: false`:

```bash
# Called with a super_admin's bearer token
curl -X DELETE "https://api-azure.hybridcloudworks.com/api/cms/admins/<ADMIN_USER_OID>" \
  -H "Authorization: Bearer <SUPER_ADMIN_TOKEN>"
```

*Effect:* the route writes an audit row to the `admin_audit_logs` container (`recordMutationAudit`, `functions/src/lib/audit.js`), clears the role cache, and every later request from that account is refused with HTTP 403 Forbidden.

---

## 2. Rotation order and priority

Rotate secrets in dependency order to prevent cascade failures or lockout:

| Priority | Tier | Secrets | Rationale |
| --- | --- | --- | --- |
| **Tier 1** | Identity & Access | Entra Client Secrets, SWA Deployment Token, GitHub App Private Keys | Controls platform infrastructure and automated deployments. |
| **Tier 2** | Edge & Origin | `CF-ORIGIN-SECRET`, `CLIENT-IP-SALT`, Cloudflare DNS Token | Protects origin shielding and rate-limiting entropy. |
| **Tier 3** | Core Data & Messaging | `AWS-SECRET-ACCESS-KEY`, `GCP-BILLING-API-KEY`, `RESEND-API-KEY` | Essential data feeds and public transactional messaging. |
| **Tier 4** | Third-Party APIs | `GEMINI-API-KEY`, `ANTHROPIC-API-KEY`, `OPENAI-API-KEY`, `NVIDIA-API-KEY`, `REPLICATE-API-KEY`, `ELEVENLABS-API-KEY`, `PODBEAN-CLIENT-SECRET`, `STREAMYARD-API-KEY`, `QLTY-API-TOKEN`, `PLAUD-EMBEDDED-API-KEY`, `COMMUNITY-DAYS-API-KEY` (not read-only at the vendor: it can change and delete the owner's events and profile on Community Days, so delete it on the vendor's **Your keys** tab first, then replace it; [runbook](community-days-events.md)) | External service integration keys. |
| **Tier 5** | Lab & Automation | `CODER-STATUS-TOKEN`, `CODER-BROKER-TOKEN` and `CODER-BROKER-TOKEN-2` (unlike the status token, each can make, open and delete the workspaces of one visitor account), Coder OAuth Secret, `/etc/hcw/labs-agent.pem`, `TELEGRAM-BOT-TOKEN`, `PREVIEW-SIGNING-SECRET` | Internal tooling, status polling, and alerts. |

---

## 3. Secret rotation commands

### A. Key Vault secrets (Function App bindings)
For any secret referenced by `infra/functionapp.tf`:

1. **Paste the new value on the Keys tab:**
   [Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys).
   This is the usual way: Key Vault `kv-site-prod-cus-01` denies every address
   outside the Functions subnet (`network_acls.default_action = "Deny"`), so an
   `az keyvault secret set` from a laptop is refused unless a firewall window is
   opened first. The tab says when the new value is live.
2. **Restart the Function App if the tab says the value is not live yet.**
   Azure Functions caches versionless Key Vault references for the life of the
   process, and a restart makes it read the new version. With **Immediate
   activation** on, **Activate now** beside the key does it without a restart;
   revoke the leaked key at its service before you press it, because a refused
   new key makes the site fall back on the newest older one that still works;
   in an incident, restart anyway, so no copy of the server is left on the
   leaked key. PowerShell:
   ```powershell
   az functionapp restart --resource-group rg-web-site-prod-cus --name func-site-prod-cus-01
   ```

### B. Static Web Apps deployment token
There is no stored token to rotate any more. The old GitHub secret
`AZURE_STATIC_WEB_APPS_API_TOKEN` was retired (T-727): the `deploy` job of
`deploy-azure-frontend.yml` signs in to Azure through OIDC and reads the
deployment token with `az staticwebapp secrets list` at the moment it deploys.
If that token may have leaked, reset it so the next deploy reads a new one.
PowerShell:

```powershell
az staticwebapp secrets reset-api-key --resource-group rg-web-site-prod-cus --name stapp-site-prod-cus-01
```

If an `AZURE_STATIC_WEB_APPS_API_TOKEN` secret still exists in the repository's
[Actions secrets](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/secrets/actions),
delete it: nothing reads it.

### C. Cloudflare origin secret (`CF-ORIGIN-SECRET`)
This secret has to change in three places at once (Key Vault, the HCP
Terraform variable `cloudflare_origin_secret`, and the Cloudflare rule that
stamps the `x-hcw-origin-secret` header, which Terraform manages). Follow
[Origin secret rotation](origin-secret-rotation.md) step by step; changing
only one of the three makes every public form submission fail with HTTP 403.

---

## 4. Post-rotation verification

1. **Verify secret resolution:**
   Run the unresolved secrets check:
   ```bash
   node scripts/check-unresolved-secrets.mjs
   ```
   Ensure no unresolved `@Microsoft.KeyVault(...)` placeholders remain.

2. **Verify public API health:**
   ```bash
   curl -sSf "https://api-azure.hybridcloudworks.com/api/health" | jq .
   ```

3. **Audit unauthorized access window:**
   Query `admin_audit_logs` in Cosmos DB for actions performed between estimated compromise time and revocation:
   ```sql
   SELECT * FROM c WHERE c.timestamp >= "2026-10-16T00:00:00Z" ORDER BY c.timestamp DESC
   ```
