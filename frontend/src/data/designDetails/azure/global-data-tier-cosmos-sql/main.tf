# Global Data Tier with Cosmos DB + SQL
#
# Everything in the diagram, as one Terraform root: Front Door, an App Service
# in each of two regions, a Cosmos DB account that takes writes in both, and
# Azure SQL with a failover group. Both data services have private addresses
# only.
#
# Read the "Deployment steps" on the page before you apply it: the database
# users, your application's code and the first failover drill are yours to do.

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
    "Microsoft.Cdn",
    "Microsoft.Consumption",
    "Microsoft.DocumentDB",
    "Microsoft.Insights",
    "Microsoft.Network",
    "Microsoft.Sql",
    "Microsoft.Web",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "subscription_id" {
  description = "The subscription to deploy into."
  type        = string
}

variable "primary_location" {
  description = "Region 1, where Azure SQL takes its writes. It needs availability zones."
  type        = string
  default     = "eastus2"
}

variable "secondary_location" {
  description = "Region 2. Use the region Azure pairs with region 1, which failover groups work best with. It needs availability zones."
  type        = string
  default     = "centralus"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the globally unique names yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "sql_admin_group_name" {
  description = "The Microsoft Entra group whose members administer both SQL servers."
  type        = string
}

variable "sql_admin_group_object_id" {
  description = "The object ID of that group."
  type        = string
}

variable "deploy_ip_ranges" {
  description = "Address ranges that may deploy code to the two apps, for example [\"203.0.113.10/32\"]. Empty means nobody."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for cidr in var.deploy_ip_ranges : can(cidrhost(cidr, 0)) && cidr != "0.0.0.0/0"])
    error_message = "Use ranges such as 203.0.113.10/32, and not the whole internet."
  }
}

variable "cosmos_max_throughput" {
  description = "The most RU/s the container may use in each region. You pay for what each hour reaches, and never less than a tenth of this."
  type        = number
  default     = 1000

  validation {
    condition     = var.cosmos_max_throughput >= 1000 && var.cosmos_max_throughput % 1000 == 0
    error_message = "Use 1000 or more, in steps of 1000."
  }
}

