# Global Load Balancing
#
# Everything in the diagram, as one Terraform root: one address for the whole
# world, a global external Application Load Balancer with Cloud Armor and Cloud
# CDN, and two regions behind it. Each region runs the website on Compute Engine
# and the API on Cloud Run.
#
# Two sample containers from Google stand in for your website and your API.
# Read the "Deployment steps" on the page before you apply this.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget at the end needs the last two lines before the labels: calls are
# counted against this project, not against the tool that makes them.
provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id

  default_labels = {
    design     = "global-load-balancing"
    managed-by = "terraform"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The project everything is built in."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Use the ID of the project, not its name or its number."
  }
}

variable "region" {
  description = "The first region."
  type        = string
  default     = "us-central1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.region))
    error_message = "Use the name of a region, such as us-central1."
  }
}

variable "second_region" {
  description = "The second region. Pick one near the users who are far from the first."
  type        = string
  default     = "europe-west1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.second_region)) && var.second_region != var.region
    error_message = "Use the name of a region, and not the same one as in region."
  }
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits. They keep two copies in one project apart."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "domain_name" {
  description = "The name your users open, for example www.example.com."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.domain_name))
    error_message = "Use a full name in lowercase, such as www.example.com, with no https:// in front."
  }
}

variable "web_image" {
  description = "The container of the website. It listens on port 8080 and answers /ready with 200. The default is a sample from Google. For your own, name a digest: ...@sha256:..."
  type        = string
  default     = "us-docker.pkg.dev/google-samples/containers/gke/hello-app:1.0"
}

