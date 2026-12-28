# Hybrid Interconnect
#
# The Google Cloud side of the diagram, as one Terraform root: a Shared VPC
# network in a host project, two service projects that use its subnets, a Cloud
# Router in each of two regions, the VLAN attachments on your connections, and
# an HA VPN as the backup.
#
# What it does not build is the four Dedicated Interconnect connections. A
# person orders them, because that means choosing four places in two metros,
# sending a letter for each to a vendor and waiting for a cable. Once they have
# passed Google's tests, describe them in vlan_attachments, and a second apply
# puts a VLAN attachment and a BGP session on each. Until then the VPN carries
# all the traffic.
#
# The routers in your data center are yours to set up. So are the servers and
# the GKE cluster in the two service projects: this file only gives them a place
# in the network.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget API wants to know which project a request counts against.
provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id

  default_labels = {
    project = "hybrid-interconnect"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The host project. It owns the network, the routers, the VLAN attachments and the VPN."
  type        = string
}

variable "compute_project_id" {
  description = "Service project 1, whose servers use a shared subnet."
  type        = string
}

variable "gke_project_id" {
  description = "Service project 2, whose GKE cluster uses a shared subnet."
  type        = string
}

variable "connections_project_id" {
  description = "The project that owns the four connections. Google advises one of its own, in the same organization."
  type        = string
}

variable "region" {
  description = "The region that also holds the VPN gateway. It is Region 2 in the diagram."
  type        = string
  default     = "us-central1"
}

variable "other_region" {
  description = "The second region with a Cloud Router. It is Region 1 in the diagram."
  type        = string
  default     = "us-east4"

  validation {
    condition     = var.other_region != var.region
    error_message = "Use two different regions. Google's 99.99% layout asks for that."
  }
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that tell this network from another one in the same project."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "network_cidrs" {
  description = "The address ranges of the two shared subnets, and of the pods and services in GKE. None may overlap with another or with your own network."
  type = object({
    compute      = string
    gke          = string
    gke_pods     = string
    gke_services = string
  })
  default = {
    compute      = "10.64.0.0/20"
    gke          = "10.64.16.0/20"
    gke_pods     = "10.68.0.0/16"
    gke_services = "10.64.32.0/20"
  }

  validation {
    condition     = alltrue([for cidr in values(var.network_cidrs) : can(cidrhost(cidr, 0))])
    error_message = "Write each range as IPv4, such as 10.64.0.0/20."
  }
}

variable "on_premises_cidrs" {
  description = "The address ranges in your data center that may open connections to the shared subnets."
  type        = list(string)

  validation {
    condition     = length(var.on_premises_cidrs) > 0 && alltrue([for cidr in var.on_premises_cidrs : can(cidrhost(cidr, 0))]) && !contains(var.on_premises_cidrs, "0.0.0.0/0")
    error_message = "Name at least one range, such as 10.0.0.0/16, and not 0.0.0.0/0."
  }
}

variable "on_premises_asn" {
  description = "The BGP number of your routers. It has to differ from 64514, which the Cloud Routers use."
  type        = number
  default     = 65000

  validation {
    condition     = var.on_premises_asn != 64514
    error_message = "Use another number than 64514."
  }
}

variable "vpn_router_public_ip" {
  description = "The public IPv4 address of the edge router where the two VPN tunnels end."
  type        = string

  validation {
    condition     = can(cidrhost("${var.vpn_router_public_ip}/32", 0))
    error_message = "Use one IPv4 address, such as 203.0.113.10."
  }
}

variable "vpn_shared_secrets" {
  description = "Two long random keys, one for each tunnel. Terraform keeps them in its state, so keep the state closed."
  type        = list(string)
  sensitive   = true

  validation {
    condition     = length(var.vpn_shared_secrets) == 2 && alltrue([for secret in var.vpn_shared_secrets : length(secret) >= 32])
    error_message = "Give two keys of at least 32 characters."
  }
}