variable "log_analytics_workspace_id" {
  description = "The resource ID of the Log Analytics workspace you already have. Audit records go there."
  type        = string

  validation {
    condition     = can(regex("(?i)/providers/Microsoft.OperationalInsights/workspaces/", var.log_analytics_workspace_id))
    error_message = "Use the full resource ID of a Log Analytics workspace."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 1500
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

variable "budget_emails" {
  description = "Who hears about the budget."
  type        = list(string)
}

# ---------------------------------------------------------------------------
# The two regions, described once. Everything regional is built from this.
# ---------------------------------------------------------------------------

locals {
  regions = {
    primary = {
      location         = var.primary_location
      address_space    = "10.30.0.0/16"
      apps_subnet      = "10.30.1.0/24"
      endpoints_subnet = "10.30.2.0/24"
    }
    secondary = {
      location         = var.secondary_location
      address_space    = "10.31.0.0/16"
      apps_subnet      = "10.31.1.0/24"
      endpoints_subnet = "10.31.2.0/24"
    }
  }

  # Each region has an endpoint for both SQL servers. Without the second one,
  # the app in region 2 could not reach the primary to write.
  sql_endpoints = {
    for pair in setproduct(keys(local.regions), keys(local.regions)) :
    "${pair[0]}-to-${pair[1]}" => { region = pair[0], server = pair[1] }
  }
}

resource "azurerm_resource_group" "global" {
  name     = "rg-global-data"
  location = var.primary_location
}

resource "azurerm_resource_group" "regional" {
  for_each = local.regions

  name     = "rg-global-data-${each.key}"
  location = each.value.location
}

# ---------------------------------------------------------------------------
# Network: in each region, a subnet for the app and one for private endpoints
# ---------------------------------------------------------------------------

resource "azurerm_virtual_network" "regional" {
  for_each = local.regions

  name                = "vnet-global-data-${each.key}"
  location            = each.value.location
  resource_group_name = azurerm_resource_group.regional[each.key].name
  address_space       = [each.value.address_space]
}

resource "azurerm_subnet" "apps" {
  for_each = local.regions

  name                            = "snet-apps"
  resource_group_name             = azurerm_resource_group.regional[each.key].name
  virtual_network_name            = azurerm_virtual_network.regional[each.key].name
  address_prefixes                = [each.value.apps_subnet]
  default_outbound_access_enabled = false

  delegation {
    name = "app-service"

    service_delegation {
      name    = "Microsoft.Web/serverFarms"
      actions = ["Microsoft.Network/virtualNetworks/subnets/action"]
    }
  }
}

resource "azurerm_subnet" "endpoints" {
  for_each = local.regions

  name                            = "snet-endpoints"
  resource_group_name             = azurerm_resource_group.regional[each.key].name
  virtual_network_name            = azurerm_virtual_network.regional[each.key].name
  address_prefixes                = [each.value.endpoints_subnet]
  default_outbound_access_enabled = false

  # Off by default. Without it, the rules below skip the private endpoints.
  private_endpoint_network_policies = "NetworkSecurityGroupEnabled"
}

# The app reaches the databases through its network, and nothing else in it.
resource "azurerm_network_security_group" "apps" {
  for_each = local.regions

  name                = "nsg-apps-${each.key}"
  location            = each.value.location
  resource_group_name = azurerm_resource_group.regional[each.key].name

  security_rule {
    name                       = "allow-data-endpoints"
    priority                   = 100
    direction                  = "Outbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = each.value.apps_subnet
    destination_port_ranges    = ["443", "1433-65535"]
    destination_address_prefix = each.value.endpoints_subnet
  }

  security_rule {
    name                       = "deny-the-rest-of-the-network"
    priority                   = 4096
    direction                  = "Outbound"
    access                     = "Deny"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "*"
    destination_port_range     = "*"
    destination_address_prefix = "VirtualNetwork"
  }
}

# 443 is Cosmos DB in gateway mode. Azure SQL answers on 1433 and then hands
# the connection to a port above it, which is the faster of its two ways.
resource "azurerm_network_security_group" "endpoints" {
  for_each = local.regions

  name                = "nsg-endpoints-${each.key}"
  location            = each.value.location
  resource_group_name = azurerm_resource_group.regional[each.key].name

  security_rule {
    name                       = "allow-data-from-apps"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = each.value.apps_subnet
    destination_port_ranges    = ["443", "1433-65535"]
    destination_address_prefix = each.value.endpoints_subnet
  }

  security_rule {
    name                       = "deny-everything-else-inbound"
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

resource "azurerm_subnet_network_security_group_association" "apps" {
  for_each = local.regions

  subnet_id                 = azurerm_subnet.apps[each.key].id
  network_security_group_id = azurerm_network_security_group.apps[each.key].id
}

resource "azurerm_subnet_network_security_group_association" "endpoints" {
  for_each = local.regions

  subnet_id                 = azurerm_subnet.endpoints[each.key].id
  network_security_group_id = azurerm_network_security_group.endpoints[each.key].id
}

# ---------------------------------------------------------------------------
# Azure Cosmos DB: one account, two regions, writes in both
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
resource "azurerm_cosmosdb_account" "main" {
  #checkov:skip=CKV_AZURE_140:Keys are off: see local_authentication_enabled below. The scanner knows only the older name of that argument.
  #checkov:skip=CKV_AZURE_100:Keys that Azure manages encrypt the data at rest. A key of your own also needs a Key Vault in the design.
  name                               = "cosmos-global-${var.name_suffix}"
  location                           = var.primary_location
  resource_group_name                = azurerm_resource_group.global.name
  offer_type                         = "Standard"
  kind                               = "GlobalDocumentDB"
  multiple_write_locations_enabled   = true
  public_network_access_enabled      = false
  local_authentication_enabled       = false
  access_key_metadata_writes_enabled = false

  # You read your own writes as long as the request carries its session token.
  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = var.primary_location
    failover_priority = 0
    zone_redundant    = true
  }

  geo_location {
    location          = var.secondary_location
    failover_priority = 1
    zone_redundant    = true
  }

  # Any moment of the last 7 days. This tier has no charge for the backup.
  backup {
    type = "Continuous"
    tier = "Continuous7Days"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_cosmosdb_sql_database" "app" {
  name                = "app"
  resource_group_name = azurerm_resource_group.global.name
  account_name        = azurerm_cosmosdb_account.main.name
}

# Sessions and documents, kept together by user. Change the key to what your
# own reads ask for: it cannot be changed later.
resource "azurerm_cosmosdb_sql_container" "items" {
  name                  = "items"
  resource_group_name   = azurerm_resource_group.global.name
  account_name          = azurerm_cosmosdb_account.main.name
  database_name         = azurerm_cosmosdb_sql_database.app.name
  partition_key_paths   = ["/userId"]
  partition_key_version = 2

  autoscale_settings {
    max_throughput = var.cosmos_max_throughput
  }

  # When both regions change one item at the same time, the later write stays.
  conflict_resolution_policy {
    mode                     = "LastWriterWins"
    conflict_resolution_path = "/_ts"
  }

  lifecycle {
    prevent_destroy = true
  }
}

# The built-in role that reads and writes items, and changes nothing else.
resource "azurerm_cosmosdb_sql_role_assignment" "app" {
  for_each = local.regions

  resource_group_name = azurerm_resource_group.global.name
  account_name        = azurerm_cosmosdb_account.main.name
  role_definition_id  = "${azurerm_cosmosdb_account.main.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = azurerm_linux_web_app.app[each.key].identity[0].principal_id
  scope               = azurerm_cosmosdb_account.main.id
}

# Who changed the account. A record of every read and write is a category of
# its own, and a costly one, so it is not collected.
resource "azurerm_monitor_diagnostic_setting" "cosmos" {
  name                       = "to-log-analytics"
  target_resource_id         = azurerm_cosmosdb_account.main.id
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "ControlPlaneRequests"
  }
}

# ---------------------------------------------------------------------------
# Azure SQL: a primary, a readable copy in region 2, and a failover group
# ---------------------------------------------------------------------------

resource "azurerm_mssql_server" "regional" {
  #checkov:skip=CKV_AZURE_24:Audit records go to Log Analytics, which keeps them for the days set on the workspace.
  #checkov:skip=CKV2_AZURE_45:Both servers have private endpoints, further down. The scanner does not follow the loop that makes them.
  #checkov:skip=CKV2_AZURE_2:Vulnerability assessment comes with Microsoft Defender for SQL, which is a paid plan of yours to choose.
  for_each = local.regions

  name                          = "sql-global-${each.key}-${var.name_suffix}"
  location                      = each.value.location
  resource_group_name           = azurerm_resource_group.regional[each.key].name
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = false
  connection_policy             = "Redirect"

  azuread_administrator {
    login_username              = var.sql_admin_group_name
    object_id                   = var.sql_admin_group_object_id
    azuread_authentication_only = true
  }
}

resource "azurerm_mssql_database" "primary" {
  #checkov:skip=CKV_AZURE_224:The ledger is for data that must be proven unchanged. It cannot be turned off again, so it is not on by default.
  name                 = "sqldb-app"
  server_id            = azurerm_mssql_server.regional["primary"].id
  sku_name             = "GP_Gen5_2"
  max_size_gb          = 32
  zone_redundant       = true
  storage_account_type = "GeoZone"

  short_term_retention_policy {
    retention_days = 7
  }

  lifecycle {
    prevent_destroy = true
  }
}

# Made here and not by the failover group, so that its settings can be seen.
# Copies in several zones would add about $160 a month to a database that is
# itself a copy. Turn them on before you run in region 2 for long.
resource "azurerm_mssql_database" "secondary" {
  #checkov:skip=CKV_AZURE_224:It is a copy of the primary, so it follows the primary's choice about the ledger.
  #checkov:skip=CKV_AZURE_229:This is the copy in the second region. The primary has copies in several zones.
  name                        = azurerm_mssql_database.primary.name
  server_id                   = azurerm_mssql_server.regional["secondary"].id
  create_mode                 = "Secondary"
  creation_source_database_id = azurerm_mssql_database.primary.id
  sku_name                    = "GP_Gen5_2"
  zone_redundant              = false
  storage_account_type        = "Geo"

  lifecycle {
    prevent_destroy = true
  }
}

# Manual: a person decides to fail over, because the last writes can be lost.
resource "azurerm_mssql_failover_group" "main" {
  name      = "fog-global-${var.name_suffix}"
  server_id = azurerm_mssql_server.regional["primary"].id
  databases = [azurerm_mssql_database.primary.id]

  partner_server {
    id = azurerm_mssql_server.regional["secondary"].id
  }

  read_write_endpoint_failover_policy {
    mode = "Manual"
  }

  depends_on = [azurerm_mssql_database.secondary]
}

resource "azurerm_mssql_server_extended_auditing_policy" "regional" {
  for_each = local.regions

  server_id              = azurerm_mssql_server.regional[each.key].id
  log_monitoring_enabled = true
}

# Server-wide audit records arrive through the master database.
resource "azurerm_monitor_diagnostic_setting" "sql_audit" {
  for_each = local.regions

  name                       = "to-log-analytics"
  target_resource_id         = "${azurerm_mssql_server.regional[each.key].id}/databases/master"
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "SQLSecurityAuditEvents"
  }

  depends_on = [azurerm_mssql_server_extended_auditing_policy.regional]
}

# ---------------------------------------------------------------------------
# Private endpoints: every data service has an address inside each network
# ---------------------------------------------------------------------------

# Each region has its own copy of the two zones. A zone holds one address for
# a name, and here every name has an address in both networks.
resource "azurerm_private_dns_zone" "cosmos" {
  for_each = local.regions

  name                = "privatelink.documents.azure.com"
  resource_group_name = azurerm_resource_group.regional[each.key].name
}

resource "azurerm_private_dns_zone" "sql" {
  for_each = local.regions

  name                = "privatelink.database.windows.net"
  resource_group_name = azurerm_resource_group.regional[each.key].name
}

resource "azurerm_private_dns_zone_virtual_network_link" "cosmos" {
  for_each = local.regions

  name                = "to-vnet-${each.key}"
  private_dns_zone_id = azurerm_private_dns_zone.cosmos[each.key].id
  virtual_network_id  = azurerm_virtual_network.regional[each.key].id
}

resource "azurerm_private_dns_zone_virtual_network_link" "sql" {
  for_each = local.regions

  name                = "to-vnet-${each.key}"
  private_dns_zone_id = azurerm_private_dns_zone.sql[each.key].id
  virtual_network_id  = azurerm_virtual_network.regional[each.key].id
}

resource "azurerm_private_endpoint" "cosmos" {
  for_each = local.regions

  name                = "pe-cosmos-${each.key}"
  location            = each.value.location
  resource_group_name = azurerm_resource_group.regional[each.key].name
  subnet_id           = azurerm_subnet.endpoints[each.key].id

  private_service_connection {
    name                           = "to-cosmos"
    private_connection_resource_id = azurerm_cosmosdb_account.main.id
    subresource_names              = ["Sql"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "cosmos"
    private_dns_zone_ids = [azurerm_private_dns_zone.cosmos[each.key].id]
  }

  depends_on = [azurerm_subnet_network_security_group_association.endpoints]
}

resource "azurerm_private_endpoint" "sql" {
  for_each = local.sql_endpoints

  name                = "pe-sql-${each.key}"
  location            = local.regions[each.value.region].location
  resource_group_name = azurerm_resource_group.regional[each.value.region].name
  subnet_id           = azurerm_subnet.endpoints[each.value.region].id

  private_service_connection {
    name                           = "to-sql-${each.value.server}"
    private_connection_resource_id = azurerm_mssql_server.regional[each.value.server].id
    subresource_names              = ["sqlServer"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "sql"
    private_dns_zone_ids = [azurerm_private_dns_zone.sql[each.value.region].id]
  }

  depends_on = [azurerm_subnet_network_security_group_association.endpoints]
}

# ---------------------------------------------------------------------------
# App Service: the same app in both regions, closed to all but Front Door
# ---------------------------------------------------------------------------

resource "azurerm_service_plan" "regional" {
  #checkov:skip=CKV_AZURE_212:One instance in each region keeps the example small. The other region takes over when it stops.
  #checkov:skip=CKV_AZURE_225:Zones need two instances or more. Raise worker_count and set zone_balancing_enabled = true for that.
  for_each = local.regions

  name                = "plan-global-${each.key}"
  location            = each.value.location
  resource_group_name = azurerm_resource_group.regional[each.key].name
  os_type             = "Linux"
  sku_name            = "P0v3"
  worker_count        = 1
}

# Sign-in is the choice of your application, so the platform does not ask for it.
# trivy:ignore:AZU-0003
resource "azurerm_linux_web_app" "app" {
  #checkov:skip=CKV_AZURE_13:Who may sign in is your application's choice. The platform's own sign-in would stand in front of every page.
  #checkov:skip=CKV_AZURE_17:Front Door does not present a client certificate. The two rules below let in this Front Door only.
  #checkov:skip=CKV_AZURE_88:The app keeps its data in the two databases and needs no file share.
  #checkov:skip=CKV_AZURE_222:Front Door Standard reaches an app over its public name. A private link to it needs Front Door Premium, at $330 a month in place of $35.
  for_each = local.regions

  name                                           = "app-global-${each.key}-${var.name_suffix}"
  location                                       = each.value.location
  resource_group_name                            = azurerm_resource_group.regional[each.key].name
  service_plan_id                                = azurerm_service_plan.regional[each.key].id
  virtual_network_subnet_id                      = azurerm_subnet.apps[each.key].id
  https_only                                     = true
  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false

  identity {
    type = "SystemAssigned"
  }

  # Names only. The app signs in to both databases with its identity.
  app_settings = {
    COSMOS_ENDPOINT         = azurerm_cosmosdb_account.main.endpoint
    COSMOS_PREFERRED_REGION = each.value.location
    SQL_WRITE_SERVER        = "${azurerm_mssql_failover_group.main.name}.database.windows.net"
    SQL_READ_SERVER         = "${azurerm_mssql_failover_group.main.name}.secondary.database.windows.net"
    SQL_DATABASE            = azurerm_mssql_database.primary.name
  }

  site_config {
    always_on                         = true
    ftps_state                        = "Disabled"
    http2_enabled                     = true
    minimum_tls_version               = "1.2"
    scm_minimum_tls_version           = "1.2"
    health_check_path                 = "/healthz"
    health_check_eviction_time_in_min = 2
    ip_restriction_default_action     = "Deny"
    scm_ip_restriction_default_action = "Deny"

    application_stack {
      node_version = "24-lts"
    }

    # The tag lets in any Front Door. The header lets in this one.
    ip_restriction {
      name        = "this-front-door-only"
      priority    = 100
      action      = "Allow"
      service_tag = "AzureFrontDoor.Backend"

      headers {
        x_azure_fdid = [azurerm_cdn_frontdoor_profile.main.resource_guid]
      }
    }

    dynamic "scm_ip_restriction" {
      for_each = var.deploy_ip_ranges

      content {
        name       = "deploy-${scm_ip_restriction.key}"
        priority   = 100 + scm_ip_restriction.key
        action     = "Allow"
        ip_address = scm_ip_restriction.value
      }
    }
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

  depends_on = [azurerm_subnet_network_security_group_association.apps]
}

# ---------------------------------------------------------------------------
# Azure Front Door: one address for the world, and the fastest healthy region
# ---------------------------------------------------------------------------

resource "azurerm_cdn_frontdoor_profile" "main" {
  name                     = "afd-global-data"
  resource_group_name      = azurerm_resource_group.global.name
  sku_name                 = "Standard_AzureFrontDoor"
  response_timeout_seconds = 60
}

resource "azurerm_cdn_frontdoor_endpoint" "main" {
  name                     = "global-data-${var.name_suffix}"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
}

resource "azurerm_cdn_frontdoor_origin_group" "apps" {
  name                     = "apps"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
  session_affinity_enabled = true

  # 0 means the fastest region only. At the default of 50, two regions that
  # are close to each other would share every user.
  load_balancing {
    additional_latency_in_milliseconds = 0
    sample_size                        = 4
    successful_samples_required        = 3
  }

  health_probe {
    protocol            = "Https"
    path                = "/healthz"
    request_type        = "HEAD"
    interval_in_seconds = 30
  }
}

resource "azurerm_cdn_frontdoor_origin" "app" {
  for_each = local.regions

  name                           = "app-${each.key}"
  cdn_frontdoor_origin_group_id  = azurerm_cdn_frontdoor_origin_group.apps.id
  host_name                      = azurerm_linux_web_app.app[each.key].default_hostname
  origin_host_header             = azurerm_linux_web_app.app[each.key].default_hostname
  certificate_name_check_enabled = true
  priority                       = 1
  weight                         = 500
}

# No cache block: every answer comes from the app, because it is about a user.
resource "azurerm_cdn_frontdoor_route" "everything" {
  name                          = "everything"
  cdn_frontdoor_endpoint_id     = azurerm_cdn_frontdoor_endpoint.main.id
  cdn_frontdoor_origin_group_id = azurerm_cdn_frontdoor_origin_group.apps.id
  cdn_frontdoor_origin_ids      = [for origin in azurerm_cdn_frontdoor_origin.app : origin.id]
  patterns_to_match             = ["/*"]
  supported_protocols           = ["Http", "Https"]
  https_redirect_enabled        = true
  forwarding_protocol           = "HttpsOnly"
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "azurerm_consumption_budget_subscription" "main" {
  name            = "budget-global-data"
  subscription_id = var.subscription_id
  amount          = var.monthly_budget_usd
  time_grain      = "Monthly"

  # Only what this design costs, not the whole subscription.
  filter {
    dimension {
      name = "ResourceGroupName"
      values = concat(
        [azurerm_resource_group.global.name],
        [for group in azurerm_resource_group.regional : group.name],
      )
    }
  }

  time_period {
    start_date = var.budget_start_date
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 80
    threshold_type = "Actual"
    contact_emails = var.budget_emails
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 100
    threshold_type = "Forecasted"
    contact_emails = var.budget_emails
  }
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "front_door_host_name" {
  description = "Open this address, or point your own domain at it."
  value       = azurerm_cdn_frontdoor_endpoint.main.host_name
}

output "app_names" {
  description = "Deploy your code to both. Each one is also a user to create in the SQL database."
  value       = { for key, app in azurerm_linux_web_app.app : key => app.name }
}

output "sql_write_server" {
  description = "Connect to this name to write. It follows the primary after a failover."
  value       = "${azurerm_mssql_failover_group.main.name}.database.windows.net"
}

output "failover_command" {
  description = "Run this to make region 2 the primary. Add --allow-data-loss only when region 1 is gone."
  value       = "az sql failover-group set-primary --name ${azurerm_mssql_failover_group.main.name} --resource-group ${azurerm_resource_group.regional["secondary"].name} --server ${azurerm_mssql_server.regional["secondary"].name}"
}
