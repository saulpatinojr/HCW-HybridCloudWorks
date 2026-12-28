# Zero Trust Security
#
# Everything the diagram shows inside the project, as one Terraform root:
# Identity-Aware Proxy in front of two internal applications, one on Compute
# Engine and one on GKE, an access level for healthy devices, a VPC Service
# Controls perimeter around BigQuery and Cloud Storage, and a way for findings
# to reach the people on call.
#
# What it does not build needs a person and an organization:
# - Cloud Identity, with your people in it and 2-Step Verification on.
# - Chrome Enterprise Premium, licensed for each person, with the devices
#   enrolled. Access levels that look at a device need it.
# - The access policy of the organization. There may be one already.
# - Security Command Center, switched on for the project.
#
# The perimeter starts in dry-run mode: it writes down what it would refuse and
# refuses nothing. Set enforce_perimeter to true once that list is clean.
#
# The two applications are yours. The servers run a small placeholder page until
# you put your own in its place, and the GKE cluster starts empty.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget and access level APIs want to know which project a request counts
# against.
provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id

  default_labels = {
    project = "zero-trust-security"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The project to deploy into. It has to belong to an organization."
  type        = string
}

variable "region" {
  description = "The region to deploy into."
  type        = string
  default     = "us-central1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make names unique across Google Cloud."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "access_policy_id" {
  description = "The number of your organization's access policy. The command gcloud access-context-manager policies list shows it. Identity-Aware Proxy can't use a policy that covers only a folder or a project."
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.access_policy_id))
    error_message = "Use the number alone, such as 123456789."
  }
}

variable "app_domain" {
  description = "The name people type for the application on Compute Engine, such as app.example.com."
  type        = string
}

variable "services_domain" {
  description = "The name people type for the services on GKE, such as services.example.com."
  type        = string

  validation {
    condition     = var.services_domain != var.app_domain
    error_message = "Use two different names."
  }
}

variable "people_group" {
  description = "The Google group of employees and contractors who may open the applications."
  type        = string
}

variable "minimum_os_versions" {
  description = "The oldest version of each operating system you still let in, such as { DESKTOP_WINDOWS = \"10.0.26200\" }. A system that isn't named is refused."
  type        = map(string)

  validation {
    condition     = length(var.minimum_os_versions) > 0 && alltrue([for os in keys(var.minimum_os_versions) : contains(["DESKTOP_MAC", "DESKTOP_WINDOWS", "DESKTOP_LINUX", "DESKTOP_CHROME_OS", "ANDROID", "IOS"], os)])
    error_message = "Name at least one of DESKTOP_MAC, DESKTOP_WINDOWS, DESKTOP_LINUX, DESKTOP_CHROME_OS, ANDROID and IOS."
  }

  validation {
    condition     = alltrue([for version in values(var.minimum_os_versions) : can(regex("^[0-9]+\\.[0-9]+\\.[0-9]+$", version))])
    error_message = "Write a version as three numbers, such as 10.0.26200."
  }
}

variable "allowed_countries" {
  description = "The countries a request may come from, as two-letter codes."
  type        = list(string)
  default     = ["US"]

  validation {
    condition     = length(var.allowed_countries) > 0 && alltrue([for country in var.allowed_countries : can(regex("^[A-Z]{2}$", country))])
    error_message = "Name at least one country with two capital letters, such as US."
  }
}

variable "perimeter_admins" {
  description = "Who may reach BigQuery and Cloud Storage from outside the perimeter, such as user:admin@example.com or the service account that runs Terraform. Groups don't work here."
  type        = list(string)

  validation {
    condition     = length(var.perimeter_admins) > 0 && alltrue([for member in var.perimeter_admins : can(regex("^(user|serviceAccount):", member))])
    error_message = "Name at least one, and start each with user: or serviceAccount:. An empty list would let anyone in."
  }
}

variable "enforce_perimeter" {
  description = "False writes down what the perimeter would refuse. True refuses it."
  type        = bool
  default     = false
}

variable "gke_service_zones" {
  description = "Leave empty for the first apply. Fill in the zones where your GKE Service has made its network endpoint groups, once it runs."
  type        = set(string)
  default     = []
}

variable "app_image" {
  description = "The image family of the servers. Every apply takes its newest image, so a monthly apply is how they get updates."
  type = object({
    project = string
    family  = string
  })
  default = {
    project = "debian-cloud"
    family  = "debian-13"
  }
}