variable "api_image" {
  description = "The container of the API. It listens on port 8080 and answers /ready with 200. The default is a sample from Google. For your own, name a digest: ...@sha256:..."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "servers_per_region" {
  description = "How many web servers each region keeps, and how many it may grow to."
  type = object({
    min = number
    max = number
  })
  default = {
    min = 2
    max = 6
  }

  validation {
    condition     = var.servers_per_region.min >= 2 && var.servers_per_region.max >= var.servers_per_region.min
    error_message = "Keep two or more, so that one zone can fail, and let max be min or more."
  }
}

variable "requests_per_minute_per_address" {
  description = "How many requests one address may send in a minute. Requests over it get the answer 429."
  type        = number
  default     = 600

  validation {
    condition     = var.requests_per_minute_per_address >= 10
    error_message = "Use 10 or more."
  }
}

variable "signed_url_key" {
  description = "Only for files that need a signed URL: 16 random bytes in base64url. Leave it empty and no key is made. Terraform keeps it in its state, so protect that."
  type        = string
  default     = null
  sensitive   = true
}

variable "billing_account_id" {
  description = "The billing account that pays for the project, such as 000000-000000-000000."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget emails are measured against."
  type        = number
  default     = 270
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

locals {
  name = "web-${var.name_suffix}"

  # Both regions are built from the same lines. Only their addresses differ.
  regions = {
    (var.region)        = { cidr = "10.10.0.0/24" }
    (var.second_region) = { cidr = "10.20.0.0/24" }
  }

  # What Cloud Armor refuses. Sensitivity 1 holds the signatures that are least
  # likely to match an honest request.
  attacks = {
    1000 = { name = "SQL injection", rule = "sqli-v422-stable" }
    1010 = { name = "Cross-site scripting", rule = "xss-v422-stable" }
    1020 = { name = "Local file inclusion", rule = "lfi-v422-stable" }
    1030 = { name = "Remote file inclusion", rule = "rfi-v422-stable" }
    1040 = { name = "Remote code execution", rule = "rce-v422-stable" }
    1050 = { name = "Protocol attacks", rule = "protocolattack-v422-stable" }
  }
}

data "google_project" "main" {}

resource "google_project_service" "apis" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "billingbudgets.googleapis.com",
    "certificatemanager.googleapis.com",
    "compute.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# The network: one subnet in each region, and no server with a public address
# ---------------------------------------------------------------------------

resource "google_compute_network" "main" {
  name                    = local.name
  auto_create_subnetworks = false

  depends_on = [google_project_service.apis]
}

resource "google_compute_subnetwork" "web" {
  for_each = local.regions

  name                     = "${local.name}-${each.key}"
  region                   = each.key
  network                  = google_compute_network.main.id
  ip_cidr_range            = each.value.cidr
  private_ip_google_access = true

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.5
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

# The load balancer and its health checks come from these two ranges of
# Google. Nothing else gets in, because a network refuses what no rule allows.
resource "google_compute_firewall" "from_load_balancer" {
  name                    = "${local.name}-from-load-balancer"
  description             = "The load balancer and its health checks, to the website."
  network                 = google_compute_network.main.id
  direction               = "INGRESS"
  source_ranges           = ["35.191.0.0/16", "130.211.0.0/22"]
  target_service_accounts = [google_service_account.web.email]

  allow {
    protocol = "tcp"
    ports    = ["8080"]
  }
}

# ---------------------------------------------------------------------------
# Compute Engine: the website, in both regions
# ---------------------------------------------------------------------------

resource "google_service_account" "web" {
  account_id   = "${local.name}-server"
  display_name = "Web servers: fetch their container, write logs and measurements"

  depends_on = [google_project_service.apis]
}

resource "google_project_iam_member" "web" {
  for_each = toset([
    "roles/artifactregistry.reader",
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.web.member
}

# Each server is a Container-Optimized OS that runs one container. It reaches
# Artifact Registry over Google's own network and cannot reach the internet.
resource "google_compute_region_instance_template" "web" {
  for_each = local.regions

  name_prefix  = "${local.name}-"
  region       = each.key
  machine_type = "e2-medium"

  disk {
    source_image = "cos-cloud/cos-stable"
    disk_type    = "pd-balanced"
    disk_size_gb = 20
    boot         = true
    auto_delete  = true
  }

  network_interface {
    subnetwork = google_compute_subnetwork.web[each.key].id
  }

  service_account {
    email  = google_service_account.web.email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  metadata = {
    block-project-ssh-keys    = "true"
    enable-oslogin            = "TRUE"
    google-logging-enabled    = "true"
    google-monitoring-enabled = "true"

    user-data = <<-YAML
      #cloud-config
      write_files:
        - path: /etc/systemd/system/web.service
          permissions: "0644"
          owner: root
          content: |
            [Unit]
            Description=The website
            Wants=gcr-online.target
            After=gcr-online.target

            [Service]
            Environment="HOME=/home/web"
            ExecStartPre=/bin/mkdir -p /home/web
            ExecStartPre=/usr/bin/docker-credential-gcr configure-docker --registries=${split("/", var.web_image)[0]}
            ExecStart=/usr/bin/docker run --rm --name=web --publish=8080:8080 --env=PORT=8080 ${var.web_image}
            ExecStop=/usr/bin/docker stop web
            Restart=always
            RestartSec=10
      runcmd:
        - systemctl daemon-reload
        - systemctl start web.service
    YAML
  }

  # A template cannot be changed, so a new one is made before the old one goes.
  lifecycle {
    create_before_destroy = true
  }

  depends_on = [google_project_iam_member.web]
}

# The load balancer asks often, so that it leaves a server that stopped within
# about ten seconds.
resource "google_compute_health_check" "traffic" {
  name                = "${local.name}-traffic"
  description         = "Decides who gets requests."
  check_interval_sec  = 5
  timeout_sec         = 3
  healthy_threshold   = 2
  unhealthy_threshold = 2

  http_health_check {
    port         = 8080
    request_path = "/ready"
  }

  log_config {
    enable = true
  }

  depends_on = [google_project_service.apis]
}

# Replacing a server takes longer than sending requests elsewhere, so this one
# is more patient.
resource "google_compute_health_check" "repair" {
  name                = "${local.name}-repair"
  description         = "Decides which server is replaced."
  check_interval_sec  = 15
  timeout_sec         = 5
  healthy_threshold   = 1
  unhealthy_threshold = 4

  http_health_check {
    port         = 8080
    request_path = "/ready"
  }

  log_config {
    enable = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_region_instance_group_manager" "web" {
  for_each = local.regions

  name               = "${local.name}-${each.key}"
  region             = each.key
  base_instance_name = local.name

  version {
    instance_template = google_compute_region_instance_template.web[each.key].self_link
  }

  named_port {
    name = "http"
    port = 8080
  }

  auto_healing_policies {
    health_check      = google_compute_health_check.repair.id
    initial_delay_sec = 180
  }

  # New servers first, one in each of the three zones, and only then the old go.
  update_policy {
    type                  = "PROACTIVE"
    minimal_action        = "REPLACE"
    max_surge_fixed       = 3
    max_unavailable_fixed = 0
  }
}

resource "google_compute_region_autoscaler" "web" {
  for_each = local.regions

  name   = "${local.name}-${each.key}"
  region = each.key
  target = google_compute_region_instance_group_manager.web[each.key].id

  autoscaling_policy {
    min_replicas    = var.servers_per_region.min
    max_replicas    = var.servers_per_region.max
    cooldown_period = 90

    cpu_utilization {
      target = 0.6
    }
  }
}

# ---------------------------------------------------------------------------
# Cloud Run: the API, in both regions
# ---------------------------------------------------------------------------

# It has no rights. Give it the ones your API needs, and no more.
resource "google_service_account" "api" {
  account_id   = "${local.name}-api"
  display_name = "The API: no rights until you give it some"

  depends_on = [google_project_service.apis]
}

# Only the load balancer can reach it from the internet: the run.app address is
# off. Google asks for no sign-in here, so your API has to check its callers.
resource "google_cloud_run_v2_service" "api" {
  for_each = local.regions

  name                 = "${local.name}-api"
  location             = each.key
  ingress              = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  default_uri_disabled = true
  invoker_iam_disabled = true
  deletion_protection  = false

  # One instance waits in each region. Without one, Cloud Run cannot tell the
  # load balancer that a region is unhealthy.
  scaling {
    min_instance_count = 1
  }

  template {
    service_account = google_service_account.api.email
    timeout         = "30s"

    scaling {
      max_instance_count = 10
    }

    containers {
      image = var.api_image

      ports {
        container_port = 8080
      }

      resources {
        cpu_idle          = true
        startup_cpu_boost = true

        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      readiness_probe {
        period_seconds    = 10
        timeout_seconds   = 2
        success_threshold = 2
        failure_threshold = 3

        http_get {
          path = "/ready"
        }
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_region_network_endpoint_group" "api" {
  for_each = local.regions

  name                  = "${local.name}-api-${each.key}"
  region                = each.key
  network_endpoint_type = "SERVERLESS"

  cloud_run {
    service = google_cloud_run_v2_service.api[each.key].name
  }
}

# ---------------------------------------------------------------------------
# Google Cloud Armor: known attacks first, then the limit for each address
# ---------------------------------------------------------------------------

# The first rule that matches decides. The limit lets a request through, so the
# rules against attacks have to stand before it.
resource "google_compute_security_policy" "main" {
  name        = local.name
  description = "Refuses known attacks, and addresses that ask too often."
  type        = "CLOUD_ARMOR"

  advanced_options_config {
    json_parsing                 = "STANDARD"
    log_level                    = "NORMAL"
    request_body_inspection_size = "64KB"
  }

  dynamic "rule" {
    for_each = local.attacks

    content {
      action      = "deny(403)"
      priority    = tonumber(rule.key)
      description = rule.value.name

      match {
        expr {
          expression = "evaluatePreconfiguredWaf('${rule.value.rule}', {'sensitivity': 1})"
        }
      }
    }
  }

  # Log4j. It has a rule set of its own, which holds only named holes.
  rule {
    action      = "deny(403)"
    priority    = 1060
    description = "Log4j and other named holes"

    match {
      expr {
        expression = "evaluatePreconfiguredWaf('cve-canary')"
      }
    }
  }

  rule {
    action      = "throttle"
    priority    = 2000
    description = "A limit for each address"

    match {
      versioned_expr = "SRC_IPS_V1"

      config {
        src_ip_ranges = ["*"]
      }
    }

    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"

      rate_limit_threshold {
        count        = var.requests_per_minute_per_address
        interval_sec = 60
      }
    }
  }

  # Every policy needs this one. The limit above matches first.
  rule {
    action      = "allow"
    priority    = 2147483647
    description = "Everything else"

    match {
      versioned_expr = "SRC_IPS_V1"

      config {
        src_ip_ranges = ["*"]
      }
    }
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# Backend services: the website with a cache, and the API without
# ---------------------------------------------------------------------------

# Files such as pictures, scripts and style sheets are kept close to the users.
# Pages and answers with a cookie are not. Cloud Armor does not see requests
# that the cache answers.
resource "google_compute_backend_service" "web" {
  name                            = "${local.name}-web"
  load_balancing_scheme           = "EXTERNAL_MANAGED"
  protocol                        = "HTTP"
  port_name                       = "http"
  timeout_sec                     = 30
  connection_draining_timeout_sec = 60
  health_checks                   = [google_compute_health_check.traffic.id]
  security_policy                 = google_compute_security_policy.main.id
  enable_cdn                      = true

  cdn_policy {
    cache_mode                   = "CACHE_ALL_STATIC"
    default_ttl                  = 3600
    client_ttl                   = 3600
    max_ttl                      = 86400
    negative_caching             = true
    serve_while_stale            = 3600
    signed_url_cache_max_age_sec = 3600

    cache_key_policy {
      include_host         = true
      include_protocol     = true
      include_query_string = true
    }
  }

  dynamic "backend" {
    for_each = google_compute_region_instance_group_manager.web

    content {
      group           = backend.value.instance_group
      balancing_mode  = "UTILIZATION"
      max_utilization = 0.8
      capacity_scaler = 1
    }
  }

  log_config {
    enable      = true
    sample_rate = 1
  }
}

# A signed URL is a link that stops working after a time. The key makes Cloud
# CDN check the signature. Requests without one still get through, so your
# website has to refuse them for files that are not for everybody.
resource "google_compute_backend_service_signed_url_key" "web" {
  count = nonsensitive(var.signed_url_key != null) ? 1 : 0

  name            = "${local.name}-key"
  key_value       = var.signed_url_key
  backend_service = google_compute_backend_service.web.name
}

# Cloud Run has no health check of the load balancer. Its readiness probes tell
# whether a region is healthy.
resource "google_compute_backend_service" "api" {
  name                  = "${local.name}-api"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  security_policy       = google_compute_security_policy.main.id

  dynamic "backend" {
    for_each = google_compute_region_network_endpoint_group.api

    content {
      group = backend.value.id
    }
  }

  log_config {
    enable      = true
    sample_rate = 1
  }
}

# ---------------------------------------------------------------------------
# The certificate: made and renewed by Google, before any user arrives
# ---------------------------------------------------------------------------

# Google asks for one DNS record as proof that the name is yours. Leave that
# record in place, because every renewal needs it.
resource "google_certificate_manager_dns_authorization" "main" {
  name   = local.name
  domain = var.domain_name

  depends_on = [google_project_service.apis]
}

resource "google_certificate_manager_certificate" "main" {
  name = local.name

  managed {
    domains            = [google_certificate_manager_dns_authorization.main.domain]
    dns_authorizations = [google_certificate_manager_dns_authorization.main.id]
  }
}

resource "google_certificate_manager_certificate_map" "main" {
  name = local.name

  depends_on = [google_project_service.apis]
}

resource "google_certificate_manager_certificate_map_entry" "main" {
  name         = local.name
  map          = google_certificate_manager_certificate_map.main.name
  certificates = [google_certificate_manager_certificate.main.id]
  hostname     = var.domain_name
}

resource "google_compute_ssl_policy" "main" {
  name            = local.name
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# The load balancer: one address for the whole world
# ---------------------------------------------------------------------------

resource "google_compute_global_address" "main" {
  name = local.name

  depends_on = [google_project_service.apis]
}

# The path decides who answers: the API below /api, the website everywhere else.
resource "google_compute_url_map" "main" {
  name            = local.name
  default_service = google_compute_backend_service.web.id

  host_rule {
    hosts        = [var.domain_name]
    path_matcher = "main"
  }

  path_matcher {
    name            = "main"
    default_service = google_compute_backend_service.web.id

    path_rule {
      paths   = ["/api", "/api/*"]
      service = google_compute_backend_service.api.id
    }
  }
}

resource "google_compute_target_https_proxy" "main" {
  name            = local.name
  url_map         = google_compute_url_map.main.id
  certificate_map = "//certificatemanager.googleapis.com/${google_certificate_manager_certificate_map.main.id}"
  ssl_policy      = google_compute_ssl_policy.main.id
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "${local.name}-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.main.id
  port_range            = "443"
  target                = google_compute_target_https_proxy.main.id
}

# Port 80 only sends the browser on to HTTPS.
resource "google_compute_url_map" "to_https" {
  name = "${local.name}-to-https"

  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_target_http_proxy" "to_https" {
  name    = "${local.name}-to-https"
  url_map = google_compute_url_map.to_https.id
}

resource "google_compute_global_forwarding_rule" "http" {
  name                  = "${local.name}-http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.main.id
  port_range            = "80"
  target                = google_compute_target_http_proxy.to_https.id
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "budget" {
  display_name = "${local.name} budget"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.apis]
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
    threshold_percent = 1
    spend_basis       = "FORECASTED_SPEND"
  }

  all_updates_rule {
    monitoring_notification_channels = [google_monitoring_notification_channel.budget.id]
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "address" {
  description = "Make a DNS record of type A for your domain name with this address."
  value       = google_compute_global_address.main.address
}

output "certificate_dns_record" {
  description = "Make this DNS record first, and keep it. It proves to Google that the name is yours."
  value       = google_certificate_manager_dns_authorization.main.dns_resource_record[0]
}

output "website" {
  description = "Open this address when both records are in place and the certificate is active."
  value       = "https://${var.domain_name}"
}
