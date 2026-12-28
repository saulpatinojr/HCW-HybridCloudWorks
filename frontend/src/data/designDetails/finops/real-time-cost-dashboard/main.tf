# Real-time Cost Dashboard
#
# The Google Cloud project in the diagram, as one Terraform root. The fast path:
# a job that reads usage from Cloud Monitoring, Pub/Sub, a Dataflow job that
# multiplies usage by list price, and BigQuery. The daily path: a job that puts
# billed cost beside the estimate. And a job that warns about a sudden jump.
#
# What it cannot build: the two billing exports, which a person switches on in
# the Billing console, and the report in Data Studio. The code of the jobs is
# yours too. They run from the two container images that you name below.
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

provider "google" {
  project = var.project_id
  region  = var.region

  # The Billing Budgets API wants to know which project a call belongs to.
  billing_project       = var.project_id
  user_project_override = true

  default_labels = {
    design     = "real-time-cost-dashboard"
    managed-by = "terraform"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The ID of an empty project that holds only this design."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Use the project ID, such as finops-example-123, and not its name or number."
  }
}

variable "region" {
  description = "The region everything is built in. It has to be one that Cloud Billing can export to."
  type        = string
  default     = "us-central1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.region))
    error_message = "Use the name of a region, such as us-central1."
  }
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits. Bucket names are shared by the whole world, so they need it."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "watched_projects" {
  description = "The IDs of the projects whose usage you want to see. The collector may read their metrics and nothing else."
  type        = set(string)

  validation {
    condition     = length(var.watched_projects) > 0
    error_message = "Name at least one project."
  }
}

variable "finops_group" {
  description = "The Google group whose members build the dashboard and read the tables."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+[.][^@ ]+$", var.finops_group))
    error_message = "Use the email address of the group, such as finops@example.com."
  }
}

variable "image_repository" {
  description = "The name of the Artifact Registry repository, in this project and region, that holds your two images."
  type        = string
}

variable "pipeline_image" {
  description = "Your streaming Apache Beam pipeline in Python as a Dataflow Flex Template image, with its digest."
  type        = string

  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.pipeline_image))
    error_message = "Name the image with its digest: ...@sha256: and 64 characters. A tag can change under you."
  }
}

variable "jobs_image" {
  description = "One container image with your three small jobs, with its digest. It is started with collect, reconcile or alert as its argument."
  type        = string

  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.jobs_image))
    error_message = "Name the image with its digest: ...@sha256: and 64 characters. A tag can change under you."
  }
}

