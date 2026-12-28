# Hybrid Connectivity
#
# The AWS side of the diagram, as one Terraform root: a transit gateway with a
# route table for each kind of traffic, three VPCs, a Direct Connect gateway, a
# Site-to-Site VPN as the backup, and Route 53 VPC Resolver endpoints for names
# in both directions.
#
# What it does not build is the Direct Connect line itself. A person orders the
# two connections, because that means choosing two buildings, sending a letter
# to each of them and waiting for a cable. Their IDs then go into
# direct_connect_circuits, and a second apply puts a virtual interface on each.
# Until then the VPN carries all the traffic.
#
# The router in your data center is yours to set up. So are the workloads.

terraform {
  required_version = ">= 1.9"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project = "hybrid-connectivity"
    }
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "region" {
  description = "The region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that tell this network from another one in the same account."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "vpc_cidrs" {
  description = "One address range for each VPC, as a /20. None may overlap with another or with your own network."
  type = object({
    production    = string
    nonproduction = string
    shared        = string
  })
  default = {
    production    = "10.64.0.0/20"
    nonproduction = "10.64.16.0/20"
    shared        = "10.64.32.0/20"
  }

  validation {
    condition     = alltrue([for cidr in values(var.vpc_cidrs) : can(cidrhost(cidr, 0)) && endswith(cidr, "/20")])
    error_message = "Write each range as an IPv4 /20, such as 10.64.0.0/20."
  }
}

variable "availability_zones" {
  description = "Two zones of the region. Change them when you change the region."
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]

  validation {
    condition     = length(distinct(var.availability_zones)) == 2 && length(var.availability_zones) == 2
    error_message = "Name two different availability zones."
  }
}

variable "on_premises_cidrs" {
  description = "The address ranges in your data center that AWS has to reach."
  type        = list(string)

  validation {
    condition     = length(var.on_premises_cidrs) > 0 && alltrue([for cidr in var.on_premises_cidrs : can(cidrhost(cidr, 0))])
    error_message = "Name at least one range, such as 10.0.0.0/16."
  }
}

variable "customer_router_public_ip" {
  description = "The public IPv4 address of your router, where the VPN tunnels end."
  type        = string

  validation {
    condition     = can(cidrhost("${var.customer_router_public_ip}/32", 0))
    error_message = "Use one IPv4 address, such as 203.0.113.10."
  }
}

variable "customer_asn" {
  description = "The BGP number of your router. It has to differ from the two numbers on the AWS side, 64512 and 64513."
  type        = number
  default     = 65000

  validation {
    condition     = var.customer_asn >= 1 && var.customer_asn <= 2147483646 && !contains([64512, 64513], var.customer_asn)
    error_message = "Use a number from 1 to 2147483646, and not 64512 or 64513."
  }
}

variable "direct_connect_circuits" {
  description = "Leave empty for the first apply. Fill in once your two connections are up: a name of your choice for each, its ID, a VLAN number, and the two addresses of its BGP session."
  type = map(object({
    connection_id    = string
    vlan             = number
    amazon_address   = string
    customer_address = string
  }))
  default = {}

  validation {
    condition     = alltrue([for circuit in values(var.direct_connect_circuits) : startswith(circuit.connection_id, "dxcon-")])
    error_message = "The ID of a connection starts with dxcon-."
  }
}

variable "corporate_domain" {
  description = "The domain your Active Directory DNS servers answer for."
  type        = string
  default     = "corp.example.com"
}

variable "corporate_dns_ips" {
  description = "The private addresses of those DNS servers."
  type        = list(string)

  validation {
    condition     = length(var.corporate_dns_ips) > 0 && alltrue([for ip in var.corporate_dns_ips : can(cidrhost("${ip}/32", 0))])
    error_message = "Name at least one IPv4 address, such as 10.0.0.53."
  }
}

variable "aws_domain" {
  description = "The private domain for names of your workloads in AWS."
  type        = string
  default     = "aws.example.com"
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. Lower it when you order smaller lines."
  type        = number
  default     = 4700
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.budget_email))
    error_message = "Use one email address."
  }
}

