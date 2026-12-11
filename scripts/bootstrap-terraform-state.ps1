#requires -Version 7.0
<#
.SYNOPSIS
  Creates the Azure Storage account that holds Terraform's state when Terraform
  runs from GitHub Actions instead of HCP Terraform, and lets the GitHub
  workflows sign in as the existing Terraform identity. #2171, ADR 0048.

.DESCRIPTION
  Terraform keeps a state file: its record of every resource it manages. Until
  now that file has lived only inside HCP Terraform. ADR 0048 moves it to a
  storage account in Azure and runs plan and apply from GitHub Actions. This
  script builds the parts of that which Terraform cannot build for itself,
  for the same reason scripts/bootstrap-terraform-oidc.ps1 exists: Terraform
  must not manage the place its own state lives, or the identity it signs in
  with. A bad plan could otherwise delete them and lock every future run out.

  It does five things, each only when it is missing, and reports what it found:

    1. A storage account in the bootstrap resource group (managedBy =
       bootstrap-script): Entra sign-in only (shared keys switched off), no
       anonymous access, TLS 1.2, geo-redundant.
    2. Blob versioning and 30-day soft delete for blobs and containers, so an
       overwritten or deleted state can be brought back.
    3. One private container, `tfstate`. Each Terraform root is one blob in it
       (`hcw-azure.tfstate`, `hcw-lab.tfstate`). The azurerm backend locks a
       run with a blob lease, so two runs cannot write at once.
    4. A CanNotDelete lock on the account.
    5. On the Terraform identity (made by bootstrap-terraform-oidc.ps1):
       "Storage Blob Data Contributor" on the container only, and federated
       credentials for the GitHub environments `terraform-plan` and
       `terraform-apply`, in both subject forms GitHub may present. The
       identity gets no new Azure rights beyond the state container; it is the
       same identity, with the same grants, that HCP Terraform signs in as.

  Before any of that, it checks with the GitHub CLI (gh) that both GitHub
  environments already exist with their rules (main only; required reviewers
  on terraform-apply), and stops if not: GitHub creates a missing environment
  with no rules, so a trust added first would let any branch sign in.

  Nothing here reads or prints a secret, and no account key is ever made
  usable. Every write honours -WhatIf.

  Public network access stays on, because GitHub-hosted runners have no fixed
  addresses. Access is held by Entra sign-in instead: with shared keys off,
  reading the state takes a data role on the container, or management rights
  over the account (which can switch keys back on). The Terraform identity
  itself may hold the second kind: bootstrap-terraform-oidc.ps1 gives it
  Contributor on the Management subscription until its
  -RemoveSubscriptionContributor step has run. ADR 0048 records this.

.PARAMETER SubscriptionId
  The subscription that holds the bootstrap resource group. Leave it out: the
  script takes the one subscription in the signed-in tenant whose name
  matches sub-plat-mgmt-*, where bootstrap-terraform-oidc.ps1 put the
  identity.

.EXAMPLE
  # PowerShell, from the repository root, signed in with `az login`:
  pwsh ./scripts/bootstrap-terraform-state.ps1 -WhatIf
  pwsh ./scripts/bootstrap-terraform-state.ps1
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [string] $SubscriptionId,
  [string] $ResourceGroupName = 'rg-mgmt-boot-prod-cus',
  [string] $IdentityName = 'id-plat-terraform-prod-cus-01',
  [string] $StorageAccountName = 'stplattfstateprodcus01',
  [string] $ContainerName = 'tfstate',
  [string] $Location = 'centralus',
  [string] $GitHubOwner = 'saulpatinojr',
  [string] $GitHubRepository = 'HCW-HybridCloudWorks',
  # GitHub's numeric ids for the owner and the repository. The same values as
  # local.github_immutable_prefix in infra/oidc.tf, which records why both
  # subject forms are trusted.
  [string] $GitHubOwnerId = '34853639',
  [string] $GitHubRepositoryId = '1268997852',
  # Azure accepts 1 to 365 days for blob and container soft delete.
  [ValidateRange(1, 365)]
  [int] $RetentionDays = 30,
  [switch] $Force
)