variable "spend_jump" {
  description = "When a team's estimate counts as a jump: it is this many times what is usual, and at least this many dollars above it."
  type = object({
    times_usual = number
    minimum_usd = number
  })
  default = {
    times_usual = 1.5
    minimum_usd = 25
  }

  validation {
    condition     = var.spend_jump.times_usual > 1 && var.spend_jump.minimum_usd >= 0
    error_message = "Use more than 1 for times_usual, and 0 or more for minimum_usd."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. Your billing account has to be in US dollars."
  type        = number
  default     = 175

  validation {
    condition     = var.monthly_budget_usd >= 1 && floor(var.monthly_budget_usd) == var.monthly_budget_usd
    error_message = "Use a whole number of dollars."
  }
}

variable "billing_account_id" {
  description = "The billing account that pays for this project, such as 000000-000000-000000."
  type        = string

  validation {
    condition     = can(regex("^[A-F0-9]{6}-[A-F0-9]{6}-[A-F0-9]{6}$", var.billing_account_id))
    error_message = "A billing account ID has three groups of six characters: 000000-000000-000000."
  }
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

locals {
  name = "spend-${var.name_suffix}"

  # The three jobs on Cloud Run. They share one image, and each has an identity
  # of its own.
  jobs = {
    collect = {
      schedule    = "*/5 * * * *"
      timeout     = "240s"
      description = "Reads the usage of the last minutes from Cloud Monitoring and puts it on Pub/Sub."
      env = {
        TOPIC            = google_pubsub_topic.usage.id
        WATCHED_PROJECTS = join(",", sort(var.watched_projects))
        # New metrics can take four minutes to show, so the job reads the five
        # minutes before those.
        DELAY_MINUTES  = "5"
        WINDOW_MINUTES = "5"
      }
    }

    reconcile = {
      schedule    = "0 10 * * *"
      timeout     = "1800s"
      description = "Copies billed cost from the billing export to the table beside the estimates."
      env = {
        EXPORT_DATASET = "${var.project_id}.${google_bigquery_dataset.billing_export.dataset_id}"
        BILLED_TABLE   = "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.billed_cost.table_id}"
        # Billing data keeps arriving for days, so each run writes these days
        # again.
        LOOKBACK_DAYS = "5"
        SETTLE_HOURS  = "24"
      }
    }

    alert = {
      schedule    = "*/15 * * * *"
      timeout     = "240s"
      description = "Compares the last hour and the last 24 hours with the week before."
      env = {
        ESTIMATES_TABLE = "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.usage_estimates.table_id}"
        ALERTS_TABLE    = "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.spend_alerts.table_id}"
        WEBHOOK_SECRET  = google_secret_manager_secret.webhook.id
        TIMES_USUAL     = tostring(var.spend_jump.times_usual)
        MINIMUM_USD     = tostring(var.spend_jump.minimum_usd)
        WINDOW_HOURS    = "1,24"
      }
    }
  }
}

data "google_project" "this" {
  project_id = var.project_id
}

# ---------------------------------------------------------------------------
# The APIs this design needs
# ---------------------------------------------------------------------------

resource "google_project_service" "api" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "bigquery.googleapis.com",
    "bigquerydatatransfer.googleapis.com",
    "bigquerystorage.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "cloudscheduler.googleapis.com",
    "compute.googleapis.com",
    "dataflow.googleapis.com",
    "iam.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "storage.googleapis.com",
  ])

  service            = each.key
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Identities. Each does one job, and none has a key.
# ---------------------------------------------------------------------------

resource "google_service_account" "job" {
  for_each = toset(["alert", "collect", "reconcile"])

  account_id   = "spend-${each.key}-${var.name_suffix}"
  display_name = "Runs the ${each.key} job"

  depends_on = [google_project_service.api]
}

resource "google_service_account" "pipeline" {
  account_id   = "spend-pipeline-${var.name_suffix}"
  display_name = "Runs the streaming Dataflow job"

  depends_on = [google_project_service.api]
}

resource "google_service_account" "scheduler" {
  account_id   = "spend-scheduler-${var.name_suffix}"
  display_name = "Starts the three jobs"

  depends_on = [google_project_service.api]
}

# The collector reads metrics in the projects you named. It sees numbers, and
# none of the data that those projects hold.
resource "google_project_iam_member" "collector_reads_metrics" {
  for_each = var.watched_projects

  project = each.value
  role    = "roles/monitoring.viewer"
  member  = google_service_account.job["collect"].member
}

# ---------------------------------------------------------------------------
# Pub/Sub: the stream of usage
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why this example does not follow a rule.
resource "google_pubsub_topic" "usage" {
  #checkov:skip=CKV_GCP_83:Google encrypts the messages with keys that it manages. They hold usage numbers and resource names, and a key of your own adds a cost and a key that can lock you out.
  name = "${local.name}-usage"

  # Usage stays in this region while it waits.
  message_storage_policy {
    allowed_persistence_regions = [var.region]
  }

  depends_on = [google_project_service.api]
}

resource "google_pubsub_subscription" "usage" {
  name  = "${local.name}-usage-dataflow"
  topic = google_pubsub_topic.usage.id

  # Usage waits here for up to three days when the pipeline is down.
  message_retention_duration = "259200s"
  ack_deadline_seconds       = 60

  # Never remove the subscription because it was quiet.
  expiration_policy {
    ttl = ""
  }
}

resource "google_pubsub_topic_iam_member" "collector_publishes" {
  topic  = google_pubsub_topic.usage.id
  role   = "roles/pubsub.publisher"
  member = google_service_account.job["collect"].member
}

resource "google_pubsub_subscription_iam_member" "pipeline_reads" {
  for_each = toset([
    "roles/pubsub.subscriber",
    "roles/pubsub.viewer",
  ])

  subscription = google_pubsub_subscription.usage.id
  role         = each.key
  member       = google_service_account.pipeline.member
}