variable "vlan_attachments" {
  description = "Leave empty for the first apply. Fill in once the connections are ready: a name of your choice for each, the name of its connection, its region and a VLAN number."
  type = map(object({
    connection = string
    region     = string
    vlan       = number
  }))
  default = {}

  validation {
    condition     = alltrue([for attachment in values(var.vlan_attachments) : contains([var.region, var.other_region], attachment.region)])
    error_message = "The region of an attachment has to be region or other_region."
  }

  validation {
    condition     = alltrue([for attachment in values(var.vlan_attachments) : attachment.vlan >= 2 && attachment.vlan <= 4094])
    error_message = "Use a VLAN number from 2 to 4094."
  }
}

variable "compute_team" {
  description = "The Google group that creates servers in service project 1."
  type        = string
}

variable "gke_team" {
  description = "The Google group that creates clusters in service project 2."
  type        = string
}

variable "billing_account_id" {
  description = "The billing account the budget is set on, such as 000000-AAAAAA-000000."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. Lower it when you order fewer connections."
  type        = number
  default     = 8000
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.budget_email))
    error_message = "Use one email address."
  }
}

data "google_project" "host" {
  project_id = var.project_id
}

data "google_project" "connections" {
  project_id = var.connections_project_id
}

data "google_project" "compute" {
  project_id = var.compute_project_id
}

data "google_project" "gke" {
  project_id = var.gke_project_id
}

locals {
  name = "hybrid-${var.name_suffix}"

  # The services each project needs before anything can be made in it.
  apis = merge(
    { for api in ["billingbudgets", "compute", "container", "monitoring"] : "host ${api}" => { project = var.project_id, api = api } },
    { for api in ["compute"] : "compute ${api}" => { project = var.compute_project_id, api = api } },
    { for api in ["compute", "container"] : "gke ${api}" => { project = var.gke_project_id, api = api } }
  )

  # Who may put something in which subnet. Nobody gets the whole network. The
  # two long names are Google's own accounts in a service project, which make
  # servers and clusters on behalf of the team.
  compute_subnet_users = {
    team        = "group:${var.compute_team}"
    google_apis = "serviceAccount:${data.google_project.compute.number}@cloudservices.gserviceaccount.com"
  }
  gke_subnet_users = {
    team        = "group:${var.gke_team}"
    google_apis = "serviceAccount:${data.google_project.gke.number}@cloudservices.gserviceaccount.com"
    gke         = "serviceAccount:service-${data.google_project.gke.number}@container-engine-robot.iam.gserviceaccount.com"
  }

  # The inside addresses of the two VPN tunnels.
  vpn_bgp = [
    { google = "169.254.10.1", on_premises = "169.254.10.2" },
    { google = "169.254.10.5", on_premises = "169.254.10.6" },
  ]
}

