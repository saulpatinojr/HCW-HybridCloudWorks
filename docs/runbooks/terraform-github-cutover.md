# Terraform from GitHub: setup and cutover

This runbook moves Terraform's runs from HCP Terraform (HashiCorp's hosted
service) to GitHub Actions, and its state (Terraform's record of everything it
manages) from HCP Terraform to an Azure Storage account. Why, and what was
weighed, is in
[ADR 0048](../decisions/0048-terraform-from-github.md); the work is tracked on
[#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171).

**Not in use today.** HCP Terraform came back, and on 2026-12-15 the owner
decided to stay on it for now
([#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171),
closed as not planned). Nothing below has been run: the workflows are merged
and switched off (the repository variable `TF_GITHUB_ENABLED` is not `true`),
no storage was made and no state was copied. The steps are kept as the way
out if HCP Terraform is lost again or the owner decides to move; reopening
#2171 starts that. Until then Terraform runs in HCP Terraform, and the
"before" and "the day HCP Terraform is back" wording below reads as it was
written on 2026-12-11.

It happens in two halves:

- **Before HCP Terraform is back (sections 1 and 2).** Make the GitHub
  environments, then the storage. Nothing changes for Terraform yet: HCP Terraform is
  still the one that runs it, once it is reachable again.
- **The day HCP Terraform is back (section 3).** Copy each state across, prove
  the copy with a plan that shows no changes, then switch for good.

Commands are PowerShell unless the line above says otherwise. They run from
the repository root on `main`, signed in with `az login` as an Owner of the
Management subscription and with `gh auth login` to GitHub.

## 1. The two GitHub environments (first)

A GitHub environment is a named set of rules and secrets a workflow job must
name to use them
([GitHub Docs: Managing environments for deployment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)).
The federated credentials made in section 2 trust exactly these two names,
so the environments and their rules come first. GitHub creates a missing
environment, with no rules, the first time a workflow names it; a trust added
before the rules would let a job on any branch sign in as the Terraform
identity. The script in section 2 checks the rules below and stops if they
are not in place.

1. Open the
   [new environment page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments/new),
   type `terraform-plan` as the name, and select **Configure environment**.
2. Under **Deployment branches and tags**, choose **Selected branches and
   tags**, select **Add deployment branch or tag rule**, type `main`, and
   save. Untick **Allow administrators to bypass configured protection
   rules** and select **Save protection rules**; otherwise an administrator
   could run a job here without these rules. Leave **Required reviewers**
   unticked. This is what stops a job on
   any other branch from using the Terraform identity.
3. Open the
   [new environment page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments/new)
   again and make `terraform-apply` the same way: `main` only, and
   administrator bypass unticked.
4. On `terraform-apply`, tick **Required reviewers**, add yourself, tick
   **Prevent self-review** only if someone else will approve, and select
   **Save protection rules**. Every apply now waits for your click.
5. Leave both environments without secrets for now. They are filled on
   the cutover day (section 3, step 3), when the values are copied from the
   HCP Terraform workspaces.

## 2. The state storage and the GitHub trust

The script makes the storage account, its private `tfstate` container,
versioning, 30-day soft delete, a delete lock, the data role for the
Terraform identity on that container only, and the four federated
credentials (trusts) that let the GitHub environments `terraform-plan` and
`terraform-apply` sign in as that identity. It changes nothing that already
exists and is correct, and it reads no secret.

1. Check the script is on your branch (it arrived with #2171's first pull
   request):

   ```powershell
   git switch main; git pull; Test-Path scripts/bootstrap-terraform-state.ps1
   ```

   You should see `True`. If you see `False`, `git pull` did not bring it;
   check that you are on `main`.
2. Preview it. **Nothing is changed by this step.**

   ```powershell
   pwsh ./scripts/bootstrap-terraform-state.ps1 -WhatIf
   ```

   You should see `[ok]` lines for `rg-mgmt-boot-prod-cus`,
   `id-plat-terraform-prod-cus-01`, `terraform-plan (main only)` and
   `terraform-apply (main only, required reviewers)`, then a list of
   `Would create` lines. If it stops with "not found" or "not protected yet"
   for an environment, finish section 1 first. The check uses the GitHub CLI;
   if it says `gh` is missing, install it from <https://cli.github.com/> and
   run `gh auth login`. If it
   stops with "was not found", the Terraform identity is missing; that is
   [`scripts/bootstrap-terraform-oidc.ps1`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/bootstrap-terraform-oidc.ps1)'s
   job, and nothing here should be run until it is fixed. If it stops with
   "The name ... is taken", tell the session; the name is chosen once.
3. **This step creates Azure resources and grants a role.** Run it:

   ```powershell
   pwsh ./scripts/bootstrap-terraform-state.ps1
   ```

   Answer `Y` at "Proceed?". PowerShell then asks "Are you sure you want
   to perform this action?" before each change; answer `A` (Yes to All) at
   the first one. You should see `[write]` lines and, at the end,
   `=== Done`. Running it again should show `[ok]` lines and one write for
   the recovery settings, which is set again each time and changes nothing.
4. Check it in the portal: the storage account
   [`stplattfstateprodcus01`](https://portal.azure.com/#browse/Microsoft.Storage%2FStorageAccounts)
   should show **Allow storage account key access: Disabled** under
   Settings → Configuration, and the identity
   [`id-plat-terraform-prod-cus-01`](https://portal.azure.com/#browse/Microsoft.ManagedIdentity%2FuserAssignedIdentities)
   should list `github-terraform-plan`, `github-terraform-apply` and their
   `-immutable` twins under Settings → Federated credentials, next to the
   existing `tfc-plan` and `tfc-apply`.

## 3. The day HCP Terraform is back

Do the `infra` root (HCP Terraform workspace `hcw-azure`) first, then
`infra-lab` (`hcw-lab`), one at a time. The workflows are
[Terraform state copy (one-time)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-state-copy.yml)
and
[Terraform from GitHub](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-github.yml).

1. **Check that HashiCorp has said what to do.** Read their notice on the
   [HCP status page](https://status.hashicorp.com/) and any email to the
   account. If they ask for tokens to be replaced, that comes first: make
   the new token, save it as the `TFC_TOKEN` secret in the repository and
   in the `terraform-apply` environment, and only then delete the old one
   in HCP Terraform (today the user token `github-ci-plan-check`, under
   User settings → Tokens), so no workflow is left holding a dead token.
   Delete the old one first only if HashiCorp's notice says to revoke it
   at once. Then carry on.
2. **This step stops HCP Terraform from changing the state.** Lock the
   workspace: open
   [hcw-azure's settings](https://app.terraform.io/app/hcw/workspaces/hcw-azure/settings/general),
   choose **Locking** in the settings menu on the left, and select
   **Lock hcw-azure**. (No link to the Locking page itself was confirmed
   while HCP Terraform was unreachable, so this goes through the settings
   page.) Any run HCP Terraform queues now waits, so
   nothing can change the state behind the copy. If a run is already
   applying, let it finish first.
3. **Fill the two GitHub environments.** For each name in the table in
   [Required inputs §4.13](../standards/required-inputs.md#413-terraform-from-github-environment-secrets-and-variables),
   copy the value from the HCP Terraform workspace's Variables page
   ([hcw-azure](https://app.terraform.io/app/hcw/workspaces/hcw-azure/variables),
   [hcw-lab](https://app.terraform.io/app/hcw/workspaces/hcw-lab/variables))
   into both
   [environments](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments),
   `terraform-plan` and `terraform-apply`, under **Environment secrets** or
   **Environment variables** as the table says. Never paste a value into
   chat. A sensitive value cannot be read back in HCP Terraform; take it from
   where it was made (the Cloudflare dashboard, the Hostinger panel).

   The two ids can be read and stored in one go. Run these in PowerShell,
   signed in with `az login` (to the Management subscription) and
   `gh auth login`. Each `gh secret set` reads the value from the pipe and
   prints `✓ Set Actions secret … for saulpatinojr/HCW-HybridCloudWorks`;
   nothing is shown on screen.

   ```powershell
   foreach ($e in 'terraform-plan','terraform-apply') { az identity show -n id-plat-terraform-prod-cus-01 -g rg-mgmt-boot-prod-cus --query clientId -o tsv | gh secret set TF_ARM_CLIENT_ID --env $e --repo saulpatinojr/HCW-HybridCloudWorks }
   ```

   ```powershell
   foreach ($e in 'terraform-plan','terraform-apply') { az account show --query tenantId -o tsv | gh secret set TF_ARM_TENANT_ID --env $e --repo saulpatinojr/HCW-HybridCloudWorks }
   ```

   If `az identity show` says the resource was not found, `az account show`
   is on another subscription: run `az account list -o table`, then
   `az account set` to the Management one, and try again.

   **The HCP Terraform token for the copy.** The `hcw` organization has no
   team tokens, because they need HCP Terraform's Teams feature
   ([ADR 0005](../decisions/0005-github-terraform-delivery.md)). So make a
   new user API token with a short expiry: in HCP Terraform open **User
   settings → Tokens** (<https://app.terraform.io/app/settings/tokens>) and
   select **Create an API token**. The token is shown once. In GitHub, open
   [terraform-apply](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/environments),
   add an environment secret named `TFC_TOKEN` and paste the token into its
   **Value** box. Then replace the repository's own
   [`TFC_TOKEN`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/secrets/actions)
   with the same token: a job falls back to the repository's secret when its
   environment has none, and the old value may have been exposed. (No link to
   the teams page was confirmed while HCP Terraform was unreachable, so this
   gives the clicks instead.)
4. **Copy the state.** Open
   [Terraform state copy (one-time)](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-state-copy.yml),
   select **Run workflow**, keep branch `main`, choose root `infra`, type
   `COPY`, and run it. It waits for you: open the run, select **Review
   deployments**, tick `terraform-apply`, **Approve and deploy**. You should
   see, at the end of the "Copy and check" step:
   `Copied: the infra state in the account matches HCP Terraform's (same lineage, resources and outputs).`
   Run again by mistake, it says `Already copied` and writes nothing. If it
   says the workspace is not locked, go back to step 2. If it says the
   account holds a different state, or a step fails, stop and tell the
   session; nothing has been switched yet, and HCP Terraform still holds the
   original.
5. **Switch the GitHub workflow on.** Add the repository variable
   `TF_GITHUB_ENABLED` with the value `true` on the
   [Actions variables page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/settings/variables/actions).
   A root whose state has not been copied is refused by the plan, so this is
   safe to set after the first copy.
6. **Prove the copy with a plan.** Open
   [Terraform from GitHub](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/terraform-github.yml),
   **Run workflow**, branch `main`, root `infra`, leave **apply** unticked.
   For `infra`, the run's summary should say
   **0 to add, 1 to change, 0 to destroy, 3 to replace, 0 other.** That is
   the known permanent diff (the three settings corrections that are
   recreated on every apply, and the one app setting they rewrite; Terraform
   itself calls it "3 to add, 1 to change, 3 to destroy"). The
   Expected-plan report under it must say
   `plan matches the expected permanent diff and nothing else.` and end with
   `exit 0`. If it says `… and its declared changes, and nothing else.`, the
   counts are higher by exactly the declared changes it lists, and that is
   fine too. For `infra-lab` the summary should say **No changes.**
   Anything else means an input is missing or differs from the workspace's
   (most often an override in `TF_AZURE_TFVARS_JSON`): fix the input and plan
   again. Do not apply until the plan is clean.
7. **Repeat steps 2, 4 and 6 for the lab**, changing three things (step 3
   already filled both roots' inputs, and step 5 is done once):
   - step 2: lock **hcw-lab** instead, from
     [hcw-lab's settings](https://app.terraform.io/app/hcw/workspaces/hcw-lab/settings/general)
     (**Lock hcw-lab**);
   - step 4: choose root **`infra-lab`**; the line to expect reads
     `Copied: the infra-lab state in the account matches HCP Terraform's (same lineage, resources and outputs).`;
   - step 6: choose root **`infra-lab`**; the summary should say
     **No changes.** (there is no expected-plan report for the lab).
8. **Tell the session.** It opens the cutover pull request, which points
   `backend.tf` at the state account for good, moves the workflows that
   read HCP Terraform to GitHub's runs, stops the daily backup copy
   (`terraform-state-backup.yml` would go on copying the old, frozen state),
   and updates the documentation and
   the credential register. Leave the HCP Terraform workspaces locked until
   it has merged; after that they can be deleted, which is your decision.

From then on an apply is: **Run workflow** with **apply** ticked, read the
plan job's summary, then **Review deployments** → **Approve and deploy** on
the waiting apply job. The apply refuses if its plan differs from the one
you read.

## Two things the delete lock and the key setting mean

- **Reading the state by hand needs a role.** Account keys are switched off,
  so even an Owner of the subscription cannot open a state blob until they
  give themselves **Storage Blob Data Reader** on the `tfstate` container.
  Only do that to recover something, and remove it afterwards.
- **The lock protects the account, not the data in it.** A CanNotDelete lock
  stops the account being deleted, and also stops a role assignment on it
  being removed until the lock is lifted
  ([Microsoft Learn: Lock your Azure resources](https://learn.microsoft.com/azure/azure-resource-manager/management/lock-resources#considerations-before-applying-your-locks)).
  An overwritten or deleted state is brought back from blob versioning or
  soft delete, not by the lock.

## If HCP Terraform never comes back

**Look for a backup copy first.** Once it is switched on, a daily job keeps 90
days of copies of both states in Azure
([Terraform state backup](terraform-state-backup.md)). With a copy, the new
home starts from it and nothing below is needed; the step that puts it there
is not written yet, because `terraform-state-copy.yml` reads from HCP
Terraform.

Without a copy, the state cannot be rebuilt from anything in this repository.
The way back is to start an empty state in the new account and bring every resource in with
Terraform `import` blocks, then make the Muse reader's client secret again
(its only copy was in the state). That is a large, careful piece of work; it
is planned on
[#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171)
only if the owner decides HCP Terraform is gone.
