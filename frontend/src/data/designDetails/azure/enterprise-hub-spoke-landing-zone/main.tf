# Enterprise Hub-and-Spoke Landing Zone
#
# Everything in the diagram, as one Terraform root: a hub with Azure Firewall
# Premium, a VPN gateway and a DNS Private Resolver, two spokes that send all
# their traffic through the firewall, and a management group with its policies.
#
# The workloads are not here: each spoke is an empty subnet, ready for them.
# Read the "Deployment steps" on the page before you apply it. Moving your
# subscriptions into the management group is done by hand, on purpose.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
  }
}

# The hub's subscription. Version 5 of the provider registers nothing unless
# you list it.
provider "azurerm" {
  subscription_id = var.connectivity_subscription_id

  resource_providers_to_register = [
    "Microsoft.Consumption",
    "Microsoft.Insights",
    "Microsoft.Management",
    "Microsoft.Network",
    "Microsoft.OperationalInsights",
    "Microsoft.PolicyInsights",
    "Microsoft.Security",
  ]

  features {}
}

provider "azurerm" {
  alias           = "spoke_a"
  subscription_id = var.spoke_a_subscription_id

  resource_providers_to_register = [
    "Microsoft.Network",
    "Microsoft.PolicyInsights",
    "Microsoft.Security",
  ]

  features {}
}

provider "azurerm" {
  alias           = "spoke_b"
  subscription_id = var.spoke_b_subscription_id

  resource_providers_to_register = [
    "Microsoft.Network",
    "Microsoft.PolicyInsights",
    "Microsoft.Security",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "connectivity_subscription_id" {
  description = "The subscription that holds the hub."
  type        = string
}

variable "spoke_a_subscription_id" {
  description = "The subscription of workload A. To try the design out, give the same one three times."
  type        = string
}

variable "spoke_b_subscription_id" {
  description = "The subscription of workload B."
  type        = string
}

variable "location" {
  description = "A region with availability zones. The hub and both spokes are in it."
  type        = string
  default     = "eastus2"
}

variable "allowed_locations" {
  description = "The regions the policy lets anybody deploy to. The hub's own region has to be one of them."
  type        = list(string)
  default     = ["eastus2"]

  validation {
    condition     = contains(var.allowed_locations, var.location)
    error_message = "Add the region of the hub to allowed_locations, or the policy refuses the next change to it."
  }
}

variable "management_group_name" {
  description = "The ID of the management group to create. It has to be new in your tenant."
  type        = string
  default     = "mg-landing-zone"
}

variable "parent_management_group_id" {
  description = "The resource ID of the management group to create it under. Leave it out to use the root of the tenant."
  type        = string
  default     = null
}

variable "on_premises_ranges" {
  description = "The address ranges of your own network. They must not overlap 10.0.0.0/22, 10.1.0.0/22 or 10.2.0.0/22."
  type        = list(string)
  default     = ["192.168.0.0/16"]
}

variable "on_premises_vpn_address" {
  description = "The public address of the VPN device in your own network."
  type        = string
}

variable "vpn_shared_key" {
  description = "The key both ends of the VPN know. It ends up in the Terraform state, so keep the state in a locked place."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.vpn_shared_key) >= 32
    error_message = "Use at least 32 random characters."
  }
}

variable "allowed_internet_names" {
  description = "The sites the workloads may open. Everything else on the internet is refused."
  type        = list(string)
  default     = ["packages.microsoft.com", "azure.archive.ubuntu.com", "security.ubuntu.com"]
}

