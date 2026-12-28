# Secure 2-Tier Application on Azure
#
# Everything in the diagram, as one Terraform root: Application Gateway with
# WAF, a web tier that scales, Azure SQL behind a private endpoint, Key Vault,
# managed identities and one place for logs.
#
# Read the "Deployment steps" on the page before you apply it: the certificate
# has to be in Key Vault before the gateway can start.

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
    "Microsoft.Compute",
    "Microsoft.Consumption",
    "Microsoft.Insights",
    "Microsoft.KeyVault",
    "Microsoft.ManagedIdentity",
    "Microsoft.Network",
    "Microsoft.OperationalInsights",
    "Microsoft.Sql",
    "Microsoft.Storage",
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

variable "location" {
  description = "A region with availability zones."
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

variable "sql_admin_group_name" {
  description = "The Microsoft Entra group whose members administer the database."
  type        = string
}

variable "sql_admin_group_object_id" {
  description = "The object ID of that group."
  type        = string
}

variable "certificate_name" {
  description = "The name of the TLS certificate you import into Key Vault."
  type        = string
  default     = "web-tls"
}

variable "backend_host_name" {
  description = "The name on the certificate your web servers present, for example app.contoso.com."
  type        = string
}

variable "web_cloud_init" {
  description = "Cloud-init text that installs your application. It must serve HTTPS on 443 and answer 200 on /healthz."
  type        = string
  sensitive   = true
}

variable "admin_ssh_public_key" {
  description = "The SSH public key for the web servers. Passwords are off."
  type        = string
}

variable "admin_ip_rules" {
  description = "Public addresses that may reach Key Vault while you import the certificate. Empty it afterwards."
  type        = list(string)
  default     = []
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 1350
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

variable "budget_emails" {
  description = "Who hears about the budget."
  type        = list(string)
}

data "azurerm_client_config" "current" {}

resource "azurerm_resource_group" "main" {
  name     = "rg-secure-2tier"
  location = var.location
}

# ---------------------------------------------------------------------------
# Network: one virtual network, three subnets, a way out for the web tier
# ---------------------------------------------------------------------------

resource "azurerm_virtual_network" "main" {
  name                = "vnet-secure-2tier"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  address_space       = ["10.20.0.0/16"]
}

resource "azurerm_subnet" "ingress" {
  name                 = "snet-ingress"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.20.0.0/24"]

  # The gateway reads its certificate over this endpoint.
  service_endpoint {
    service = "Microsoft.KeyVault"
  }
}

resource "azurerm_subnet" "web" {
  name                            = "snet-web"
  resource_group_name             = azurerm_resource_group.main.name
  virtual_network_name            = azurerm_virtual_network.main.name
  address_prefixes                = ["10.20.1.0/24"]
  default_outbound_access_enabled = false

  service_endpoint {
    service = "Microsoft.KeyVault"
  }
}

resource "azurerm_subnet" "database" {
  name                            = "snet-database"
  resource_group_name             = azurerm_resource_group.main.name
  virtual_network_name            = azurerm_virtual_network.main.name
  address_prefixes                = ["10.20.2.0/24"]
  default_outbound_access_enabled = false

  # Off by default. Without it, the database rules skip the private endpoint.
  private_endpoint_network_policies = "NetworkSecurityGroupEnabled"
}

# Visitors come in on 443. The other two are what Azure needs to run and check
# the gateway: it stops working without them. It is a public website, so a
# scanner's rule against letting everyone in is not followed on this one.
#
# trivy:ignore:AZU-0047
resource "azurerm_network_security_group" "ingress" {
  name                = "nsg-ingress"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name

  security_rule {
    name                       = "allow-https-from-internet"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = "Internet"
    destination_port_range     = "443"
    destination_address_prefix = "*"
  }

  security_rule {
    name                       = "allow-gateway-manager"
    priority                   = 110
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = "GatewayManager"
    destination_port_range     = "65200-65535"
    destination_address_prefix = "*"
  }

  security_rule {
    name                       = "allow-load-balancer-checks"
    priority                   = 120
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "*"
    source_port_range          = "*"
    source_address_prefix      = "AzureLoadBalancer"
    destination_port_range     = "*"
    destination_address_prefix = "*"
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

resource "azurerm_network_security_group" "web" {
  name                = "nsg-web"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name

  security_rule {
    name                       = "allow-https-from-ingress"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = "10.20.0.0/24"
    destination_port_range     = "443"
    destination_address_prefix = "10.20.1.0/24"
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
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name

  security_rule {
    name                       = "allow-sql-from-web"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefix      = "10.20.1.0/24"
    destination_port_range     = "1433"
    destination_address_prefix = "10.20.2.0/24"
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

resource "azurerm_subnet_network_security_group_association" "ingress" {
  subnet_id                 = azurerm_subnet.ingress.id
  network_security_group_id = azurerm_network_security_group.ingress.id
}

resource "azurerm_subnet_network_security_group_association" "web" {
  subnet_id                 = azurerm_subnet.web.id
  network_security_group_id = azurerm_network_security_group.web.id
}

resource "azurerm_subnet_network_security_group_association" "database" {
  subnet_id                 = azurerm_subnet.database.id
  network_security_group_id = azurerm_network_security_group.database.id
}

# Updates and the monitoring agent leave through here. No request from a user
# depends on it.
resource "azurerm_public_ip" "outbound" {
  name                = "pip-outbound"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  allocation_method   = "Static"
  sku                 = "Standard"
}

resource "azurerm_nat_gateway" "web" {
  name                = "ng-web"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku_name            = "Standard"
}

resource "azurerm_nat_gateway_public_ip_association" "web" {
  nat_gateway_id       = azurerm_nat_gateway.web.id
  public_ip_address_id = azurerm_public_ip.outbound.id
}

resource "azurerm_subnet_nat_gateway_association" "web" {
  subnet_id      = azurerm_subnet.web.id
  nat_gateway_id = azurerm_nat_gateway.web.id
}

# ---------------------------------------------------------------------------
# Logs: one workspace, and the flow logs of the virtual network
# ---------------------------------------------------------------------------

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-secure-2tier"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# trivy:ignore:AZU-0057
resource "azurerm_storage_account" "flow_logs" {
  #checkov:skip=CKV_AZURE_33:It holds no queues.
  #checkov:skip=CKV_AZURE_59:Network Watcher reaches it as a trusted Azure service. The firewall below refuses everyone else.
  #checkov:skip=CKV_AZURE_206:Flow logs of 30 days are not worth a second copy in another region.
  #checkov:skip=CKV2_AZURE_1:Keys that Azure manages are enough for flow logs.
  #checkov:skip=CKV2_AZURE_33:Nothing in the virtual network reads it.
  #checkov:skip=CKV2_AZURE_41:Shared access links end after a day. See sas_policy at the end of this block.
  #checkov:skip=CKV2_AZURE_40:Network Watcher signs in with the account key unless you give it an identity.
  name                            = "stflow2tier${var.name_suffix}"
  location                        = azurerm_resource_group.main.location
  resource_group_name             = azurerm_resource_group.main.name
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false

  infrastructure_encryption_enabled = true

  network_rules {
    default_action = "Deny"
    bypass         = ["AzureServices"]
  }

  blob_properties {
    delete_retention_policy {
      days = 7
    }
  }

  sas_policy {
    expiration_period = "01.00:00:00"
  }
}

# Azure makes this Network Watcher itself when the virtual network is created.
resource "azurerm_network_watcher_flow_log" "vnet" {
  #checkov:skip=CKV_AZURE_12:30 days keeps the cost down. Raise it if a rule you follow asks for more.
  name                 = "flow-vnet-secure-2tier"
  network_watcher_name = "NetworkWatcher_${var.location}"
  resource_group_name  = "NetworkWatcherRG"
  target_resource_id   = azurerm_virtual_network.main.id
  storage_account_id   = azurerm_storage_account.flow_logs.id
  enabled              = true

  retention_policy {
    enabled = true
    days    = 30
  }

  traffic_analytics {
    enabled               = true
    workspace_id          = azurerm_log_analytics_workspace.main.workspace_id
    workspace_region      = azurerm_log_analytics_workspace.main.location
    workspace_resource_id = azurerm_log_analytics_workspace.main.id
    interval_in_minutes   = 60
  }
}

# ---------------------------------------------------------------------------
# Key Vault: closed to every network but the two subnets that need it
# ---------------------------------------------------------------------------

resource "azurerm_key_vault" "main" {
  #checkov:skip=CKV2_AZURE_32:Only two subnets reach it, over a service endpoint, which costs nothing. A private endpoint is the stricter choice.
  name                       = "kv-2tier-${var.name_suffix}"
  location                   = azurerm_resource_group.main.location
  resource_group_name        = azurerm_resource_group.main.name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = true
  soft_delete_retention_days = 90

  network_acls {
    default_action             = "Deny"
    bypass                     = "AzureServices"
    ip_rules                   = var.admin_ip_rules
    virtual_network_subnet_ids = [azurerm_subnet.ingress.id, azurerm_subnet.web.id]
  }
}

resource "azurerm_monitor_diagnostic_setting" "key_vault" {
  name                       = "to-log-analytics"
  target_resource_id         = azurerm_key_vault.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "AuditEvent"
  }
}

# ---------------------------------------------------------------------------
# Application Gateway with WAF v2: the only public way in
# ---------------------------------------------------------------------------

resource "azurerm_public_ip" "gateway" {
  name                = "pip-gateway"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
}

resource "azurerm_user_assigned_identity" "gateway" {
  name                = "id-gateway"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
}

resource "azurerm_role_assignment" "gateway_reads_certificate" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.gateway.principal_id
}

resource "azurerm_web_application_firewall_policy" "main" {
  #checkov:skip=CKV_AZURE_135:The scanner knows only the older OWASP sets. The Log4j rule it looks for is switched on below.
  name                = "waf-secure-2tier"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name

  policy_settings {
    enabled = true
    mode    = "Prevention"
  }

  # Runs before the managed rules: 300 requests a minute from one address.
  custom_rules {
    name                 = "RateLimitPerClient"
    priority             = 10
    rule_type            = "RateLimitRule"
    action               = "Block"
    rate_limit_duration  = "OneMin"
    rate_limit_threshold = 300
    group_rate_limit_by  = "ClientAddr"

    match_conditions {
      operator           = "IPMatch"
      negation_condition = true
      match_values       = ["127.0.0.1/32"]

      match_variables {
        variable_name = "RemoteAddr"
      }
    }
  }

  managed_rules {
    managed_rule_set {
      type    = "Microsoft_DefaultRuleSet"
      version = "2.2"

      # The rule for the Log4j attack is off by default in this set.
      rule_group_override {
        rule_group_name = "JAVA"

        rule {
          id      = "944240"
          enabled = true
          action  = "AnomalyScoring"
        }
      }
    }

    managed_rule_set {
      type    = "Microsoft_BotManagerRuleSet"
      version = "1.1"
    }
  }
}

resource "azurerm_application_gateway" "main" {
  name                = "agw-secure-2tier"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  firewall_policy_id  = azurerm_web_application_firewall_policy.main.id
  zones               = ["1", "2", "3"]
  http2_enabled       = true

  sku {
    name = "WAF_v2"
    tier = "WAF_v2"
  }

  # Two instances always ready, so a spike does not wait for new ones.
  autoscale_configuration {
    min_capacity = 2
    max_capacity = 10
  }

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.gateway.id]
  }

  ssl_policy {
    policy_type = "Predefined"
    policy_name = "AppGwSslPolicy20220101S"
  }

  gateway_ip_configuration {
    name      = "gateway"
    subnet_id = azurerm_subnet.ingress.id
  }

  frontend_ip_configuration {
    name                 = "public"
    public_ip_address_id = azurerm_public_ip.gateway.id
  }

  frontend_port {
    name = "https"
    port = 443
  }

  # No version at the end, so a renewed certificate is picked up by itself.
  ssl_certificate {
    name                = "web"
    key_vault_secret_id = "${azurerm_key_vault.main.vault_uri}secrets/${var.certificate_name}"
  }

  backend_address_pool {
    name = "web"
  }

  probe {
    name                = "healthz"
    protocol            = "Https"
    host                = var.backend_host_name
    path                = "/healthz"
    interval            = 30
    timeout             = 30
    unhealthy_threshold = 3
  }

  backend_http_settings {
    name                  = "web-https"
    protocol              = "Https"
    port                  = 443
    host_name             = var.backend_host_name
    probe_name            = "healthz"
    cookie_based_affinity = "Disabled"
    request_timeout       = 30

    connection_draining {
      enabled           = true
      drain_timeout_sec = 60
    }
  }

  http_listener {
    name                           = "https"
    frontend_ip_configuration_name = "public"
    frontend_port_name             = "https"
    protocol                       = "Https"
    ssl_certificate_name           = "web"
  }

  request_routing_rule {
    name                       = "everything-to-web"
    priority                   = 100
    rule_type                  = "Basic"
    http_listener_name         = "https"
    backend_address_pool_name  = "web"
    backend_http_settings_name = "web-https"
  }

  depends_on = [azurerm_role_assignment.gateway_reads_certificate]
}

resource "azurerm_monitor_diagnostic_setting" "gateway" {
  name                       = "to-log-analytics"
  target_resource_id         = azurerm_application_gateway.main.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "ApplicationGatewayFirewallLog"
  }

  enabled_log {
    category = "ApplicationGatewayAccessLog"
  }
}

# ---------------------------------------------------------------------------
# Web tier: a scale set across three zones, with its own identity
# ---------------------------------------------------------------------------

resource "azurerm_linux_virtual_machine_scale_set" "web" {
  #checkov:skip=CKV_AZURE_97:Encryption at host has to be switched on for the subscription first. Then set encryption_at_host_enabled = true.
  name                            = "vmss-web"
  location                        = azurerm_resource_group.main.location
  resource_group_name             = azurerm_resource_group.main.name
  sku                             = "Standard_D2s_v5"
  instances                       = 2
  zones                           = ["1", "2", "3"]
  admin_username                  = "webadmin"
  disable_password_authentication = true
  secure_boot_enabled             = true
  vtpm_enabled                    = true
  upgrade_mode                    = "Rolling"
  custom_data                     = base64encode(var.web_cloud_init)

  admin_ssh_key {
    username   = "webadmin"
    public_key = var.admin_ssh_public_key
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
    disk_size_gb         = 64
  }

  identity {
    type = "SystemAssigned"
  }

  network_interface {
    name    = "nic-web"
    primary = true

    ip_configuration {
      name                                         = "internal"
      primary                                      = true
      subnet_id                                    = azurerm_subnet.web.id
      application_gateway_backend_address_pool_ids = [for pool in azurerm_application_gateway.main.backend_address_pool : pool.id]
    }
  }

  # A server that stops answering /healthz is replaced.
  extension {
    name                       = "health"
    publisher                  = "Microsoft.ManagedServices"
    type                       = "ApplicationHealthLinux"
    type_handler_version       = "1.0"
    auto_upgrade_minor_version = true
    settings = jsonencode({
      protocol    = "https"
      port        = 443
      requestPath = "/healthz"
    })
  }

  extension {
    name                       = "monitor-agent"
    publisher                  = "Microsoft.Azure.Monitor"
    type                       = "AzureMonitorLinuxAgent"
    type_handler_version       = "1.33"
    auto_upgrade_minor_version = true
  }

  automatic_instance_repair {
    enabled      = true
    grace_period = "PT30M"
  }

  automatic_os_upgrade_policy {
    automatic_os_upgrade_enabled = true
    automatic_rollback_enabled   = true
  }

  rolling_upgrade_policy {
    max_batch_instance_percent              = 50
    max_unhealthy_instance_percent          = 50
    max_unhealthy_upgraded_instance_percent = 50
    pause_time_between_batches              = "PT2M"
  }

  # Autoscale owns the count after the first apply.
  lifecycle {
    ignore_changes = [instances]
  }

  depends_on = [
    azurerm_subnet_network_security_group_association.web,
    azurerm_subnet_nat_gateway_association.web,
    azurerm_nat_gateway_public_ip_association.web,
  ]
}

resource "azurerm_role_assignment" "web_reads_secrets" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_virtual_machine_scale_set.web.identity[0].principal_id
}

resource "azurerm_monitor_autoscale_setting" "web" {
  name                = "autoscale-web"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  target_resource_id  = azurerm_linux_virtual_machine_scale_set.web.id

  profile {
    name = "cpu"

    capacity {
      minimum = 2
      default = 2
      maximum = 6
    }

    rule {
      metric_trigger {
        metric_name        = "Percentage CPU"
        metric_resource_id = azurerm_linux_virtual_machine_scale_set.web.id
        time_grain         = "PT1M"
        time_window        = "PT5M"
        time_aggregation   = "Average"
        statistic          = "Average"
        operator           = "GreaterThan"
        threshold          = 70
      }

      scale_action {
        direction = "Increase"
        type      = "ChangeCount"
        value     = 1
        cooldown  = "PT5M"
      }
    }

    rule {
      metric_trigger {
        metric_name        = "Percentage CPU"
        metric_resource_id = azurerm_linux_virtual_machine_scale_set.web.id
        time_grain         = "PT1M"
        time_window        = "PT10M"
        time_aggregation   = "Average"
        statistic          = "Average"
        operator           = "LessThan"
        threshold          = 30
      }

      scale_action {
        direction = "Decrease"
        type      = "ChangeCount"
        value     = 1
        cooldown  = "PT10M"
      }
    }
  }
}

resource "azurerm_monitor_data_collection_rule" "web" {
  name                = "dcr-web"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  kind                = "Linux"

  destinations {
    log_analytics {
      name                  = "workspace"
      workspace_resource_id = azurerm_log_analytics_workspace.main.id
    }
  }

  data_flow {
    streams      = ["Microsoft-Syslog"]
    destinations = ["workspace"]
  }

  data_sources {
    syslog {
      name           = "warnings-and-sign-ins"
      facility_names = ["auth", "authpriv", "daemon", "syslog"]
      log_levels     = ["Warning", "Error", "Critical", "Alert", "Emergency"]
      streams        = ["Microsoft-Syslog"]
    }
  }
}

resource "azurerm_monitor_data_collection_rule_association" "web" {
  name                    = "web-to-dcr"
  target_resource_id      = azurerm_linux_virtual_machine_scale_set.web.id
  data_collection_rule_id = azurerm_monitor_data_collection_rule.web.id
}

# ---------------------------------------------------------------------------
# Azure SQL: no public address, no SQL passwords, a copy in every zone
# ---------------------------------------------------------------------------

resource "azurerm_mssql_server" "main" {
  #checkov:skip=CKV_AZURE_24:Audit records go to Log Analytics, which keeps them for the days set on the workspace.
  #checkov:skip=CKV2_AZURE_2:Vulnerability assessment comes with Microsoft Defender for SQL, which is a paid plan of yours to choose.
  name                          = "sql-2tier-${var.name_suffix}"
  location                      = azurerm_resource_group.main.location
  resource_group_name           = azurerm_resource_group.main.name
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = false

  azuread_administrator {
    login_username              = var.sql_admin_group_name
    object_id                   = var.sql_admin_group_object_id
    azuread_authentication_only = true
  }
}

resource "azurerm_mssql_database" "app" {
  #checkov:skip=CKV_AZURE_224:The ledger is for data that must be proven unchanged. It cannot be turned off again, so it is not on by default.
  name                 = "sqldb-app"
  server_id            = azurerm_mssql_server.main.id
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

resource "azurerm_mssql_server_extended_auditing_policy" "main" {
  server_id              = azurerm_mssql_server.main.id
  log_monitoring_enabled = true
}

# Server-wide audit records arrive through the master database.
resource "azurerm_monitor_diagnostic_setting" "sql_audit" {
  name                       = "to-log-analytics"
  target_resource_id         = "${azurerm_mssql_server.main.id}/databases/master"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_log {
    category = "SQLSecurityAuditEvents"
  }

  depends_on = [azurerm_mssql_server_extended_auditing_policy.main]
}

resource "azurerm_private_dns_zone" "sql" {
  name                = "privatelink.database.windows.net"
  resource_group_name = azurerm_resource_group.main.name
}

resource "azurerm_private_dns_zone_virtual_network_link" "sql" {
  name                = "to-vnet-secure-2tier"
  private_dns_zone_id = azurerm_private_dns_zone.sql.id
  virtual_network_id  = azurerm_virtual_network.main.id
}

resource "azurerm_private_endpoint" "sql" {
  name                = "pe-sql-2tier"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  subnet_id           = azurerm_subnet.database.id

  private_service_connection {
    name                           = "to-sql"
    private_connection_resource_id = azurerm_mssql_server.main.id
    subresource_names              = ["sqlServer"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "sql"
    private_dns_zone_ids = [azurerm_private_dns_zone.sql.id]
  }

  depends_on = [azurerm_subnet_network_security_group_association.database]
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "azurerm_consumption_budget_resource_group" "main" {
  name              = "budget-secure-2tier"
  resource_group_id = azurerm_resource_group.main.id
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
# What you need next
# ---------------------------------------------------------------------------

output "gateway_public_ip" {
  description = "Point your DNS record here."
  value       = azurerm_public_ip.gateway.ip_address
}

output "key_vault_name" {
  description = "Import the TLS certificate into this vault."
  value       = azurerm_key_vault.main.name
}

output "sql_server_name" {
  description = "Connect to this name from the web tier. It resolves to the private address."
  value       = azurerm_mssql_server.main.fully_qualified_domain_name
}

output "web_identity_name" {
  description = "Create a database user with this name for the web tier."
  value       = azurerm_linux_virtual_machine_scale_set.web.name
}