locals {
  name = "hybrid-${var.name_suffix}"

  # In each VPC, two subnets for workloads and two small ones that hold only
  # the network interfaces of the transit gateway, in two availability zones.
  subnets = merge([
    for vpc, cidr in var.vpc_cidrs : {
      for zone in [0, 1] : "${vpc}-${zone}" => {
        vpc             = vpc
        zone            = var.availability_zones[zone]
        workload_cidr   = cidrsubnet(cidr, 4, zone)
        attachment_cidr = cidrsubnet(cidr, 8, 240 + zone)
      }
    }
  ]...)

  # Who may talk to whom. Production and non-production meet the shared VPC and
  # the data center, and never each other.
  vpc_peers = {
    production    = ["shared"]
    nonproduction = ["shared"]
    shared        = ["production", "nonproduction"]
  }

  # One line for each VPC and each range it may reach.
  vpc_routes = merge([
    for vpc, peers in local.vpc_peers : {
      for cidr in concat([for peer in peers : var.vpc_cidrs[peer]], var.on_premises_cidrs) :
      "${vpc} to ${cidr}" => { vpc = vpc, cidr = cidr }
    }
  ]...)

  # One line for each route table and each VPC whose range it learns.
  vpc_propagations = merge([
    for table, peers in merge(local.vpc_peers, { hybrid = keys(var.vpc_cidrs) }) : {
      for vpc in peers : "${table} learns ${vpc}" => { table = table, vpc = vpc }
    }
  ]...)
}

# ---------------------------------------------------------------------------
# Three VPCs, with no way to or from the internet
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# Flow logs need a place to keep them, and this design has none. Turn them on at
# the transit gateway, which sees everything that crosses the hub.
# trivy:ignore:AWS-0178
resource "aws_vpc" "main" {
  #checkov:skip=CKV2_AWS_11:Flow logs need a place to keep them, and this design has none. Turn them on at the transit gateway, which sees everything that crosses the hub.
  for_each = var.vpc_cidrs

  cidr_block           = each.value
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = { Name = "${local.name}-${each.key}" }
}

# The group every VPC starts with lets its members talk freely. This empties it.
resource "aws_default_security_group" "main" {
  for_each = var.vpc_cidrs

  vpc_id = aws_vpc.main[each.key].id
}

resource "aws_subnet" "workloads" {
  for_each = local.subnets

  vpc_id            = aws_vpc.main[each.value.vpc].id
  availability_zone = each.value.zone
  cidr_block        = each.value.workload_cidr

  tags = { Name = "${local.name}-${each.key}-workloads" }
}

resource "aws_subnet" "attachment" {
  for_each = local.subnets

  vpc_id            = aws_vpc.main[each.value.vpc].id
  availability_zone = each.value.zone
  cidr_block        = each.value.attachment_cidr

  tags = { Name = "${local.name}-${each.key}-attachment" }
}

resource "aws_route_table" "workloads" {
  for_each = aws_vpc.main

  vpc_id = each.value.id

  tags = { Name = "${local.name}-${each.key}-workloads" }
}

resource "aws_route_table_association" "workloads" {
  for_each = local.subnets

  subnet_id      = aws_subnet.workloads[each.key].id
  route_table_id = aws_route_table.workloads[each.value.vpc].id
}

resource "aws_route" "to_the_hub" {
  for_each = local.vpc_routes

  route_table_id         = aws_route_table.workloads[each.value.vpc].id
  destination_cidr_block = each.value.cidr
  transit_gateway_id     = aws_ec2_transit_gateway.main.id

  depends_on = [aws_ec2_transit_gateway_vpc_attachment.main]
}

# ---------------------------------------------------------------------------
# AWS Transit Gateway: one hub, and four route tables that keep things apart
# ---------------------------------------------------------------------------

# The shared default route table is off, so nothing is connected by accident.
resource "aws_ec2_transit_gateway" "main" {
  description                     = "Joins the VPCs and the data center"
  amazon_side_asn                 = 64513
  auto_accept_shared_attachments  = "disable"
  default_route_table_association = "disable"
  default_route_table_propagation = "disable"

  tags = { Name = local.name }
}

resource "aws_ec2_transit_gateway_vpc_attachment" "main" {
  for_each = aws_vpc.main

  transit_gateway_id = aws_ec2_transit_gateway.main.id
  vpc_id             = each.value.id
  subnet_ids         = [for key, subnet in local.subnets : aws_subnet.attachment[key].id if subnet.vpc == each.key]

  transit_gateway_default_route_table_association = false
  transit_gateway_default_route_table_propagation = false

  tags = { Name = "${local.name}-${each.key}" }
}

# A route table says where traffic that comes in from an attachment may go.
resource "aws_ec2_transit_gateway_route_table" "main" {
  for_each = toset(["production", "nonproduction", "shared", "hybrid"])

  transit_gateway_id = aws_ec2_transit_gateway.main.id

  tags = { Name = "${local.name}-${each.key}" }
}

resource "aws_ec2_transit_gateway_route_table_association" "vpc" {
  for_each = aws_ec2_transit_gateway_vpc_attachment.main

  transit_gateway_attachment_id  = each.value.id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main[each.key].id
}