$ErrorActionPreference = 'Stop'

# -Force means unattended: no "Proceed?" and no per-step "Are you sure?"
# (ConfirmImpact High would otherwise ask at every write).
if ($Force) { $ConfirmPreference = 'None' }

. (Join-Path $PSScriptRoot 'lib/deploy-console.ps1')

# The same governed tags as bootstrap-terraform-oidc.ps1, managedBy included:
# it is the in-portal signal that this account is NOT in Terraform state.
$BootstrapTags = @(
  'workload=hybridcloudworks'
  'environment=prod'
  'owner=platform'
  'costCenter=content-platform'
  'managedBy=bootstrap-script'
  'criticality=high'
  'dataClassification=confidential'
)

# Two GitHub environments, each trusted in both subject forms (name form and
# immutable-id form, infra/oidc.tf explains the pair). The workflows that use
# them arrive in a later pull request on #2171.
$GitHubEnvironments = @('terraform-plan', 'terraform-apply')
$NamePrefix = "repo:${GitHubOwner}/${GitHubRepository}"
$ImmutablePrefix = "repo:${GitHubOwner}@${GitHubOwnerId}/${GitHubRepository}@${GitHubRepositoryId}"
$FederatedCredentials = [ordered]@{}
foreach ($environment in $GitHubEnvironments) {
  $FederatedCredentials["github-$environment"] = "${NamePrefix}:environment:$environment"
  $FederatedCredentials["github-$environment-immutable"] = "${ImmutablePrefix}:environment:$environment"
}

# ===========================================================================
# 0. Sign-in and subscription
# ===========================================================================
Write-Step 'Sign-in'
if (-not (Test-AzInstalled)) {
  Stop-WithGuidance 'The Azure CLI (az) is not installed.' @(
    'Install it: https://learn.microsoft.com/cli/azure/install-azure-cli'
  )
}
$account = Invoke-Az @('account', 'show', '-o', 'json') -AllowFailure
if (-not $account) {
  Stop-WithGuidance 'Not signed in to Azure.' @('Run: az login')
}
Write-Ok "Signed in as $($account.user.name)"

if (-not $SubscriptionId) {
  $mgmt = @(Get-AzSubscriptionList | Where-Object { $_.tenantId -eq $account.tenantId -and $_.name -like 'sub-plat-mgmt-*' })
  if ($mgmt.Count -ne 1) {
    Stop-WithGuidance "Expected one sub-plat-mgmt-* subscription in this tenant, found $($mgmt.Count)." @(
      'Pass the subscription that holds rg-mgmt-boot-prod-cus with -SubscriptionId.'
    )
  }
  $SubscriptionId = $mgmt[0].id
}
# A subscription id given by hand must be in the tenant signed in to, or every
# write below would land in another directory.
$chosen = Invoke-Az @('account', 'show', '--subscription', $SubscriptionId, '-o', 'json') -AllowFailure
if (-not $chosen -or $chosen.tenantId -ne $account.tenantId) {
  Stop-WithGuidance "Subscription $SubscriptionId is not in the tenant you are signed in to (or could not be read)." @(
    'Nothing was changed. Leave -SubscriptionId out, or run az login against the right tenant.'
  )
}
Invoke-Az @('account', 'set', '--subscription', $SubscriptionId) | Out-Null
Write-Ok "Subscription: $((Invoke-Az @('account', 'show', '-o', 'json')).name)"

