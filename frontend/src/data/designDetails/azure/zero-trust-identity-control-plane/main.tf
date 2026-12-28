# Zero Trust Identity Control Plane
#
# Everything in the diagram, as one Terraform root: Conditional Access, roles
# that people ask for and lose again, a pipeline and an application that keep
# no secret, Defender for Resource Manager, and one place for the sign-in logs.
#
# It changes how a whole Microsoft Entra tenant signs in. The policies start in
# report-only mode, which blocks nobody. Read the "Deployment steps" on the
# page before you switch them on: the two emergency accounts come first.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.10"
    }

    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
  }
}

provider "azuread" {
  tenant_id = var.tenant_id
}

provider "azurerm" {
  subscription_id = var.subscription_id

  # Version 5 of the provider registers nothing unless you list it.
  resource_providers_to_register = [
    "Microsoft.Consumption",
    "Microsoft.Insights",
    "Microsoft.KeyVault",
    "Microsoft.Network",
    "Microsoft.OperationalInsights",
    "Microsoft.OperationsManagement",
    "Microsoft.Security",
    "Microsoft.SecurityInsights",
    "Microsoft.Web",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "tenant_id" {
  description = "The Microsoft Entra tenant to protect."
  type        = string
}

variable "subscription_id" {
  description = "The Azure subscription whose roles are handed out on request."
  type        = string
}

variable "location" {
  description = "The region of the logs and the example application."
  type        = string
  default     = "eastus2"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the globally unique names yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "emergency_account_object_ids" {
  description = "The object IDs of your two emergency accounts. Make them by hand first: their credentials must never be in Terraform."
  type        = set(string)

  validation {
    condition     = length(var.emergency_account_object_ids) == 2
    error_message = "Give exactly two emergency accounts. One can be lost, and more than two is hard to watch."
  }
}

variable "operator_object_ids" {
  description = "The object IDs of the people who may ask for a privileged role."
  type        = set(string)
}

variable "approver_object_ids" {
  description = "The object IDs of the people who approve a request. Pick people who are not operators: Azure refuses an approval of your own request."
  type        = set(string)

  validation {
    condition     = length(var.approver_object_ids) >= 2
    error_message = "Name at least two approvers, so that one can be away."
  }

  validation {
    condition     = length(setintersection(var.approver_object_ids, var.operator_object_ids)) == 0
    error_message = "Somebody is in both lists. An approver must not be an operator."
  }
}

variable "conditional_access_state" {
  description = "Report-only writes down what each policy would do and blocks nobody. Change it to enabled once the reports look right."
  type        = string
  default     = "enabledForReportingButNotEnforced"

  validation {
    condition     = contains(["enabledForReportingButNotEnforced", "enabled", "disabled"], var.conditional_access_state)
    error_message = "Use enabledForReportingButNotEnforced, enabled or disabled."
  }
}

variable "pipeline_issuer" {
  description = "Who signs the pipeline's tokens. This one is GitHub Actions."
  type        = string
  default     = "https://token.actions.githubusercontent.com"
}

variable "pipeline_subject" {
  description = "The one repository and environment that may sign in, for example repo:contoso/payments:environment:production."
  type        = string

  validation {
    condition     = !strcontains(var.pipeline_subject, "*") && length(var.pipeline_subject) > 0
    error_message = "Name one repository and environment in full. A wildcard would let others in."
  }
}

variable "alert_emails" {
  description = "Who hears about an emergency account, a Defender alert and the budget."
  type        = set(string)

  validation {
    condition     = length(var.alert_emails) > 0
    error_message = "Name at least one person."
  }
}

variable "admin_ip_rules" {
  description = "Public addresses that may reach Key Vault while you add the first secret. Empty it afterwards."
  type        = list(string)
  default     = []
}

variable "monthly_budget_usd" {
  description = "The whole monthly amount, with the licenses. Azure bills only the rest of it, and that is what the budget below watches."
  type        = number
  default     = 550
}

variable "monthly_licenses_usd" {
  description = "The part of it that is Microsoft Entra licenses. They are not on the Azure bill of this subscription. The default is 50 people with Microsoft Entra ID P2."
  type        = number
  default     = 500

  validation {
    condition     = var.monthly_licenses_usd < var.monthly_budget_usd
    error_message = "The licenses must be less than the whole budget, or nothing is left for Azure."
  }
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

locals {
  subscription_scope = "/subscriptions/${var.subscription_id}"

  # The Azure roles people can ask for, on the whole subscription.
  azure_roles = toset(["Contributor", "User Access Administrator"])

  # The Microsoft Entra roles they can ask for.
  entra_roles = toset(["Conditional Access Administrator", "Security Administrator"])
}

# ---------------------------------------------------------------------------
# Groups: emergency accounts, operators, approvers
# ---------------------------------------------------------------------------

# Only privileged administrators can change who is in a group like these three,
# because each is marked as one that can hold a role.
resource "azuread_group" "emergency" {
  display_name            = "Emergency access accounts"
  description             = "Left out of every Conditional Access policy. Every sign-in raises an alert."
  security_enabled        = true
  assignable_to_role      = true
  prevent_duplicate_names = true
  members                 = var.emergency_account_object_ids
}

resource "azuread_group" "operators" {
  display_name            = "Privileged role operators"
  description             = "May ask for a privileged role. Membership alone gives no access."
  security_enabled        = true
  assignable_to_role      = true
  prevent_duplicate_names = true
  members                 = var.operator_object_ids
}

resource "azuread_group" "approvers" {
  display_name            = "Privileged role approvers"
  description             = "Approve or refuse a request for a privileged role."
  security_enabled        = true
  assignable_to_role      = true
  prevent_duplicate_names = true
  members                 = var.approver_object_ids
}

# ---------------------------------------------------------------------------
# Conditional Access: three questions at every sign-in
# ---------------------------------------------------------------------------

# Built in: a passkey or security key, Windows Hello, or a certificate.
data "azuread_authentication_strength_policy" "phishing_resistant" {
  display_name = "Phishing-resistant MFA"
}

resource "azuread_conditional_access_policy" "phishing_resistant_mfa" {
  display_name = "ZT01 Everyone signs in with phishing-resistant MFA"
  state        = var.conditional_access_state

  conditions {
    client_app_types = ["all"]

    applications {
      included_applications = ["All"]
    }

    users {
      included_users  = ["All"]
      excluded_groups = [azuread_group.emergency.object_id]
    }
  }

  grant_controls {
    operator                          = "OR"
    authentication_strength_policy_id = data.azuread_authentication_strength_policy.phishing_resistant.id
  }
}

# A device that Microsoft Intune calls compliant, or one joined to your own
# Active Directory as well as to Microsoft Entra.
resource "azuread_conditional_access_policy" "managed_device" {
  display_name = "ZT02 Everyone uses a managed device"
  state        = var.conditional_access_state

  conditions {
    client_app_types = ["all"]

    applications {
      included_applications = ["All"]
    }

    users {
      included_users  = ["All"]
      excluded_groups = [azuread_group.emergency.object_id]
    }

    # Even in report-only mode this policy makes Macs and phones ask for a
    # certificate again and again, so they join in when it is switched on.
    platforms {
      included_platforms = ["all"]
      excluded_platforms = var.conditional_access_state == "enabledForReportingButNotEnforced" ? ["android", "iOS", "macOS"] : null
    }
  }

  grant_controls {
    operator          = "OR"
    built_in_controls = ["compliantDevice", "domainJoinedDevice"]
  }
}

# When Microsoft Entra thinks a sign-in may not be the person, an old session
# is not enough: they prove it again, with the same strong method.
resource "azuread_conditional_access_policy" "risky_sign_in" {
  display_name = "ZT03 A risky sign-in proves itself again"
  state        = var.conditional_access_state

  conditions {
    client_app_types    = ["all"]
    sign_in_risk_levels = ["high", "medium"]

    applications {
      included_applications = ["All"]
    }

    users {
      included_users  = ["All"]
      excluded_groups = [azuread_group.emergency.object_id]
    }
  }

  grant_controls {
    operator                          = "OR"
    authentication_strength_policy_id = data.azuread_authentication_strength_policy.phishing_resistant.id
  }

  session_controls {
    sign_in_frequency_interval            = "everyTime"
    sign_in_frequency_authentication_type = "primaryAndSecondaryAuthentication"
  }
}

# ---------------------------------------------------------------------------
# Privileged Identity Management: a role for a few hours, after a yes
# ---------------------------------------------------------------------------

data "azurerm_role_definition" "requestable" {
  for_each = local.azure_roles

  name = each.key
}

resource "azurerm_role_management_policy" "requestable" {
  for_each = local.azure_roles

  scope              = local.subscription_scope
  role_definition_id = "${local.subscription_scope}${data.azurerm_role_definition.requestable[each.key].id}"

  activation_rules {
    maximum_duration                   = "PT4H"
    require_approval                   = true
    require_justification              = true
    require_multifactor_authentication = true

    approval_stage {
      primary_approver {
        object_id = azuread_group.approvers.object_id
        type      = "Group"
      }
    }
  }

  # In Privileged Identity Management nobody can be given the role for good. A
  # role assignment made outside it still can be: look for those by hand.
  active_assignment_rules {
    expire_after                       = "P15D"
    require_justification              = true
    require_multifactor_authentication = true
  }

  eligible_assignment_rules {
    expire_after = "P180D"
  }
}

# The right to ask ends after 180 days, so somebody has to say again who needs
# it. Run terraform apply before then.
resource "azurerm_pim_eligible_role_assignment" "operators" {
  for_each = local.azure_roles

  scope              = local.subscription_scope
  role_definition_id = "${local.subscription_scope}${data.azurerm_role_definition.requestable[each.key].id}"
  principal_id       = azuread_group.operators.object_id
  justification      = "Operators ask for this role when they need it."

  schedule {
    expiration {
      duration_days = 180
    }
  }

  depends_on = [azurerm_role_management_policy.requestable]
}

resource "azuread_directory_role" "requestable" {
  for_each = local.entra_roles

  display_name = each.key
}

# Terraform makes people eligible for these. The approval and the time limit of
# a Microsoft Entra role are set in the admin center: see the steps on the page.
resource "azuread_directory_role_eligibility_schedule_request" "operators" {
  for_each = local.entra_roles

  role_definition_id = azuread_directory_role.requestable[each.key].template_id
  principal_id       = azuread_group.operators.object_id
  directory_scope_id = "/"
  justification      = "Operators ask for this role when they need it."
}

# ---------------------------------------------------------------------------
# The pipeline: it shows a token from its own provider and stores nothing
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "workload" {
  name     = "rg-example-workload"
  location = var.location
}

resource "azuread_application" "pipeline" {
  display_name            = "Deployment pipeline"
  description             = "Signs in with a token from the pipeline. It has no secret and no certificate."
  prevent_duplicate_names = true
}

resource "azuread_service_principal" "pipeline" {
  client_id = azuread_application.pipeline.client_id
}

resource "azuread_application_federated_identity_credential" "pipeline" {
  #checkov:skip=CKV_AZURE_249:The subject is yours to fill in. The variable refuses an empty value and a wildcard.
  application_id = azuread_application.pipeline.id
  display_name   = "production-deployments"
  description    = "Only this repository and environment."
  issuer         = var.pipeline_issuer
  subject        = var.pipeline_subject
  audiences      = ["api://AzureADTokenExchange"]
}

# It can deploy the application and nothing else: not the vault, not the logs.
resource "azurerm_role_assignment" "pipeline_deploys" {
  scope                = azurerm_linux_web_app.example.id
  role_definition_name = "Website Contributor"
  principal_id         = azuread_service_principal.pipeline.object_id
  principal_type       = "ServicePrincipal"
}

# ---------------------------------------------------------------------------
# The workload: an application that opens Key Vault with its own identity
# ---------------------------------------------------------------------------

resource "azurerm_virtual_network" "workload" {
  name                = "vnet-example-workload"
  location            = azurerm_resource_group.workload.location
  resource_group_name = azurerm_resource_group.workload.name
  address_space       = ["10.40.0.0/24"]
}

# The application goes out through this subnet, so the vault can let in this
# subnet and refuse everyone else.
resource "azurerm_subnet" "app" {
  name                 = "snet-app"
  resource_group_name  = azurerm_resource_group.workload.name
  virtual_network_name = azurerm_virtual_network.workload.name
  address_prefixes     = ["10.40.0.0/26"]

  service_endpoint {
    service = "Microsoft.KeyVault"
  }

  delegation {
    name = "app-service"

    service_delegation {
      name    = "Microsoft.Web/serverFarms"
      actions = ["Microsoft.Network/virtualNetworks/subnets/action"]
    }
  }
}

resource "azurerm_network_security_group" "app" {
  name                = "nsg-app"
  location            = azurerm_resource_group.workload.location
  resource_group_name = azurerm_resource_group.workload.name

  security_rule {
    name                       = "deny-all-inbound"
    priority                   = 4096
    direction                  = "Inbound"
    access                     = "Deny"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "*"
    destination_port_range     = "*"
    destination_address_prefix = "*"
  }
}

resource "azurerm_subnet_network_security_group_association" "app" {
  subnet_id                 = azurerm_subnet.app.id
  network_security_group_id = azurerm_network_security_group.app.id
}

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
resource "azurerm_key_vault" "workload" {
  #checkov:skip=CKV2_AZURE_32:Only the application's subnet reaches it, over a service endpoint, which costs nothing. A private endpoint is the stricter choice.
  name                       = "kv-zt-${var.name_suffix}"
  location                   = azurerm_resource_group.workload.location
  resource_group_name        = azurerm_resource_group.workload.name
  tenant_id                  = var.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = true
  soft_delete_retention_days = 90

  network_acls {
    default_action             = "Deny"
    bypass                     = "AzureServices"
    ip_rules                   = var.admin_ip_rules
    virtual_network_subnet_ids = [azurerm_subnet.app.id]
  }
}

# One small server, because the application here is only an example.
resource "azurerm_service_plan" "example" {
  #checkov:skip=CKV_AZURE_211:It shows how an application signs in without a secret. Pick a Premium plan for a real one.
  #checkov:skip=CKV_AZURE_212:One server is enough for an example. A real application needs two or more.
  #checkov:skip=CKV_AZURE_225:The Basic plan has no zones. A Premium plan does.
  name                = "asp-example-workload"
  location            = azurerm_resource_group.workload.location
  resource_group_name = azurerm_resource_group.workload.name
  os_type             = "Linux"
  sku_name            = "B1"
}

# There is no page to protect yet, so the platform does not ask for a sign-in.
# trivy:ignore:AZU-0003
resource "azurerm_linux_web_app" "example" {
  #checkov:skip=CKV_AZURE_13:There is no page to protect yet. Turn on sign-in with Microsoft Entra ID when you deploy one.
  #checkov:skip=CKV_AZURE_17:Client certificates are for callers that are machines. People sign in through Microsoft Entra ID.
  #checkov:skip=CKV_AZURE_88:It keeps no files.
  #checkov:skip=CKV_AZURE_213:Set health_check_path when your application has a page that answers it.
  #checkov:skip=CKV_AZURE_222:The pipeline deploys to it from the internet, with a token and no password.
  name                                           = "app-zt-${var.name_suffix}"
  location                                       = azurerm_resource_group.workload.location
  resource_group_name                            = azurerm_resource_group.workload.name
  service_plan_id                                = azurerm_service_plan.example.id
  virtual_network_subnet_id                      = azurerm_subnet.app.id
  https_only                                     = true
  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false

  # A pointer to the secret. The secret itself is only in the vault.
  app_settings = {
    EXAMPLE_SECRET = "@Microsoft.KeyVault(SecretUri=${azurerm_key_vault.workload.vault_uri}secrets/example-secret)"
  }

  identity {
    type = "SystemAssigned"
  }

  logs {
    detailed_error_messages = true
    failed_request_tracing  = true

    http_logs {
      file_system {
        retention_in_days = 7
        retention_in_mb   = 35
      }
    }
  }

  site_config {
    minimum_tls_version     = "1.2"
    scm_minimum_tls_version = "1.2"
    http2_enabled           = true
    ftps_state              = "Disabled"
    vnet_route_all_enabled  = true

    application_stack {
      python_version = "3.13"
    }
  }
}

resource "azurerm_role_assignment" "app_reads_secrets" {
  scope                = azurerm_key_vault.workload.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.example.identity[0].principal_id
  principal_type       = "ServicePrincipal"
}

# ---------------------------------------------------------------------------
# Logs: sign-ins, changes and role requests in one place
# ---------------------------------------------------------------------------

# A group of its own, so that nobody who runs the application can touch it.
resource "azurerm_resource_group" "logs" {
  name     = "rg-identity-logs"
  location = var.location
}

resource "azurerm_log_analytics_workspace" "identity" {
  name                         = "log-identity"
  location                     = azurerm_resource_group.logs.location
  resource_group_name          = azurerm_resource_group.logs.name
  sku                          = "PerGB2018"
  retention_in_days            = 90
  local_authentication_enabled = false
}

resource "azurerm_monitor_aad_diagnostic_setting" "entra" {
  name                       = "to-log-analytics"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.identity.id

  # People, and the applications that sign in for them in the background.
  enabled_log {
    category = "SignInLogs"
  }

  enabled_log {
    category = "NonInteractiveUserSignInLogs"
  }

  # The pipeline and the application.
  enabled_log {
    category = "ServicePrincipalSignInLogs"
  }

  enabled_log {
    category = "ManagedIdentitySignInLogs"
  }

  # Changes in the tenant. The role requests are in here too.
  enabled_log {
    category = "AuditLogs"
  }
}

resource "azurerm_monitor_diagnostic_setting" "key_vault" {
  name                       = "to-log-analytics"
  target_resource_id         = azurerm_key_vault.workload.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.identity.id

  enabled_log {
    category = "AuditEvent"
  }
}

resource "azurerm_sentinel_log_analytics_workspace_onboarding" "identity" {
  workspace_id = azurerm_log_analytics_workspace.identity.id
}

# ---------------------------------------------------------------------------
# Defender for Cloud: watches what happens to the subscription itself
# ---------------------------------------------------------------------------

# The posture check is free and always on. This plan adds the alerts.
resource "azurerm_security_center_subscription_pricing" "resource_manager" {
  resource_type = "Arm"
  tier          = "Standard"
}

resource "azurerm_sentinel_data_connector_azure_security_center" "alerts" {
  name                       = "defender-for-cloud"
  log_analytics_workspace_id = azurerm_sentinel_log_analytics_workspace_onboarding.identity.workspace_id
  subscription_id            = var.subscription_id
}

# ---------------------------------------------------------------------------
# The emergency accounts: every sign-in wakes somebody
# ---------------------------------------------------------------------------

resource "azurerm_monitor_action_group" "security" {
  name                = "ag-identity-alerts"
  resource_group_name = azurerm_resource_group.logs.name
  short_name          = "identity"

  dynamic "email_receiver" {
    for_each = { for number, email in sort(tolist(var.alert_emails)) : "person-${number + 1}" => email }

    content {
      name                    = email_receiver.key
      email_address           = email_receiver.value
      use_common_alert_schema = true
    }
  }
}

resource "azurerm_monitor_scheduled_query_rules_alert_v2" "emergency_sign_in" {
  name                    = "alert-emergency-account-used"
  display_name            = "An emergency account signed in"
  description             = "Call the people who hold these accounts. If none of them did it, treat it as a break-in."
  location                = azurerm_resource_group.logs.location
  resource_group_name     = azurerm_resource_group.logs.name
  scopes                  = [azurerm_log_analytics_workspace.identity.id]
  severity                = 0
  evaluation_frequency    = "PT5M"
  window_duration         = "PT1H"
  auto_mitigation_enabled = true

  # The table appears with the first sign-in, so Azure cannot check the query
  # before that.
  skip_query_validation = true

  criteria {
    query = <<-QUERY
      SigninLogs
      | where UserId in (${join(", ", [for id in sort(tolist(var.emergency_account_object_ids)) : "\"${lower(id)}\""])})
      | project TimeGenerated, UserPrincipalName, UserId, IPAddress, ResultType, ResultDescription
    QUERY

    operator                = "GreaterThan"
    threshold               = 0
    time_aggregation_method = "Count"

    failing_periods {
      minimum_failing_periods_to_trigger_alert = 1
      number_of_evaluation_periods             = 1
    }
  }

  action {
    action_groups = [azurerm_monitor_action_group.security.id]
  }

  depends_on = [azurerm_monitor_aad_diagnostic_setting.entra]
}

# ---------------------------------------------------------------------------
# Budget: the Azure part of the cost
# ---------------------------------------------------------------------------

# The logs and the example application. The licenses are billed on their own,
# and the Defender plan, about $5, belongs to no resource group.
resource "azurerm_consumption_budget_subscription" "main" {
  name            = "budget-identity-control-plane"
  subscription_id = local.subscription_scope
  amount          = var.monthly_budget_usd - var.monthly_licenses_usd
  time_grain      = "Monthly"

  time_period {
    start_date = var.budget_start_date
  }

  filter {
    dimension {
      name = "ResourceGroupName"
      values = [
        azurerm_resource_group.logs.name,
        azurerm_resource_group.workload.name,
      ]
    }
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 80
    threshold_type = "Actual"
    contact_groups = [azurerm_monitor_action_group.security.id]
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 100
    threshold_type = "Forecasted"
    contact_groups = [azurerm_monitor_action_group.security.id]
  }
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "pipeline_client_id" {
  description = "The client ID the pipeline signs in with. It is not a secret."
  value       = azuread_application.pipeline.client_id
}

output "tenant_id" {
  description = "The tenant ID the pipeline signs in to. It is not a secret either."
  value       = var.tenant_id
}

output "application_name" {
  description = "The pipeline deploys to this application."
  value       = azurerm_linux_web_app.example.name
}

output "key_vault_name" {
  description = "Add a secret named example-secret to this vault."
  value       = azurerm_key_vault.workload.name
}