# ---------------------------------------------------------------------------
# BigQuery: the billing export, the estimates, the billed cost, and one view
# that shows both
# ---------------------------------------------------------------------------

# Empty until you pick it in the Billing console. Google adds its own account to
# it as an owner. Tables here never expire, because the export does not write a
# deleted row again.
resource "google_bigquery_dataset" "billing_export" {
  #checkov:skip=CKV_GCP_81:Google encrypts the tables with keys that it manages. When a rule of yours asks for a key of your own, set it on this dataset before you switch on the export.
  dataset_id  = "billing_export"
  location    = var.region
  description = "The detailed usage cost export and the pricing export of Cloud Billing."

  depends_on = [google_project_service.api]
}

resource "google_bigquery_dataset" "spend" {
  #checkov:skip=CKV_GCP_81:Google encrypts the tables with keys that it manages. A key of your own adds a cost and a key that can lock you out, so add one when a rule of yours asks for it.
  dataset_id  = "spend"
  location    = var.region
  description = "Estimated spend by the hour, billed cost beside it, and the alerts."

  depends_on = [google_project_service.api]
}

resource "google_bigquery_table" "usage_estimates" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  #checkov:skip=CKV_GCP_121:Estimates can be lost. The billed cost replaces them a day or two later.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "usage_estimates"
  description         = "Usage times list price, in windows of five minutes. An estimate, and never what you are billed."
  deletion_protection = false

  schema = jsonencode([
    { name = "usage_hour", type = "TIMESTAMP", mode = "REQUIRED", description = "The start of the hour" },
    { name = "window_start", type = "TIMESTAMP", mode = "REQUIRED" },
    { name = "project_id", type = "STRING", mode = "REQUIRED" },
    { name = "resource_name", type = "STRING", mode = "NULLABLE" },
    { name = "team", type = "STRING", mode = "NULLABLE" },
    { name = "service", type = "STRING", mode = "REQUIRED" },
    { name = "sku_id", type = "STRING", mode = "REQUIRED" },
    { name = "metric_type", type = "STRING", mode = "REQUIRED" },
    { name = "usage_amount", type = "NUMERIC", mode = "REQUIRED" },
    { name = "usage_unit", type = "STRING", mode = "REQUIRED" },
    { name = "list_price", type = "NUMERIC", mode = "REQUIRED" },
    { name = "estimated_cost", type = "NUMERIC", mode = "REQUIRED" },
  ])

  # Thirteen months, so a month can be compared with the same one last year.
  time_partitioning {
    type          = "DAY"
    field         = "usage_hour"
    expiration_ms = 34560000000
  }

  clustering = ["team", "service"]
}

resource "google_bigquery_table" "billed_cost" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  #checkov:skip=CKV_GCP_121:The daily job can write this table again from the billing export. Terraform does not delete that dataset while it holds tables.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "billed_cost"
  description         = "Cost after credits from the billing export, by the hour."
  deletion_protection = false

  schema = jsonencode([
    { name = "usage_hour", type = "TIMESTAMP", mode = "REQUIRED" },
    { name = "project_id", type = "STRING", mode = "NULLABLE" },
    { name = "resource_name", type = "STRING", mode = "NULLABLE" },
    { name = "team", type = "STRING", mode = "NULLABLE" },
    { name = "service", type = "STRING", mode = "REQUIRED" },
    { name = "sku_id", type = "STRING", mode = "REQUIRED" },
    { name = "currency", type = "STRING", mode = "REQUIRED" },
    { name = "billed_cost", type = "NUMERIC", mode = "REQUIRED" },
    { name = "loaded_at", type = "TIMESTAMP", mode = "REQUIRED" },
  ])

  time_partitioning {
    type          = "DAY"
    field         = "usage_hour"
    expiration_ms = 34560000000
  }

  clustering = ["team", "service"]
}

