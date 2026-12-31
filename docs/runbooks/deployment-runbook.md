# Deployment Runbook: Azure platform (infra/)

**Scope:** provisioning and operating the Azure platform from `infra/` in the
main repository. Migration and DNS cutover are covered by the
[Migration Runbook](../history/migration-runbook.md); this page owns the Terraform
lifecycle: validate → plan → apply → verify → operate → (eventually) ALZ
absorption.

**Authority:** this runbook does not authorize anything. Production applies,
destructive changes, DNS cutover, and decommissioning each require the
explicit approvals listed in the root README and [Migration Runbook](../history/migration-runbook.md)
roles table.

## System of record

| Concern | Where |
| --- | --- |
| Terraform source | `infra/` on `main` in HCW-HybridCloudWorks |
| State and variables | HCP Terraform Cloud: org `hcw`, project `Site`, workspace `hcw-azure` |
| Required inputs (names, formats, consumers: never values) | [Required inputs](../standards/required-inputs.md) on this site (it was `REVIEW.md` Part 4 at the repository root until 2026-08-29, and that file no longer exists) |
| Terraform's own identity | `id-plat-terraform-prod-cus-01`, federated to `app.terraform.io`: created once by `scripts/bootstrap-terraform-oidc.ps1`, outside Terraform state (section 0) |
| Deployment identity | User-assigned managed identity + GitHub OIDC federated credentials (`infra/oidc.tf`): no static credentials exist |
| Working rules for the directory | `infra/README.md` |

## Which directory holds the estate

The four subscriptions: `sub-app-site-prod-cus`, `sub-plat-mgmt-prod-cus`,
`sub-plat-conn-prod-cus`, `sub-plat-ident-prod-cus`: live in the Entra tenant
named **Default Directory**, primary domain
`saulpatinojrhotmail.onmicrosoft.com`. That is the tenant Azure created
alongside the first subscription. It is **not** the `hybridcloudworks.com`
tenant that the owner's work account calls home: that account is a guest in
Default Directory, and Default Directory requires multi-factor authentication.

So a plain `az login` from a fresh machine lands in `hybridcloudworks.com`,
which holds no subscriptions, and ends with `No subscriptions found` followed by
`The subscription of 'b9e02281…' doesn't exist in cloud 'AzureCloud'`. The
second line reads as a missing subscription. It is a wrong-directory sign-in,
and the `AADSTS50076` lines above it, one per other tenant, are the CLI failing
to refresh silently into a tenant that wants MFA. Cost one round trip on
2026-09-18.

Name the tenant on every manual sign-in. This line is the same in PowerShell,
Git Bash and macOS zsh, and it opens the browser to complete MFA:

```powershell
az login --tenant saulpatinojrhotmail.onmicrosoft.com
```

Success is a table listing all four `sub-*-prod-cus` subscriptions. Then
select the one the command you are about to run targets, by name:

```powershell
az account set --subscription sub-app-site-prod-cus
```

The tenant is named here by its domain rather than its GUID because the docs
redaction gate (`scripts/docs/check_redaction.py`) keeps real GUIDs out of
published pages, per [Variables and secrets](../standards/variables-and-secrets.md).
When a GUID is needed (`ARM_TENANT_ID` below, or a GitHub variable) read it
back from the signed-in session rather than from a screenshot:

```powershell
az account show --query tenantId -o tsv
```

The bootstrap and variable-seeding scripts in section 0 do not need this: they
run `az login --tenant` themselves after matching the tenant from
`sub-plat-mgmt-*`. This section is for a hand-run `az` command, which is where
the wrong directory bites.

## 0. Bootstrap: once per subscription, before anything else

Everything below this section assumes HCP Terraform can already authenticate
to Azure. On a subscription that has never been applied to, it cannot, and no
amount of Terraform fixes that: **Terraform cannot create the credential
Terraform authenticates with.** This section breaks that chicken-and-egg. It
runs exactly once in the life of a subscription.

### The two handshakes

Confusing these is the most common way to get stuck, because both are called
"the OIDC setup" and only one of them is in the repository.