variable "on_call_email" {
  description = "Who hears about a new finding from Security Command Center."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.on_call_email))
    error_message = "Use one email address."
  }
}

variable "billing_account_id" {
  description = "The billing account the budget is set on, such as 000000-AAAAAA-000000."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. Take the Chrome Enterprise Premium licenses off when they aren't billed to this project."
  type        = number
  default     = 680
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.budget_email))
    error_message = "Use one email address."
  }
}

data "google_project" "main" {
  project_id = var.project_id
}

locals {
  name       = "zero-trust-${var.name_suffix}"
  short_name = "zero_trust_${var.name_suffix}"

  # In GKE, run the services in this namespace and under this service account.
  # Only that pair may read the data.
  gke_namespace       = "internal"
  gke_service_account = "services"
  gke_principal       = "principal://iam.googleapis.com/projects/${data.google_project.main.number}/locations/global/workloadIdentityPools/${var.project_id}.svc.id.goog/subject/ns/${local.gke_namespace}/sa/${local.gke_service_account}"

  # The addresses Google's load balancers and health checks come from.
  google_front_ends = ["35.191.0.0/16", "130.211.0.0/22"]

  # The private way to Google's APIs that refuses any API the perimeter can't
  # guard.
  restricted_vip = ["199.36.153.4", "199.36.153.5", "199.36.153.6", "199.36.153.7"]
}