resource "aws_ec2_transit_gateway_route_table_propagation" "vpc" {
  for_each = local.vpc_propagations

  transit_gateway_attachment_id  = aws_ec2_transit_gateway_vpc_attachment.main[each.value.vpc].id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main[each.value.table].id
}

# ---------------------------------------------------------------------------
# AWS Direct Connect: the gateway now, a virtual interface for each line later
# ---------------------------------------------------------------------------

resource "aws_dx_gateway" "main" {
  name            = local.name
  amazon_side_asn = "64512"
}

# These ranges are what your router hears over Direct Connect. They are the
# same as over the VPN. One wider range here would make the VPN routes the more
# exact ones, and your router would then send its traffic over the VPN.
resource "aws_dx_gateway_association" "transit" {
  dx_gateway_id         = aws_dx_gateway.main.id
  associated_gateway_id = aws_ec2_transit_gateway.main.id
  allowed_prefixes      = values(var.vpc_cidrs)
}

resource "aws_ec2_transit_gateway_route_table_association" "direct_connect" {
  transit_gateway_attachment_id  = aws_dx_gateway_association.transit.transit_gateway_attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main["hybrid"].id
}

# When both paths offer the same range, the transit gateway takes the one it
# learned from Direct Connect.
resource "aws_ec2_transit_gateway_route_table_propagation" "direct_connect" {
  for_each = var.vpc_cidrs

  transit_gateway_attachment_id  = aws_dx_gateway_association.transit.transit_gateway_attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main[each.key].id
}

# No BGP password is named here, so that none is in your code. The one in use is
# in the router configuration that the Direct Connect console lets you download.
# Terraform reads it into its state too, so keep the state closed.
resource "aws_dx_transit_virtual_interface" "main" {
  for_each = var.direct_connect_circuits

  name             = "${local.name}-${each.key}"
  connection_id    = each.value.connection_id
  dx_gateway_id    = aws_dx_gateway.main.id
  vlan             = each.value.vlan
  address_family   = "ipv4"
  bgp_asn          = var.customer_asn
  amazon_address   = each.value.amazon_address
  customer_address = each.value.customer_address
}

# ---------------------------------------------------------------------------
# AWS Site-to-Site VPN: the backup, up all the time
# ---------------------------------------------------------------------------

resource "aws_customer_gateway" "main" {
  bgp_asn    = var.customer_asn
  ip_address = var.customer_router_public_ip
  type       = "ipsec.1"

  tags = { Name = local.name }
}

# Two tunnels of up to 1.25 Gbps each. The pre-shared keys are made by AWS and
# kept in AWS Secrets Manager, so they are not in the Terraform state.
resource "aws_vpn_connection" "backup" {
  customer_gateway_id   = aws_customer_gateway.main.id
  transit_gateway_id    = aws_ec2_transit_gateway.main.id
  type                  = "ipsec.1"
  static_routes_only    = false
  preshared_key_storage = "SecretsManager"

  # Only the newer key exchange and AES-256, so an old setting on the router
  # shows itself on the first day.
  tunnel1_ike_versions                 = ["ikev2"]
  tunnel1_phase1_encryption_algorithms = ["AES256-GCM-16"]
  tunnel1_phase2_encryption_algorithms = ["AES256-GCM-16"]
  tunnel2_ike_versions                 = ["ikev2"]
  tunnel2_phase1_encryption_algorithms = ["AES256-GCM-16"]
  tunnel2_phase2_encryption_algorithms = ["AES256-GCM-16"]

  tags = { Name = "${local.name}-backup" }
}

resource "aws_ec2_transit_gateway_route_table_association" "vpn" {
  transit_gateway_attachment_id  = aws_vpn_connection.backup.transit_gateway_attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main["hybrid"].id
}

resource "aws_ec2_transit_gateway_route_table_propagation" "vpn" {
  for_each = var.vpc_cidrs

  transit_gateway_attachment_id  = aws_vpn_connection.backup.transit_gateway_attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.main[each.key].id
}

# ---------------------------------------------------------------------------
# Route 53 VPC Resolver: names in both directions
# ---------------------------------------------------------------------------

resource "aws_security_group" "dns_in" {
  #checkov:skip=CKV2_AWS_5:The inbound resolver endpoint below uses it. The rule doesn't know that kind of resource.
  name        = "${local.name}-dns-in"
  description = "DNS questions from the data center"
  vpc_id      = aws_vpc.main["shared"].id

  tags = { Name = "${local.name}-dns-in" }
}