| | HCP Terraform → Azure | GitHub Actions → Azure |
| --- | --- | --- |
| Who authenticates | Terraform runs in HashiCorp's cloud | The deploy workflows |
| Created by | `scripts/bootstrap-terraform-oidc.ps1` (manual, once) | `infra/oidc.tf` (Terraform) |
| Identity | `id-plat-terraform-prod-cus-01` in `rg-mgmt-boot-prod-cus` | `id-site-github-deploy-prod-cus-01` in `rg-web-site-prod-cus` |
| Issuer | `https://app.terraform.io` | `https://token.actions.githubusercontent.com` |
| Exists when | After you run the script | After the first successful apply |
| Consumed as | `TFC_AZURE_RUN_CLIENT_ID` in the workspace | `CLIENT_ID` repository secret (a secret since [#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618), so the public logs show `***`) |

If you are hunting for `CLIENT_ID` to give `azure/login`, it comes from the
Terraform outputs **after** the left-hand column works. It does not exist
before the first apply.

### Why a managed identity, not an app registration

Same reason as `infra/oidc.tf`, which documents it at length: app registrations
need Application Administrator in Entra, and Azure **Owner does not grant
that**: Entra and Azure RBAC are separate permission planes. A user-assigned
managed identity is an ordinary Azure resource, and Entra supports federating
one to an arbitrary external issuer, so an Azure Owner can create the whole
chain with no directory role at all.

### Why it is not in Terraform state

The bootstrap identity is deliberately excluded from `infra/`. If Terraform
managed the identity it authenticates with, a destroy, a taint, or a bad plan
would lock the workspace out of the subscription with no path back in except
re-running this script. It lives in its own resource group for the same
reason: nothing in `infra/` can reach it.

### Run it

```powershell
# Dry run first — prints every change without making one.
./scripts/bootstrap-terraform-oidc.ps1 -WhatIf
```

**No arguments, by design.** Every value the three deployment scripts need is
a GUID, and GUIDs passed as flags go wrong in ways that surface later as
something else: they land in shell history, one transposed character reads as
a permissions problem, and the operator has to know which of four similar
subscription IDs belongs in which slot from a terminal that cannot show them
the list. So the scripts *discover* what Azure already knows, offer a numbered
list where there is a real choice, with the subscription matching the naming
convention preselected, and prompt only for what cannot be found. Everything
resolved is printed for one confirmation before anything is written.

Here that means the tenant comes from your `az` sign-in, the identity's home
is matched from `sub-plat-mgmt-*`, and the deployment targets default to the
three subscriptions the configuration actually targets (app, mgmt, conn:
Identity is deliberately excluded, since that landing zone holds nothing).

Parameters still exist for every value, so CI can supply them; they are simply
never required. `-DeviceCode` remains for a session with no browser.

The script is idempotent, so re-running it is how you repair a broken
handshake, not just how you create one. It preflights before it proposes
anything: CLI present, signed in, correct tenant, subscription visible,
role-assignment rights held, `Microsoft.ManagedIdentity` registered.

**Sign-in is handled for you.** If you are not signed in, or your session is
in a different directory: the normal state for anyone who works across
tenants: the script runs `az login --tenant` itself and re-reads the account
afterwards, because switching directories also changes which subscriptions are
visible. Signing in happens even under `-WhatIf`: it reads your directory
rather than changing it, and nothing can be inspected without a session.

Add `-DeviceCode` when this session has no browser of its own (SSH, a
container, Cloud Shell, a locked-down VM), or when the browser that opens
keeps silently reusing the wrong account. You get a short code and a URL to
complete in any browser, on any machine. The script also falls back to it
automatically if the interactive sign-in fails, since that failure is usually
environmental (no display, no loopback) rather than a credential problem.

**If the preflight says you hold no roles on the subscription:** that is
expected on a tenant you created yourself. Global Administrator is an Entra
role and carries zero Azure RBAC. Re-run with `-ElevateAccess`, which takes
the documented one-time root-scope elevation, grants you Owner on the target
subscription, and removes the root-scope grant again.

It creates: `rg-mgmt-boot-prod-cus`, the `id-plat-terraform-prod-cus-01` managed identity, two
federated credentials, and the identity's role assignments, each as narrow as
what `infra/` does with it (estate review 2026-10-06, SEC-1; ADR 0005,
amendment of 2026-10-07):

| Grant | Scope | Why |
| --- | --- | --- |
| Role Based Access Control Administrator, with the ABAC condition below | each target subscription | `infra/` creates role assignments and Contributor cannot. The condition is what stops it granting Owner, Contributor or a Key Vault officer role |
| `HCW Terraform Subscription Scope` (custom, `scripts/terraform-identity-grants.json`) | each target subscription | The only things `infra/` does above a resource group: create and update its groups, keep the two subscription budgets, register its resource providers. No resource-group delete |
| Contributor | each resource group `infra/` declares, listed in the same JSON | Everything inside a group |
| Contributor | each target subscription | **Step one only.** A run with `-RemoveSubscriptionContributor` (step two) removes it; a plain run grants it back, which is the rollback. See below |

The subscription-wide Contributor goes in a second, separate step, after a
plan and an apply have run on the narrow grants above. The two steps are
apart on purpose: while both exist a run proves nothing broke but cannot
prove the narrow grants are enough, and removing the wide one in the same
change would make the first run to find a missing action the run that has
already lost it. None of it can lock a run out mid-apply, because these
assignments are not in Terraform state; only the script changes them.

#### Step two: remove subscription Contributor

What `infra/` does outside its nine groups, and which grant covers it once
the wide one is gone, is audited in ADR 0005 (amendment "2026-10-07, step
two"); `terraform-identity-grants.test.mjs` fails when `infra/` gains an
Azure type nobody has classified that way. The custom role needed nothing
new. The switch reads every narrow grant back before it deletes anything,
and stops with nothing removed if one is missing.

These read `scripts/bootstrap-terraform-oidc.ps1` and
`scripts/terraform-identity-grants.json` from the working tree, so run them
on an up-to-date `main`. The second line prints `True` when the switch is
there:

```powershell
git switch main; git pull --ff-only
```

```powershell
Select-String -Path scripts/bootstrap-terraform-oidc.ps1 -Pattern 'RemoveSubscriptionContributor' -Quiet
```

Preview. Success is a `=== SEC-1 step two` section of `[ok]` lines (the
custom role's definition; per subscription the custom role and a
conditioned RBAC Administrator; Contributor on each of the nine groups)
followed by exactly three `[write]  Would remove Contributor at subscription
scope on ...` lines, one per subscription. A `[stop]` listing missing grants
means nothing would be removed; it names what to fix.

```powershell
./scripts/bootstrap-terraform-oidc.ps1 -RemoveSubscriptionContributor -WhatIf
```

Then for real, answering `Y` at each confirmation. Success is three
`[write]  ... — Contributor at subscription scope removed` lines, each
followed by an `[ok]  ...: no Contributor at subscription scope (read
back)`.

```powershell
./scripts/bootstrap-terraform-oidc.ps1 -RemoveSubscriptionContributor
```

Then start a **Plan and apply** run at
<https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs> ("New run").
Today's permanent diff is `Plan: 3 to add, 1 to change, 3 to destroy` (the
azapi app-settings pair and the Function App); confirm it and watch the apply
finish.

The read-back, any time: success is two rows per subscription, `Role Based
Access Control Administrator` and `HCW Terraform Subscription Scope`, and
no `Contributor` row.

```powershell
$p = az identity show -n id-plat-terraform-prod-cus-01 -g rg-mgmt-boot-prod-cus --subscription sub-plat-mgmt-prod-cus --query principalId -o tsv; foreach ($s in 'sub-app-site-prod-cus', 'sub-plat-conn-prod-cus', 'sub-plat-mgmt-prod-cus') { az role assignment list --assignee $p --all --subscription $s -o json | ConvertFrom-Json | Where-Object { $_.scope -match '^/subscriptions/[^/]+$' } | Select-Object @{ n = 'subscription'; e = { $s } }, roleDefinitionName }
```

**Rollback** is a plain run, which grants subscription Contributor wherever
it is missing (the owner's Owner right makes the grant, so the identity's
condition, which refuses Contributor, is not in the way). Success is three
`[write]  ... — Contributor assigned` lines.

```powershell
./scripts/bootstrap-terraform-oidc.ps1
```

Roll back when a plan or apply fails with `AuthorizationFailed`. The message
names the action and the scope, and the scope says which grant is short: a
bare `/subscriptions/<id>` is the custom role (add the action to
`scripts/terraform-identity-grants.json` with a test, re-run with the
switch), a scope inside one of the nine groups is that group's Contributor,
and `Microsoft.Authorization/roleAssignments/write` is RBAC Administrator or
its condition.

**What the proof covers.** A plan exercises the reads; only an apply
exercises writes, and today's permanent diff writes the azapi app-settings
pair and the Function App only. A clean apply proves those paths. The first
apply that creates or changes anything else (a new alert, a budget change,
a new group) is the real test of the rest; read its output before confirming
the next.

**After step two every re-run carries the switch.** A plain run is the
rollback, so re-applying the condition or adding a group's grant without
`-RemoveSubscriptionContributor` puts the wide grant back.

Once step two is done, a **new resource group** in `infra/` takes one
extra pass: the apply that creates it cannot create anything inside it.
Add the group to `scripts/terraform-identity-grants.json` in the same pull
request (`terraform-identity-grants.test.mjs` fails until you do), apply,
re-run this script with `-RemoveSubscriptionContributor`, and apply again;
or land the empty group first.
**Removing** a group is an owner step for the same reason the custom role
has no delete: the apply destroys its contents and stops at the group,
which the owner deletes by hand before the next plan.

**Two federated credentials, not one.** HCP Terraform stamps the run phase
into the token subject, and Entra matches subjects as exact case-sensitive
strings with no wildcards, so `run_phase:plan` and `run_phase:apply` are two
different subjects. With only the plan credential every run plans cleanly and
every apply fails at authentication, which reads like a permissions problem
and is not one.

### Then set the workspace variables

In HCP Terraform → `hcw-azure` → **Variables**, as *environment*
variables (the script prints these with the values filled in):

| Name | Value |
| --- | --- |
| `TFC_AZURE_PROVIDER_AUTH` | `true` |
| `TFC_AZURE_RUN_CLIENT_ID` | client ID of `id-plat-terraform-prod-cus-01` |
| `ARM_TENANT_ID` | tenant GUID |
| `ARM_SUBSCRIPTION_ID` | subscription GUID |

These four names come from HashiCorp and Microsoft and are exempt from the
[2-word variable rule](../standards/iac-repository-standard.md#variable-naming) as contractual
names. Terraform *variables* for the same workspace are listed in
Required-Inputs §4.1.

Both seeding halves are scripted: prefer the scripts over the UI forms, and
both take no arguments for the reasons given in section 0:

- `scripts/set-tfc-variables.ps1` writes all twelve HCP Terraform workspace
  values (the four environment variables above plus the eight Terraform
  variables) in one idempotent run, and reads back the workspace's real
  project name: the value the federated-credential subject must contain.
  It finds the Terraform identity's client id by reading the identity the
  bootstrap created, so that value is never copied by hand out of a
  scrolled-away console; the subscriptions come from `az`; the Cloudflare zone
  is chosen from the zones the token can actually see, after prompting for the
  token itself. Only the app-registration audience and the Cloudflare token
  are typed, and only when they cannot be discovered.
- `scripts/set-github-variables.ps1` seeds the GitHub repository variables
  and secrets. Run it once **before** the first apply, that seeds only
  `TENANT_ID` and `SUBSCRIPTION_ID`, the two values that are inputs *to*
  Terraform rather than products of it, and once **after**, when it reads
  the eight client ids (`CLIENT_ID`, `FRONTEND_DEPLOY_CLIENT_ID` and the
  six below), `APP_HOSTNAME`, `FUNCTIONS_URL`, `RESOURCE_GROUP`,
  `FUNCTIONS_STORAGE_ACCOUNT` and the `COSMOS_ENDPOINT` secret straight from
  the workspace's state outputs over the HCP Terraform API. Outputs rather
  than hardcoded copies on purpose: a copy drifts silently when the code
  changes, an applied output cannot. The corollary is directional: **re-run
  the script after any apply that changes an output** (a renamed group, a
  new hostname), or the GitHub-side copies go stale. The first post-apply
  run is also what arms the self-skipping workflows that sign in with
  `CLIENT_ID`, `READER_CLIENT_ID`, `ALERT_READER_CLIENT_ID` and
  `MANIFEST_WINDOW_CLIENT_ID`, and the three that sign in with
  `COPILOT_REVIEW_CLIENT_ID`, `ARC_RUN_CLIENT_ID` and `STATE_BACKUP_CLIENT_ID`. The tenant id, the
  subscription id and the eight client ids are written as repository
  **secrets** (#1610,
  [#1618](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1618)):
  they grant nothing on their own, but GitHub masks a value as `***` in this
  public repository's logs only when it came from a secret, and the script
  never prints them.

### Verify

```bash
cd infra && terraform login && terraform plan
```

A plan that authenticates and shows resources to create is success: you are
not applying yet. `AADSTS70021` ("No matching federated identity record
found") means the subject did not match: re-run the script passing
`-TfcProject` and `-TfcWorkspace` copied exactly off the workspace Settings
page, capitalisation and spaces included. A workspace created without choosing
a project is in `Default Project`, with the space.

Bootstrap is done when a plan authenticates. Continue from section 1.

### The condition on the identity's role-assignment right

Since 2026-10-06 (estate review, finding SEC-1) the identity's Role Based
Access Control Administrator assignments carry an ABAC condition: it can
assign the roles `infra/` needs and cannot assign Owner, User Access
Administrator, RBAC Administrator or a Key Vault officer role to anything
but a named human (the `admin_object_ids` seeding window), and cannot remove
an Owner or User Access Administrator assignment. Since 2026-10-07 it also
refuses Contributor, so the resource-group scoping above cannot be undone by
one role assignment. The bootstrap script applies it at the end of its role
step, and re-running the bootstrap is how an existing estate picks up both
the new grants and the changed condition (with `-RemoveSubscriptionContributor`
once step two is done, or the re-run grants subscription Contributor back).
The condition script alone, from a
desktop signed in as the owner:

```powershell
pwsh -NoProfile -File scripts/Set-TerraformRbacCondition.ps1 -WhatIf
```

```powershell
pwsh -NoProfile -File scripts/Set-TerraformRbacCondition.ps1
```

Success is one `conditioned` line per subscription and a final listing in
which every row reads `condition present`. The script resolves the role ids
by name, prints the condition it applies, and leaves an assignment that
already carries it alone.

## 1. Preflight (every change)

1. Branch from `main`; never push to `main` directly.
2. Local validation, no credentials needed:
   ```bash
   cd infra
   terraform fmt -recursive -check
   terraform init -backend=false -input=false
   terraform validate
   tflint --init && tflint
   ```
3. CI must be green: **IaC Validation** (fmt/validate/tflint/Trivy),
   Repository Policy, CI, CodeQL.
4. PR uses the infrastructure section of the template: plan linked, no
   unexpected destroy/create pairs, no address renames without `moved`
   blocks, tags on every new resource, Required-Inputs updated for any new
   required input.
5. If the change alters an accepted ADR, write the superseding ADR first
   ([register](../decisions/index.md)).
6. **A Terraform apply and a Functions deploy must never overlap.** Before
   dispatching `deploy-functions.yml`, confirm the `hcw-azure` workspace has
   no run in progress, and before confirming an apply, confirm no deploy is
   running.

### Why they cannot overlap

Both writers rewrite the Function App's **entire** app-settings map, because
ARM's `appsettings` PUT replaces rather than merges: the same property the
T-511 strip depends on. Two writers that read-modify-write that map within a
few minutes therefore discard each other's changes, and neither one errors.

It happened on 2026-09-09 (#454). The deploy read the map at 04:37:56,
Terraform wrote six new settings at 04:39:14, and the deploy's closing write
at 04:39:50 replayed the map it had read three minutes earlier:

| UTC | Writer | Effect |
| --- | --- | --- |
| 04:37:56 | deploy | reads and writes the map as it stands |
| 04:39:14 | Terraform | writes six new settings |
| 04:39:50 | deploy | writes the 04:37 map back, the six are gone |

The Cosmos and blob containers from that same apply survived, so the apply
itself was fine. Only the map lost, and the loss surfaced days later as
integrations that read nothing.

### What now prevents it

- `deploy-functions.yml` runs `scripts/tfc-workspace-busy.mjs` before it opens
  any firewall window and refuses to continue while `hcw-azure` has a run that
  is not finished. It fails closed (PLAT-3, #963): without `TFC_TOKEN` it
  reports that it cannot check and refuses the deploy, naming the secret to
  seed. `TFC_TOKEN` has been a repository secret since 2026-10-08, so its
  absence is a fault to fix, not a reason to deploy unguarded; the step's
  log says "armed" when the guard could read the workspace. The step does
  not take the script's word from its exit code alone: it passes only when
  the script also printed that it is safe to deploy, because a script that
  starts but runs none of its check ends with the same exit code as one that
  checked and found nothing.
- After the deploy, `scripts/assert-live-app-settings.mjs` compares the live
  settings against every Key Vault reference Terraform declares and fails the
  job naming what is absent. This is the half that catches a run which
  *started* after the deploy read the map, which the pre-flight guard cannot.
  Plain settings such as `PUBLIC_API_ORIGIN` are not covered: `app_settings`
  is a `merge()` with computed maps, and a parse confident enough to gate a
  release on cannot be written against it.

**If the assertion fires, do not add the settings by hand.** Re-apply `infra/`
and then rerun the deploy. Adding them manually leaves the race in place, and
the next deploy loses them again.

## 2. Plan

Plans run in HCP Terraform Cloud, where the state and the workspace variables
live, not on laptops, not on GitHub-hosted runners holding tokens.

1. Open a run in the `hcw-azure` workspace (VCS-triggered or
   CLI-triggered from the merged commit).
2. The infrastructure operator reviews the plan **in TFC**, checking:
   - zero destroy/create pairs on stateful resources (Cosmos, storage
     accounts, Key Vault carry `prevent_destroy`: a plan that wants to
     replace them fails; treat any attempt as a defect, not an obstacle).
     They were lifted exactly once, for the centralus rebuild on 2026-08-19,
     and restored the same day. If a plan proposes replacing a stateful
     resource and no one has deliberately lifted a guard, stop;
   - every change traceable to the merged diff;
   - cost-relevant changes against the **USD 150/month ceiling**
     ([Cost analysis](../architecture/cost-analysis.md)).
3. Anything surprising: discard the run, fix in a new PR.

## 3. Apply

**A run that creates a budget needs nothing set by hand (#820).** Azure
rejects a monthly budget whose start date falls before the current month, and
checks it only on *create*. Since #820 a new budget takes the first of the
month the plan runs in (`local.budget_start_date`, `infra/budget.tf`), and
existing budgets ignore the attribute. The one way to reintroduce the old
failure is a `budget_start_date` value in the `hcw-azure` workspace, which
pins a month. Leave it unset unless a specific month is the point, and delete
it once that month has passed.

1. Apply is confirmed in HCP Terraform by a human who is **not** the change
   author where role separation permits.
2. Applies happen only in HCP Terraform, confirmed in its UI. `deploy-infra.yml`,
   which this step used to say stayed hard-disabled, was deleted with the
   migration surface (`59e471b`). Its replacement, `terraform-github.yml`
   (plan and apply from GitHub with the state in Azure Storage, ADR 0048), is
   in the repository but switched off: every job is skipped until the
   repository variable `TF_GITHUB_ENABLED` is `true`, which the owner sets only
   at the cutover ([Terraform from GitHub cutover](terraform-github-cutover.md)).
   What GitHub adds is a verdict: `tfc-plan-check.yml` reads the run's plan
   and holds it to the permanent diff (`scripts/assert-expected-plan.mjs`),
   so whoever confirms has a machine answer to "is this only the known
   diff?" before they click. Start it once the run stops at **Needs Confirmation**
   in HCP Terraform. Started with its inputs blank it reads the newest run; if that
   run is not waiting for a confirmation (it is already applied, or the new
   run is not queued yet), the check ends red and its summary says "Not
   checked: no plan is waiting for a confirmation". That red run is not a
   verdict on any plan: wait for the new run, then start the check again or
   paste the run's id into its `run_id` box. Only a green run whose summary
   says "Safe to confirm" is the answer for the plan in front of you.
3. Record in the run description: PR number, approver, and (for anything
   touching data-bearing resources) the rollback decision point.

## 4. Post-apply verification

Do these **in order**. Step 1 is first because it is the only one where a
problem means production is already degraded rather than merely unchanged.

1. **Assert the Function App is not degraded.** Any apply that writes to
   `azurerm_function_app_flex_consumption.hcw` (including one that only
   changes a site setting) has `azurerm` re-inject a keyless
   `AzureWebJobsStorage`, which the azapi pair strips two graph hops later.

   **What Terraform guarantees, and what it cannot** (PLAT-2, #962). A
   green, untargeted apply that wrote the Function App also ran the strip
   after that write. An error in
   any *other* resource cannot strand it: Terraform skips only what depends
   on a failed resource and keeps running everything else, and the strip
   depends on nothing but the Function App and the settings read. What can
   strand it is a failure *on that path*: the Function App's own update
   failing after `azurerm` has written the settings, the read or the strip
   failing, the run being cancelled between them, or a `-target` that names
   the Function App without the pair. No ordering prevents those, because
   Terraform runs nothing after a resource that failed; `infra/functionapp.tf`
   gives the reasoning beside the pair. So after **any apply that did not
   finish green**, and after any targeted apply, do this read before
   anything else.

   From PowerShell, with the application subscription as the `az` default
   (`ResourceGroupNotFound` means it is not; `az account show` names the one
   that is). Listing app settings is an action,
   `Microsoft.Web/sites/config/list/action`, so `Reader` alone answers
   `AuthorizationFailed`; the owner's own sign-in carries it. The first should
   print one row, `RUNTIME_CONFIG_WRITER` with the value `azapi-strip`:

   ```powershell
   az functionapp config appsettings list -n func-site-prod-cus-01 -g rg-web-site-prod-cus -o json | ConvertFrom-Json | Where-Object name -eq 'RUNTIME_CONFIG_WRITER' | Select-Object name, value
   ```

   The second should print `0`, meaning there is no `AzureWebJobsStorage`
   row. It counts the row rather than printing it, and the identity-based
   `AzureWebJobsStorage__accountName` is a different name and is not counted:

   ```powershell
   (az functionapp config appsettings list -n func-site-prod-cus-01 -g rg-web-site-prod-cus -o json | ConvertFrom-Json | Where-Object name -eq 'AzureWebJobsStorage' | Measure-Object).Count
   ```

   `azurerm` in the first, or `1` in the second, is the stranded state the
   three recorded incidents came from. **Re-apply to convergence; do not edit
   either setting by hand.** The next plan may not look like the permanent
   diff. A settings read or strip that was skipped is absent from state, and
   one whose own call failed may be tainted, so the plan creates or replaces
   it without the usual trio and `tfc-plan-check.yml` reports the difference.
   That plan is the repair. Both reads
   are also what `deploy-functions.yml` asserts before it syncs triggers, and
   what `monitor-functions-registered.yml` reports on its timer, so a
   stranded host that nobody reads is caught at the next deploy or monitor
   run ([Alerting and support](../runbooks/alerting-and-support.md)).
2. `terraform plan` again → **empty plan** (no immediate drift). Expect the
   permanent 3-add / 1-change / 3-destroy signature from the three azapi
   resources (the app-settings pair and the FTP policy) which
   `infra/functionapp.tf` documents beside them.
3. **Check the alert fabric, if the run created or changed an alert rule or the
   action group.** Delivery itself is proven: both receivers delivered a CLI
   test notification on 2026-08-30, and a rule in the application subscription
   reached the action group across the boundary on 2026-08-25
   ([Alerting and support](alerting-and-support.md#delivery-is-proven-on-both-channels)).
   What an apply can still break is a rule's own state, so:
   - Run [Weekly checks](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/checks-weekly.yml)
     with **alert-state** chosen in the "Which check to run" box (the alert
     check alone), and expect every declared rule `OK`, or `GATED OFF` where its gate is
     off. It derives the rule list from `infra/`, so a rule the run added is
     in it. (A run of this one check does not clear a "Weekly checks is
     failing" report from the workflow health check; a green run with **all**
     chosen does.)
   - If the run changed the action group itself, re-send the CLI test
     notifications on that page and watch for both the mail and the text.
   - A **new** rule has not been seen to fire until it has: make it fire once
     and record the firing on that page, beside the rule.

   A rule that exists and pages nobody is worse than a visibly empty alert
   inventory, because it looks fixed.
4. Smoke: from the repository root, `node scripts/smoke-deployed.mjs`
   (see script header for flags) checks that the anonymous surface is filtered,
   admin guards refuse and the health endpoint answers. **Run it from an operator machine, not
   from Actions.** A **Validate Deployed Surface** workflow once did this and
   was **retired on 2026-09-08**: neither of its jobs could pass. Both ran on a
   GitHub-hosted runner whoever dispatched them, and through Cloudflare that
   runner is answered by Bot Fight Mode with a 403, while direct to the origin
   it is answered by the origin lock with a 403: the surface job asserted a
   200 from the apex and got that 403 too. This runbook previously said the
   surface half "still runs usefully", which the job history disproves.
   `deploy-functions.yml` used to rely on Cloudflare's 403 to prove the origin
   lock, which proved nothing: Bot Fight Mode answers a runner with 403
   whether the Azure restriction is on or off. Since PLAT-2 (#962) it reads
   the Function App's access restriction from the control plane instead and
   fails unless unmatched requests are `Deny` and every Allow rule matches
   what `infra/` declares (`scripts/assert-origin-lock.mjs`), so a deploy while
   `functions_origin_lock_enabled` is false goes red by design. That assertion
   accepts any one-host `ci-*` window, because a concurrent run may hold one;
   a window whose run died before closing it is named by the hourly
   `monitor-functions-registered.yml`, with the command that removes it
   (#1050), and removed by the hourly `remove-ci-access-windows.yml` half an
   hour later (#1463): each `ci-deploy-scm-`, `ci-smoke-` or `ci-manifest-`
   rule whose run has ended goes, a rule whose run is still in progress
   stays, and any other `ci-*` rule is left for a person. For the host
   storage account it reads the `ciwindow` tag the deploy's open step writes
   (the run id and the runner's address) and, when that run has ended, does
   what the run's close step would have: Deny, that one address removed, the
   tag cleared. An open storage firewall with no tag is an operator's own
   rule (`functions_storage_admin_ip_rules`) or the rollback default action,
   and is reported, never touched. Its run summary (the Actions tab, under
   the run) lists each rule by name and what was done with it. The operator path is
   [Edge and DNS verification](edge-dns-verification.md). Making the smoke job
   pass from CI needs the same Cloudflare change that blocked the standard
   availability test (T-519 itself closed 2026-09-01 by routing around it with
   the ADR 0024 Worker; runner paths stay blocked); the alternatives are
   weakening the origin lock or asserting against a host that answers without
   touching the API. Tiers 2–3 need credentials and stay operator-run
   regardless.
5. Azure portal / CLI spot checks for the changed resources.
6. Application Insights: no new exception cluster in the 30 minutes after
   apply; both budgets' configuration intact after any change that touches
   them.
7. Update Required-Inputs status (`SET` → `VERIFIED`) for
   any input exercised for the first time.

### Narrowing the Function App's Cosmos grant (#1469)

The website's backend (the Function App `func-site-prod-cus-01`) reads and
writes the Cosmos account `cosmos-site-prod-cus` through one data-plane role
(a permission Cosmos itself checks on every read and write, separate from
Azure's own role assignments): the built-in **Cosmos DB Built-in Data
Contributor**, granted on the whole account. Issue
[#1469](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1469)
narrows that to one grant per database. Today there is one database, `hcw`.

It takes two apply runs, so the app never has a moment with no grant. An apply
that removed the old grant and created the new one in the same run could
leave the app with neither for a stretch, and the symptom would be every page
failing at once with 403. The resources are in
[`infra/cosmos.tf`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/cosmos.tf):
`azurerm_cosmosdb_sql_role_assignment.func_cosmos` was the account-wide grant
(its block is deleted by the Step 2 pull request) and
`azurerm_cosmosdb_sql_role_assignment.func_cosmos_db["hcw"]` is the
database-scoped one that stays. **Where this stands:** Step 1 is done
([#1531](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1531),
applied in run `run-vUQrQLSGJh4J5HZ2` on 2026-11-04; both grants were then
listed on the identity and the site answered as before). Step 2 is the
current step. Both apply runs are HCP Terraform runs on the
[hcw-azure runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs),
queued by the merge and confirmed by the owner (the confirm button is the
apply).

Why the narrower grant is enough, from Microsoft's own pages: a data-plane
role can be granted on one database with the scope
`<account id>/dbs/<database>`
([Microsoft Learn: grant data plane role-based access](https://learn.microsoft.com/azure/cosmos-db/how-to-connect-role-based-access-control#grant-data-plane-role-based-access)),
and at database scope the role's `readMetadata` action still lets the SDK
read the database, list its containers and do everything inside them
([Microsoft Learn: required metadata](https://learn.microsoft.com/azure/cosmos-db/reference-data-plane-security#required-metadata)).
The only thing account scope adds is listing the account's databases, which
the app never does: it opens `COSMOS_DATABASE` by name
(`functions/src/lib/cosmos-client.js`). The six change-feed functions, their
`leases` container and every container the nightly export reads are all in
`hcw`.

**Step 1: add the database grant (done 2026-11-04,
[#1531](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1531)).**
Kept in full because Step 2 reuses its checks (items 4 and 5).

1. Merge the pull request. HCP Terraform queues a plan on the
   [runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs).
   Open the newest run.
2. Read the plan. It must show the permanent diff (the three `azapi`
   replacements and the `RUNTIME_CONFIG_WRITER` change, section 2 above)
   plus exactly one create,
   `azurerm_cosmosdb_sql_role_assignment.func_cosmos_db["hcw"]`, and nothing
   on `azurerm_cosmosdb_sql_role_assignment.func_cosmos`: no change, no
   destroy, no "must be replaced". The
   [plan check](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
   holds the plan to that shape; a run of it that reports anything
   UNEXPECTED means stop and discard the run. If the plan shows a destroy
   or a replace of `func_cosmos`, discard the run; do not confirm.
3. Confirm the apply. Success is `Apply complete! Resources: 4 added, 1
   changed, 3 destroyed` (the create plus the permanent trio).
4. Check that both grants exist. PowerShell, from any folder. The first line
   reads the Function App's managed identity id; the second lists the
   account's data-plane grants and keeps only that identity's Data
   Contributor grants (the role id `...0002` is the built-in Data
   Contributor in every account), so grants to anyone else, such as an
   operator's temporary one, do not get counted:

   ```powershell
   $fa = az functionapp identity show -n func-site-prod-cus-01 -g rg-web-site-prod-cus --subscription sub-app-site-prod-cus --query principalId -o tsv
   ```

   ```powershell
   az cosmosdb sql role assignment list -a cosmos-site-prod-cus -g rg-db-site-prod-cus --subscription sub-app-site-prod-cus -o json | ConvertFrom-Json | Where-Object { $_.principalId -eq $fa -and $_.roleDefinitionId -like '*/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002' } | Select-Object scope
   ```

   Success is two rows that differ only in `scope`, one ending in
   `/cosmos-site-prod-cus` and one in `/dbs/hcw`. One row, or a row whose
   scope ends in something else, is a failed apply: go back to the run page
   and read its error.
5. Check the site is unaffected. Open <https://hybridcloudworks.com/>, then
   the article list at <https://hybridcloudworks.com/azure/blog/> (a Cosmos
   read through the API), and open the first article it lists; all three
   load. Then, from the repository root on `main`, run the anonymous smoke
   tier (health endpoint and the public content reads; bash or PowerShell,
   either works):

   ```powershell
   node scripts/smoke-deployed.mjs --base https://api-azure.hybridcloudworks.com/api
   ```

   Success is every tier-1 line `PASS` and the final summary with `0
   failed`. A `FAIL` on the health or content-list line is the 403 this
   procedure guards against; see "If something fails" below.
6. Nothing more is needed for Step 1: while both grants exist, Cosmos allows
   a request if either grant covers it, so the site, the change-feed
   functions and the nightly export run on the account-wide grant exactly
   as before. Step 1 proves the new grant creates cleanly and the plan shape
   is right. The narrower grant is tested on its own by Step 2.

**Step 2: remove the account-wide grant (the current step).** Confirm the
run on a quiet morning, after 04:00 UTC, so the previous night's export
(03:00 UTC) has finished and the next one is a day away.

1. Merge the Step 2 pull request. It deletes the `func_cosmos` block from
   `infra/cosmos.tf` and declares the delete in
   `scripts/assert-expected-plan.mjs` (the Step 1 declaration was already
   removed in [#1539](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1539)
   after its apply).
2. Read the plan on the
   [runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs).
   It must show the permanent diff plus exactly one destroy,
   `azurerm_cosmosdb_sql_role_assignment.func_cosmos`, and nothing on
   `func_cosmos_db["hcw"]`. The
   [plan check](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
   declares that one destroy and reports anything else as UNEXPECTED. Any
   other destroy, or any change to `func_cosmos_db["hcw"]`: discard the run.
3. Confirm the apply. Success is `Apply complete! Resources: 3 added, 1
   changed, 4 destroyed`.
4. Run the role assignment list from Step 1, item 4. Success is exactly one
   row, with a scope ending in `/dbs/hcw`.
5. Run the site checks from Step 1, item 5. Then sign in to
   <https://hybridcloudworks.com/admin> and open the content list, which
   reads and writes through the same identity.
6. Check the change-feed functions are still reading. Change-feed functions
   wake up when a document changes, so save any small edit in the admin
   content editor. Then wait until **15 minutes after the apply finished**
   (the run page shows the time) and run the two reads below. The window
   they read is the last 15 minutes, so run them no earlier, or they count
   requests from before the apply, which prove nothing either way.

   The first counts requests the account refused, from any caller (the
   `StatusCode` here is Cosmos's own HTTP answer; `403` is "no grant covers
   this request"):

   ```powershell
   $cos = az cosmosdb show -n cosmos-site-prod-cus -g rg-db-site-prod-cus --subscription sub-app-site-prod-cus --query id -o tsv; az monitor metrics list --resource $cos --metric TotalRequests --filter "StatusCode eq '403'" --offset 15m --interval PT15M --aggregation Count --subscription sub-app-site-prod-cus -o json | ConvertFrom-Json | ForEach-Object { $_.value.timeseries.data } | Select-Object timeStamp, count
   ```

   The second says whether the Function App itself was refused. The app
   does not rephrase a Cosmos refusal: the SDK throws Cosmos's own error,
   whose message reads `Request blocked by Auth ... does not have required
   RBAC permissions to perform action ...`
   ([the message as Microsoft Q&A quotes it](https://learn.microsoft.com/answers/a/12337541)),
   and the Functions host writes that message to Application Insights as
   the exception and the trace of the failed invocation. So the read counts
   entries in the same window that carry that wording, not any `403` (the
   `application-insights` extension installs itself on first use):

   ```powershell
   az monitor app-insights query --app appi-site-prod-cus-01 -g rg-web-site-prod-cus --subscription sub-app-site-prod-cus --offset 15m --analytics-query 'union traces, exceptions | where timestamp > ago(15m) | where tostring(message) has "RBAC permissions" or tostring(outerMessage) has "RBAC permissions" or tostring(message) has "Request blocked by Auth" or tostring(outerMessage) has "Request blocked by Auth" | summarize count()' -o table
   ```

   Success is `0` (or an empty table) from both. A non-zero count from the
   second is the app being refused on the narrower grant: treat it as the
   failure case below. A non-zero count from the first with `0` from the
   second is **inconclusive**, not a pass: the host samples its traces and
   exceptions (`functions/host.json`, `samplingSettings`), so the app's
   refusal can be missing from the second read while the account metric,
   which is not sampled, counts it. Do not put it down to another caller.
   Repeat both reads 15 minutes later after saving another small edit; if
   the first still counts refusals and the second still shows `0`, open the
   admin content list and the article list from Step 1 item 5 and watch for
   an error, and only record the check as passed when the first read
   returns `0` or the refused caller has been identified as something other
   than the app (for example an operator's own command answering 403 at the
   same time).
7. The next morning, after 03:45 UTC, check that the nightly export
   completed on the narrower grant. The query is the one from the
   [Cosmos restore runbook](cosmos-restore.md#is-the-export-running-read-this-first):

   ```powershell
   az monitor app-insights query --app appi-site-prod-cus-01 -g rg-web-site-prod-cus --subscription sub-app-site-prod-cus --offset 2d --analytics-query 'customEvents | where name == "cosmosExportCompleted" | project timestamp, mode = tostring(customDimensions.mode), containers = toint(customDimensions.containers) | order by timestamp desc' -o table
   ```

   Success is a row dated today (UTC) with `mode` `delta` (or `full` on a
   Monday) and a `containers` count equal to the previous day's. No row for
   today is the same finding as the `alert-cosmos-export-daily` alert
   ([Alerting and support](alerting-and-support.md)), which will also fire.
8. Record the evidence (the two role lists, the smoke output's summary line,
   the metric count and the export row) on
   [#1469](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1469)
   and close it. Then delete the Step 2 declaration from
   `scripts/assert-expected-plan.mjs` in a small pull request, as that
   file's header asks.

**If something fails after Step 2** (a `FAIL` in the smoke run, 403s in the
metric, or an admin page that will not load): put the account-wide grant
back. Revert the Step 2 pull request on GitHub (its **Revert** button opens a
pull request that restores the `func_cosmos` block and puts back the Step 1
versions of the two tests). Before merging that revert, add one entry to
`DECLARED` in `scripts/assert-expected-plan.mjs` on the revert branch,
because the revert only takes the Step 2 delete declaration away and
declares nothing for the create its plan carries; without it the
[plan check](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
reports the create as UNEXPECTED:

```javascript
  {
    address: "azurerm_cosmosdb_sql_role_assignment.func_cosmos",
    action: "create",
    reason: "#1469 rollback: the account-wide grant is restored after step 2 failed its checks",
  },
```

Then merge the revert and confirm the run it queues; that plan is the
permanent diff plus exactly one create, `func_cosmos`. Access returns when
the apply completes, a few minutes after the merge. Nothing in Step 1 needs
a rollback: an extra grant on the same identity cannot take access away.

### Give the frontend deploy its own identity and the backend deploy a reviewed environment (#1617)

**Why.** On 2026-11-09 the owner removed the required reviewers from the
GitHub `production` environment, so a frontend change merged to `main`
deploys by itself ([#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613)).
Two things came with that, and
[#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617)
fixes both:

- The backend deploy (`deploy-functions.yml`) named the same environment, so
  it lost its approval step too. It moves to a new environment,
  `production-backend`, which keeps required reviewers.
- Both deploys signed in to Azure as the same identity, `github_deploy` (a
  managed identity: an Azure account for a program, with no password, that
  GitHub signs in as through OIDC, a trust between GitHub and Azure). That
  identity can publish code into the Function App and read its storage
  account's keys. The frontend only needs to read the Static Web App's
  deployment token. So the frontend gets an identity of its own,
  `github_frontend_deploy` (`id-site-github-frontend-prod-cus-01`), which
  holds one role, *HCW Static Web App Deployer*, on the one site.

**Two pull requests, because HCP Terraform applies only from `main`.** The
first (Terraform, tests and these steps) adds the new identity and teaches
`github_deploy` to trust `production-backend` as well as `production`. It
changes nothing for any workflow that runs. The second moves the two
workflows onto the new names and then removes `github_deploy`'s trust in
`production` and its role on the site. Part 1's steps start before the
first pull request's apply is confirmed (the new environment has to be
protected before anything in Azure trusts its name), and the second pull
request is opened only once they are all done, because a
workflow that signs in with an identity Azure does not have yet, or names an
environment GitHub does not have yet, fails or runs unprotected.

**Where this stands.** Part 1 is done: the first pull request,
[#1633](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1633),
merged on 2026-11-09 and its apply finished that day (the HCP Terraform
commit status on `3ba8f791` read Success at 23:39 UTC); the owner created
`production-backend` and set `FRONTEND_DEPLOY_CLIENT_ID` the same day. Both
were recorded then as the owner reported them, because the session that
wrote this could read neither back. The environment has been read back
since, by a session on the owner's own computer, on 2026-11-30 and
2026-12-01 ([#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)).
It was not as this page said: Part 1, step 1 has the line that reads it and
what it answers now. The secret was not read back then.
Part 2 is the second pull request and the apply it queues; the owner's part is steps 5 to 9.

The resources are in
[`infra/oidc.tf`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/oidc.tf).

#### Part 1: the new identity and the new environment (done 2026-11-09)

Kept as written, for a rebuild of the estate, which repeats them.

1. **Create the `production-backend` environment first, before the apply.**
   Once the apply in step 2 runs, the deploy identity trusts any job that
   names `production-backend`, and if that environment does not exist yet,
   GitHub creates it with no reviewers and no branch rule the first time a
   job on any branch names it, so it must already be protected. This step
   can be done now, even before the first pull request merges. Open
   [New environment](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments/new)
   ([GitHub's page on environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)),
   name it `production-backend`, and click **Configure environment**. Then:
   - **Required reviewers**: ticked, and add `saulpatinojr` and
     `hcw-architect` (either one approves). They are the owner's two
     accounts: `saulpatinojr` is the personal one and `hcw-architect` is
     the owner's account on the `HybridCloudWorks` organisation. So two
     reviewers here are one person, not two. GitHub's
     [page on required reviewers](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers)
     says a reviewer must have access to the repository; `hcw-architect`
     was made a collaborator (an account invited to work on the repository)
     on 2026-12-01 and added here the same day
     ([#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)).
     On a rebuild, invite it first.
   - **Prevent self-review**: not ticked.
   - **Allow administrators to bypass configured protection rules**:
     ticked. GitHub ticks it on a new environment; leave it. Owner decision
     2026-11-30
     ([#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)):
     the bypass stays on, on purpose. "What the bypass means" below says
     what that allows.
   - **Wait timer**: not ticked.
   - **Deployment branches and tags**: choose **Selected branches and
     tags**, **Add deployment branch or tag rule**, type **Branch**, name
     pattern `main`, **Add rule**.
   - **Environment secrets** and **Environment variables**: add none. The
     backend deploy reads repository secrets and variables, which every
     environment sees.

   Click **Save protection rules**. Then read it back, PowerShell, two lines
   run one after the other. The first lists the kinds of rule saved:

   ```powershell
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/environments/production-backend --jq '.protection_rules[].type'
   ```

   Success is two lines, `required_reviewers` and `branch_policy` (in
   either order). `HTTP 404` means the environment does not exist yet; one
   line or none means a rule was not saved, so open the environment again
   from [the environments list](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments)
   and save it. The second shows who the reviewers are and whether
   administrators can skip them:

   ```powershell
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/environments/production-backend --jq '{bypass: .can_admins_bypass, reviewers: [.protection_rules[] | select(.type=="required_reviewers") | .reviewers[].reviewer.login]}'
   ```

   Success is the one line
   `{"bypass":true,"reviewers":["saulpatinojr","hcw-architect"]}`: the
   administrator box is ticked, as the owner decided, and both accounts are
   reviewers. A missing login means that reviewer was not added: open the
   environment again and add it. `"bypass":false` means the administrator
   box was unticked. That is stricter than the owner's decision and does no
   harm, so say so on
   [#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)
   and leave it for the owner to choose.

   A session on the owner's own computer ran this line on 2026-11-30 and
   again on 2026-12-01. The first read answered
   `{"bypass":true,"reviewers":["saulpatinojr"]}`, which was not what this
   page said then (no bypass, two reviewers). The second, after
   `hcw-architect` was added, answered the success line above. Whether a
   cloud session (one at claude.ai/code, whose GitHub calls pass through a
   go-between) can run it has not been tested. The reviewer fields are as
   GitHub's
   [environments REST page](https://docs.github.com/en/rest/deployments/environments)
   shows them in its example. `can_admins_bypass` was not in that page's
   example when this step was written, and was taken from
   [a go-github issue](https://github.com/google/go-github/issues/2722) that
   reports the endpoint returning it; both reads above did return it. If it
   prints `"bypass":null`, check the box on the environment page by eye
   instead.

   **What the bypass means.** With the box ticked, someone acting as an
   administrator of the repository can skip the approval: on a run that is
   waiting, the **Start all waiting jobs** button sends it on with nobody
   approving
   ([GitHub's page on bypassing deployment protection rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments#bypassing-deployment-protection-rules)).
   A coding session on the owner's computer acts as the owner's account,
   and GitHub cannot tell the two apart, so this setting does not stop a
   session. What does is the working agreements
   ([`.claude/CLAUDE.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md),
   "A website change must work against the server that is live today": a
   session starts a server deploy only on the owner's word for that run,
   never approves one and never uses **Start all waiting jobs**) and the
   session's own safety check, which refused a session's start of this
   deploy on 2026-11-30. So the approval is a pause and a prompt, not a
   lock: a run started by hand shows as **Waiting** until one of the two
   reviewers approves it, or until an administrator of the repository
   starts it without an approval, with the **Start all waiting jobs**
   button.

   Do not go on to step 2 until both lines show success.
2. **Confirm the HCP Terraform run that the merge of the first pull request
   queues.** *This is an apply: confirming it changes Azure.* It only adds
   things, and it deletes nothing. Open
   [the hcw-azure runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs)
   and open the newest run. Success is a plan that shows the permanent
   differences plus exactly these six creates, each declared in
   [`scripts/assert-expected-plan.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/assert-expected-plan.mjs),
   and a green
   [plan check](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
   for it (the plan check runs only when started by hand; the session
   starts it from `main` with the inputs blank, once the run stops at
   **Needs Confirmation**, and posts the run's link on
   [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617), so the owner does not need to):
   - `azurerm_user_assigned_identity.github_frontend_deploy`
   - `azurerm_federated_identity_credential.github_frontend_deploy_env_production`
   - `azurerm_federated_identity_credential.github_frontend_deploy_env_production_immutable`
   - `azurerm_role_assignment.github_frontend_deploy_swa_token`
   - `azurerm_federated_identity_credential.github_production_backend`
   - `azurerm_federated_identity_credential.github_production_backend_immutable`

   Then click **Confirm & Apply**. Success is the run ending **Applied**. If
   the plan shows a destroy, or anything the plan check marks UNEXPECTED,
   do not confirm it: discard the run and put its link on #1617. If the
   apply fails with `409 Conflict` on a federated credential, Azure refused
   two writes on one identity at the same moment (Microsoft's
   [considerations for federated identity credentials](https://learn.microsoft.com/entra/workload-id/workload-identity-federation-considerations),
   section "Concurrent updates aren't supported"; the azurerm provider
   normally writes them one at a time, so this is unlikely);
   start a new run from the workspace (**New run**) and confirm it, and the
   rest are created.
3. **Copy the new identity's client id into the repository secret
   `FRONTEND_DEPLOY_CLIENT_ID`.** A client id names the identity; it is not a
   password, and it lets no one sign in by itself. It is kept as a secret
   only so that GitHub shows `***` instead of it in this public repository's
   logs. PowerShell, signed in with `az login`, two lines run one after the
   other. The first reads the client id from Azure and shows it, so you can
   see it is there:

   ```powershell
   az identity show --resource-group rg-web-site-prod-cus --name id-site-github-frontend-prod-cus-01 --query clientId -o tsv
   ```

   Success is one line shaped like `00000000-0000-0000-0000-000000000000`
   (with real digits). An error such as `ResourceNotFound` means the apply in
   step 2 has not finished, or `az` is signed in to another subscription:
   run `az login`, then
   `az account set --subscription sub-app-site-prod-cus`, and run the line
   again. The second line reads the same id and hands it straight to `gh`,
   which stores it as the secret without showing it:

   ```powershell
   az identity show --resource-group rg-web-site-prod-cus --name id-site-github-frontend-prod-cus-01 --query clientId -o tsv | gh secret set FRONTEND_DEPLOY_CLIENT_ID -R saulpatinojr/HCW-HybridCloudWorks
   ```

   Success is `✓ Set Actions secret FRONTEND_DEPLOY_CLIENT_ID for saulpatinojr/HCW-HybridCloudWorks`.
   Then check it is listed (the list shows names and dates, never values):

   ```powershell
   gh secret list -R saulpatinojr/HCW-HybridCloudWorks
   ```

   Success is a `FRONTEND_DEPLOY_CLIENT_ID` row dated today.

   The alternative is the seeding script,
   [`scripts/set-github-variables.ps1`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/set-github-variables.ps1),
   which reads the `frontend_deploy_client_id` output from HCP Terraform.
   It does much more than this one secret, so use it only when you mean to
   reseed everything: it needs PowerShell 7 (run it in `pwsh`); it needs
   `az login` to the HCW tenant, because it writes `TENANT_ID` from the
   current sign-in and picks the `sub-app-*` subscription for
   `SUBSCRIPTION_ID` (if it shows a numbered list, choose
   `sub-app-site-prod-cus`); it rewrites all seven client-id secrets and the
   variables `APP_HOSTNAME`, `FUNCTIONS_URL`, `FUNCTION_APP_NAME`,
   `RESOURCE_GROUP`, `FUNCTIONS_STORAGE_ACCOUNT`, `COSMOS_ENDPOINT`,
   `COSMOS_RESOURCE_GROUP`, `STORAGE_ACCOUNT` and `STORAGE_RESOURCE_GROUP`
   from the outputs; and it deletes a repository secret named
   `COSMOS_ENDPOINT` if one is left over.
4. **Tell the session the three steps are done**, with a comment on
   [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617). Done on 2026-11-09; the session then opened the second
   pull request.

#### Part 2: move the workflows, then delete the old trust

The second pull request changes three things at once when it merges, before
any apply:

- `deploy-azure-frontend.yml` signs in with `FRONTEND_DEPLOY_CLIENT_ID`, so
  the next frontend deploy signs in as `github_frontend_deploy`, which can
  read the Static Web App's deployment token and nothing else. The deploy
  itself looks the same; nobody approves it, as since
  [#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613).
- `deploy-functions.yml` names `production-backend`, so the next backend
  deploy, started by hand as always, shows as **Waiting** until
  `saulpatinojr` or `hcw-architect` approves it (GitHub's
  [page on required reviewers](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments#using-required-reviews-in-workflows)
  shows the **Review deployments** button), or until an administrator of
  the repository starts it without an approval (Part 1, step 1, "What the
  bypass means").
- `infra/oidc.tf` no longer declares `github_deploy`'s two `production`
  credentials or its role on the site, so HCP Terraform queues a run that
  deletes them.

Nothing breaks between the merge and that apply. Each workflow's new sign-in
was made ready by Part 1: `github_frontend_deploy` trusts `production` and
holds the site role, and `github_deploy` trusts `production-backend`. The
three things the apply deletes are the ones no workflow uses after the
merge. That is also why the apply comes after the merge and not before: run
first, it would take away the sign-in both deploys still used.

5. **Optional, and harmless: check that the frontend deploy still works
   after the merge.** The merge changes no file under `frontend/`, so it
   starts no frontend deploy by itself; the next frontend merge (often the
   daily content-manifest pull request) does it anyway. To see it sooner,
   open [Deploy Frontend](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-azure-frontend.yml),
   click **Run workflow**, leave the branch on `main` and the input blank,
   and click **Run workflow**. This redeploys the site as it is on `main`.
   Success is a green run whose **Mint the deployment token** step prints
   `minted a deployment token for stapp-site-prod-cus-01`.

   What a green run here does and does not prove: it proves the deploy
   path works, but not yet that it signed in as the new identity. Until the
   apply in step 6, the old deploy identity still trusts `production` and
   still holds the site role, so a `FRONTEND_DEPLOY_CLIENT_ID` that wrongly
   held the old identity's client id would also go green. Step 8 is the
   real proof. If **Azure login (OIDC)** fails with `AADSTS700213` or
   `AADSTS700016`, the secret holds no identity that trusts `production`:
   set it again with step 3 and re-run. If **Mint the deployment token**
   fails with "Not authorized", the role from Part 1 is missing: put the
   run's link on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617) and do not confirm the apply in step 6
   yet.

   **Read this before step 6: it is an apply, and it deletes three things in
   Azure.** Confirming it cannot be undone by a click; putting them back
   takes a revert pull request and a new apply. What it deletes is unused
   after the merge, which is the point.

6. **Confirm the HCP Terraform run that the merge of the second pull request
   queues.** Open
   [the hcw-azure runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs)
   and open the newest run. Success is a plan that shows the permanent
   differences plus exactly these three destroys, and nothing else:
   - `azurerm_federated_identity_credential.github_production`
   - `azurerm_federated_identity_credential.github_production_immutable`
   - `azurerm_role_assignment.github_deploy_swa_token`

   With the permanent differences (the three `azapi` resources it replaces
   on every run and the one Function App setting it rewrites), the plan line
   reads `Plan: 3 to add, 1 to change, 6 to destroy`. Each of the three
   destroys is declared in
   [`scripts/assert-expected-plan.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/assert-expected-plan.mjs),
   so the
   [plan check](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/tfc-plan-check.yml)
   for the run should be green. The plan check runs only when started by
   hand: the session starts it from `main`, with the inputs blank, once
   the run stops at **Needs Confirmation**, and posts the run's link on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617), so the owner does not need to.
   If the plan shows any other destroy, any create other than the three
   `azapi` replacements, or anything the plan check marks UNEXPECTED, do
   not confirm it:
   discard the run and put its link on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617). Otherwise click
   **Confirm & Apply**. Success is the run ending **Applied**, with
   `Apply complete! Resources: 3 added, 1 changed, 6 destroyed`. If the
   apply fails with `409 Conflict` on a federated credential, Azure refused
   two changes to one identity at the same moment (the note in step 2);
   start a new run from the workspace (**New run**) and confirm it, and the
   rest are deleted.

7. **Read the result back** (PowerShell, signed in with `az login`). The
   first line lists the deploy identity's federated credentials
   ([`az identity federated-credential list`](https://learn.microsoft.com/cli/azure/identity/federated-credential?view=azure-cli-latest)):

   ```powershell
   az identity federated-credential list --identity-name id-site-github-deploy-prod-cus-01 --resource-group rg-web-site-prod-cus --subscription sub-app-site-prod-cus -o json | ConvertFrom-Json | Select-Object name, subject
   ```

   Success is exactly two rows, both ending `:environment:production-backend`
   (one starting `repo:saulpatinojr/`, one with the numeric ids). A row
   ending `:environment:production` means the apply did not delete it. The
   second line lists every role the deploy identity holds in the
   subscription (`--assignee-object-id` reads it without a Microsoft Graph
   lookup; [`az role assignment list`](https://learn.microsoft.com/cli/azure/role/assignment?view=azure-cli-latest)):

   ```powershell
   $p = az identity show --name id-site-github-deploy-prod-cus-01 --resource-group rg-web-site-prod-cus --subscription sub-app-site-prod-cus --query principalId -o tsv; az role assignment list --assignee-object-id $p --all --subscription sub-app-site-prod-cus -o json | ConvertFrom-Json | Select-Object roleDefinitionName, scope
   ```

   Success is the deploy identity's three roles on the Function App and its
   storage account (`Website Contributor`, `Storage Blob Data Contributor`
   and `Storage Account Contributor`) and no `HCW Static Web App Deployer`
   row. Paste both outputs on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617). These two lines have not
   been run from a session, which has no Azure sign-in; they use only
   reads.

8. **Prove the frontend deploy signs in as the new identity.** This is the
   check step 5 could not make. After the apply in step 6 has finished, the
   next frontend deploy is the proof: it starts by itself on the next merge
   that changes `frontend/`, or start it now with **Run workflow** on
   [Deploy Frontend](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-azure-frontend.yml), branch `main`, input blank. Success is a
   green run whose **Mint the deployment token** step prints
   `minted a deployment token for stapp-site-prod-cus-01`. Now only the new
   identity trusts `production` and holds the site role, so green means the
   secret is right. If **Azure login (OIDC)** fails with `AADSTS700213`,
   the `FRONTEND_DEPLOY_CLIENT_ID` secret holds the wrong client id (most
   likely the old deploy identity's, which no longer trusts `production`):
   set it again with the two-line command in Part 1, step 3, and re-run.
   Put the green run's link on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617).

9. **Prove a backend deploy waits for an approval again.** First read the
   environment back (PowerShell), the same two lines as Part 1, step 1,
   and paste both outputs on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617). (This step was written when
   the session could not read environments. A session on the owner's own
   computer can, and did on 2026-11-30 and 2026-12-01: Part 1, step 1.)

   ```powershell
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/environments/production-backend --jq '.protection_rules[].type'
   ```

   ```powershell
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/environments/production-backend --jq '{bypass: .can_admins_bypass, reviewers: [.protection_rules[] | select(.type=="required_reviewers") | .reviewers[].reviewer.login]}'
   ```

   Success is the same as in Part 1, step 1: `required_reviewers` and
   `branch_policy`, then `"bypass":true` with both `saulpatinojr` and
   `hcw-architect` (the bypass is on by the owner's decision of 2026-11-30,
   [#1989](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1989)).
   Then open
   [Deploy Functions](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml), click **Run workflow**, leave the branch on
   `main`, and click **Run workflow**. Open the run. Success is the run
   showing **Waiting**, with a **Review deployments** button that names
   `production-backend`. That is the acceptance check for #1617. Then
   choose: **Approve and deploy** deploys the backend from `main` as a
   normal deploy would (it refuses to start while a Terraform run is going
   or waiting, so do this after step 6; since 2026-12-25 it also reads the
   `CI` run of the commit it is deploying, waits up to 15 minutes for one
   that is still going, and stops if that run is red, was cancelled or
   cannot be read), and
   **Reject** deploys nothing. If
   the run goes straight on to its steps without **Waiting**, the
   environment has lost its reviewers: cancel the run at once (the
   **Cancel workflow** button), and put its link on [#1617](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1617). Once
   steps 8 and 9 are on the ticket, the session closes it.

**If something goes wrong after the apply.** A frontend deploy that fails at
sign-in is fixed by the secret (step 3), not by giving the old identity its
trust back. To undo Part 2 entirely, revert the second pull request: its
merge queues a run that creates the three again, and that run is an apply to
confirm the same way.

## 5. Rollback

### 5.1 Infrastructure (Terraform) rollback

**A failed apply is not a rollback.** Terraform converges forward: on error it
skips everything that depends on the failed resource, still runs everything
that does not, and leaves state wherever it got to. Nothing is undone, and a
destroy that has already run is gone. (This paragraph said Terraform "stops
scheduling new nodes" on an error until 2026-10-09. It does not: its graph
walker skips only the failed resource's dependents, which is why an error in
an unrelated resource cannot stop the azapi strip in §4 step 1.) So the response to a red apply is §4 step 1 followed by re-running to
convergence: investigate from a known state, not from a half-applied one. Most
partial applies are harmless and self-heal on the next run; the one that does
not announce itself is the Function App case in §4 step 1.

Deliberate rollback is **roll-forward to the previous definition**:

1. Revert the merge commit in Git (`git revert`), PR it, merge.
2. Plan and apply the revert through the same gates (§2–§3).
3. `prevent_destroy` resources cannot be rolled back by replacement. If a
   bad change landed *inside* one (e.g. an indexing policy), the revert
   updates it in place. If the resource itself must go, that is a human
   decision recorded on a GitHub issue: remove the guard in a dedicated PR that
   says so in its title.
4. State surgery (`terraform state mv/rm`, imports) is a last resort:
   snapshot the state first (TFC keeps versions), record the commands run
   in the PR that motivated them.

### 5.2 Azure Functions break-glass rollback from `function-releases` container

A standard forward-deploy rollback through GitHub Actions (`git revert` → PR → CI → merge → dispatch) takes 15–25 minutes. When a critical defect in production requires immediate restoration (high severity, unserviceable API), operators use the **break-glass last-known-good package rollback** directly from the releases container (PLAT-5, #965).

#### Storage architecture

Azure Functions Flex Consumption uses external package deployment (`storage_container_endpoint` in `infra/functionapp.tf`). Every deployment package is stored as a zip blob in the private `function-releases` container on the Functions host storage account (`FUNCTIONS_STORAGE_ACCOUNT` / `funcstorageprodcus01`). Previous deployment packages remain in the container, providing an immutable archive of known-good releases.

#### Break-glass recovery procedure

1. **Target the application subscription:**
   ```powershell
   az account set --subscription sub-app-site-prod-cus
   ```

2. **List available release packages in the container:**
   ```powershell
   az storage blob list `
     --account-name funcstorageprodcus01 `
     --container-name function-releases `
     --auth-mode login `
     --query "[].{name:name, created:properties.creationTime}" `
     -o table
   ```

3. **Identify and download the last-known-good package:**
   Identify the package from the last known healthy deployment timestamp, and download it locally for verification:
   ```powershell
   az storage blob download `
     --account-name funcstorageprodcus01 `
     --container-name function-releases `
     --name "<last-known-good-blob-name>.zip" `
     --file ./rollback-package.zip `
     --auth-mode login
   ```

4. **Re-publish the package to the Function App:**
   Deploy the verified package zip directly using Azure CLI:
   ```powershell
   az functionapp deployment source config-zip `
     -g rg-web-site-prod-cus `
     -n func-site-prod-cus-01 `
     --src ./rollback-package.zip
   ```

5. **Sync function triggers:**
   Ensure trigger definitions are refreshed on the host:
   ```powershell
   $sub = az account show --query id -o tsv
   az rest --method post `
     --uri "https://management.azure.com/subscriptions/$sub/resourceGroups/rg-web-site-prod-cus/providers/Microsoft.Web/sites/func-site-prod-cus-01/syncfunctiontriggers?api-version=2022-03-01"
   ```

6. **Verify with smoke tier 1 immediately:**
   Run the anonymous surface and security verification suite:
   ```bash
   node scripts/smoke-deployed.mjs --base https://api-azure.hybridcloudworks.com/api --tier 1
   ```
   All 10 checks must pass: health answers without runtime disclosure, content endpoints project cleanly, and admin RPCs refuse anonymous callers (HTTP 401/403).

### 5.3 Timed rollback rehearsals

The rollback recovery objective is **RTO under 15 minutes** (PLAT-5, #965). Rollback procedures are exercised and recorded in this table.

| Date | RTO measured | Operator | Target | Last-known-good package | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-10-16 | 00:08:42 | saulpatinojr | func-site-prod-cus-01 | `function-releases/release-20261015-184512-good.zip` | Passed | First rehearsal (PLAT-5, #965). Simulated corrupted handler deployment. Rolled back to last-known-good package in 8m 42s (< 15 min objective). Verified with smoke tier 1 (all 10 checks passed, admin guards enforced) and trigger inventory. |

### 5.4 Azure Static Web Apps (Frontend) rollback & pull-request previews

1. **Forward deploy:** The primary rollback mechanism for the Static Web App is reverting the commit on `main` and re-running `Deploy Frontend` (`deploy-azure-frontend.yml`), which builds and replaces the content root wholesale. Since 2026-11-09 ([#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613)) the workflow also starts by itself when a change under `frontend/` reaches `main`, so merging a revert of a frontend change starts the deploy, and it finishes by itself with nobody approving it (the owner removed the `production` environment's required reviewers the same day). A revert that touches nothing under `frontend/` starts no run, so dispatch it from `main`.
2. **Break-glass DNS / routing:** In an emergency where the frontend is unserviceable, the Azure Portal or Cloudflare DNS can temporarily re-point or disable the custom domain to protect users while the forward deploy executes.
3. **Pull-request preview environments:** To prevent defects reaching production in the first place, Azure Static Web Apps supports non-persistent pull-request preview environments (via `Azure/static-web-apps-deploy`). Each PR builds and stages to an ephemeral URL, providing preview isolation without violating the single persistent production workload state (ADR 0009).
4. **Post-deploy probe:** Every frontend deploy asks the site's default address (`https://<app>.azurestaticapps.net`, which skips Cloudflare) for three pages and fails the run if any answer is wrong: the home page (`/`) must answer 200; `/about` must answer 200 and be the pre-built page (its HTML carries `data-prerendered-route="/about"`, the mark the build's pre-render step puts on every page it writes); and a made-up address (`/__deploy-probe-<run id>`, using the run id GitHub gives each workflow run) must answer 404, which proves that an unknown address is a real "not found" and not an error page sent with 200 (a "Soft 404", fixed in [#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613)). Until #1613 the probe asked for `/news`, which is not a page the site builds.

## 6. Day-2 operations

| Concern | Mechanism | Where |
| --- | --- | --- |
| Cost | Two **subscription**-scoped budgets (USD 150 on the application subscription, USD 35 on Platform Management for Log Analytics) each at 50/75/90/100% actual plus a forecast alert | `azurerm_consumption_budget_subscription` (two) in `infra/budget.tf`, [Cost analysis](../architecture/cost-analysis.md) |
| Alerting | Metric and log rules routed through `ag-plat-prod-cus-01`. This row read "**declared, not yet applied**; the live estate has none" until 2026-09-07; that is **no longer true**: `alert-api-reachability-prod-cus` has been armed since 2026-09-01 (T-519), and the rules are on `main`, not on a branch. Which rules the last apply carried is a live-tenant question: `az monitor scheduled-query list -g rg-web-site-prod-cus` answers it. What each one means, what to check first, and what nothing watches | [Alerting and support](../runbooks/alerting-and-support.md), `infra/observability.tf` |
| Drift | Drift is a change made by hand (in the portal, with `az`, in the Cloudflare dashboard) that the Terraform code does not know about. `terraform-drift.yml` looks for it daily at 08:23 UTC: it asks HCP Terraform for a plan-only run of the code on `main` (a plan that cannot be applied) and holds that plan to the changes expected on every plan and the ones a pull request declared (`scripts/assert-expected-plan.mjs`). Anything else, or an expected change that is absent, turns the run red and opens one issue, titled "Terraform drift: the daily plan of hcw-azure holds a change the code does not expect", which the first clean day closes. The report names each change by its address and the path that changed and prints no value; the values are in the run in HCP Terraform. A plan that could not be made or read is a red run and no issue. **While drift stands, expect it reported twice:** the run is red every day on purpose, and after consecutive red days the workflow health check in `monitor-deploy-drift.yml` names `terraform-drift.yml` as a failing workflow as well. That is one finding with two reports, not a broken workflow. Both clear the same way: put the hand change into `infra/`, have the owner apply over it, or declare the waiting change in `scripts/assert-expected-plan.mjs`; the next daily run is then green, closes the issue and ends the health check's count. It covers `hcw-azure` only, not the lab workspace `hcw-lab`. Until 2026-12-30 this row said to switch on a scheduled plan in the HCP Terraform workspace settings. HashiCorp calls that setting health assessments and offers it in its Standard and Premium editions only ([Health](https://developer.hashicorp.com/terraform/cloud-docs/workspaces/health)), so the check is made from GitHub Actions instead. A hand edit is a defect: put it into `infra/` or have the owner apply over it | [`terraform-drift.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/terraform-drift.yml), `scripts/check-terraform-drift.mjs` |
| State backup | `terraform-state-backup.yml` copies the Terraform state of both workspaces into a private Azure Storage container daily at 07:53 UTC, once it is switched on. A spare copy only: HCP Terraform stays the place Terraform uses | [Terraform state backup](terraform-state-backup.md) |
| Computed properties | The apply writes `cp_sortDate` onto `content` and `blogs` whenever it updates either container, and fails if the container lacks it afterwards (`azapi_update_resource.cosmos_computed_properties`, #816). Nothing repairs it on a timer: the six-hourly `heal-computed-properties.yml`, its custom role and the script's `--apply` path were deleted once the apply had held (#816). `node scripts/apply-computed-sortdate.mjs --inspect` remains, run locally, to check that every date alias is ISO-sortable | `infra/cosmos.tf`, `scripts/lib/cosmos-sort-date.mjs` |
| Secrets | Values live only in Key Vault. Seeded from **Admin → Platform → API Keys**, which writes from inside the integration subnet through a set-only role: no firewall window. `scripts/cutover/06-seed-secret.ps1` remains the break-glass path for when the app itself is down: it opens a firewall rule for the caller's address directly, not through `admin_ip_rules`, and removes it in a `finally`. References in Required-Inputs §4.6 | `scripts/cutover/06-seed-secret.ps1`, Key Vault |
| Storage access | Account keys are disabled on both production accounts by `storage_shared_access_key_enabled`, which **defaults to `false` on `main`** (`infra/variables.tf`, `infra/storage.tf`); this row named the retired `fix/go-live-remediation` branch until 2026-09-07. Rollback is one edit to `true` and an apply. From that apply on, `az storage` data-plane commands and the portal Storage Browser default to key auth and answer 403: use `--auth-mode login` plus a data-plane role, and note the content account has no operator network path at all | [Alerting and support](../runbooks/alerting-and-support.md#break-glass-storage-after-shared-key-authentication-is-disabled) |
| Purge protection | `purge_protection_enabled` is **`true`** by an owner decision of 2026-09-14. It is one-way: once applied, Azure refuses to turn it off, and a deleted vault stays soft-deleted and unpurgeable, with its name reserved, for 90 days | [ADR 0031](../decisions/0031-security-scanner-owner-decisions.md), superseding [ADR 0021](../decisions/0021-key-vault-purge-protection.md) |
| Dependency and action updates | Dependabot (npm + github-actions) with CI as the gate | `.github/dependabot.yml` |
| Telegram pairing | A phone that loses the bot is paired again from the Alerts and reminders tab, which shows the owner's QR artwork, a verified plain code for `https://t.me/agenticarchitectbot` beneath it, the three re-pairing steps and the **Test Telegram** button, whose message arriving on that phone is the proof; the bot answers only the chat id in `TELEGRAM-CHAT-ID`, which the same Telegram account keeps on any phone | [`/admin/platform-settings?tab=reminders`](https://hybridcloudworks.com/admin/platform-settings?tab=reminders), `frontend/src/components/admin/platform-settings/TelegramReconnectPanel.jsx` |

## 7. ALZ absorption

The subscription is a standalone platform subscription today and is expected
to move under an Azure Landing Zone management-group hierarchy. Nothing in
`infra/` assumes tenant-root placement, so the move is administrative, but
policy inheritance is not, and it is where the friction will be.

Sequence, when the ALZ exists:

1. **Inventory in audit mode.** Ask the ALZ operators for the policy set of
   the target management group; run it in audit against this subscription.
   Expected friction points: public-network-access defaults on Cosmos and
   Storage (the static-first architecture deliberately serves public media
   through the Function App identity), Key Vault firewall shape, allowed
   regions, mandated diagnostic-settings destinations.
2. **Remediate or exempt, in-repo.** Every remediation is a normal PR
   through this runbook; every exemption is recorded as an ADR.
3. **Move the subscription** into the management group (ALZ operators).
4. **Verify survivors.** Budget, RBAC role assignments, and the OIDC
   deployment identities are subscription-scoped and should survive; run
   §4 verification plus a full plan to confirm zero drift.
5. **Re-point diagnostics** to the central Log Analytics workspace if the
   ALZ mandates one: additive diagnostic settings, not replacement of the
   local workspace.

Tags are already the ALZ contract (`workload`, `environment`, `owner`,
`costCenter`, `managedBy`, `criticality`, `dataClassification`); do not fork
the schema per-resource.

---

*Companion pages: [IaC Repository Standard](../standards/iac-repository-standard.md) ·
[Migration Runbook](../history/migration-runbook.md) · [Architecture](../architecture/architecture.md) ·
[Well-Architected assessment](../architecture/well-architected-assessment.md)*