resource "google_project_service" "main" {
  for_each = toset([
    "accesscontextmanager.googleapis.com",
    "bigquery.googleapis.com",
    "billingbudgets.googleapis.com",
    "compute.googleapis.com",
    "container.googleapis.com",
    "dns.googleapis.com",
    "iam.googleapis.com",
    "iap.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "pubsub.googleapis.com",
    "securitycenter.googleapis.com",
    "storage.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# VPC network: no public addresses, and no way out but Google's own APIs
# ---------------------------------------------------------------------------

# Nothing here has a public address and there is no Cloud NAT, so a server can't
# reach the internet and the internet can't reach a server.
resource "google_compute_network" "main" {
  name                    = local.name
  auto_create_subnetworks = false

  depends_on = [google_project_service.main]
}

resource "google_compute_subnetwork" "main" {
  name                     = local.name
  network                  = google_compute_network.main.id
  region                   = var.region
  ip_cidr_range            = "10.80.0.0/20"
  private_ip_google_access = true

  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = "10.84.0.0/16"
  }

  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = "10.80.16.0/20"
  }

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.5
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

# This is what makes Identity-Aware Proxy the only door. A request that didn't
# come through the load balancer is refused.
resource "google_compute_firewall" "from_load_balancer" {
  name          = "${local.name}-from-load-balancer"
  network       = google_compute_network.main.id
  description   = "The load balancer and its health checks, and nobody else"
  direction     = "INGRESS"
  source_ranges = local.google_front_ends

  allow {
    protocol = "tcp"
    ports    = ["8080"]
  }

  log_config {
    metadata = "INCLUDE_ALL_METADATA"
  }
}

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# Calls to Google's APIs, and the images GKE pulls, take the restricted way.
resource "google_dns_managed_zone" "google_apis" {
  #checkov:skip=CKV_GCP_16:The zone is private. DNSSEC signing is for public zones.
  for_each = toset(["googleapis.com", "gcr.io", "pkg.dev"])

  name        = "${local.name}-${replace(each.key, ".", "-")}"
  dns_name    = "${each.key}."
  description = "Sends calls to ${each.key} to the restricted addresses"
  visibility  = "private"

  private_visibility_config {
    networks {
      network_url = google_compute_network.main.id
    }
  }

  depends_on = [google_project_service.main]
}

resource "google_dns_record_set" "restricted_address" {
  for_each = {
    "googleapis.com" = "restricted.googleapis.com."
    "gcr.io"         = "gcr.io."
    "pkg.dev"        = "pkg.dev."
  }

  managed_zone = google_dns_managed_zone.google_apis[each.key].name
  name         = each.value
  type         = "A"
  ttl          = 300
  rrdatas      = local.restricted_vip
}

resource "google_dns_record_set" "everything_else" {
  for_each = google_dns_record_set.restricted_address

  managed_zone = each.value.managed_zone
  name         = "*.${each.key}."
  type         = "CNAME"
  ttl          = 300
  rrdatas      = [each.value.name]
}

# ---------------------------------------------------------------------------
# Compute Engine: the internal application
# ---------------------------------------------------------------------------

resource "google_service_account" "app" {
  account_id   = "app-${var.name_suffix}"
  display_name = "The servers of the internal application"

  depends_on = [google_project_service.main]
}

resource "google_project_iam_member" "app" {
  for_each = toset([
    "roles/bigquery.jobUser",
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.app.member
}

data "google_compute_image" "app" {
  project = var.app_image.project
  family  = var.app_image.family

  depends_on = [google_project_service.main]
}

# The script starts a placeholder page on port 8080. Yours takes its place, and
# has to check the signed header x-goog-iap-jwt-assertion on every request
# except /healthz.
resource "google_compute_instance_template" "app" {
  #checkov:skip=CKV_GCP_37:Google encrypts the disk already. A key of your own is one more thing to look after, and a server here holds no data.
  name_prefix  = "${local.name}-app-"
  machine_type = "e2-standard-2"

  disk {
    source_image = data.google_compute_image.app.self_link
    disk_type    = "pd-balanced"
    disk_size_gb = 20
    boot         = true
    auto_delete  = true
  }

  network_interface {
    subnetwork = google_compute_subnetwork.main.id
  }

  service_account {
    email  = google_service_account.app.email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  metadata = {
    block-project-ssh-keys = "TRUE"
    enable-oslogin         = "TRUE"
    serial-port-enable     = "FALSE"
  }

  metadata_startup_script = <<-EOT
    #!/bin/bash
    set -euo pipefail
    mkdir -p /srv/app
    echo ok > /srv/app/healthz
    echo 'Your application goes here.' > /srv/app/index.html
    systemd-run --unit=placeholder --uid=nobody --property=Restart=always \
      --working-directory=/srv/app python3 -m http.server 8080
  EOT

  lifecycle {
    create_before_destroy = true
  }
}

resource "google_compute_health_check" "app" {
  name                = "${local.name}-app"
  check_interval_sec  = 10
  unhealthy_threshold = 3

  http_health_check {
    port         = 8080
    request_path = "/healthz"
  }

  depends_on = [google_project_service.main]
}

# Two servers in two zones. One that stops answering is replaced, and a new
# image comes in on new servers before the old ones go.
resource "google_compute_region_instance_group_manager" "app" {
  name               = "${local.name}-app"
  region             = var.region
  base_instance_name = "app"
  target_size        = 2

  version {
    instance_template = google_compute_instance_template.app.id
  }

  named_port {
    name = "http"
    port = 8080
  }

  auto_healing_policies {
    health_check      = google_compute_health_check.app.id
    initial_delay_sec = 300
  }

  update_policy {
    type                  = "PROACTIVE"
    minimal_action        = "REPLACE"
    max_surge_fixed       = 3
    max_unavailable_fixed = 0
  }

  depends_on = [google_compute_firewall.from_load_balancer]
}

# ---------------------------------------------------------------------------
# GKE: the internal services
# ---------------------------------------------------------------------------

resource "google_service_account" "nodes" {
  account_id   = "nodes-${var.name_suffix}"
  display_name = "The nodes of the GKE cluster"

  depends_on = [google_project_service.main]
}

resource "google_project_iam_member" "nodes" {
  project = var.project_id
  role    = "roles/container.defaultNodeServiceAccount"
  member  = google_service_account.nodes.member
}

# An Autopilot cluster: Google sizes, hardens and updates the nodes. The control
# plane has no address to connect to. You reach it by its DNS name, where Google
# checks who you are and what IAM lets you do. So there is no IP address to put a
# list of allowed networks on.
# trivy:ignore:GCP-0061
resource "google_container_cluster" "services" {
  #checkov:skip=CKV_GCP_12:An Autopilot cluster always runs GKE Dataplane V2, which enforces network policies. There is no setting to turn on.
  #checkov:skip=CKV_GCP_20:The control plane has no IP address to put a list of networks on. It is reached by its DNS name, and IAM checks each call.
  #checkov:skip=CKV_GCP_61:The subnet has flow logs. Traffic between two pods on one node doesn't reach the network, and Autopilot decides about that setting itself.
  #checkov:skip=CKV_GCP_65:Rights inside the cluster are given with IAM. Google Groups in Kubernetes roles need a group named gke-security-groups, which not every organization has.
  #checkov:skip=CKV_GCP_66:Which images may run is a rule for the whole project, and no image is built here. Set a Binary Authorization policy when you have a pipeline that signs them.
  #checkov:skip=CKV_GCP_69:An Autopilot cluster always runs the GKE metadata server. There is no setting to turn on.
  name                = "${local.name}-services"
  location            = var.region
  enable_autopilot    = true
  deletion_protection = true
  network             = google_compute_network.main.id
  subnetwork          = google_compute_subnetwork.main.id

  ip_allocation_policy {
    cluster_secondary_range_name  = "pods"
    services_secondary_range_name = "services"
  }

  private_cluster_config {
    enable_private_nodes = true
  }

  control_plane_endpoints_config {
    dns_endpoint_config {
      allow_external_traffic = true
    }

    ip_endpoints_config {
      enabled = false
    }
  }

  cluster_autoscaling {
    auto_provisioning_defaults {
      service_account = google_service_account.nodes.email
      oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
    }
  }

  release_channel {
    channel = "REGULAR"
  }

  master_auth {
    client_certificate_config {
      issue_client_certificate = false
    }
  }

  resource_labels = {
    project = "zero-trust-security"
  }

  depends_on = [
    google_dns_record_set.everything_else,
    google_project_iam_member.nodes,
  ]
}

# GKE makes one of these in each zone where the Service has a pod. The name and
# the port come from the annotation in the output gke_service_annotation.
data "google_compute_network_endpoint_group" "services" {
  for_each = var.gke_service_zones

  name = "${local.name}-services"
  zone = each.value
}

resource "google_compute_health_check" "services" {
  name                = "${local.name}-services"
  check_interval_sec  = 10
  unhealthy_threshold = 3

  http_health_check {
    port_specification = "USE_SERVING_PORT"
    request_path       = "/healthz"
  }

  depends_on = [google_project_service.main]
}

# ---------------------------------------------------------------------------
# Access level: the health of the device, and where the request comes from
# ---------------------------------------------------------------------------

resource "google_access_context_manager_access_level" "healthy_device" {
  parent      = "accessPolicies/${var.access_policy_id}"
  name        = "accessPolicies/${var.access_policy_id}/accessLevels/${local.short_name}_device"
  title       = "${local.short_name}_device"
  description = "An encrypted, up-to-date device that an administrator has approved, in a country we work in"

  basic {
    conditions {
      regions = var.allowed_countries

      device_policy {
        require_screen_lock         = true
        require_admin_approval      = true
        allowed_encryption_statuses = ["ENCRYPTED"]

        dynamic "os_constraints" {
          for_each = var.minimum_os_versions

          content {
            os_type         = os_constraints.key
            minimum_version = os_constraints.value
          }
        }
      }
    }
  }

  depends_on = [google_project_service.main]
}

# ---------------------------------------------------------------------------
# Identity-Aware Proxy: it sits in the load balancer and checks every request
# ---------------------------------------------------------------------------

# With no OAuth client named, Google's own is used. It lets in only people of
# your organization, so contractors need an account there too.
resource "google_compute_backend_service" "app" {
  name                  = "${local.name}-app"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTP"
  port_name             = "http"
  health_checks         = [google_compute_health_check.app.id]

  backend {
    group           = google_compute_region_instance_group_manager.app.instance_group
    balancing_mode  = "UTILIZATION"
    max_utilization = 0.8
  }

  iap {
    enabled = true
  }

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

# It has no backend until you fill in gke_service_zones.
resource "google_compute_backend_service" "services" {
  name                  = "${local.name}-services"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTP"
  health_checks         = [google_compute_health_check.services.id]

  dynamic "backend" {
    for_each = data.google_compute_network_endpoint_group.services

    content {
      group                 = backend.value.self_link
      balancing_mode        = "RATE"
      max_rate_per_endpoint = 100
    }
  }

  iap {
    enabled = true
  }

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

# Being in the group is not enough. The device has to meet the access level, on
# every request.
resource "google_iap_web_backend_service_iam_member" "people" {
  for_each = {
    app      = google_compute_backend_service.app.name
    services = google_compute_backend_service.services.name
  }

  project             = var.project_id
  web_backend_service = each.value
  role                = "roles/iap.httpsResourceAccessor"
  member              = "group:${var.people_group}"

  condition {
    title       = "healthy-device"
    description = "Only from a device that meets the access level"
    expression  = "\"${google_access_context_manager_access_level.healthy_device.name}\" in request.auth.access_levels"
  }
}

# Writes down each request, who made it and whether it was let in.
resource "google_project_iam_audit_config" "iap" {
  project = var.project_id
  service = "iap.googleapis.com"

  audit_log_config {
    log_type = "DATA_READ"
  }

  audit_log_config {
    log_type = "DATA_WRITE"
  }

  audit_log_config {
    log_type = "ADMIN_READ"
  }

  depends_on = [google_project_service.main]
}

resource "google_compute_global_address" "main" {
  name = local.name

  depends_on = [google_project_service.main]
}

# Google makes and renews it, once both names lead to the address above.
resource "google_compute_managed_ssl_certificate" "main" {
  name = local.name

  managed {
    domains = [var.app_domain, var.services_domain]
  }

  depends_on = [google_project_service.main]
}

resource "google_compute_ssl_policy" "main" {
  name            = local.name
  profile         = "RESTRICTED"
  min_tls_version = "TLS_1_2"

  depends_on = [google_project_service.main]
}

resource "google_compute_url_map" "main" {
  name            = local.name
  default_service = google_compute_backend_service.app.id

  host_rule {
    hosts        = [var.services_domain]
    path_matcher = "services"
  }

  path_matcher {
    name            = "services"
    default_service = google_compute_backend_service.services.id
  }
}

resource "google_compute_target_https_proxy" "main" {
  name             = local.name
  url_map          = google_compute_url_map.main.id
  ssl_certificates = [google_compute_managed_ssl_certificate.main.id]
  ssl_policy       = google_compute_ssl_policy.main.id
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = local.name
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.main.id
  port_range            = "443"
  target                = google_compute_target_https_proxy.main.id
}

# ---------------------------------------------------------------------------
# BigQuery and Cloud Storage: the data behind the perimeter
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset" "data" {
  #checkov:skip=CKV_GCP_81:Google encrypts the tables already. Bring a key of your own when a rule asks for one, and plan who looks after it.
  dataset_id            = local.short_name
  description           = "Data that only the two applications read"
  location              = var.region
  max_time_travel_hours = "168"

  depends_on = [google_project_service.main]
}

# Google encrypts the files already. Bring a key of your own when a rule asks for
# one, and plan who looks after it.
# trivy:ignore:GCP-0066
resource "google_storage_bucket" "data" {
  #checkov:skip=CKV_GCP_62:Cloud Audit Logs say who changed what. Access logs to a second bucket add cost and little more.
  name                        = "${local.name}-${data.google_project.main.number}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }

  soft_delete_policy {
    retention_duration_seconds = 604800
  }

  # An older version of a file goes after 30 days.
  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 30
    }

    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.main]
}

resource "google_bigquery_dataset_iam_member" "readers" {
  for_each = {
    app      = google_service_account.app.member
    services = "iamMember:${local.gke_principal}"
  }

  dataset_id = google_bigquery_dataset.data.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = each.value

  depends_on = [google_container_cluster.services]
}

resource "google_storage_bucket_iam_member" "readers" {
  for_each = {
    app      = google_service_account.app.member
    services = local.gke_principal
  }

  bucket = google_storage_bucket.data.name
  role   = "roles/storage.objectViewer"
  member = each.value

  depends_on = [google_container_cluster.services]
}

resource "google_project_iam_member" "services_jobs" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = local.gke_principal

  depends_on = [google_container_cluster.services]
}

# ---------------------------------------------------------------------------
# VPC Service Controls: a perimeter around the APIs of that data
# ---------------------------------------------------------------------------

resource "google_access_context_manager_access_level" "perimeter_admins" {
  parent      = "accessPolicies/${var.access_policy_id}"
  name        = "accessPolicies/${var.access_policy_id}/accessLevels/${local.short_name}_admins"
  title       = "${local.short_name}_admins"
  description = "The people and service accounts that manage the data from outside the perimeter"

  basic {
    conditions {
      members = var.perimeter_admins
    }
  }

  depends_on = [google_project_service.main]
}

resource "google_access_context_manager_service_perimeter" "data" {
  parent                    = "accessPolicies/${var.access_policy_id}"
  name                      = "accessPolicies/${var.access_policy_id}/servicePerimeters/${local.short_name}"
  title                     = local.short_name
  use_explicit_dry_run_spec = !var.enforce_perimeter

  # What is refused.
  dynamic "status" {
    for_each = var.enforce_perimeter ? [1] : []

    content {
      resources           = ["projects/${data.google_project.main.number}"]
      restricted_services = ["bigquery.googleapis.com", "storage.googleapis.com"]
      access_levels       = [google_access_context_manager_access_level.perimeter_admins.name]
    }
  }

  # What would be refused, written to the audit logs.
  dynamic "spec" {
    for_each = var.enforce_perimeter ? [] : [1]

    content {
      resources           = ["projects/${data.google_project.main.number}"]
      restricted_services = ["bigquery.googleapis.com", "storage.googleapis.com"]
      access_levels       = [google_access_context_manager_access_level.perimeter_admins.name]
    }
  }
}

# ---------------------------------------------------------------------------
# Security Command Center: findings go to the people on call
# ---------------------------------------------------------------------------

resource "google_pubsub_topic" "findings" {
  #checkov:skip=CKV_GCP_83:Google encrypts the messages already. They name a problem and hold no data of yours.
  name = "${local.name}-findings"

  depends_on = [google_project_service.main]
}

# Read a finding here, or connect the tool your team works with.
resource "google_pubsub_subscription" "findings" {
  name                       = "${local.name}-findings"
  topic                      = google_pubsub_topic.findings.id
  message_retention_duration = "604800s"

  expiration_policy {
    ttl = ""
  }
}

resource "google_scc_v2_project_notification_config" "findings" {
  config_id    = "${local.name}-findings"
  location     = "global"
  description  = "New findings that need a person"
  pubsub_topic = google_pubsub_topic.findings.id

  streaming_config {
    filter = "state = \"ACTIVE\" AND (severity = \"HIGH\" OR severity = \"CRITICAL\")"
  }
}

resource "google_monitoring_notification_channel" "on_call" {
  display_name = "On call for ${local.name}"
  type         = "email"

  labels = {
    email_address = var.on_call_email
  }

  depends_on = [google_project_service.main]
}

resource "google_monitoring_alert_policy" "findings" {
  display_name = "A security finding is waiting in ${local.name}"
  combiner     = "OR"

  conditions {
    display_name = "Somebody has to read a finding"

    condition_threshold {
      filter          = "resource.type = \"pubsub_subscription\" AND resource.labels.subscription_id = \"${google_pubsub_subscription.findings.name}\" AND metric.type = \"pubsub.googleapis.com/subscription/num_undelivered_messages\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "Open Security Command Center, look at the active findings of high and critical severity, then acknowledge the message in the subscription."
  }

  notification_channels = [google_monitoring_notification_channel.on_call.id]
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running, and it
# counts everything in the project.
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
    projects = ["projects/${data.google_project.main.number}"]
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

output "address" {
  description = "Point both names to this address in your public DNS."
  value       = google_compute_global_address.main.address
}

output "connect_to_gke" {
  description = "Run this to use kubectl. It works from anywhere, for people IAM lets in."
  value       = "gcloud container clusters get-credentials ${google_container_cluster.services.name} --region ${var.region} --project ${var.project_id} --dns-endpoint"
}

output "gke_service_account" {
  description = "Run the pods in this namespace and under this Kubernetes service account."
  value       = "${local.gke_namespace}/${local.gke_service_account}"
}

output "gke_service_annotation" {
  description = "Put this annotation on the Kubernetes Service of the services, with its port 80 leading to port 8080 of the pods."
  value       = "cloud.google.com/neg: '${jsonencode({ exposed_ports = { "80" = { name = "${local.name}-services" } } })}'"
}

output "signed_header_audiences" {
  description = "Each application checks that the signed header of Identity-Aware Proxy was made for this audience."
  value = {
    app      = "/projects/${data.google_project.main.number}/global/backendServices/${google_compute_backend_service.app.generated_id}"
    services = "/projects/${data.google_project.main.number}/global/backendServices/${google_compute_backend_service.services.generated_id}"
  }
}