# You fill the next two tables. Without a row here a metric has no price, and a
# project has no team.
resource "google_bigquery_table" "metric_prices" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "metric_prices"
  description         = "Which metric is billed by which SKU, and how to get from one unit to the other."
  deletion_protection = true

  schema = jsonencode([
    { name = "metric_type", type = "STRING", mode = "REQUIRED" },
    { name = "label_filter", type = "STRING", mode = "NULLABLE", description = "Such as one machine family" },
    { name = "service", type = "STRING", mode = "REQUIRED" },
    { name = "sku_id", type = "STRING", mode = "REQUIRED" },
    { name = "units_per_point", type = "NUMERIC", mode = "REQUIRED", description = "Turns a point of the metric into the unit of the price" },
  ])
}

resource "google_bigquery_table" "teams" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "teams"
  description         = "Who owns which project, and what they planned to spend."
  deletion_protection = true

  schema = jsonencode([
    { name = "project_id", type = "STRING", mode = "REQUIRED" },
    { name = "team", type = "STRING", mode = "REQUIRED" },
    { name = "monthly_budget_usd", type = "NUMERIC", mode = "NULLABLE" },
  ])
}

resource "google_bigquery_table" "spend_alerts" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "spend_alerts"
  description         = "Each jump that was found, and whether a person says it was real."
  deletion_protection = true

  schema = jsonencode([
    { name = "alerted_at", type = "TIMESTAMP", mode = "REQUIRED" },
    { name = "window_hours", type = "INTEGER", mode = "REQUIRED" },
    { name = "team", type = "STRING", mode = "NULLABLE" },
    { name = "service", type = "STRING", mode = "NULLABLE" },
    { name = "estimated_cost", type = "NUMERIC", mode = "REQUIRED" },
    { name = "usual_cost", type = "NUMERIC", mode = "REQUIRED" },
    { name = "verdict", type = "STRING", mode = "NULLABLE", description = "What it turned out to be" },
  ])
}

# Both numbers side by side. Once an hour has billed cost, that is the one to
# use, and is_estimate says which one you are looking at.
resource "google_bigquery_table" "spend_by_hour" {
  #checkov:skip=CKV_GCP_80:A view stores no rows, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view stores no rows, and Terraform writes it again from this file.
  dataset_id          = google_bigquery_dataset.spend.dataset_id
  table_id            = "spend_by_hour"
  description         = "Estimated and billed cost for each hour, project, team and service."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT
        usage_hour,
        project_id,
        team,
        service,
        SUM(estimated_cost) AS estimated_cost,
        SUM(billed_cost) AS billed_cost,
        COALESCE(SUM(billed_cost), SUM(estimated_cost)) AS best_known_cost,
        SUM(billed_cost) IS NULL AS is_estimate
      FROM (
        SELECT
          usage_hour, project_id, team, service,
          estimated_cost, CAST(NULL AS NUMERIC) AS billed_cost
        FROM `${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.usage_estimates.table_id}`
        UNION ALL
        SELECT
          usage_hour, project_id, team, service,
          CAST(NULL AS NUMERIC) AS estimated_cost, billed_cost
        FROM `${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.billed_cost.table_id}`
      )
      GROUP BY usage_hour, project_id, team, service
    SQL
  }
}

# ---------------------------------------------------------------------------
# A network for the Dataflow worker. It has no address on the internet.
# ---------------------------------------------------------------------------

resource "google_compute_network" "pipeline" {
  #checkov:skip=CKV2_GCP_18:A network without rules refuses every incoming connection, and the workers need none. Dataflow moves data between them through its own service.
  name                    = local.name
  auto_create_subnetworks = false

  depends_on = [google_project_service.api]
}

resource "google_compute_subnetwork" "pipeline" {
  name                     = local.name
  region                   = var.region
  network                  = google_compute_network.pipeline.id
  ip_cidr_range            = "10.20.0.0/26"
  private_ip_google_access = true

  log_config {
    aggregation_interval = "INTERVAL_10_MIN"
    flow_sampling        = 0.5
    metadata             = "INCLUDE_ALL_METADATA"
  }
}

# ---------------------------------------------------------------------------
# Dataflow: usage times list price, with the team of each project
# ---------------------------------------------------------------------------