resource "aws_vpc_security_group_ingress_rule" "dns_in" {
  for_each = {
    for pair in setproduct(["tcp", "udp"], var.on_premises_cidrs) : "${pair[0]} from ${pair[1]}" => { protocol = pair[0], cidr = pair[1] }
  }

  security_group_id = aws_security_group.dns_in.id
  description       = "DNS from the data center"
  ip_protocol       = each.value.protocol
  from_port         = 53
  to_port           = 53
  cidr_ipv4         = each.value.cidr
}

resource "aws_security_group" "dns_out" {
  #checkov:skip=CKV2_AWS_5:The outbound resolver endpoint below uses it. The rule doesn't know that kind of resource.
  name        = "${local.name}-dns-out"
  description = "DNS questions to the data center"
  vpc_id      = aws_vpc.main["shared"].id

  tags = { Name = "${local.name}-dns-out" }
}

resource "aws_vpc_security_group_egress_rule" "dns_out" {
  for_each = {
    for pair in setproduct(["tcp", "udp"], var.corporate_dns_ips) : "${pair[0]} to ${pair[1]}" => { protocol = pair[0], ip = pair[1] }
  }

  security_group_id = aws_security_group.dns_out.id
  description       = "DNS to one Active Directory server"
  ip_protocol       = each.value.protocol
  from_port         = 53
  to_port           = 53
  cidr_ipv4         = "${each.value.ip}/32"
}

# Your DNS servers send questions about AWS names here. The addresses are fixed,
# so you can write them into the forwarders of Active Directory.
resource "aws_route53_resolver_endpoint" "inbound" {
  name                   = "${local.name}-inbound"
  direction              = "INBOUND"
  resolver_endpoint_type = "IPV4"
  protocols              = ["Do53"]
  security_group_ids     = [aws_security_group.dns_in.id]

  dynamic "ip_address" {
    for_each = { for key, subnet in local.subnets : key => subnet if subnet.vpc == "shared" }

    content {
      subnet_id = aws_subnet.workloads[ip_address.key].id
      ip        = cidrhost(ip_address.value.workload_cidr, 10)
    }
  }
}

# Questions about the corporate domain leave through here.
resource "aws_route53_resolver_endpoint" "outbound" {
  name                   = "${local.name}-outbound"
  direction              = "OUTBOUND"
  resolver_endpoint_type = "IPV4"
  protocols              = ["Do53"]
  security_group_ids     = [aws_security_group.dns_out.id]

  dynamic "ip_address" {
    for_each = { for key, subnet in local.subnets : key => subnet if subnet.vpc == "shared" }

    content {
      subnet_id = aws_subnet.workloads[ip_address.key].id
      ip        = cidrhost(ip_address.value.workload_cidr, 11)
    }
  }
}

resource "aws_route53_resolver_rule" "corporate" {
  name                 = "${local.name}-corporate"
  domain_name          = var.corporate_domain
  rule_type            = "FORWARD"
  resolver_endpoint_id = aws_route53_resolver_endpoint.outbound.id

  dynamic "target_ip" {
    for_each = var.corporate_dns_ips

    content {
      ip = target_ip.value
    }
  }
}

# All three VPCs share the endpoints in the shared VPC.
resource "aws_route53_resolver_rule_association" "corporate" {
  for_each = aws_vpc.main

  resolver_rule_id = aws_route53_resolver_rule.corporate.id
  vpc_id           = each.value.id
}

resource "aws_route53_zone" "private" {
  #checkov:skip=CKV2_AWS_38:The zone is private. DNSSEC signing is for public zones.
  #checkov:skip=CKV2_AWS_39:The zone is private. To record questions, turn on VPC Resolver query logging and give it a place to write.
  name    = var.aws_domain
  comment = "Names of the workloads in AWS"

  dynamic "vpc" {
    for_each = aws_vpc.main

    content {
      vpc_id = vpc.value.id
    }
  }
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running, and it
# counts everything in the account.
# ---------------------------------------------------------------------------

resource "aws_budgets_budget" "main" {
  name         = local.name
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.budget_email]
  }
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "vpn_tunnel_addresses" {
  description = "Your router opens its two tunnels to these addresses."
  value       = [aws_vpn_connection.backup.tunnel1_address, aws_vpn_connection.backup.tunnel2_address]
}

output "vpn_keys_secret" {
  description = "The secret in AWS Secrets Manager that holds the two pre-shared keys."
  value       = aws_vpn_connection.backup.preshared_key_arn
}

output "dns_forwarders" {
  description = "In Active Directory DNS, forward the AWS domain to these addresses."
  value       = [for address in aws_route53_resolver_endpoint.inbound.ip_address : address.ip]
}

output "workload_subnets" {
  description = "Put your workloads in these subnets."
  value       = { for key, subnet in aws_subnet.workloads : key => subnet.id }
}