variable "intrusion_mode" {
  description = "What the firewall does with an attack it recognizes: Deny blocks it, Alert only logs it."
  type        = string
  default     = "Deny"

  validation {
    condition     = contains(["Alert", "Deny"], var.intrusion_mode)
    error_message = "Use Alert or Deny."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 1850
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

variable "budget_emails" {
  description = "Who hears about the budget."
  type        = list(string)
}

locals {
  hub_range     = "10.0.0.0/22"
  spoke_a_range = "10.1.0.0/22"
  spoke_b_range = "10.2.0.0/22"

  # The first free address of the resolver subnet. The spokes use it as their
  # DNS server, so it is fixed here and never changes by itself.
  resolver_address = "10.0.0.100"

  # Names of Azure services behind a private endpoint. Add the ones you use.
  private_link_zones = toset([
    "privatelink.blob.core.windows.net",
    "privatelink.database.windows.net",
    "privatelink.vaultcore.azure.net",
    "privatelink.azurewebsites.net",
  ])
}

# ---------------------------------------------------------------------------
# The rules for every subscription: a management group and its policies
# ---------------------------------------------------------------------------

# It starts empty. Moving a subscription under a new parent changes which
# policies and roles it inherits, so a person does that after a look.
resource "azurerm_management_group" "landing_zone" {
  name                       = var.management_group_name
  display_name               = "Landing zone"
  parent_management_group_id = var.parent_management_group_id
}

# The next four are built into Azure. The first two refuse a deployment.
resource "azurerm_management_group_policy_assignment" "allowed_locations" {
  name                 = "allowed-locations"
  display_name         = "Resources only in the regions we use"
  management_group_id  = azurerm_management_group.landing_zone.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/e56962a6-4747-49cd-b67b-bf8b01975c4c"

  parameters = jsonencode({
    listOfAllowedLocations = { value = var.allowed_locations }
  })
}

resource "azurerm_management_group_policy_assignment" "allowed_group_locations" {
  name                 = "allowed-rg-locations"
  display_name         = "Resource groups only in the regions we use"
  management_group_id  = azurerm_management_group.landing_zone.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/e765b5de-1225-4ba3-bd56-1ac6695af988"

  parameters = jsonencode({
    listOfAllowedLocations = { value = var.allowed_locations }
  })
}

# These two report and do not refuse: a subnet with no rule list, and a service
# that sends its logs nowhere.
resource "azurerm_management_group_policy_assignment" "subnets_need_rules" {
  name                 = "subnets-need-nsg"
  display_name         = "Every subnet has a network security group"
  management_group_id  = azurerm_management_group.landing_zone.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/e71308d3-144b-4262-b144-efdc3cc90517"
}

resource "azurerm_management_group_policy_assignment" "services_need_logs" {
  name                 = "services-need-logs"
  display_name         = "Services send their logs and metrics somewhere"
  management_group_id  = azurerm_management_group.landing_zone.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/7f89b1eb-583c-429a-8828-af049802c1d9"

  parameters = jsonencode({
    listOfResourceTypes = {
      value = [
        "Microsoft.Network/azureFirewalls",
        "Microsoft.Network/virtualNetworkGateways",
        "Microsoft.Network/applicationGateways",
        "Microsoft.KeyVault/vaults",
        "Microsoft.Sql/servers/databases",
      ]
    }
  })
}

# ---------------------------------------------------------------------------
# The hub network: a subnet each for the firewall, the gateway and DNS
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "hub" {
  name     = "rg-hub"
  location = var.location
}

resource "azurerm_virtual_network" "hub" {
  name                = "vnet-hub"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  address_space       = [local.hub_range]
}

# Azure asks for these two names exactly.
resource "azurerm_subnet" "firewall" {
  #checkov:skip=CKV2_AZURE_31:The firewall's own subnet works without a network security group. The firewall is the filter here.
  name                 = "AzureFirewallSubnet"
  resource_group_name  = azurerm_resource_group.hub.name
  virtual_network_name = azurerm_virtual_network.hub.name
  address_prefixes     = ["10.0.0.0/26"]
}

resource "azurerm_subnet" "gateway" {
  #checkov:skip=CKV2_AZURE_31:Azure does not support a network security group on the gateway subnet.
  name                 = "GatewaySubnet"
  resource_group_name  = azurerm_resource_group.hub.name
  virtual_network_name = azurerm_virtual_network.hub.name
  address_prefixes     = ["10.0.0.64/27"]
}

resource "azurerm_subnet" "resolver" {
  name                            = "snet-dns-inbound"
  resource_group_name             = azurerm_resource_group.hub.name
  virtual_network_name            = azurerm_virtual_network.hub.name
  address_prefixes                = ["10.0.0.96/28"]
  default_outbound_access_enabled = false

  delegation {
    name = "dns-resolver"

    service_delegation {
      name    = "Microsoft.Network/dnsResolvers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

# No rule of its own. The rules Azure puts in every list let in the connected
# networks and refuse the internet, which is what DNS needs.
resource "azurerm_network_security_group" "resolver" {
  name                = "nsg-dns-inbound"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
}

resource "azurerm_subnet_network_security_group_association" "resolver" {
  subnet_id                 = azurerm_subnet.resolver.id
  network_security_group_id = azurerm_network_security_group.resolver.id
}

# ---------------------------------------------------------------------------
# Logs: one workspace for the firewall and the gateway
# ---------------------------------------------------------------------------

resource "azurerm_log_analytics_workspace" "hub" {
  name                = "log-hub"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

# ---------------------------------------------------------------------------
# Azure Firewall Premium: the one place where traffic crosses a boundary
# ---------------------------------------------------------------------------

resource "azurerm_public_ip" "firewall" {
  name                = "pip-firewall"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
}

# TLS inspection is not switched on: it needs a certificate authority of yours
# that every server trusts. Without it the firewall sees the name of an HTTPS
# site and not what is said to it.
resource "azurerm_firewall_policy" "hub" {
  name                     = "afwp-hub"
  location                 = azurerm_resource_group.hub.location
  resource_group_name      = azurerm_resource_group.hub.name
  sku                      = "Premium"
  threat_intelligence_mode = "Deny"

  intrusion_detection {
    mode = var.intrusion_mode
  }
}

# What is not allowed here is refused. That is the firewall's own rule.
resource "azurerm_firewall_policy_rule_collection_group" "hub" {
  name               = "landing-zone"
  firewall_policy_id = azurerm_firewall_policy.hub.id
  priority           = 200

  network_rule_collection {
    name     = "private-networks"
    priority = 100
    action   = "Allow"

    rule {
      name                  = "on-premises-to-spokes"
      protocols             = ["TCP"]
      source_addresses      = var.on_premises_ranges
      destination_addresses = [local.spoke_a_range, local.spoke_b_range]
      destination_ports     = ["443"]
    }

    rule {
      name                  = "between-spokes"
      protocols             = ["TCP"]
      source_addresses      = [local.spoke_a_range, local.spoke_b_range]
      destination_addresses = [local.spoke_a_range, local.spoke_b_range]
      destination_ports     = ["443"]
    }
  }

  application_rule_collection {
    name     = "internet"
    priority = 200
    action   = "Allow"

    rule {
      name              = "named-sites"
      source_addresses  = [local.spoke_a_range, local.spoke_b_range]
      destination_fqdns = var.allowed_internet_names

      protocols {
        type = "Https"
        port = 443
      }

      protocols {
        type = "Http"
        port = 80
      }
    }

    rule {
      name                  = "windows-update"
      source_addresses      = [local.spoke_a_range, local.spoke_b_range]
      destination_fqdn_tags = ["WindowsUpdate"]

      protocols {
        type = "Https"
        port = 443
      }

      protocols {
        type = "Http"
        port = 80
      }
    }
  }
}

# No zones here: Azure spreads a new firewall over the zones by itself.
resource "azurerm_firewall" "hub" {
  #checkov:skip=CKV_AZURE_216:The policy above sets threat intelligence to Deny. A firewall with a policy takes the setting from there.
  name                = "afw-hub"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  sku_name            = "AZFW_VNet"
  sku_tier            = "Premium"
  firewall_policy_id  = azurerm_firewall_policy.hub.id

  ip_configuration {
    name                 = "public"
    subnet_id            = azurerm_subnet.firewall.id
    public_ip_address_id = azurerm_public_ip.firewall.id
  }
}

resource "azurerm_monitor_diagnostic_setting" "firewall" {
  name                           = "to-log-analytics"
  target_resource_id             = azurerm_firewall.hub.id
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.hub.id
  log_analytics_destination_type = "Dedicated"

  enabled_log {
    category = "AZFWNetworkRule"
  }

  enabled_log {
    category = "AZFWApplicationRule"
  }

  enabled_log {
    category = "AZFWIdpsSignature"
  }

  enabled_log {
    category = "AZFWThreatIntel"
  }

  enabled_metric {
    category = "AllMetrics"
  }
}

# ---------------------------------------------------------------------------
# The way in from your own network: a VPN gateway with two active halves
# ---------------------------------------------------------------------------

resource "azurerm_public_ip" "gateway" {
  count = 2

  name                = "pip-gateway-${count.index + 1}"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
}

# With ExpressRoute this block is shorter: type = "ExpressRoute", an ErGw sku,
# one ip_configuration with no public address, and nothing else. The connection
# below then names your circuit in place of the VPN device and its key.
resource "azurerm_virtual_network_gateway" "hub" {
  name                = "vpng-hub"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  type                = "Vpn"
  vpn_type            = "RouteBased"
  sku                 = "VpnGw1AZ"
  generation          = "Generation1"
  active_active       = true

  ip_configuration {
    name                          = "first"
    subnet_id                     = azurerm_subnet.gateway.id
    public_ip_address_id          = azurerm_public_ip.gateway[0].id
    private_ip_address_allocation = "Dynamic"
  }

  ip_configuration {
    name                          = "second"
    subnet_id                     = azurerm_subnet.gateway.id
    public_ip_address_id          = azurerm_public_ip.gateway[1].id
    private_ip_address_allocation = "Dynamic"
  }
}

resource "azurerm_local_network_gateway" "on_premises" {
  name                = "lgw-on-premises"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  gateway_address     = var.on_premises_vpn_address
  address_space       = var.on_premises_ranges
}

# Your VPN device has to offer exactly these algorithms.
resource "azurerm_virtual_network_gateway_connection" "on_premises" {
  name                       = "cn-on-premises"
  location                   = azurerm_resource_group.hub.location
  resource_group_name        = azurerm_resource_group.hub.name
  type                       = "IPsec"
  virtual_network_gateway_id = azurerm_virtual_network_gateway.hub.id
  local_network_gateway_id   = azurerm_local_network_gateway.on_premises.id
  shared_key                 = var.vpn_shared_key

  ipsec_policy {
    ike_encryption   = "AES256"
    ike_integrity    = "SHA384"
    dh_group         = "ECP384"
    ipsec_encryption = "GCMAES256"
    ipsec_integrity  = "GCMAES256"
    pfs_group        = "ECP384"
  }
}

resource "azurerm_monitor_diagnostic_setting" "gateway" {
  name                       = "to-log-analytics"
  target_resource_id         = azurerm_virtual_network_gateway.hub.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.hub.id

  enabled_log {
    category = "GatewayDiagnosticLog"
  }

  enabled_log {
    category = "TunnelDiagnosticLog"
  }

  enabled_log {
    category = "RouteDiagnosticLog"
  }

  enabled_metric {
    category = "AllMetrics"
  }
}

# Without this table, traffic from your own network would go from the gateway
# straight to a spoke. Azure makes a route for each spoke's exact range, and a
# wider one does not win over it, so each spoke has a route of its own here.
resource "azurerm_route_table" "gateway" {
  name                          = "rt-gateway"
  location                      = azurerm_resource_group.hub.location
  resource_group_name           = azurerm_resource_group.hub.name
  bgp_route_propagation_enabled = true

  route {
    name                   = "spoke-a-through-firewall"
    address_prefix         = local.spoke_a_range
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = azurerm_firewall.hub.ip_configuration[0].private_ip_address
  }

  route {
    name                   = "spoke-b-through-firewall"
    address_prefix         = local.spoke_b_range
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = azurerm_firewall.hub.ip_configuration[0].private_ip_address
  }
}

resource "azurerm_subnet_route_table_association" "gateway" {
  subnet_id      = azurerm_subnet.gateway.id
  route_table_id = azurerm_route_table.gateway.id

  depends_on = [azurerm_virtual_network_gateway.hub]
}

# ---------------------------------------------------------------------------
# Names: one resolver, and the private zones it answers from
# ---------------------------------------------------------------------------

resource "azurerm_private_dns_resolver" "hub" {
  name                = "dnspr-hub"
  location            = azurerm_resource_group.hub.location
  resource_group_name = azurerm_resource_group.hub.name
  virtual_network_id  = azurerm_virtual_network.hub.id
}

resource "azurerm_private_dns_resolver_inbound_endpoint" "hub" {
  name                    = "inbound"
  location                = azurerm_resource_group.hub.location
  private_dns_resolver_id = azurerm_private_dns_resolver.hub.id

  ip_configurations {
    subnet_id                    = azurerm_subnet.resolver.id
    private_ip_allocation_method = "Static"
    private_ip_address           = local.resolver_address
  }
}

resource "azurerm_private_dns_zone" "private_link" {
  for_each = local.private_link_zones

  name                = each.value
  resource_group_name = azurerm_resource_group.hub.name
}

# Linked to the hub only. The spokes ask the resolver, and it looks here.
resource "azurerm_private_dns_zone_virtual_network_link" "hub" {
  for_each = azurerm_private_dns_zone.private_link

  name                = "to-vnet-hub"
  private_dns_zone_id = each.value.id
  virtual_network_id  = azurerm_virtual_network.hub.id
}

# ---------------------------------------------------------------------------
# Spoke A: a network of its own, in the subscription of workload A
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "spoke_a" {
  provider = azurerm.spoke_a

  name     = "rg-spoke-a"
  location = var.location
}

resource "azurerm_virtual_network" "spoke_a" {
  #checkov:skip=CKV_AZURE_182:One DNS address is enough. The resolver behind it runs in every availability zone.
  #checkov:skip=CKV_AZURE_183:The address is private and in the hub, one peering away. The scanner looks for it inside this network.
  provider = azurerm.spoke_a

  name                = "vnet-spoke-a"
  location            = azurerm_resource_group.spoke_a.location
  resource_group_name = azurerm_resource_group.spoke_a.name
  address_space       = [local.spoke_a_range]
  dns_servers         = [local.resolver_address]
}

resource "azurerm_subnet" "workload_a" {
  provider = azurerm.spoke_a

  name                              = "snet-workload"
  resource_group_name               = azurerm_resource_group.spoke_a.name
  virtual_network_name              = azurerm_virtual_network.spoke_a.name
  address_prefixes                  = ["10.1.0.0/24"]
  default_outbound_access_enabled   = false
  private_endpoint_network_policies = "Enabled"
}

resource "azurerm_network_security_group" "workload_a" {
  provider = azurerm.spoke_a

  name                = "nsg-workload-a"
  location            = azurerm_resource_group.spoke_a.location
  resource_group_name = azurerm_resource_group.spoke_a.name

  security_rule {
    name                       = "allow-https-from-private-networks"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefixes    = concat(var.on_premises_ranges, [local.spoke_a_range, local.spoke_b_range])
    destination_port_range     = "443"
    destination_address_prefix = "10.1.0.0/24"
  }

  security_rule {
    name                       = "allow-load-balancer-checks"
    priority                   = 110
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

resource "azurerm_subnet_network_security_group_association" "workload_a" {
  provider = azurerm.spoke_a

  subnet_id                 = azurerm_subnet.workload_a.id
  network_security_group_id = azurerm_network_security_group.workload_a.id
}

# Everything that leaves the spoke goes to the firewall. Routes from the
# gateway are switched off, or they would be more exact and go around it.
resource "azurerm_route_table" "workload_a" {
  provider = azurerm.spoke_a

  name                          = "rt-workload-a"
  location                      = azurerm_resource_group.spoke_a.location
  resource_group_name           = azurerm_resource_group.spoke_a.name
  bgp_route_propagation_enabled = false

  route {
    name                   = "everything-through-firewall"
    address_prefix         = "0.0.0.0/0"
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = azurerm_firewall.hub.ip_configuration[0].private_ip_address
  }
}

resource "azurerm_subnet_route_table_association" "workload_a" {
  provider = azurerm.spoke_a

  subnet_id      = azurerm_subnet.workload_a.id
  route_table_id = azurerm_route_table.workload_a.id
}

# A peering has two halves, one from each side.
resource "azurerm_virtual_network_peering" "hub_to_spoke_a" {
  name                      = "to-spoke-a"
  resource_group_name       = azurerm_resource_group.hub.name
  virtual_network_name      = azurerm_virtual_network.hub.name
  remote_virtual_network_id = azurerm_virtual_network.spoke_a.id
  allow_gateway_transit     = true

  depends_on = [azurerm_virtual_network_gateway.hub]
}

resource "azurerm_virtual_network_peering" "spoke_a_to_hub" {
  provider = azurerm.spoke_a

  name                      = "to-hub"
  resource_group_name       = azurerm_resource_group.spoke_a.name
  virtual_network_name      = azurerm_virtual_network.spoke_a.name
  remote_virtual_network_id = azurerm_virtual_network.hub.id
  allow_forwarded_traffic   = true
  use_remote_gateways       = true

  depends_on = [azurerm_virtual_network_peering.hub_to_spoke_a]
}

# ---------------------------------------------------------------------------
# Spoke B: a network of its own, in the subscription of workload B
# ---------------------------------------------------------------------------

resource "azurerm_resource_group" "spoke_b" {
  provider = azurerm.spoke_b

  name     = "rg-spoke-b"
  location = var.location
}

resource "azurerm_virtual_network" "spoke_b" {
  #checkov:skip=CKV_AZURE_182:One DNS address is enough. The resolver behind it runs in every availability zone.
  #checkov:skip=CKV_AZURE_183:The address is private and in the hub, one peering away. The scanner looks for it inside this network.
  provider = azurerm.spoke_b

  name                = "vnet-spoke-b"
  location            = azurerm_resource_group.spoke_b.location
  resource_group_name = azurerm_resource_group.spoke_b.name
  address_space       = [local.spoke_b_range]
  dns_servers         = [local.resolver_address]
}

resource "azurerm_subnet" "workload_b" {
  provider = azurerm.spoke_b

  name                              = "snet-workload"
  resource_group_name               = azurerm_resource_group.spoke_b.name
  virtual_network_name              = azurerm_virtual_network.spoke_b.name
  address_prefixes                  = ["10.2.0.0/24"]
  default_outbound_access_enabled   = false
  private_endpoint_network_policies = "Enabled"
}

resource "azurerm_network_security_group" "workload_b" {
  provider = azurerm.spoke_b

  name                = "nsg-workload-b"
  location            = azurerm_resource_group.spoke_b.location
  resource_group_name = azurerm_resource_group.spoke_b.name

  security_rule {
    name                       = "allow-https-from-private-networks"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    source_address_prefixes    = concat(var.on_premises_ranges, [local.spoke_a_range, local.spoke_b_range])
    destination_port_range     = "443"
    destination_address_prefix = "10.2.0.0/24"
  }

  security_rule {
    name                       = "allow-load-balancer-checks"
    priority                   = 110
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

resource "azurerm_subnet_network_security_group_association" "workload_b" {
  provider = azurerm.spoke_b

  subnet_id                 = azurerm_subnet.workload_b.id
  network_security_group_id = azurerm_network_security_group.workload_b.id
}

# Everything that leaves the spoke goes to the firewall. Routes from the
# gateway are switched off, or they would be more exact and go around it.
resource "azurerm_route_table" "workload_b" {
  provider = azurerm.spoke_b

  name                          = "rt-workload-b"
  location                      = azurerm_resource_group.spoke_b.location
  resource_group_name           = azurerm_resource_group.spoke_b.name
  bgp_route_propagation_enabled = false

  route {
    name                   = "everything-through-firewall"
    address_prefix         = "0.0.0.0/0"
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = azurerm_firewall.hub.ip_configuration[0].private_ip_address
  }
}

resource "azurerm_subnet_route_table_association" "workload_b" {
  provider = azurerm.spoke_b

  subnet_id      = azurerm_subnet.workload_b.id
  route_table_id = azurerm_route_table.workload_b.id
}

# A peering has two halves, one from each side.
resource "azurerm_virtual_network_peering" "hub_to_spoke_b" {
  name                      = "to-spoke-b"
  resource_group_name       = azurerm_resource_group.hub.name
  virtual_network_name      = azurerm_virtual_network.hub.name
  remote_virtual_network_id = azurerm_virtual_network.spoke_b.id
  allow_gateway_transit     = true

  depends_on = [azurerm_virtual_network_gateway.hub]
}

resource "azurerm_virtual_network_peering" "spoke_b_to_hub" {
  provider = azurerm.spoke_b

  name                      = "to-hub"
  resource_group_name       = azurerm_resource_group.spoke_b.name
  virtual_network_name      = azurerm_virtual_network.spoke_b.name
  remote_virtual_network_id = azurerm_virtual_network.hub.id
  allow_forwarded_traffic   = true
  use_remote_gateways       = true

  depends_on = [azurerm_virtual_network_peering.hub_to_spoke_b]
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "azurerm_consumption_budget_resource_group" "hub" {
  name              = "budget-hub"
  resource_group_id = azurerm_resource_group.hub.id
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

output "vpn_public_addresses" {
  description = "The two addresses your VPN device connects to."
  value       = azurerm_public_ip.gateway[*].ip_address
}

output "dns_server_address" {
  description = "Forward the privatelink names from your own DNS servers to this address."
  value       = local.resolver_address
}

output "management_group_id" {
  description = "Move the three subscriptions into this management group."
  value       = azurerm_management_group.landing_zone.id
}

output "workload_subnet_ids" {
  description = "Where each team puts its workload."
  value = {
    a = azurerm_subnet.workload_a.id
    b = azurerm_subnet.workload_b.id
  }
}
