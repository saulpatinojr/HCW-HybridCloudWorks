# ADR 0048: Terraform runs from GitHub Actions, with its state in Azure Storage

**Status:** Accepted, not switched on. HCP Terraform came back, and on 2026-12-15 the owner decided to stay on it for now ([#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171), closed as not planned). What this record describes stays merged and switched off, as the way out if HCP Terraform is lost again; reopening #2171 starts the move
**Decision date:** 2026-12-11
**Owners:** Site owner (workload and architecture)

## Context

Terraform builds the estate from the files in `infra/` (Azure and Cloudflare)
and `infra-lab/` (the lab host). Each run needs the **state**: Terraform's
record of every resource it manages and the identifiers that tie the files to
the real resources. Until now, HCP Terraform (HashiCorp's hosted service) did
three jobs at once: it ran `plan` and `apply`, it held the state, and it held
the workspace variables, some of them secret.

HashiCorp suspended HCP Terraform on 2026-12-09 after a security incident.
From that day nothing could change Azure, Cloudflare or the lab host through
Terraform, and the state could not be read at all, because no copy of it
existed anywhere else. Two changes already merged
([#2164](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2164),
[#2166](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2166))
are waiting on an apply.

[ADR 0005](0005-github-terraform-delivery.md) had already chosen GitHub as
the control plane, with separate plan and apply identities and approval
before apply, and left "remote state mechanics" as a detail. What was built
instead was HCP Terraform; this record closes that gap.

## Purpose and decision drivers

- No single outside service holds the only copy of the state, or decides
  whether Terraform can run.
- No stored Azure secret: sign-in stays keyless (OIDC, a short-lived token
  GitHub hands to Azure in exchange for a matching trust).
- Every apply is approved by the owner after a plan they can read.
- Nothing secret reaches this public repository's logs or artifacts.
- The switch happens without losing state: no resource is imported again by
  hand.

## Decision

1. **State lives in one Azure Storage account,** `stplattfstateprodcus01` in
   the bootstrap resource group `rg-mgmt-boot-prod-cus` (Management
   subscription), container `tfstate`, one blob per root:
   `hcw-azure.tfstate` and `hcw-lab.tfstate`. The account is outside
   Terraform's state, like the Terraform identity, for the reason
   [ADR 0009](0009-production-state.md) gives. It is made by
   [`scripts/bootstrap-terraform-state.ps1`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/bootstrap-terraform-state.ps1),
   which the owner runs. Shared keys are off, so reading a state takes an Entra
   identity with a data role on the container, or management rights over the
   account (see the consequences); versioning and 30-day soft delete keep every
   earlier state; a CanNotDelete lock guards the account; the `azurerm`
   backend's blob lease stops two runs writing at once
   ([HashiCorp: azurerm backend](https://developer.hashicorp.com/terraform/language/backend/azurerm),
   [Microsoft Learn: Store Terraform state in Azure Storage](https://learn.microsoft.com/azure/developer/terraform/store-state-in-azure-storage)).
2. **GitHub Actions runs plan and apply,** signing in as the existing
   Terraform identity `id-plat-terraform-prod-cus-01`. It gains federated
   credentials for two GitHub environments, `terraform-plan` and
   `terraform-apply`, and the data role on the state container, and nothing
   else: its Azure rights are the ones HCP Terraform runs used.
   `terraform-apply` requires the owner's approval. Both environments allow
   the `main` branch only, so a job on any other branch cannot obtain the
   identity's token. This follows the pattern in
   [Microsoft Learn: Deploy to Azure infrastructure with GitHub Actions](https://learn.microsoft.com/devops/deliver/iac-github-actions#prerequisites).
3. **The apply job applies only what was approved.** The plan job publishes a
   masked summary (resource addresses and actions, never values) through the
   existing `assert-expected-plan` report. The apply job plans again, refuses
   if its addresses and actions differ from the approved summary, and applies
   its own saved plan. No plan file is uploaded as an artifact, because a
   plan holds values in plain text and this repository is public.
4. **Workspace variables move to the two GitHub environments,** as
   environment secrets and variables the owner enters there. A session never
   reads or prints them.
5. **It is built switched off, and switched on at the cutover.** Until the
   cutover, `backend.tf` in each root keeps the `cloud` block, and the GitHub
   workflows reach Azure Storage through an override file written at run time
   (`backend_override.tf`, which Terraform reads in place of the `cloud`
   block; tested with Terraform 1.17.1 on 2026-12-11). On the day HCP
   Terraform is reachable, one approved run copies each workspace's state
   with `terraform state pull` and `terraform state push` (which refuses a
   state with a different lineage or an older serial), then a plan against
   the copy must show no changes before `backend.tf` changes for good.

## Consequences and accepted risks

- **The Terraform identity can reach the state account's settings.** Until
  `scripts/bootstrap-terraform-oidc.ps1 -RemoveSubscriptionContributor` has
  run, the identity holds Contributor on the Management subscription, which
  includes changing the state account and listing its keys. A job signed in
  as it could therefore switch keys back on and read the state another way.
  That is no wider than today: the same identity, under HCP Terraform,
  already plans and applies with those rights, and the `main`-only
  environments and the owner's approval on `terraform-apply` limit who can
  sign in as it. Removing that subscription-wide Contributor (SEC-1's second
  step) narrows it: `rg-mgmt-boot-prod-cus` is not one of the resource
  groups `infra/` declares, so no resource-group Contributor grant covers it.

- **The plan identity is not read-only.** ADR 0005 asked for a separate
  read-only plan identity. A plan here reads Key Vault and storage keys and
  runs the provider with the configuration's own code, which needs more than
  the Reader role, so both environments use the one identity, as HCP
  Terraform's plan phase did. The `main`-only rule on both environments is
  what keeps a branch from using it. Revisit if a narrower plan role is found
  that still plans cleanly.
- **The apply is not the reviewed plan file.** ADR 0005 asked to apply
  only the reviewed artifact. A plan file cannot leave its job without
  becoming a public artifact, so the apply job plans again and compares
  addresses and actions with the approved plan. A change of value inside the
  same action (an `update` that stays an `update`) is not caught by that
  comparison; the owner approves within minutes of the plan, and the
  `infra` report from `assert-expected-plan` names every changed attribute.
  Accepted.
- **No plan on a pull request.** HCP Terraform ran a speculative plan on
  each pull request; the replacement plans `main` only, because the
  identity's token must not reach an unmerged branch. Pull requests keep
  `terraform validate`, tflint and Trivy.
- **The state account is a new thing to protect.** Its settings are read
  back and restored on every run of the bootstrap script.
- **The cutover needs HCP Terraform once more.** If it never returns, the
  state is rebuilt by importing each resource, and the Muse reader's client
  secret is made again; that path is in the runbook, not taken by default.
- The HCP-only workflows and scripts (`tfc-plan-check`, the busy-workspace
  guard in `deploy-functions`, deploy drift and the DNS audit's apply
  windows) are rewritten to read GitHub's apply runs in the cutover pull
  request.

## Alternatives considered

- **Wait for HCP Terraform.** Leaves one outside service as the only holder of
  the state, and leaves the estate unchangeable while it is down.
- **A self-hosted HCP Terraform agent on the lab host.** An agent still needs
  HCP Terraform to schedule runs and hold state, so it would not have helped
  during this outage.
- **Terraform Enterprise.** A licence and a server to run, for what GitHub
  Actions and a storage account already give.
- **A third-party runner such as Atlantis.** Another service to run and
  trust with the identity's token, for no gain over GitHub Actions.
- **State on the lab host.** One VPS, outside Azure's backup and identity
  controls; the state would be as exposed as the host.

## Validation and revisit triggers

- The bootstrap script's preview and real run, read back in the portal.
- The state copy reports the same lineage and serial in both places.
- A GitHub plan against the copied state shows no changes.
- An apply that is not approved does not start; one whose plan differs from
  the approved summary stops before it changes anything.
- Revisit if GitHub-hosted runners stop being able to reach the account, or
  if the owner wants HCP Terraform back as the primary.

## Related decisions and references

- [ADR 0005](0005-github-terraform-delivery.md), [ADR 0009](0009-production-state.md)
- Runbook: [Terraform from GitHub: setup and cutover](../runbooks/terraform-github-cutover.md)
- Tracking: [#2171](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2171)
