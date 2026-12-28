# Cloud Run Microservices
#
# Everything in the diagram, as one Terraform root: a public Cloud Run service
# that answers at once, a Pub/Sub topic for the slow work, an Eventarc trigger
# that hands each message to an internal Cloud Run service, a topic for the
# messages that keep failing, and a PostgreSQL database on a private server.
#
# A sample container from Google stands in for both of your services.
# Read the "Deployment steps" on the page before you apply this. Two of them,
# the password and the dead-letter setting, are commands that you run yourself.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget at the end needs the two lines in the middle: calls are counted
# against this project, not against the tool that makes them.
provider "google" {
  project               = var.project_id
  region                = var.region
  user_project_override = true
  billing_project       = var.project_id

  default_labels = {
    design     = "cloud-run-microservices"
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
  description = "The region everything is built in."
  type        = string
  default     = "us-central1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.region))
    error_message = "Use the name of a region, such as us-central1."
  }
}

variable "zone" {
  description = "The zone of the database server, in the region above."
  type        = string
  default     = "us-central1-a"

  validation {
    condition     = startswith(var.zone, "${var.region}-")
    error_message = "Use a zone of the region above, such as us-central1-a."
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

variable "api_image" {
  description = "The container of the public service. It listens on port 8080. The default is a sample from Google. For your own, name a digest: ...@sha256:..."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "worker_image" {
  description = "The container of the internal service. It listens on port 8080 and takes events by POST. The default is a sample from Google. For your own, name a digest: ...@sha256:..."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "database_image" {
  description = "PostgreSQL, from the copy of Docker Hub that Google keeps. The default is version 18.7. Name a newer digest to update it."
  type        = string
  default     = "mirror.gcr.io/library/postgres@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc"

  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.database_image))
    error_message = "End the name with a digest: @sha256: and 64 characters."
  }
}

variable "api_min_instances" {
  description = "How many instances of the public service wait for requests. With 0 the first request after a quiet time takes longer."
  type        = number
  default     = 0

  validation {
    condition     = var.api_min_instances >= 0 && var.api_min_instances <= 20
    error_message = "Use a number from 0 to 20."
  }
}

variable "alert_email" {
  description = "Who hears about messages that kept failing."
  type        = string
}

variable "billing_account_id" {
  description = "The billing account that pays for the project, such as 000000-000000-000000."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget emails are measured against."
  type        = number
  default     = 38
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

locals {
  name = "orders-${var.name_suffix}"

  # The name that Compute Engine gives to the data disk of the server.
  data_disk = "/dev/disk/by-id/google-data"
}

data "google_project" "main" {}

resource "google_project_service" "apis" {
  for_each = toset([
    "billingbudgets.googleapis.com",
    "cloudtrace.googleapis.com",
    "compute.googleapis.com",
    "eventarc.googleapis.com",
    "monitoring.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Who may do what: one service account for each part
# ---------------------------------------------------------------------------

resource "google_service_account" "api" {
  account_id   = "${local.name}-api"
  display_name = "Public service: may publish to one topic"

  depends_on = [google_project_service.apis]
}

resource "google_service_account" "worker" {
  account_id   = "${local.name}-worker"
  display_name = "Internal service: may read the database password"

  depends_on = [google_project_service.apis]
}

resource "google_service_account" "trigger" {
  account_id   = "${local.name}-trigger"
  display_name = "Eventarc: may call the internal service"

  depends_on = [google_project_service.apis]
}

resource "google_service_account" "database" {
  account_id   = "${local.name}-db"
  display_name = "Database server: may read its password and write logs"

  depends_on = [google_project_service.apis]
}

resource "google_pubsub_topic_iam_member" "api_publishes" {
  topic  = google_pubsub_topic.orders.id
  role   = "roles/pubsub.publisher"
  member = google_service_account.api.member
}

# Eventarc signs its calls as this account, and Cloud Run refuses all others.
resource "google_cloud_run_v2_service_iam_member" "trigger_calls_worker" {
  name     = google_cloud_run_v2_service.worker.name
  location = google_cloud_run_v2_service.worker.location
  role     = "roles/run.invoker"
  member   = google_service_account.trigger.member
}

resource "google_secret_manager_secret_iam_member" "password_readers" {
  for_each = {
    worker   = google_service_account.worker.member
    database = google_service_account.database.member
  }

  secret_id = google_secret_manager_secret.password.id
  role      = "roles/secretmanager.secretAccessor"
  member    = each.value
}

resource "google_project_iam_member" "database_reports" {
  for_each = toset([
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.database.member
}

# ---------------------------------------------------------------------------
# The public service: answers at once, and publishes the slow work
# ---------------------------------------------------------------------------

# Anybody can call it, so your code has to check who is calling.
resource "google_cloud_run_v2_service" "api" {
  name                 = "${local.name}-api"
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = true
  deletion_protection  = false

  scaling {
    min_instance_count = var.api_min_instances
  }

  template {
    service_account = google_service_account.api.email
    timeout         = "30s"

    scaling {
      max_instance_count = 20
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

      env {
        name  = "ORDERS_TOPIC"
        value = google_pubsub_topic.orders.id
      }
    }
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# Pub/Sub: the messages, and a second topic for the ones that keep failing
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of it is not followed here.
resource "google_pubsub_topic" "orders" {
  #checkov:skip=CKV_GCP_83:Pub/Sub encrypts every message with a key that Google holds, for free. Take a key of your own when you must control or audit its use.
  name = local.name

  # The messages stay in this region while they wait.
  message_storage_policy {
    allowed_persistence_regions = [var.region]
  }

  depends_on = [google_project_service.apis]
}

resource "google_pubsub_topic" "dead_letters" {
  #checkov:skip=CKV_GCP_83:As for the topic above.
  name = "${local.name}-dead-letters"

  message_storage_policy {
    allowed_persistence_regions = [var.region]
  }

  depends_on = [google_project_service.apis]
}

# A topic without a subscription forgets its messages. This one keeps them for
# seven days, so that somebody can look.
resource "google_pubsub_subscription" "dead_letters" {
  name                       = "${local.name}-dead-letters"
  topic                      = google_pubsub_topic.dead_letters.id
  message_retention_duration = "604800s"
  ack_deadline_seconds       = 60

  # It must not go away because nothing failed for a month.
  expiration_policy {
    ttl = ""
  }
}

# Pub/Sub itself moves a failed message: it takes it from the subscription of
# Eventarc and publishes it to the dead-letter topic. It needs a role for each.
resource "google_pubsub_topic_iam_member" "pubsub_moves_failed" {
  topic  = google_pubsub_topic.dead_letters.id
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:service-${data.google_project.main.number}@gcp-sa-pubsub.iam.gserviceaccount.com"

  depends_on = [google_eventarc_trigger.orders]
}

resource "google_pubsub_subscription_iam_member" "pubsub_moves_failed" {
  subscription = google_eventarc_trigger.orders.transport[0].pubsub[0].subscription
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:service-${data.google_project.main.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

# ---------------------------------------------------------------------------
# Eventarc: turns each message into an event and calls the internal service
# ---------------------------------------------------------------------------

# Eventarc makes the subscription to the topic by itself. Terraform cannot set
# a dead-letter topic on it, so the command for that is in the outputs.
resource "google_eventarc_trigger" "orders" {
  name            = local.name
  location        = var.region
  service_account = google_service_account.trigger.email

  matching_criteria {
    attribute = "type"
    value     = "google.cloud.pubsub.topic.v1.messagePublished"
  }

  transport {
    pubsub {
      topic = google_pubsub_topic.orders.id
    }
  }

  destination {
    cloud_run_service {
      service = google_cloud_run_v2_service.worker.name
      region  = var.region
    }
  }

  depends_on = [google_cloud_run_v2_service_iam_member.trigger_calls_worker]
}

# ---------------------------------------------------------------------------
# The internal service: does the work, and nobody can call it from outside
# ---------------------------------------------------------------------------

resource "google_cloud_run_v2_service" "worker" {
  name                = "${local.name}-worker"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = false

  template {
    service_account                  = google_service_account.worker.email
    timeout                          = "60s"
    max_instance_request_concurrency = 10

    # The database takes 100 connections. Ten instances with a few each fit.
    scaling {
      max_instance_count = 10
    }

    # Direct VPC egress. Only calls to private addresses take this way.
    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"

      network_interfaces {
        network    = google_compute_network.main.id
        subnetwork = google_compute_subnetwork.main.id
      }
    }

    containers {
      image = var.worker_image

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

      env {
        name  = "DATABASE_HOST"
        value = google_compute_instance.database.network_interface[0].network_ip
      }

      env {
        name  = "DATABASE_NAME"
        value = "orders"
      }

      env {
        name  = "DATABASE_USER"
        value = "orders"
      }

      # The name of the secret and not the password. Your code reads the
      # password from Secret Manager when it starts.
      env {
        name  = "DATABASE_PASSWORD_SECRET"
        value = "${google_secret_manager_secret.password.id}/versions/latest"
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.password_readers]
}

# ---------------------------------------------------------------------------
# The private network
# ---------------------------------------------------------------------------

resource "google_compute_network" "main" {
  name                    = local.name
  auto_create_subnetworks = false

  depends_on = [google_project_service.apis]
}

# Cloud Run asks for a range of /26 or larger. This one leaves room to grow.
resource "google_compute_subnetwork" "main" {
  name                     = local.name
  region                   = var.region
  network                  = google_compute_network.main.id
  ip_cidr_range            = "10.10.0.0/24"
  private_ip_google_access = true

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.5
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

# Cloud Run instances take their addresses from the subnet, and a rule for
# incoming traffic cannot name them in another way. Nothing else gets in.
resource "google_compute_firewall" "to_database" {
  name                    = "${local.name}-to-database"
  description             = "The internal service, to PostgreSQL."
  network                 = google_compute_network.main.id
  direction               = "INGRESS"
  source_ranges           = [google_compute_subnetwork.main.ip_cidr_range]
  target_service_accounts = [google_service_account.database.email]

  allow {
    protocol = "tcp"
    ports    = ["5432"]
  }
}

# ---------------------------------------------------------------------------
# The database: PostgreSQL in a container on a server with a private address
# ---------------------------------------------------------------------------

# Terraform makes the empty secret. You put the password in, so it never shows
# up in the state of Terraform. The server waits until it is there.
resource "google_secret_manager_secret" "password" {
  secret_id = "${local.name}-database-password"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_disk" "data" {
  #checkov:skip=CKV_GCP_37:Compute Engine encrypts every disk with a key that Google holds, for free. Take a key of your own when you must control or audit its use.
  name = "${local.name}-data"
  type = "pd-balanced"
  size = 20
  zone = var.zone

  depends_on = [google_project_service.apis]
}

# A snapshot every night, kept for 14 days.
resource "google_compute_resource_policy" "nightly" {
  name   = "${local.name}-nightly"
  region = var.region

  snapshot_schedule_policy {
    schedule {
      daily_schedule {
        days_in_cycle = 1
        start_time    = "04:00"
      }
    }

    retention_policy {
      max_retention_days    = 14
      on_source_disk_delete = "KEEP_AUTO_SNAPSHOTS"
    }

    snapshot_properties {
      storage_locations = [var.region]
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_compute_disk_resource_policy_attachment" "nightly" {
  name = google_compute_resource_policy.nightly.name
  disk = google_compute_disk.data.name
  zone = var.zone
}

# The server has no way to the internet. It reaches the container, the secret
# and the logs over Google's own network.
resource "google_compute_instance" "database" {
  #checkov:skip=CKV_GCP_38:As for the data disk above. The boot disk holds the system and no orders.
  name                      = "${local.name}-db"
  zone                      = var.zone
  machine_type              = "e2-small"
  allow_stopping_for_update = true
  deletion_protection       = true

  boot_disk {
    initialize_params {
      image = "cos-cloud/cos-stable"
      size  = 10
      type  = "pd-balanced"
    }
  }

  attached_disk {
    source      = google_compute_disk.data.id
    device_name = "data"
  }

  network_interface {
    subnetwork = google_compute_subnetwork.main.id
  }

  service_account {
    email  = google_service_account.database.email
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

    # The disk is formatted once, when it is empty. The database does not start
    # before its disk is in place and its password is in memory.
    user-data = <<-YAML
      #cloud-config
      bootcmd:
        - blkid ${local.data_disk} || mkfs.ext4 -m 0 ${local.data_disk}
        - fsck.ext4 -p ${local.data_disk}
        - mkdir -p /mnt/disks/data
        - mount -o discard,defaults ${local.data_disk} /mnt/disks/data
      write_files:
        - path: /etc/postgres/prepare.sh
          permissions: "0644"
          owner: root
          content: |
            set -eu
            umask 077
            grep -q " /mnt/disks/data " /proc/mounts
            mkdir -p /run/postgres
            token=$(curl -sf -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token | sed 's/.*"access_token":"\([^"]*\)".*/\1/')
            curl -sf -H "Authorization: Bearer $token" https://secretmanager.googleapis.com/v1/${google_secret_manager_secret.password.id}/versions/latest:access | sed -n 's/.*"data": *"\([^"]*\)".*/\1/p' | base64 -d > /run/postgres/password
            test -s /run/postgres/password
            chmod 0444 /run/postgres/password
        - path: /etc/systemd/system/postgres.service
          permissions: "0644"
          owner: root
          content: |
            [Unit]
            Description=PostgreSQL
            Wants=gcr-online.target
            After=gcr-online.target

            [Service]
            ExecStartPre=/bin/sh /etc/postgres/prepare.sh
            ExecStart=/usr/bin/docker run --rm --name=postgres --publish=5432:5432 --shm-size=256m --volume=/mnt/disks/data:/var/lib/postgresql --volume=/run/postgres/password:/run/secrets/password:ro --env=POSTGRES_DB=orders --env=POSTGRES_USER=orders --env=POSTGRES_PASSWORD_FILE=/run/secrets/password ${var.database_image}
            ExecStop=/usr/bin/docker stop -t 60 postgres
            Restart=always
            RestartSec=30
      runcmd:
        - systemctl daemon-reload
        - systemctl start --no-block postgres.service
    YAML
  }

  depends_on = [
    google_project_iam_member.database_reports,
    google_secret_manager_secret_iam_member.password_readers,
  ]
}

# ---------------------------------------------------------------------------
# An email when a message kept failing
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "alerts" {
  display_name = "${local.name} alerts"
  type         = "email"

  labels = {
    email_address = var.alert_email
  }

  depends_on = [google_project_service.apis]
}

resource "google_monitoring_alert_policy" "dead_letters" {
  display_name          = "${local.name}: messages kept failing"
  combiner              = "OR"
  severity              = "WARNING"
  notification_channels = [google_monitoring_notification_channel.alerts.id]

  conditions {
    display_name = "Something is in the dead-letter subscription"

    condition_threshold {
      filter          = "resource.type = \"pubsub_subscription\" AND resource.labels.subscription_id = \"${google_pubsub_subscription.dead_letters.name}\" AND metric.type = \"pubsub.googleapis.com/subscription/num_undelivered_messages\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MAX"
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "The internal service failed on a message several times. Look at its logs, then at the messages in the subscription ${google_pubsub_subscription.dead_letters.name}. They stay there for seven days."
  }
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

output "api_url" {
  description = "Your users call this address."
  value       = google_cloud_run_v2_service.api.uri
}

output "set_password_command" {
  description = "Run this once. It makes a random password and puts it into the secret without showing it."
  value       = "openssl rand -hex 24 | tr -d '\\n' | gcloud secrets versions add ${google_secret_manager_secret.password.secret_id} --project=${var.project_id} --data-file=-"
}

output "dead_letter_command" {
  description = "Run this once, and again whenever the trigger is made anew. It sends a message to the dead-letter topic after ten tries."
  value       = "gcloud pubsub subscriptions update ${google_eventarc_trigger.orders.transport[0].pubsub[0].subscription} --dead-letter-topic=${google_pubsub_topic.dead_letters.id} --max-delivery-attempts=10 --ack-deadline=120"
}
