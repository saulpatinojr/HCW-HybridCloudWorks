# Azure VMware Estate Migration: the landing target
#
# This builds the place your servers move to, as one Terraform root: a closed
# test network, a production network with its rules, a private DNS zone, a
# backup vault, a workspace for logs, and Defender for Servers.
#
# It does not move anything. Azure Catalyst, formerly Azure Migrate, copies the
# servers, and you start it from the Azure portal. The servers it makes are not
# in this file, so Terraform neither changes nor deletes them.
#
# Use a subscription of its own: Defender for Servers is switched on for every
# server in the subscription, and each one is billed.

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

  # Version 5 of the provider registers nothing unless you list it. The last
  # five are for Azure Catalyst and for the servers it makes.
  resource_providers_to_register = [
    "Microsoft.Consumption",
    "Microsoft.Insights",
    "Microsoft.Network",
    "Microsoft.OperationalInsights",
    "Microsoft.RecoveryServices",
    "Microsoft.Security",
    "Microsoft.Compute",
    "Microsoft.KeyVault",
    "Microsoft.Migrate",
    "Microsoft.OffAzure",
    "Microsoft.Storage",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "subscription_id" {
  description = "The subscription the servers move to."
  type        = string
}

variable "location" {
  description = "A region with availability zones and a paired region, for the second copy of the backups."
  type        = string
  default     = "eastus2"
}

variable "client_ranges" {
  description = "The private address ranges of the people and systems that use the applications."
  type        = list(string)
  default     = ["192.168.0.0/16"]
}

variable "database_port" {
  description = "The port your database servers answer on: 1433 for SQL Server, 5432 for PostgreSQL, 3306 for MySQL."
  type        = number
  default     = 1433

  validation {
    condition     = var.database_port > 0 && var.database_port < 65536
    error_message = "Use a port between 1 and 65535."
  }
}

variable "dns_zone_name" {
  description = "The private DNS zone your applications look each other up in."
  type        = string
  default     = "apps.contoso.internal"
}

variable "moved_servers" {
  description = "Name and new private address of each server that has moved, for example { crm-app01 = \"10.30.1.4\" }. Add a wave here at its cutover."
  type        = map(string)
  default     = {}

  validation {
    condition     = alltrue([for address in values(var.moved_servers) : can(cidrhost("${address}/32", 0))])
    error_message = "Give each server one IPv4 address, with no range behind it."
  }
}

variable "backup_time_utc" {
  description = "When the nightly backup starts, in UTC."
  type        = string
  default     = "03:00"

  validation {
    condition     = can(regex("^([01][0-9]|2[0-3]):(00|30)$", var.backup_time_utc))
    error_message = "Use a whole or half hour, for example 03:00."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. The default fits 20 small servers."
  type        = number
  default     = 2400
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

variable "budget_emails" {
  description = "Who hears about the budget."
  type        = list(string)
}

resource "azurerm_resource_group" "production" {
  name     = "rg-migrated-servers"
  location = var.location
}

# On its own, so that a finished test can be deleted whole.
resource "azurerm_resource_group" "test" {
  name     = "rg-migration-test"
  location = var.location
}

# ---------------------------------------------------------------------------
# The test network: closed on every side
#
# A copy of a server believes it is the real one. Here it cannot reach the real
# database, and nobody can take it for the original.
# ---------------------------------------------------------------------------

resource "azurerm_virtual_network" "test" {
  name                = "vnet-migration-test"
  location            = azurerm_resource_group.test.location
  resource_group_name = azurerm_resource_group.test.name
  address_space       = ["10.40.0.0/24"]
}

resource "azurerm_subnet" "test" {
  name                            = "snet-test"
  resource_group_name             = azurerm_resource_group.test.name
  virtual_network_name            = azurerm_virtual_network.test.name
  address_prefixes                = ["10.40.0.0/25"]
  default_outbound_access_enabled = false
}

resource "azurerm_network_security_group" "test" {
  name                = "nsg-migration-test"
  location            = azurerm_resource_group.test.location
  resource_group_name = azurerm_resource_group.test.name

  security_rule {
    name                       = "allow-inside-the-test-network"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "10.40.0.0/24"
    destination_port_range     = "*"
    destination_address_prefix = "10.40.0.0/24"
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

  security_rule {
    name                       = "stay-inside-the-test-network"
    priority                   = 100
    direction                  = "Outbound"
    access                     = "Allow"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "10.40.0.0/24"
    destination_port_range     = "*"
    destination_address_prefix = "10.40.0.0/24"
  }

  security_rule {
    name                       = "deny-everything-else-outbound"
    priority                   = 4096
    direction                  = "Outbound"
    access                     = "Deny"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "*"
    destination_port_range     = "*"
    destination_address_prefix = "*"
  }
}

resource "azurerm_subnet_network_security_group_association" "test" {
  subnet_id                 = azurerm_subnet.test.id
  network_security_group_id = azurerm_network_security_group.test.id
}

# ---------------------------------------------------------------------------
# The production network: a subnet for applications, one for databases
# ---------------------------------------------------------------------------

resource "azurerm_virtual_network" "production" {
  name                = "vnet-migrated-servers"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  address_space       = ["10.30.0.0/16"]
}

resource "azurerm_subnet" "application" {
  name                            = "snet-application"
  resource_group_name             = azurerm_resource_group.production.name
  virtual_network_name            = azurerm_virtual_network.production.name
  address_prefixes                = ["10.30.1.0/24"]
  default_outbound_access_enabled = false
}

resource "azurerm_subnet" "database" {
  name                            = "snet-database"
  resource_group_name             = azurerm_resource_group.production.name
  virtual_network_name            = azurerm_virtual_network.production.name
  address_prefixes                = ["10.30.2.0/24"]
  default_outbound_access_enabled = false
}

# These are the rules a wave needs before its cutover. Add the ports your own
# applications use, wave by wave. The dependency map shows which they are.
resource "azurerm_network_security_group" "application" {
  name                = "nsg-application"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name

  security_rule {
    name                       = "allow-https-from-clients"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefixes    = var.client_ranges
    destination_port_range     = "443"
    destination_address_prefix = "10.30.1.0/24"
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

resource "azurerm_network_security_group" "database" {
  name                = "nsg-database"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name

  security_rule {
    name                       = "allow-database-from-application"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = "10.30.1.0/24"
    destination_port_range     = tostring(var.database_port)
    destination_address_prefix = "10.30.2.0/24"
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

resource "azurerm_subnet_network_security_group_association" "application" {
  subnet_id                 = azurerm_subnet.application.id
  network_security_group_id = azurerm_network_security_group.application.id
}

resource "azurerm_subnet_network_security_group_association" "database" {
  subnet_id                 = azurerm_subnet.database.id
  network_security_group_id = azurerm_network_security_group.database.id
}

# The way out for updates and for the agents of Azure Monitor and Defender.
# Nothing can come in through it. If your network already sends outgoing
# traffic through a firewall, use that and take this out.
resource "azurerm_public_ip" "outbound" {
  name                = "pip-outbound"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  allocation_method   = "Static"
  sku                 = "Standard"
}

resource "azurerm_nat_gateway" "production" {
  name                = "ng-migrated-servers"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  sku_name            = "Standard"
}

resource "azurerm_nat_gateway_public_ip_association" "production" {
  nat_gateway_id       = azurerm_nat_gateway.production.id
  public_ip_address_id = azurerm_public_ip.outbound.id
}

resource "azurerm_subnet_nat_gateway_association" "application" {
  subnet_id      = azurerm_subnet.application.id
  nat_gateway_id = azurerm_nat_gateway.production.id
}

resource "azurerm_subnet_nat_gateway_association" "database" {
  subnet_id      = azurerm_subnet.database.id
  nat_gateway_id = azurerm_nat_gateway.production.id
}

# ---------------------------------------------------------------------------
# Names: a private zone, and one record for each server that has moved
# ---------------------------------------------------------------------------

resource "azurerm_private_dns_zone" "applications" {
  name                = var.dns_zone_name
  resource_group_name = azurerm_resource_group.production.name
}

# The test network is not linked, so a test copy cannot look up a real server.
resource "azurerm_private_dns_zone_virtual_network_link" "production" {
  name                = "to-vnet-migrated-servers"
  private_dns_zone_id = azurerm_private_dns_zone.applications.id
  virtual_network_id  = azurerm_virtual_network.production.id
}

# Kept for five minutes only, so going back to the old server is quick too.
resource "azurerm_private_dns_a_record" "moved_servers" {
  for_each = var.moved_servers

  name                = each.key
  private_dns_zone_id = azurerm_private_dns_zone.applications.id
  ttl                 = 300
  records             = [each.value]
}

# ---------------------------------------------------------------------------
# Backup: a vault that keeps a second copy in the paired region
# ---------------------------------------------------------------------------

# Unlocked means the protection against early deletion is on and can still be
# taken off. Set it to Locked, for good, when the days below have settled.
resource "azurerm_recovery_services_vault" "main" {
  #checkov:skip=CKV2_AZURE_35:The vault signs in to nothing here. It needs an identity only for an encryption key of your own or a private endpoint.
  name                         = "rsv-migrated-servers"
  location                     = azurerm_resource_group.production.location
  resource_group_name          = azurerm_resource_group.production.name
  sku                          = "Standard"
  storage_mode_type            = "GeoRedundant"
  cross_region_restore_enabled = true
  immutability                 = "Unlocked"
}

# V2 is the Enhanced policy, the only one that backs up trusted launch servers.
resource "azurerm_backup_policy_vm" "daily" {
  name                           = "daily-30-days"
  resource_group_name            = azurerm_resource_group.production.name
  recovery_vault_name            = azurerm_recovery_services_vault.main.name
  policy_type                    = "V2"
  timezone                       = "UTC"
  instant_restore_retention_days = 2

  backup {
    frequency = "Daily"
    time      = var.backup_time_utc
  }

  retention_daily {
    count = 30
  }
}

# ---------------------------------------------------------------------------
# Azure Monitor: one workspace, and what each kind of server sends to it
# ---------------------------------------------------------------------------

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-migrated-servers"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

resource "azurerm_monitor_data_collection_rule" "windows" {
  name                = "dcr-windows-servers"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  kind                = "Windows"

  destinations {
    log_analytics {
      name                  = "workspace"
      workspace_resource_id = azurerm_log_analytics_workspace.main.id
    }
  }

  data_flow {
    streams      = ["Microsoft-Event", "Microsoft-Perf"]
    destinations = ["workspace"]
  }

  data_sources {
    windows_event_log {
      name           = "errors-and-warnings"
      streams        = ["Microsoft-Event"]
      x_path_queries = ["Application!*[System[(Level=1 or Level=2 or Level=3)]]", "System!*[System[(Level=1 or Level=2 or Level=3)]]"]
    }

    performance_counter {
      name                          = "cpu-memory-disk"
      streams                       = ["Microsoft-Perf"]
      sampling_frequency_in_seconds = 300
      counter_specifiers = [
        "\\Processor Information(_Total)\\% Processor Time",
        "\\Memory\\Available Bytes",
        "\\LogicalDisk(*)\\% Free Space",
      ]
    }
  }
}

resource "azurerm_monitor_data_collection_rule" "linux" {
  name                = "dcr-linux-servers"
  location            = azurerm_resource_group.production.location
  resource_group_name = azurerm_resource_group.production.name
  kind                = "Linux"

  destinations {
    log_analytics {
      name                  = "workspace"
      workspace_resource_id = azurerm_log_analytics_workspace.main.id
    }
  }

  data_flow {
    streams      = ["Microsoft-Syslog", "Microsoft-Perf"]
    destinations = ["workspace"]
  }

  data_sources {
    syslog {
      name           = "warnings-and-sign-ins"
      facility_names = ["auth", "authpriv", "daemon", "syslog"]
      log_levels     = ["Warning", "Error", "Critical", "Alert", "Emergency"]
      streams        = ["Microsoft-Syslog"]
    }

    performance_counter {
      name                          = "cpu-memory-disk"
      streams                       = ["Microsoft-Perf"]
      sampling_frequency_in_seconds = 300
      counter_specifiers = [
        "Processor(*)\\% Processor Time",
        "Memory(*)\\% Used Memory",
        "Logical Disk(*)\\% Used Space",
      ]
    }
  }
}

# ---------------------------------------------------------------------------
# Defender for Cloud: Defender for Servers, plan 1
# ---------------------------------------------------------------------------

# For every server in the subscription, whoever made it. Each is billed by the
# hour. Take this block out if a plan is already set for the subscription.
resource "azurerm_security_center_subscription_pricing" "servers" {
  #checkov:skip=CKV_AZURE_276:Agentless scanning comes with plan 2, at about three times the price of plan 1.
  #checkov:skip=CKV_AZURE_277:File integrity monitoring comes with plan 2 as well. Set subplan = "P2" if you need both.
  #checkov:skip=CKV_AZURE_278:This block is the plan for servers. The rule looks for another plan, the one for DNS.
  tier          = "Standard"
  resource_type = "VirtualMachines"
  subplan       = "P1"
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "azurerm_consumption_budget_resource_group" "production" {
  name              = "budget-migrated-servers"
  resource_group_id = azurerm_resource_group.production.id
  amount            = var.monthly_budget_usd
  time_grain        = "Monthly"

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
# What you choose in Azure Catalyst
# ---------------------------------------------------------------------------

output "production_resource_group" {
  description = "The target resource group for every wave."
  value       = azurerm_resource_group.production.name
}

output "production_network" {
  description = "The target virtual network. Application servers go in snet-application, databases in snet-database."
  value       = azurerm_virtual_network.production.name
}

output "test_network" {
  description = "The network for every test migration."
  value       = azurerm_virtual_network.test.name
}

output "backup_policy" {
  description = "The policy to switch backup on with, once a server has moved."
  value       = "${azurerm_recovery_services_vault.main.name} / ${azurerm_backup_policy_vm.daily.name}"
}

output "data_collection_rules" {
  description = "Connect each server to the one for its operating system. That installs the agent as well."
  value = {
    windows = azurerm_monitor_data_collection_rule.windows.name
    linux   = azurerm_monitor_data_collection_rule.linux.name
  }
}