# This bucket holds only the template and temporary files of Dataflow. They need
# no access log and no older versions.
# trivy:ignore:GCP-0077
# trivy:ignore:GCP-0078
resource "google_storage_bucket" "work" {
  #checkov:skip=CKV_GCP_62:This bucket holds only the template and temporary files of Dataflow, so nobody needs a log of who read them.
  #checkov:skip=CKV_GCP_78:Temporary files need no older versions, and Terraform writes the template again from this file.
  name                        = "${local.name}-work"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  soft_delete_policy {
    retention_duration_seconds = 0
  }

  # The folder staging is left alone. The job reads it again when it restarts.
  lifecycle_rule {
    condition {
      age            = 7
      matches_prefix = ["tmp/"]
    }

    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.api]
}

resource "google_project_iam_member" "pipeline" {
  for_each = toset([
    "roles/bigquery.jobUser",
    "roles/bigquery.readSessionUser",
    "roles/dataflow.worker",
  ])

  project = var.project_id
  role    = each.key
  member  = google_service_account.pipeline.member
}

resource "google_bigquery_dataset_iam_member" "pipeline_reads" {
  for_each = {
    prices = google_bigquery_dataset.billing_export.dataset_id
    spend  = google_bigquery_dataset.spend.dataset_id
  }

  dataset_id = each.value
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.pipeline.member
}

resource "google_bigquery_table_iam_member" "pipeline_writes" {
  dataset_id = google_bigquery_dataset.spend.dataset_id
  table_id   = google_bigquery_table.usage_estimates.table_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.pipeline.member
}

resource "google_storage_bucket_iam_member" "pipeline_work" {
  bucket = google_storage_bucket.work.name
  role   = "roles/storage.objectUser"
  member = google_service_account.pipeline.member
}

resource "google_artifact_registry_repository_iam_member" "pipeline_image" {
  location   = var.region
  repository = var.image_repository
  role       = "roles/artifactregistry.reader"
  member     = google_service_account.pipeline.member

  depends_on = [google_project_service.api]
}

# The file that "gcloud dataflow flex-template build" would write: which image
# to start, and which settings it takes.
resource "google_storage_bucket_object" "template" {
  name         = "templates/spend-stream.json"
  bucket       = google_storage_bucket.work.name
  content_type = "application/json"

  content = jsonencode({
    image = var.pipeline_image
    sdkInfo = {
      language = "PYTHON"
    }
    metadata = {
      name        = "spend-stream"
      description = "Multiplies usage by list price and adds the team."
      streaming   = true
      parameters = [
        {
          name     = "subscription"
          label    = "Subscription"
          helpText = "The Pub/Sub subscription with the usage."
        },
        {
          name     = "export_dataset"
          label    = "Billing export dataset"
          helpText = "The dataset with the pricing export."
        },
        {
          name     = "spend_dataset"
          label    = "Spend dataset"
          helpText = "The dataset with metric_prices, teams and usage_estimates."
        },
      ]
    }
  })
}

resource "google_dataflow_flex_template_job" "stream" {
  #checkov:skip=CKV_GCP_90:The job uses keys that Google manages, like the topic it reads and the table it writes.
  name                    = "${local.name}-stream"
  region                  = var.region
  container_spec_gcs_path = "gs://${google_storage_bucket.work.name}/${google_storage_bucket_object.template.name}"
  service_account_email   = google_service_account.pipeline.email
  enable_streaming_engine = true
  machine_type            = "e2-standard-2"
  num_workers             = 1
  max_workers             = 2
  ip_configuration        = "WORKER_IP_PRIVATE"
  subnetwork              = "regions/${var.region}/subnetworks/${google_compute_subnetwork.pipeline.name}"
  temp_location           = "gs://${google_storage_bucket.work.name}/tmp"
  staging_location        = "gs://${google_storage_bucket.work.name}/staging"

  # Finish what was read before the job ends.
  on_delete = "drain"

  parameters = {
    subscription   = google_pubsub_subscription.usage.id
    export_dataset = "${var.project_id}.${google_bigquery_dataset.billing_export.dataset_id}"
    spend_dataset  = "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}"
  }

  depends_on = [
    google_artifact_registry_repository_iam_member.pipeline_image,
    google_bigquery_dataset_iam_member.pipeline_reads,
    google_bigquery_table.metric_prices,
    google_bigquery_table.teams,
    google_bigquery_table_iam_member.pipeline_writes,
    google_project_iam_member.pipeline,
    google_pubsub_subscription_iam_member.pipeline_reads,
    google_storage_bucket_iam_member.pipeline_work,
  ]
}

