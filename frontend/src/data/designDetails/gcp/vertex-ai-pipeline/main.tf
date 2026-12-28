# Vertex AI Pipeline
#
# The place where the pipeline in the diagram runs, as one Terraform root: the
# buckets and the BigQuery table with the features, the feature store that
# serves them, two registries for images and pipeline templates, an endpoint
# for the predictions, and an identity for each part.
#
# Google calls the platform the Gemini platform since 2026. Its resources in
# Terraform still start with google_vertex_ai.
#
# Four things are not in this file, because a pipeline or a person makes them:
# the pipeline itself, its weekly schedule, the model on the endpoint and the
# monitoring job. Read the "Deployment steps" on the page before you apply this.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget needs the last two lines. They count the calls on this project.
provider "google" {
  project               = var.project_id
  region                = var.region
  billing_project       = var.project_id
  user_project_override = true

  default_labels = {
    design     = "vertex-ai-pipeline"
    managed-by = "terraform"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The ID of the Google Cloud project everything is built in. Use one project for tests and one for production, and apply this file once in each."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Use the ID of the project, such as my-ml-project. It has 6 to 30 lowercase letters, digits or hyphens."
  }
}

variable "region" {
  description = "The region everything is built in. Model monitoring is offered in these four only."
  type        = string
  default     = "us-central1"

  validation {
    condition     = contains(["us-central1", "europe-west4", "asia-east1", "asia-southeast1"], var.region)
    error_message = "Use us-central1, europe-west4, asia-east1 or asia-southeast1. Model monitoring is not offered elsewhere."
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

variable "ci_member" {
  description = "The identity of your CI/CD system, for example serviceAccount:build@my-build-project.iam.gserviceaccount.com. It uploads images and templates and starts runs."
  type        = string
}

variable "approver_group" {
  description = "The address of the Google group of the people who may put a model on the endpoint."
  type        = string
}

variable "application_members" {
  description = "The applications that ask for predictions, for example serviceAccount:shop@my-shop-project.iam.gserviceaccount.com."
  type        = set(string)
  default     = []
}

variable "endpoint_number" {
  description = "The name of the endpoint, which Google wants as a number of at most ten digits. Your applications use it in every call."
  type        = string
  default     = "1001"

  validation {
    condition     = can(regex("^[1-9][0-9]{0,9}$", var.endpoint_number))
    error_message = "Use one to ten digits, and do not start with a zero."
  }
}

variable "online_store_max_nodes" {
  description = "How many nodes the online store may grow to. It always has at least one, and each costs $0.94 an hour."
  type        = number
  default     = 2

  validation {
    condition     = var.online_store_max_nodes >= 1 && var.online_store_max_nodes <= 10
    error_message = "Use 1 to 10. The most is ten times the smallest size, which is one node here."
  }
}

variable "alert_email" {
  description = "Who hears when the live inputs drift away from the training data."
  type        = string
}

variable "billing_account_id" {
  description = "The billing account of the project, in the form 012345-6789AB-CDEF01. The budget belongs to it."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account_id))
    error_message = "Use the form 012345-6789AB-CDEF01."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 900
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

data "google_project" "main" {}

locals {
  apis = toset([
    "aiplatform.googleapis.com",
    "artifactregistry.googleapis.com",
    "bigquery.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "compute.googleapis.com",
    "containerscanning.googleapis.com",
    "iam.googleapis.com",
    "monitoring.googleapis.com",
    "storage.googleapis.com",
  ])

  # An example: what a shop knows about a customer. Replace it with your own
  # features. The training data and the online store both come from this list.
  features = {
    orders_90d          = { type = "INTEGER", description = "Orders in the last 90 days." }
    spend_90d_usd       = { type = "FLOAT", description = "Money spent in the last 90 days." }
    days_since_order    = { type = "INTEGER", description = "Days since the last order." }
    support_tickets_90d = { type = "INTEGER", description = "Questions to support in the last 90 days." }
  }

  buckets = {
    data = "raw data"
    runs = "what each step of a pipeline run leaves behind, models included"
  }
}

resource "google_project_service" "apis" {
  for_each = local.apis

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Who may do what
# ---------------------------------------------------------------------------

# Every step of a pipeline runs as this account. Without it, Google uses the
# default account of Compute Engine, which can do far more.
resource "google_service_account" "pipeline" {
  account_id   = "ml-pipeline-${var.name_suffix}"
  display_name = "Runs the steps of the pipeline"

  depends_on = [google_project_service.apis]
}

# Google asks for this role for pipelines. It can also deploy a model, so the
# rule that a person approves first has to hold in the code of your pipeline.
resource "google_project_iam_member" "platform_users" {
  for_each = {
    pipeline  = google_service_account.pipeline.member
    ci        = var.ci_member
    approvers = "group:${var.approver_group}"
  }

  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = each.value
}

resource "google_project_iam_member" "pipeline_queries" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.pipeline.member
}

# Whoever starts a run has to be allowed to hand it this account.
resource "google_service_account_iam_member" "starters" {
  for_each = {
    ci        = var.ci_member
    approvers = "group:${var.approver_group}"
  }

  service_account_id = google_service_account.pipeline.name
  role               = "roles/iam.serviceAccountUser"
  member             = each.value
}

# An application may ask for a prediction, and change nothing.
resource "google_project_iam_custom_role" "predict" {
  role_id     = "askForPredictions_${var.name_suffix}"
  title       = "Ask for predictions (${var.name_suffix})"
  description = "Calls an endpoint. Cannot deploy, change or delete a model."
  permissions = ["aiplatform.endpoints.predict"]
}

resource "google_project_iam_member" "applications_predict" {
  for_each = var.application_members

  project = var.project_id
  role    = google_project_iam_custom_role.predict.id
  member  = each.value
}

# To send the features of a customer along, it reads them from the store first.
resource "google_project_iam_member" "applications_features" {
  for_each = var.application_members

  project = var.project_id
  role    = "roles/aiplatform.featurestoreDataViewer"
  member  = each.value
}

# ---------------------------------------------------------------------------
# Cloud Storage: raw data, and the output of the runs
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
resource "google_storage_bucket" "main" {
  #checkov:skip=CKV_GCP_62:Access logs of a bucket need a second bucket and somebody who reads them. Turn on the Data Access audit logs of Cloud Storage when you want to know who read a file.
  for_each = local.buckets

  name                        = "${var.project_id}-ml-${each.key}-${var.name_suffix}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  # A file that was replaced or deleted can be brought back for 30 days.
  versioning {
    enabled = true
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }
    condition {
      days_since_noncurrent_time = 30
      with_state                 = "ARCHIVED"
    }
  }

  depends_on = [google_project_service.apis]
}

