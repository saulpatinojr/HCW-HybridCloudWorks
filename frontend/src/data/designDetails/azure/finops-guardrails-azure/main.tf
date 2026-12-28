# FinOps Guardrails for Azure Subscriptions
#
# Everything in the diagram that Terraform can build, for one subscription: the
# tag rules, the budgets, the anomaly alert, the people who hear about them,
# and the storage account that receives the daily cost files.
#
# One part is made by hand. The provider's cost export offers only the older
# actual, amortized and usage files, not FOCUS, so the export itself is a step
# in the portal. Read the "Deployment steps" on the page.
#
# Azure Advisor is in the diagram and not here: it scans every subscription
# without being set up.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
  }
}

provider "azurerm" {
  subscription_id = var.subscription_id

  # Version 5 of the provider registers nothing unless you list it.
  resource_providers_to_register = [
    "Microsoft.Consumption",
    "Microsoft.CostManagement",
    "Microsoft.CostManagementExports",
    "Microsoft.Insights",
    "Microsoft.ManagedIdentity",
    "Microsoft.PolicyInsights",
    "Microsoft.Storage",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "subscription_id" {
  description = "The subscription to guard. Run this once for each subscription."
  type        = string
}

variable "location" {
  description = "The region of the storage account."
  type        = string
  default     = "eastus2"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the storage account name yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "enforce_tags" {
  description = "False only reports what the tag rules would refuse. True refuses it. Start with false in a subscription that is already in use."
  type        = bool
  default     = true
}

variable "tag_exempt_resource_groups" {
  description = "Resource groups the tag rules leave alone. Azure makes some groups itself and gives them no tags."
  type        = set(string)
  default     = ["NetworkWatcherRG"]
}

variable "allowed_vm_sizes" {
  description = "The only virtual machine sizes allowed, for example [\"Standard_B2s\", \"Standard_D2s_v5\"]. Leave it empty to allow every size. Use it in a sandbox."
  type        = list(string)
  default     = []
}

variable "finops_tags" {
  description = "The tags of the resource group that holds the guardrails themselves."
  type = object({
    environment = string
    owner       = string
    cost_center = string
  })
  default = {
    environment = "shared"
    owner       = "finops@contoso.com"
    cost_center = "0000"
  }
}

variable "workloads" {
  description = "One resource group for each workload, with its tags and what it may spend in a month. The owner is an email address, and hears about that budget. The two here are examples."
  type = map(object({
    environment        = string
    owner              = string
    cost_center        = string
    monthly_budget_usd = number
  }))
  default = {
    payments = {
      environment        = "production"
      owner              = "payments@contoso.com"
      cost_center        = "1001"
      monthly_budget_usd = 3000
    }
    reporting = {
      environment        = "production"
      owner              = "reporting@contoso.com"
      cost_center        = "1002"
      monthly_budget_usd = 1500
    }
  }

  validation {
    condition     = alltrue([for workload in values(var.workloads) : workload.monthly_budget_usd > 0])
    error_message = "Give every workload a budget above zero."
  }

  validation {
    condition     = alltrue([for workload in values(var.workloads) : can(regex("^[^@ ]+@[^@ ]+$", workload.owner))])
    error_message = "Write the owner of every workload as an email address. The budget alerts go there."
  }
}

variable "monthly_budget_usd" {
  description = "What the whole subscription may spend in a month. There is no default: it is your number, not the cost of these guardrails."
  type        = number

  validation {
    condition     = var.monthly_budget_usd > 0
    error_message = "Use an amount above zero."
  }
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string

  validation {
    condition     = can(regex("^\\d{4}-\\d{2}-01T00:00:00Z$", var.budget_start_date))
    error_message = "A budget starts on the first day of a month, for example 2027-01-01T00:00:00Z."
  }
}

variable "alert_emails" {
  description = "Who hears about the budgets and unusual spend: the engineering leads and finance."
  type        = set(string)

  validation {
    condition     = length(var.alert_emails) > 0
    error_message = "Name at least one person. An alert nobody receives is not a guardrail."
  }
}

variable "report_readers_group_object_id" {
  description = "The object ID of the Microsoft Entra group whose members and reports read the cost files."
  type        = string
}

variable "report_ip_ranges" {
  description = "Public address ranges the cost files are read from, for example your office. Everyone else is refused."
  type        = list(string)
  default     = []
}

variable "keep_exports_days" {
  description = "How long the cost files are kept."
  type        = number
  default     = 1095

  validation {
    condition     = var.keep_exports_days > 30
    error_message = "Keep the files for more than 30 days. They move to the cool tier after 30."
  }
}

locals {
  subscription_scope = "/subscriptions/${var.subscription_id}"

  required_tags = toset(["environment", "owner", "cost-center"])

  # Rules that Microsoft wrote and keeps up to date.
  policies = {
    require_tag_on_group  = "/providers/Microsoft.Authorization/policyDefinitions/96670d01-0a4d-4649-9c89-2d3abc0a5025"
    inherit_tag           = "/providers/Microsoft.Authorization/policyDefinitions/ea3f2387-9b95-492a-a190-fcdc54f7b070"
    allowed_vm_size_names = "/providers/Microsoft.Authorization/policyDefinitions/cccc23c7-8427-4f53-ad12-b6a63eb452b3"
  }

  exempt_scopes = [for name in var.tag_exempt_resource_groups : "${local.subscription_scope}/resourceGroups/${name}"]

  # Three warnings on what was spent, and one on what is about to be.
  budget_notifications = {
    actual_50    = { threshold = 50, type = "Actual" }
    actual_80    = { threshold = 80, type = "Actual" }
    actual_100   = { threshold = 100, type = "Actual" }
    forecast_100 = { threshold = 100, type = "Forecasted" }
  }
}

# ---------------------------------------------------------------------------
# Resource groups: one for the guardrails, one for each workload
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "finops" {
  name     = "rg-finops-guardrails"
  location = var.location

  tags = {
    environment = var.finops_tags.environment
    owner       = var.finops_tags.owner
    cost-center = var.finops_tags.cost_center
  }
}

# They are empty. The virtual machines and the storage in the diagram are your
# own workloads, and they take these tags when you deploy them.
resource "azurerm_resource_group" "workload" {
  for_each = var.workloads

  name     = "rg-${each.key}"
  location = var.location

  tags = {
    environment = each.value.environment
    owner       = each.value.owner
    cost-center = each.value.cost_center
  }
}

# ---------------------------------------------------------------------------
# Azure Policy: tags on every group, copied to what is inside it
# ---------------------------------------------------------------------------

resource "azurerm_subscription_policy_assignment" "require_tag" {
  for_each = local.required_tags

  name                 = "require-${each.key}-on-groups"
  display_name         = "Resource groups need the tag ${each.key}"
  subscription_id      = local.subscription_scope
  policy_definition_id = local.policies.require_tag_on_group
  enforce              = var.enforce_tags
  not_scopes           = local.exempt_scopes

  parameters = jsonencode({
    tagName = { value = each.key }
  })

  non_compliance_message {
    content = "Add the tag ${each.key} to the resource group. Every cost needs an owner."
  }
}

# Policy uses this identity only to fix resources that were there before the
# rule. New ones get their tags as they are created.
resource "azurerm_user_assigned_identity" "tag_policy" {
  name                = "id-tag-policy"
  location            = azurerm_resource_group.finops.location
  resource_group_name = azurerm_resource_group.finops.name
  tags                = azurerm_resource_group.finops.tags
}

# Contributor is the role this rule of Microsoft's names for its fixes.
resource "azurerm_role_assignment" "tag_policy" {
  scope                = local.subscription_scope
  role_definition_name = "Contributor"
  principal_id         = azurerm_user_assigned_identity.tag_policy.principal_id
  principal_type       = "ServicePrincipal"
}

resource "azurerm_subscription_policy_assignment" "inherit_tag" {
  for_each = local.required_tags

  name                 = "inherit-${each.key}"
  display_name         = "Resources take the tag ${each.key} from their group"
  subscription_id      = local.subscription_scope
  policy_definition_id = local.policies.inherit_tag
  location             = azurerm_resource_group.finops.location
  enforce              = var.enforce_tags
  not_scopes           = local.exempt_scopes

  parameters = jsonencode({
    tagName = { value = each.key }
  })

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.tag_policy.id]
  }

  depends_on = [azurerm_role_assignment.tag_policy]
}

# Off until you list the sizes.
resource "azurerm_subscription_policy_assignment" "vm_sizes" {
  count = length(var.allowed_vm_sizes) > 0 ? 1 : 0

  name                 = "allowed-vm-sizes"
  display_name         = "Only the listed virtual machine sizes"
  subscription_id      = local.subscription_scope
  policy_definition_id = local.policies.allowed_vm_size_names

  parameters = jsonencode({
    listOfAllowedSKUs = { value = var.allowed_vm_sizes }
  })

  non_compliance_message {
    content = "This size is not on the list for this subscription. Ask the owner of the list for an exemption."
  }
}

# ---------------------------------------------------------------------------
# Budgets: one for the subscription, one for each workload
# ---------------------------------------------------------------------------

resource "azurerm_monitor_action_group" "cost" {
  name                = "ag-cost-alerts"
  resource_group_name = azurerm_resource_group.finops.name
  short_name          = "cost"
  tags                = azurerm_resource_group.finops.tags

  dynamic "email_receiver" {
    for_each = { for number, email in sort(tolist(var.alert_emails)) : "person-${number + 1}" => email }

    content {
      name                    = email_receiver.key
      email_address           = email_receiver.value
      use_common_alert_schema = true
    }
  }
}

resource "azurerm_consumption_budget_subscription" "all" {
  name            = "budget-subscription"
  subscription_id = local.subscription_scope
  amount          = var.monthly_budget_usd
  time_grain      = "Monthly"

  time_period {
    start_date = var.budget_start_date
  }

  dynamic "notification" {
    for_each = local.budget_notifications

    content {
      enabled        = true
      operator       = "GreaterThanOrEqualTo"
      threshold      = notification.value.threshold
      threshold_type = notification.value.type
      contact_groups = [azurerm_monitor_action_group.cost.id]
    }
  }
}

# The owner in the tag hears about their own workload, with everyone above.
resource "azurerm_consumption_budget_resource_group" "workload" {
  for_each = var.workloads

  name              = "budget-${each.key}"
  resource_group_id = azurerm_resource_group.workload[each.key].id
  amount            = each.value.monthly_budget_usd
  time_grain        = "Monthly"

  time_period {
    start_date = var.budget_start_date
  }

  dynamic "notification" {
    for_each = local.budget_notifications

    content {
      enabled        = true
      operator       = "GreaterThanOrEqualTo"
      threshold      = notification.value.threshold
      threshold_type = notification.value.type
      contact_groups = [azurerm_monitor_action_group.cost.id]
      contact_emails = [each.value.owner]
    }
  }
}

# ---------------------------------------------------------------------------
# Anomaly alert: a day that does not look like the last 60
# ---------------------------------------------------------------------------

# Azure sends it with the access of whoever created it. Apply this with an
# account that keeps its access to the subscription, or the emails stop.
resource "azurerm_cost_anomaly_alert" "daily" {
  name            = "daily-cost-anomaly"
  display_name    = "Unusual daily spend"
  subscription_id = local.subscription_scope
  email_subject   = "Unusual Azure spend"
  email_addresses = tolist(var.alert_emails)
  message         = "Find the resource group that changed and ask its owner. The owner tag has the name."
}

# ---------------------------------------------------------------------------
# Storage: where the daily FOCUS files land
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here. The one for
# trivy asks for logs of a queue, and this account holds no queues.
#
# trivy:ignore:AZU-0057
resource "azurerm_storage_account" "exports" {
  #checkov:skip=CKV_AZURE_33:It holds no queues.
  #checkov:skip=CKV_AZURE_59:Cost Management reaches it as a trusted Azure service. The firewall below refuses everyone but the ranges you name.
  #checkov:skip=CKV_AZURE_206:Cost Management can export up to 13 months again, so a second copy in another region is not worth its price.
  #checkov:skip=CKV2_AZURE_1:Keys that Azure manages are enough for cost files.
  #checkov:skip=CKV2_AZURE_33:There is no virtual network in this design. Add a private endpoint if your reports run in one.
  #checkov:skip=CKV2_AZURE_40:Older reporting tools still sign in with the account key. Set shared_access_key_enabled = false once yours do not.
  #checkov:skip=CKV2_AZURE_41:Shared access links end after a day. See sas_policy at the end of this block.
  name                            = "stcostexport${var.name_suffix}"
  location                        = azurerm_resource_group.finops.location
  resource_group_name             = azurerm_resource_group.finops.name
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
  default_to_oauth_authentication = true
  local_user_enabled              = false
  tags                            = azurerm_resource_group.finops.tags

  infrastructure_encryption_enabled = true

  # Cost Management comes in as a trusted Azure service. Readers come in from
  # the ranges you name.
  network_rules {
    default_action = "Deny"
    bypass         = ["AzureServices"]
    ip_rules       = var.report_ip_ranges
  }

  blob_properties {
    delete_retention_policy {
      days = 7
    }

    container_delete_retention_policy {
      days = 7
    }
  }

  sas_policy {
    expiration_period = "01.00:00:00"
  }
}

resource "azurerm_storage_container" "focus" {
  #checkov:skip=CKV2_AZURE_21:Logging each read needs a Log Analytics workspace, which this design does not have. Add it if the cost files are confidential.
  name                  = "focus"
  storage_account_id    = azurerm_storage_account.exports.id
  container_access_type = "private"
}

resource "azurerm_storage_management_policy" "exports" {
  storage_account_id = azurerm_storage_account.exports.id

  rule {
    name    = "cool-then-delete"
    enabled = true

    filters {
      blob_types   = ["blockBlob"]
      prefix_match = ["${azurerm_storage_container.focus.name}/"]
    }

    actions {
      base_blob {
        tier_to_cool_after_days_since_modification_greater_than = 30
        delete_after_days_since_modification_greater_than       = var.keep_exports_days
      }
    }
  }
}

resource "azurerm_role_assignment" "report_readers" {
  scope                = azurerm_storage_account.exports.id
  role_definition_name = "Storage Blob Data Reader"
  principal_id         = var.report_readers_group_object_id
  principal_type       = "Group"
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "export_storage_account" {
  description = "Choose this storage account when you create the FOCUS export."
  value       = azurerm_storage_account.exports.name
}

output "export_container" {
  description = "Choose this container when you create the FOCUS export."
  value       = azurerm_storage_container.focus.name
}

output "tag_assignments_to_remediate" {
  description = "Create a remediation task for each of these, so that older resources get their tags too."
  value       = [for assignment in azurerm_subscription_policy_assignment.inherit_tag : assignment.name]
}