# ===========================================================================
# 1. The bootstrap resource group and the Terraform identity must exist
# ===========================================================================
Write-Step 'Bootstrap resource group and Terraform identity'
$group = Invoke-Az @('group', 'show', '-n', $ResourceGroupName, '-o', 'json') -AllowFailure
$identity = Invoke-Az @('identity', 'show', '-n', $IdentityName, '-g', $ResourceGroupName, '-o', 'json') -AllowFailure
if (-not $group -or -not $identity) {
  Stop-WithGuidance "$ResourceGroupName or $IdentityName was not found." @(
    'This script adds to what scripts/bootstrap-terraform-oidc.ps1 made; run that first.'
  )
}
Write-Ok "$ResourceGroupName ($($group.location))"
Write-Ok $IdentityName

# ===========================================================================
# 1b. The GitHub environments must exist, with their rules, before they are
#     trusted. GitHub creates a missing environment, with no rules, the first
#     time a workflow names it; a trust added before the rules would let a job
#     on any branch sign in as the Terraform identity.
# ===========================================================================
Write-Step 'GitHub environments (checked before they are trusted)'
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  Stop-WithGuidance 'The GitHub CLI (gh) is not installed, so the environments cannot be checked.' @(
    'Install it (https://cli.github.com/), run: gh auth login, then run this script again.'
  )
}
foreach ($environment in $GitHubEnvironments) {
  $envJson = gh api "repos/$GitHubOwner/$GitHubRepository/environments/$environment" 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $envJson) {
    Stop-WithGuidance "The GitHub environment $environment was not found (or gh is not signed in)." @(
      'Create both environments first: section 1 of docs/runbooks/terraform-github-cutover.md.',
      'Nothing was changed.'
    )
  }
  $envInfo = $envJson | ConvertFrom-Json
  $branchesJson = gh api "repos/$GitHubOwner/$GitHubRepository/environments/$environment/deployment-branch-policies" 2>$null
  $policyList = if ($LASTEXITCODE -eq 0 -and $branchesJson) { $branchesJson | ConvertFrom-Json } else { $null }
  $policies = @(if ($policyList) { $policyList.branch_policies })
  # The list is paged; total_count is the whole count, so one rule means one.
  if ($policyList -and $policyList.total_count -ne $policies.Count) { $policies += [pscustomobject]@{ type = 'more'; name = "$($policyList.total_count) in all" } }
  # Each rule as type:name, so a tag rule named main does not pass as a branch.
  $branches = @($policies | ForEach-Object { "$($_.type):$($_.name)" })
  $problems = @()
  $policy = $envInfo.deployment_branch_policy
  if (-not $policy -or $policy.custom_branch_policies -ne $true -or $policy.protected_branches -ne $false -or ($branches -join ',') -ne 'branch:main') {
    $problems += "deployment branches must be Selected branches and tags with the one branch rule 'main' (found: $(if ($branches) { $branches -join ', ' } else { 'none' }); protected branches: $($policy.protected_branches))"
  }
  if ($environment -eq 'terraform-apply' -and -not (@($envInfo.protection_rules) | Where-Object { $_.type -eq 'required_reviewers' })) {
    $problems += 'it needs Required reviewers'
  }
  # Administrators may pass the rules by default; the rules only hold if not.
  if ($envInfo.can_admins_bypass -ne $false) {
    $problems += "'Allow administrators to bypass configured protection rules' must be unticked"
  }
  if ($problems.Count -gt 0) {
    Stop-WithGuidance "The GitHub environment $environment is not protected yet: $($problems -join '; ')." @(
      'Fix it as section 1 of docs/runbooks/terraform-github-cutover.md says, then run this script again.',
      'Nothing was changed.'
    )
  }
  Write-Ok "$environment (main only$(if ($environment -eq 'terraform-apply') { ', required reviewers' }))"
}

$proceed = Confirm-Plan -Title 'About to make sure these exist' -Force:($Force -or $WhatIfPreference) -Values ([ordered]@{
    'Storage account'    = "$StorageAccountName (Standard_GRS, Entra sign-in only, no cross-tenant copy, in $ResourceGroupName)"
    'Container'          = "$ContainerName (private)"
    'Recovery'           = "blob versioning, $RetentionDays-day soft delete for blobs and containers"
    'Delete lock'        = 'CanNotDelete on the account'
    'Data role'          = "Storage Blob Data Contributor for $IdentityName on the container only"
    'Federated creds'    = ($FederatedCredentials.Keys -join ', ')
  })