# The pipeline reads the raw data and cannot change it.
resource "google_storage_bucket_iam_member" "pipeline" {
  for_each = {
    data = "roles/storage.objectViewer"
    runs = "roles/storage.objectUser"
  }

  bucket = google_storage_bucket.main[each.key].name
  role   = each.value
  member = google_service_account.pipeline.member
}

# ---------------------------------------------------------------------------
# BigQuery: the features, with their history
# ---------------------------------------------------------------------------

# Only the pipeline writes here. Give your data scientists READER when they
# need it.
resource "google_bigquery_dataset" "features" {
  #checkov:skip=CKV_GCP_81:BigQuery encrypts every table with keys that Google looks after, for free. Take a key of your own when a rule asks you to control or audit its use.
  dataset_id  = "ml_features_${var.name_suffix}"
  description = "The features of the model, with their history."
  location    = var.region

  access {
    role          = "OWNER"
    special_group = "projectOwners"
  }

  access {
    role          = "WRITER"
    user_by_email = google_service_account.pipeline.email
  }

  depends_on = [google_project_service.apis]
}

# A new row for each customer and each time, and nothing is overwritten. So a
# training run can ask what was known on a day in the past.
resource "google_bigquery_table" "customer_features" {
  #checkov:skip=CKV_GCP_80:As for the dataset above.
  dataset_id          = google_bigquery_dataset.features.dataset_id
  table_id            = "customer_features"
  description         = "One row for each customer and each time its features were worked out."
  deletion_protection = true
  clustering          = ["customer_id"]

  schema = jsonencode(concat(
    [
      { name = "customer_id", type = "STRING", mode = "REQUIRED", description = "Who the features are about. A number, not a name or an address." },
      { name = "feature_timestamp", type = "TIMESTAMP", mode = "REQUIRED", description = "When the features were worked out." },
    ],
    [for name, feature in local.features : {
      name        = name
      type        = feature.type
      mode        = "NULLABLE"
      description = feature.description
    }],
  ))

  time_partitioning {
    type  = "DAY"
    field = "feature_timestamp"
  }
}

# ---------------------------------------------------------------------------
# Feature store: the same features for training and for serving
# ---------------------------------------------------------------------------

resource "google_vertex_ai_feature_group" "customers" {
  name        = "customers_${var.name_suffix}"
  description = "What is known about a customer."
  region      = var.region

  big_query {
    big_query_source {
      input_uri = "bq://${var.project_id}.${google_bigquery_dataset.features.dataset_id}.${google_bigquery_table.customer_features.table_id}"
    }
    entity_id_columns = ["customer_id"]
  }
}

resource "google_vertex_ai_feature_group_feature" "customers" {
  for_each = local.features

  name          = each.key
  description   = each.value.description
  region        = var.region
  feature_group = google_vertex_ai_feature_group.customers.name
}

# The largest line of the bill. One node of Bigtable runs day and night, even
# when nobody asks. A cheaper kind of store, called Optimized, is being retired:
# Google takes no new ones and switches it off on February 17, 2027.
resource "google_vertex_ai_feature_online_store" "main" {
  name   = "online_${var.name_suffix}"
  region = var.region

  bigtable {
    auto_scaling {
      min_node_count         = 1
      max_node_count         = var.online_store_max_nodes
      cpu_utilization_target = 50
    }
  }

  depends_on = [google_project_service.apis]
}