resource "google_project_service" "main" {
  for_each = local.apis

  project            = each.value.project
  service            = "${each.value.api}.googleapis.com"
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Shared VPC: one network in the host project, used by two service projects
# ---------------------------------------------------------------------------

# Global routing lets both Cloud Routers learn and announce the subnets of both
# regions. Google's 99.99% layout across two regions needs it.
resource "google_compute_network" "shared" {
  name                    = local.name
  auto_create_subnetworks = false
  routing_mode            = "GLOBAL"
  mtu                     = 1460

  depends_on = [google_project_service.main]
}

resource "google_compute_shared_vpc_host_project" "main" {
  project = var.project_id

  depends_on = [google_project_service.main]
}

resource "google_compute_shared_vpc_service_project" "main" {
  for_each = {
    compute = var.compute_project_id
    gke     = var.gke_project_id
  }

  host_project    = google_compute_shared_vpc_host_project.main.project
  service_project = each.value

  depends_on = [google_project_service.main]
}

# Flow logs keep one connection in ten, which is enough to see who talks to whom.
resource "google_compute_subnetwork" "compute" {
  name                     = "${local.name}-compute"
  network                  = google_compute_network.shared.id
  region                   = var.other_region
  ip_cidr_range            = var.network_cidrs.compute
  private_ip_google_access = true

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.1
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

resource "google_compute_subnetwork" "gke" {
  name                     = "${local.name}-gke"
  network                  = google_compute_network.shared.id
  region                   = var.region
  ip_cidr_range            = var.network_cidrs.gke
  private_ip_google_access = true

  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = var.network_cidrs.gke_pods
  }

  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = var.network_cidrs.gke_services
  }

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.1
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

resource "google_compute_subnetwork_iam_member" "compute" {
  for_each = local.compute_subnet_users

  region     = google_compute_subnetwork.compute.region
  subnetwork = google_compute_subnetwork.compute.name
  role       = "roles/compute.networkUser"
  member     = each.value

  depends_on = [google_compute_shared_vpc_service_project.main]
}

resource "google_compute_subnetwork_iam_member" "gke" {
  for_each = local.gke_subnet_users

  region     = google_compute_subnetwork.gke.region
  subnetwork = google_compute_subnetwork.gke.name
  role       = "roles/compute.networkUser"
  member     = each.value

  depends_on = [google_compute_shared_vpc_service_project.main]
}

# GKE sets up the network of a cluster through its own account in the host
# project. This lets the account of the service project ask it to.
resource "google_project_iam_member" "gke_host_agent" {
  project = var.project_id
  role    = "roles/container.hostServiceAgentUser"
  member  = local.gke_subnet_users.gke

  depends_on = [google_compute_shared_vpc_service_project.main]
}

# Everything else that comes in is refused. ICMP is open because it carries the
# message that says a packet is too large for the path. ICMP has no ports, so a
# scanner that asks for a list of ports finds none.
# trivy:ignore:GCP-0072
resource "google_compute_firewall" "from_data_center" {
  name          = "${local.name}-from-data-center"
  network       = google_compute_network.shared.id
  description   = "HTTPS and ICMP from the data center"
  direction     = "INGRESS"
  source_ranges = var.on_premises_cidrs

  allow {
    protocol = "tcp"
    ports    = ["443"]
  }

  allow {
    protocol = "icmp"
  }

  log_config {
    metadata = "INCLUDE_ALL_METADATA"
  }
}

# ---------------------------------------------------------------------------
# Cloud Router: one in each region, for the connections and the VPN
# ---------------------------------------------------------------------------

resource "google_compute_router" "main" {
  for_each = toset([var.region, var.other_region])

  name    = "${local.name}-${each.key}"
  network = google_compute_network.shared.id
  region  = each.key

  bgp {
    asn = 64514
  }
}

# ---------------------------------------------------------------------------
# Dedicated Interconnect: a VLAN attachment for each connection, on the second
# apply
# ---------------------------------------------------------------------------

# Google picks the two addresses of each BGP session out of the range below, so
# they can't meet those of the VPN.
resource "google_compute_interconnect_attachment" "main" {
  for_each = var.vlan_attachments

  name              = "${local.name}-${each.key}"
  description       = "Unencrypted unless MACsec is on for the connection"
  type              = "DEDICATED"
  interconnect      = "https://www.googleapis.com/compute/v1/projects/${var.connections_project_id}/global/interconnects/${each.value.connection}"
  router            = google_compute_router.main[each.value.region].id
  region            = each.value.region
  bandwidth         = "BPS_10G"
  mtu               = 1460
  vlan_tag8021q     = each.value.vlan
  candidate_subnets = ["169.254.64.0/18"]
}

resource "google_compute_router_interface" "interconnect" {
  for_each = var.vlan_attachments

  name                    = "interconnect-${each.key}"
  router                  = google_compute_router.main[each.value.region].name
  region                  = each.value.region
  ip_range                = google_compute_interconnect_attachment.main[each.key].cloud_router_ip_address
  interconnect_attachment = google_compute_interconnect_attachment.main[each.key].self_link
}

# BFD notices a dead line in about five seconds. BGP alone needs up to sixty.
# Your router has to speak BFD too.
resource "google_compute_router_peer" "interconnect" {
  for_each = var.vlan_attachments

  name                      = "interconnect-${each.key}"
  router                    = google_compute_router.main[each.value.region].name
  region                    = each.value.region
  interface                 = google_compute_router_interface.interconnect[each.key].name
  peer_ip_address           = split("/", google_compute_interconnect_attachment.main[each.key].customer_router_ip_address)[0]
  peer_asn                  = var.on_premises_asn
  advertised_route_priority = 100

  bfd {
    session_initialization_mode = "ACTIVE"
    min_transmit_interval       = 1000
    min_receive_interval        = 1000
    multiplier                  = 5
  }
}

# ---------------------------------------------------------------------------
# HA VPN: the backup, up all the time
# ---------------------------------------------------------------------------

resource "google_compute_ha_vpn_gateway" "backup" {
  name    = "${local.name}-backup"
  network = google_compute_network.shared.id
  region  = var.region
}

resource "google_compute_external_vpn_gateway" "data_center" {
  name            = "${local.name}-data-center"
  description     = "Edge router 2 in the data center"
  redundancy_type = "SINGLE_IP_INTERNALLY_REDUNDANT"

  interface {
    id         = 0
    ip_address = var.vpn_router_public_ip
  }

  depends_on = [google_project_service.main]
}

# One tunnel from each side of the gateway. Together they meet Google's 99.99%
# target for the Google Cloud end.
resource "google_compute_vpn_tunnel" "backup" {
  count = 2

  name                            = "${local.name}-backup-${count.index}"
  region                          = var.region
  vpn_gateway                     = google_compute_ha_vpn_gateway.backup.id
  vpn_gateway_interface           = count.index
  peer_external_gateway           = google_compute_external_vpn_gateway.data_center.id
  peer_external_gateway_interface = 0
  router                          = google_compute_router.main[var.region].id
  ike_version                     = 2
  shared_secret                   = var.vpn_shared_secrets[count.index]
}

resource "google_compute_router_interface" "backup" {
  count = 2

  name       = "vpn-${count.index}"
  router     = google_compute_router.main[var.region].name
  region     = var.region
  ip_range   = "${local.vpn_bgp[count.index].google}/30"
  vpn_tunnel = google_compute_vpn_tunnel.backup[count.index].name
}

# A higher number is a worse path. Reaching the other region adds up to 9999,
# so 10200 keeps the VPN behind every connection in both regions. This only
# steers your routers. For the way back, your router has to announce its ranges
# over the VPN with a MED of 10200 as well.
resource "google_compute_router_peer" "backup" {
  count = 2

  name                      = "vpn-${count.index}"
  router                    = google_compute_router.main[var.region].name
  region                    = var.region
  interface                 = google_compute_router_interface.backup[count.index].name
  peer_ip_address           = local.vpn_bgp[count.index].on_premises
  peer_asn                  = var.on_premises_asn
  advertised_route_priority = 10200
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running, and it
# counts the host project and the project of the connections.
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "budget" {
  display_name = "Budget of ${local.name}"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.main]
}

resource "google_billing_budget" "main" {
  billing_account = var.billing_account_id
  display_name    = local.name

  budget_filter {
    projects = distinct([
      "projects/${data.google_project.host.number}",
      "projects/${data.google_project.connections.number}",
    ])
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.monthly_budget_usd)
    }
  }

  threshold_rules {
    threshold_percent = 0.8
  }

  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }

  all_updates_rule {
    monitoring_notification_channels = [google_monitoring_notification_channel.budget.id]
  }

  depends_on = [google_project_service.main]
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "vpn_gateway_addresses" {
  description = "Your router opens one tunnel to each of these addresses."
  value       = [for interface in google_compute_ha_vpn_gateway.backup.vpn_interfaces : interface.ip_address]
}

output "vpn_bgp_sessions" {
  description = "The two addresses of each BGP session inside the tunnels."
  value       = local.vpn_bgp
}

output "interconnect_bgp_sessions" {
  description = "What your routers need for each VLAN attachment."
  value = {
    for key, attachment in google_compute_interconnect_attachment.main : key => {
      vlan        = attachment.vlan_tag8021q
      google      = attachment.cloud_router_ip_address
      on_premises = attachment.customer_router_ip_address
    }
  }
}

output "shared_subnets" {
  description = "The teams in the service projects use these subnets."
  value = {
    compute = google_compute_subnetwork.compute.self_link
    gke     = google_compute_subnetwork.gke.self_link
  }
}