if (-not $proceed) { Write-Info 'Nothing changed.'; exit 0 }

# ===========================================================================
# 2. Storage account
# ===========================================================================
Write-Step 'Storage account'
$storage = Invoke-Az @('storage', 'account', 'show', '-n', $StorageAccountName, '-g', $ResourceGroupName, '-o', 'json') -AllowFailure
if (-not $storage) {
  $available = Invoke-Az @('storage', 'account', 'check-name', '-n', $StorageAccountName, '-o', 'json')
  if (-not $available.nameAvailable) {
    Stop-WithGuidance "$StorageAccountName was not found in $ResourceGroupName, and the name is taken: $($available.message)" @(
      'Either the account exists somewhere else (another resource group or subscription: check with',
      "  az storage account list --query `"[?name=='$StorageAccountName']`" -o table)",
      'or the read above failed for another reason (network, sign-in). Storage account names are global;',
      'if someone else holds it, pass another with -StorageAccountName and tell the session.'
    )
  }
  if ($PSCmdlet.ShouldProcess($StorageAccountName, 'create storage account')) {
    Invoke-Az (@(
        'storage', 'account', 'create', '-n', $StorageAccountName, '-g', $ResourceGroupName, '-l', $Location,
        '--sku', 'Standard_GRS', '--kind', 'StorageV2', '--access-tier', 'Hot',
        '--allow-shared-key-access', 'false', '--allow-blob-public-access', 'false',
        '--min-tls-version', 'TLS1_2', '--https-only', 'true',
        '--allow-cross-tenant-replication', 'false',
        '--tags') + $BootstrapTags) | Out-Null
    # Two settings are set as ARM properties rather than flags:
    # defaultToOAuthAuthentication (the portal's default sign-in; create has no
    # flag for it, Microsoft Learn: authorize-data-operations-portal) and
    # allowedCopyScope (its --allowed-copy-scope flag needs the storage-preview
    # extension, Microsoft Learn: security-restrict-copy-operations).
    Invoke-Az @('storage', 'account', 'update', '-n', $StorageAccountName, '-g', $ResourceGroupName, '--set', 'defaultToOAuthAuthentication=true', '--set', 'allowedCopyScope=AAD') | Out-Null
    Write-Act "Created $StorageAccountName"
  } else {
    Write-Act "Would create $StorageAccountName"
  }
} else {
  # An account that is not the one this script makes is never adopted: the
  # role and the delete lock below would then land on the wrong thing.
  $wrong = @()
  if ($storage.sku.name -ne 'Standard_GRS') { $wrong += "replication is $($storage.sku.name), not Standard_GRS" }
  if ($storage.kind -ne 'StorageV2') { $wrong += "kind is $($storage.kind), not StorageV2" }
  if ($storage.location -ne $Location) { $wrong += "region is $($storage.location), not $Location" }
  if (-not $storage.tags -or $storage.tags.managedBy -ne 'bootstrap-script') { $wrong += 'it has no managedBy=bootstrap-script tag' }
  if ($wrong.Count -gt 0) {
    Stop-WithGuidance "$StorageAccountName exists but does not look like the state account this script makes: $($wrong -join '; ')." @(
      'Nothing was changed. Either pass another name with -StorageAccountName,',
      'or tell the session which account should hold the state.'
    )
  }
  # Read back the settings that keep the state private, and put back any that
  # drifted. Nothing here widens access.
  $drift = @()
  if ($storage.allowSharedKeyAccess -ne $false) { $drift += @('--allow-shared-key-access', 'false') }
  if ($storage.allowBlobPublicAccess -ne $false) { $drift += @('--allow-blob-public-access', 'false') }
  if ($storage.minimumTlsVersion -ne 'TLS1_2') { $drift += @('--min-tls-version', 'TLS1_2') }
  if ($storage.enableHttpsTrafficOnly -ne $true) { $drift += @('--https-only', 'true') }
  if ($storage.allowCrossTenantReplication -ne $false) { $drift += @('--allow-cross-tenant-replication', 'false') }
  if ($storage.allowedCopyScope -ne 'AAD') { $drift += @('--set', 'allowedCopyScope=AAD') }
  if ($storage.defaultToOAuthAuthentication -ne $true) { $drift += @('--set', 'defaultToOAuthAuthentication=true') }
  if ($drift.Count -eq 0) {
    Write-Ok "$StorageAccountName exists with Entra-only, private settings"
  } elseif ($PSCmdlet.ShouldProcess($StorageAccountName, 'restore private settings')) {
    Invoke-Az (@('storage', 'account', 'update', '-n', $StorageAccountName, '-g', $ResourceGroupName) + $drift) | Out-Null
    Write-Act "Restored: $($drift -join ' ')"
  } else {
    Write-Act "Would restore: $($drift -join ' ')"
  }
}

# ===========================================================================
# 3. Versioning, soft delete, container
# ===========================================================================
Write-Step 'Recovery and container'
if ($PSCmdlet.ShouldProcess($StorageAccountName, "versioning and $RetentionDays-day soft delete")) {
  Invoke-Az @(
    'storage', 'account', 'blob-service-properties', 'update', '--account-name', $StorageAccountName, '-g', $ResourceGroupName,
    '--enable-versioning', 'true',
    '--enable-delete-retention', 'true', '--delete-retention-days', "$RetentionDays",
    '--enable-container-delete-retention', 'true', '--container-delete-retention-days', "$RetentionDays"
  ) | Out-Null
  Write-Ok "Versioning on, $RetentionDays-day soft delete"
} else {
  Write-Act "Would set versioning and $RetentionDays-day soft delete"
}

# container-rm works through Azure Resource Manager, so it needs no data role
# and no account key.
$container = Invoke-Az @('storage', 'container-rm', 'show', '--storage-account', $StorageAccountName, '-g', $ResourceGroupName, '-n', $ContainerName, '-o', 'json') -AllowFailure
if ($container -and @('None', 'off', $null) -contains $container.publicAccess) {
  Write-Ok "Container $ContainerName is private"
} elseif ($container) {
  if ($PSCmdlet.ShouldProcess($ContainerName, "turn off public access (now $($container.publicAccess))")) {
    Invoke-Az @('storage', 'container-rm', 'update', '--storage-account', $StorageAccountName, '-g', $ResourceGroupName, '-n', $ContainerName, '--public-access', 'off') | Out-Null
    Write-Act "Turned off public access on $ContainerName (was $($container.publicAccess))"
  } else {
    Write-Act "Would turn off public access on $ContainerName (now $($container.publicAccess))"
  }
} elseif ($PSCmdlet.ShouldProcess($ContainerName, 'create private container')) {
  Invoke-Az @('storage', 'container-rm', 'create', '--storage-account', $StorageAccountName, '-g', $ResourceGroupName, '-n', $ContainerName, '--public-access', 'off') | Out-Null
  Write-Act "Created container $ContainerName"
} else {
  Write-Act "Would create container $ContainerName"
}

# ===========================================================================
# 4. Delete lock
# ===========================================================================
Write-Step 'Delete lock'
$lockName = 'lock-tfstate-cannotdelete'
$lock = Invoke-Az @('lock', 'show', '-n', $lockName, '-g', $ResourceGroupName, '--resource', $StorageAccountName, '--resource-type', 'Microsoft.Storage/storageAccounts', '-o', 'json') -AllowFailure
if ($lock -and $lock.level -eq 'CanNotDelete') {
  Write-Ok "$lockName (CanNotDelete)"
} elseif ($lock) {
  Stop-WithGuidance "$lockName exists with level $($lock.level), not CanNotDelete." @(
    'A ReadOnly lock would block the state writes, and any other level does not stop a delete.',
    'Nothing was changed. Remove that lock in the portal (the account''s Locks page) and run the script again.'
  )
} elseif ($PSCmdlet.ShouldProcess($StorageAccountName, 'add CanNotDelete lock')) {
  Invoke-Az @('lock', 'create', '-n', $lockName, '--lock-type', 'CanNotDelete', '-g', $ResourceGroupName, '--resource', $StorageAccountName, '--resource-type', 'Microsoft.Storage/storageAccounts', '--notes', 'Terraform state (ADR 0048). Remove only to retire the account.') | Out-Null
  Write-Act "Added $lockName"
} else {
  Write-Act "Would add $lockName"
}

# ===========================================================================
# 5. The Terraform identity: data role on the container, GitHub trust
# ===========================================================================
Write-Step 'Data role on the state container'
$containerScope = "/subscriptions/$SubscriptionId/resourceGroups/$ResourceGroupName/providers/Microsoft.Storage/storageAccounts/$StorageAccountName/blobServices/default/containers/$ContainerName"
$assigned = Invoke-Az @('role', 'assignment', 'list', '--assignee', $identity.principalId, '--scope', $containerScope, '--role', 'Storage Blob Data Contributor', '-o', 'json') -AllowFailure
if (@($assigned).Count -gt 0 -and $assigned) {
  Write-Ok "Storage Blob Data Contributor for $IdentityName on $ContainerName"
} elseif ($PSCmdlet.ShouldProcess($IdentityName, "Storage Blob Data Contributor on $ContainerName")) {
  Invoke-Az @('role', 'assignment', 'create', '--assignee-object-id', $identity.principalId, '--assignee-principal-type', 'ServicePrincipal', '--role', 'Storage Blob Data Contributor', '--scope', $containerScope) | Out-Null
  Write-Act "Granted Storage Blob Data Contributor on $ContainerName"
} else {
  Write-Act "Would grant Storage Blob Data Contributor on $ContainerName"
}

Write-Step 'GitHub trust (federated credentials)'
foreach ($name in $FederatedCredentials.Keys) {
  $subject = $FederatedCredentials[$name]
  $existing = Invoke-Az @('identity', 'federated-credential', 'show', '-n', $name, '--identity-name', $IdentityName, '-g', $ResourceGroupName, '-o', 'json') -AllowFailure
  $audiencesOk = $existing -and (@($existing.audiences) -join ',') -eq 'api://AzureADTokenExchange'
  if ($existing -and $existing.subject -eq $subject -and $existing.issuer -eq 'https://token.actions.githubusercontent.com' -and $audiencesOk) {
    Write-Ok "$name -> $subject"
    continue
  }
  if ($existing) {
    # Never replace a credential silently: a wrong subject is a lockout, a
    # wider one is an opening. Show both and stop.
    Stop-WithGuidance "$name exists with a different subject, issuer or audience." @(
      "On the identity: $($existing.issuer) $($existing.subject) audience $(@($existing.audiences) -join ',')",
      "Expected:        https://token.actions.githubusercontent.com $subject audience api://AzureADTokenExchange",
      "Delete it in the portal (Managed identity $IdentityName, Federated credentials) and re-run."
    )
  }
  if ($PSCmdlet.ShouldProcess($name, "create federated credential for $subject")) {
    Invoke-Az @(
      'identity', 'federated-credential', 'create', '-n', $name, '--identity-name', $IdentityName, '-g', $ResourceGroupName,
      '--issuer', 'https://token.actions.githubusercontent.com', '--subject', $subject, '--audiences', 'api://AzureADTokenExchange'
    ) | Out-Null
    Write-Act "$name -> $subject"
  } else {
    Write-Act "Would create $name -> $subject"
  }
}

Write-Step 'Done'
Write-Info 'Next: the GitHub environments and variables in docs/runbooks/terraform-github-cutover.md, step 2.'