# Copies the newest features of every customer into the online store at 04:00.
resource "google_vertex_ai_feature_online_store_featureview" "customers" {
  name                 = "customers"
  region               = var.region
  feature_online_store = google_vertex_ai_feature_online_store.main.name

  sync_config {
    cron = "TZ=Etc/UTC 0 4 * * *"
  }

  feature_registry_source {
    feature_groups {
      feature_group_id = google_vertex_ai_feature_group.customers.name
      feature_ids      = [for feature in google_vertex_ai_feature_group_feature.customers : feature.name]
    }
  }
}

# ---------------------------------------------------------------------------
# Artifact Registry: images of the steps and of the model, and templates
# ---------------------------------------------------------------------------

# Every new image is scanned for known weaknesses, because the Container
# Scanning API is on. A scan costs $0.26.
resource "google_artifact_registry_repository" "images" {
  #checkov:skip=CKV_GCP_84:Artifact Registry encrypts images with keys that Google looks after, for free. Take a key of your own when a rule asks you to control or audit its use.
  repository_id = "ml-images-${var.name_suffix}"
  description   = "Images of the pipeline steps and of the model server"
  format        = "DOCKER"
  location      = var.region

  # A tag always means the same image, so a run can be repeated.
  docker_config {
    immutable_tags = true
  }

  depends_on = [google_project_service.apis]
}

resource "google_artifact_registry_repository" "templates" {
  #checkov:skip=CKV_GCP_84:As for the images above.
  repository_id = "ml-templates-${var.name_suffix}"
  description   = "Compiled pipelines"
  format        = "KFP"
  location      = var.region

  depends_on = [google_project_service.apis]
}

locals {
  repositories = {
    images    = google_artifact_registry_repository.images.repository_id
    templates = google_artifact_registry_repository.templates.repository_id
  }
}

resource "google_artifact_registry_repository_iam_member" "ci_writes" {
  for_each = local.repositories

  location   = var.region
  repository = each.value
  role       = "roles/artifactregistry.writer"
  member     = var.ci_member
}

resource "google_artifact_registry_repository_iam_member" "pipeline_reads" {
  for_each = local.repositories

  location   = var.region
  repository = each.value
  role       = "roles/artifactregistry.reader"
  member     = google_service_account.pipeline.member
}

# ---------------------------------------------------------------------------
# Online inference: an endpoint, still without a model
# ---------------------------------------------------------------------------

# It costs nothing until somebody deploys a model to it. Do not turn on
# request-response logging here: model monitoring keeps its own log of the
# requests, and the two do not go together.
resource "google_vertex_ai_endpoint" "predictions" {
  #checkov:skip=CKV2_GCP_33:Applications reach it at the public address of Google's API, over TLS and with an identity that may ask for predictions. Use Private Service Connect when they all run in one of your networks.
  #checkov:skip=CKV2_GCP_24:Google encrypts the model on the endpoint with keys that it looks after, for free. Take a key of your own when a rule asks you to control or audit its use.
  name         = var.endpoint_number
  display_name = "customer-predictions-${var.name_suffix}"
  description  = "Answers the applications with the approved model."
  location     = var.region
  region       = var.region

  # A deployment decides which model gets the traffic, and not this file.
  lifecycle {
    ignore_changes = [traffic_split]
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# Where the messages go: drift, and the budget
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "email" {
  for_each = {
    drift  = var.alert_email
    budget = var.budget_email
  }

  display_name = "ML pipeline ${each.key} ${var.name_suffix}"
  type         = "email"

  labels = {
    email_address = each.value
  }

  depends_on = [google_project_service.apis]
}

# It speaks up. It does not stop anything from running.
resource "google_billing_budget" "main" {
  billing_account = var.billing_account_id
  display_name    = "ml-pipeline-${var.name_suffix}"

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
    monitoring_notification_channels = [google_monitoring_notification_channel.email["budget"].id]
  }

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "pipeline_service_account" {
  description = "Name this account every time a run is started or scheduled."
  value       = google_service_account.pipeline.email
}

output "pipeline_root" {
  description = "The folder where runs leave their output."
  value       = "gs://${google_storage_bucket.main["runs"].name}/pipeline-root"
}

output "registries" {
  description = "Your CI/CD system uploads images to the first address and compiled pipelines to the second."
  value = {
    images    = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
    templates = "https://${var.region}-kfp.pkg.dev/${var.project_id}/${google_artifact_registry_repository.templates.repository_id}"
  }
}

output "endpoint" {
  description = "Deploy the approved model to this endpoint."
  value       = google_vertex_ai_endpoint.predictions.id
}

output "drift_channel" {
  description = "Give this notification channel to the monitoring job."
  value       = google_monitoring_notification_channel.email["drift"].id
}