# ---------------------------------------------------------------------------
# Cloud Run: the collector, the daily reconciliation and the alert
# ---------------------------------------------------------------------------

# The address the alert is posted to. Whoever has it can post there, so it is a
# secret. You add its value by hand, and it never reaches the Terraform state.
resource "google_secret_manager_secret" "webhook" {
  secret_id = "${local.name}-alert-webhook"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_iam_member" "alert_webhook" {
  secret_id = google_secret_manager_secret.webhook.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.job["alert"].member
}

resource "google_project_iam_member" "jobs_query" {
  for_each = toset(["alert", "reconcile"])

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.job[each.key].member
}

resource "google_bigquery_dataset_iam_member" "reconcile_reads_export" {
  dataset_id = google_bigquery_dataset.billing_export.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.job["reconcile"].member
}

resource "google_bigquery_dataset_iam_member" "jobs_read_spend" {
  for_each = toset(["alert", "reconcile"])

  dataset_id = google_bigquery_dataset.spend.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.job[each.key].member
}

resource "google_bigquery_table_iam_member" "jobs_write" {
  for_each = {
    alert     = google_bigquery_table.spend_alerts.table_id
    reconcile = google_bigquery_table.billed_cost.table_id
  }

  dataset_id = google_bigquery_dataset.spend.dataset_id
  table_id   = each.value
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.job[each.key].member
}

resource "google_cloud_run_v2_job" "job" {
  for_each = local.jobs

  name                = "${local.name}-${each.key}"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1

    template {
      service_account = google_service_account.job[each.key].email
      max_retries     = 1
      timeout         = each.value.timeout

      containers {
        image = var.jobs_image
        args  = [each.key]

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        dynamic "env" {
          for_each = each.value.env

          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [google_project_service.api]
}

resource "google_cloud_run_v2_job_iam_member" "scheduler_runs" {
  for_each = google_cloud_run_v2_job.job

  location = each.value.location
  name     = each.value.name
  role     = "roles/run.invoker"
  member   = google_service_account.scheduler.member
}

resource "google_cloud_scheduler_job" "job" {
  for_each = local.jobs

  name             = "${local.name}-${each.key}"
  description      = each.value.description
  region           = var.region
  schedule         = each.value.schedule
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.job[each.key].id}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_runs]
}

# ---------------------------------------------------------------------------
# The people who build the dashboard. They read, and change nothing.
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset_iam_member" "readers" {
  dataset_id = google_bigquery_dataset.spend.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = "group:${var.finops_group}"
}

resource "google_project_iam_member" "readers_query" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = "group:${var.finops_group}"
}

# ---------------------------------------------------------------------------
# A budget for this project. It sends an email and stops nothing.
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "budget" {
  display_name = "Budget of the cost dashboard"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.api]
}

resource "google_billing_budget" "this" {
  billing_account = var.billing_account_id
  display_name    = "Real-time cost dashboard (${var.name_suffix})"

  budget_filter {
    projects = ["projects/${data.google_project.this.number}"]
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
  }

  depends_on = [google_project_service.api]
}

# ---------------------------------------------------------------------------
# What you need for the next steps
# ---------------------------------------------------------------------------

output "billing_export_dataset" {
  description = "Pick this dataset in the Billing console, for both exports."
  value       = "${var.project_id}.${google_bigquery_dataset.billing_export.dataset_id}"
}

output "tables_to_fill" {
  description = "Two tables that you fill: the price of each metric, and the team of each project."
  value = [
    "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.metric_prices.table_id}",
    "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.teams.table_id}",
  ]
}

output "dashboard_view" {
  description = "The view the dashboard reads."
  value       = "${var.project_id}.${google_bigquery_dataset.spend.dataset_id}.${google_bigquery_table.spend_by_hour.table_id}"
}

output "webhook_secret" {
  description = "Add the address of your on-call tool to this secret."
  value       = google_secret_manager_secret.webhook.id
}
