# Multi-Cloud Cost Optimization
#
# The Google Cloud project in the diagram, as one Terraform root: a bucket that
# receives the cost files of AWS and Azure, the daily Dataflow job that turns
# three exports into one FOCUS table, BigQuery, and the weekly job that writes
# the advice.
#
# What it cannot build: the exports. A person switches those on in the billing
# console of each cloud. The code of the two jobs is yours too. Both run from
# container images that you name below.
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
    design     = "multi-cloud-cost-optimization"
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
  description = "Your Apache Beam pipeline in Python as a Dataflow Flex Template image, with its digest."
  type        = string

  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.pipeline_image))
    error_message = "Name the image with its digest: ...@sha256: and 64 characters. A tag can change under you."
  }
}

variable "advice_image" {
  description = "Your weekly rightsizing job as a container image, with its digest."
  type        = string

  validation {
    condition     = can(regex("@sha256:[a-f0-9]{64}$", var.advice_image))
    error_message = "Name the image with its digest: ...@sha256: and 64 characters. A tag can change under you."
  }
}

variable "aws_export" {
  description = "Where AWS Data Exports writes, and the role that may read it. The path ends with a slash. Leave it at null until the role exists."
  type = object({
    bucket   = string
    path     = string
    role_arn = string
  })
  default = null

  validation {
    condition     = var.aws_export == null || can(regex("^arn:aws:iam::[0-9]{12}:role/.+$", var.aws_export.role_arn))
    error_message = "The role looks like arn:aws:iam::123456789012:role/read-cost-exports."
  }

  validation {
    condition     = var.aws_export == null || can(regex("^[^/].*/$", var.aws_export.path))
    error_message = "The path starts without a slash and ends with one."
  }
}

variable "azure_export" {
  description = "Where the Azure Cost Management export writes, and the app registration that may read it. The path ends with a slash. Leave it at null until the app registration exists."
  type = object({
    storage_account = string
    container       = string
    path            = string
    client_id       = string
    tenant_id       = string
  })
  default = null

  validation {
    condition     = var.azure_export == null || can(regex("^[^/].*/$", var.azure_export.path))
    error_message = "The path starts without a slash and ends with one."
  }
}

variable "google_focus_dataset" {
  description = "The dataset that Cloud Billing makes in this project when you switch on the FOCUS export. Its name starts with gcp_billing_immutable_. Leave it at null until it exists."
  type        = string
  default     = null

  validation {
    condition     = var.google_focus_dataset == null || can(regex("^[A-Za-z0-9_]+$", var.google_focus_dataset))
    error_message = "Use the name of the dataset without the project."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. Your billing account has to be in US dollars."
  type        = number
  default     = 22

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
  name = "focus-${var.name_suffix}"

  # The columns of FOCUS 1.2 that the shared table keeps, by type. A provider
  # that does not fill one leaves it empty.
  focus_columns = {
    NUMERIC = [
      "BilledCost",
      "CommitmentDiscountQuantity",
      "ConsumedQuantity",
      "ContractedCost",
      "ContractedUnitPrice",
      "EffectiveCost",
      "ListCost",
      "ListUnitPrice",
      "PricingQuantity",
    ]
    TIMESTAMP = [
      "BillingPeriodEnd",
      "BillingPeriodStart",
      "ChargePeriodEnd",
      "ChargePeriodStart",
    ]
    JSON = [
      "SkuPriceDetails",
      "Tags",
    ]
    STRING = [
      "BillingAccountId",
      "BillingAccountName",
      "BillingAccountType",
      "BillingCurrency",
      "CapacityReservationId",
      "CapacityReservationStatus",
      "ChargeCategory",
      "ChargeClass",
      "ChargeDescription",
      "ChargeFrequency",
      "CommitmentDiscountCategory",
      "CommitmentDiscountId",
      "CommitmentDiscountName",
      "CommitmentDiscountStatus",
      "CommitmentDiscountType",
      "CommitmentDiscountUnit",
      "ConsumedUnit",
      "InvoiceId",
      "InvoiceIssuerName",
      "PricingCategory",
      "PricingCurrency",
      "PricingUnit",
      "ProviderName",
      "PublisherName",
      "RegionId",
      "RegionName",
      "ResourceId",
      "ResourceName",
      "ResourceType",
      "ServiceCategory",
      "ServiceName",
      "ServiceSubcategory",
      "SkuId",
      "SkuMeter",
      "SkuPriceId",
      "SubAccountId",
      "SubAccountName",
      "SubAccountType",
    ]
  }

  # Without these a row belongs to no day, no provider and no invoice.
  required_columns = [
    "BilledCost",
    "BillingCurrency",
    "BillingPeriodStart",
    "ChargePeriodStart",
    "EffectiveCost",
    "ProviderName",
  ]

  focus_schema = flatten([
    for type, names in local.focus_columns : [
      for name in names : {
        name = name
        type = type
        mode = contains(local.required_columns, name) ? "REQUIRED" : "NULLABLE"
      }
    ]
  ])

  # FOCUS lets you add columns of your own when their names start with x_.
  own_schema = [
    { name = "x_CostCenter", type = "STRING", mode = "NULLABLE" },
    { name = "x_Environment", type = "STRING", mode = "NULLABLE" },
    { name = "x_Owner", type = "STRING", mode = "NULLABLE" },
    { name = "x_Application", type = "STRING", mode = "NULLABLE" },
    { name = "x_SourceVersion", type = "STRING", mode = "NULLABLE" },
    { name = "x_LoadedAt", type = "TIMESTAMP", mode = "REQUIRED" },
  ]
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
    "recommender.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "storage.googleapis.com",
    "storagetransfer.googleapis.com",
  ])

  service            = each.key
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Identities. Each does one job, and none has a key.
# ---------------------------------------------------------------------------

resource "google_service_account" "transfer" {
  account_id   = "focus-transfer-${var.name_suffix}"
  display_name = "Copies the cost files of AWS and Azure"

  depends_on = [google_project_service.api]
}

resource "google_service_account" "pipeline" {
  account_id   = "focus-pipeline-${var.name_suffix}"
  display_name = "Runs the Dataflow job"

  depends_on = [google_project_service.api]
}

resource "google_service_account" "advice" {
  account_id   = "focus-advice-${var.name_suffix}"
  display_name = "Runs the weekly rightsizing job"

  depends_on = [google_project_service.api]
}

resource "google_service_account" "scheduler" {
  account_id   = "focus-scheduler-${var.name_suffix}"
  display_name = "Starts the two jobs"

  depends_on = [google_project_service.api]
}

# ---------------------------------------------------------------------------
# Cloud Storage: the cost files and the tag dictionary, and a work bucket
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why this example does not follow a rule.
#
# There is no log of who reads this bucket. Turn on Data Access audit logs for
# Cloud Storage if you need one.
# trivy:ignore:GCP-0077
resource "google_storage_bucket" "files" {
  #checkov:skip=CKV_GCP_62:A second bucket for access logs is left out. Turn on Data Access audit logs for Cloud Storage if you need to know who read a file.
  name                        = "${local.name}-files"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  # Each night's file replaces the one before it. The older one stays for a
  # week, and so does an older tag dictionary.
  versioning {
    enabled = true
  }

  soft_delete_policy {
    retention_duration_seconds = 0
  }

  lifecycle_rule {
    condition {
      days_since_noncurrent_time = 7
    }

    action {
      type = "Delete"
    }
  }

  # The rows are in BigQuery by then. The tag dictionary is not touched.
  lifecycle_rule {
    condition {
      age            = 90
      matches_prefix = ["aws/", "azure/"]
      with_state     = "LIVE"
    }

    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.api]
}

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

  lifecycle_rule {
    condition {
      age            = 7
      matches_prefix = ["tmp/", "staging/"]
    }

    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.api]
}

# The four tags, and the names that people have used for them. It starts with
# examples. You change it in the bucket, and Terraform leaves it alone.
resource "google_storage_bucket_object" "tag_dictionary" {
  name         = "tags/tag-dictionary.csv"
  bucket       = google_storage_bucket.files.name
  content_type = "text/csv"

  content = join("\n", [
    "provider,tag_key,column",
    "AWS,cost-center,x_CostCenter",
    "AWS,CostCenter,x_CostCenter",
    "Microsoft,cost-center,x_CostCenter",
    "Google Cloud,cost-center,x_CostCenter",
    "AWS,environment,x_Environment",
    "Microsoft,environment,x_Environment",
    "Google Cloud,environment,x_Environment",
    "AWS,owner,x_Owner",
    "Microsoft,owner,x_Owner",
    "Google Cloud,owner,x_Owner",
    "AWS,application,x_Application",
    "Microsoft,application,x_Application",
    "Google Cloud,application,x_Application",
    "",
  ])

  lifecycle {
    ignore_changes = [content, detect_md5hash]
  }
}

# ---------------------------------------------------------------------------
# Storage Transfer Service: brings the files of AWS and Azure here every day.
# It signs in to both with a short-lived token, so no key is stored.
# ---------------------------------------------------------------------------

data "google_storage_transfer_project_service_account" "agent" {
  depends_on = [google_project_service.api]
}

resource "google_service_account_iam_member" "agent_uses_transfer" {
  service_account_id = google_service_account.transfer.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = data.google_storage_transfer_project_service_account.agent.member
}

resource "google_storage_bucket_iam_member" "transfer_files" {
  for_each = toset([
    "roles/storage.legacyBucketReader",
    "roles/storage.objectUser",
  ])

  bucket = google_storage_bucket.files.name
  role   = each.key
  member = google_service_account.transfer.member
}

resource "google_storage_transfer_job" "aws" {
  count = var.aws_export == null ? 0 : 1

  description     = "Cost files from AWS Data Exports"
  service_account = google_service_account.transfer.email

  transfer_spec {
    aws_s3_data_source {
      bucket_name = var.aws_export.bucket
      path        = var.aws_export.path
      role_arn    = var.aws_export.role_arn
    }

    gcs_data_sink {
      bucket_name = google_storage_bucket.files.name
      path        = "aws/"
    }

    # A month can still change for two weeks after it ends. Older files stay
    # where they are.
    object_conditions {
      max_time_elapsed_since_last_modification = "3024000s"
    }

    transfer_options {
      overwrite_when = "DIFFERENT"
    }
  }

  # A start day in the past means: from tomorrow on.
  schedule {
    schedule_start_date {
      year  = 2026
      month = 12
      day   = 1
    }

    start_time_of_day {
      hours   = 6
      minutes = 0
      seconds = 0
      nanos   = 0
    }
  }

  depends_on = [
    google_service_account_iam_member.agent_uses_transfer,
    google_storage_bucket_iam_member.transfer_files,
  ]
}

resource "google_storage_transfer_job" "azure" {
  count = var.azure_export == null ? 0 : 1

  description     = "Cost files from Azure Cost Management"
  service_account = google_service_account.transfer.email

  transfer_spec {
    azure_blob_storage_data_source {
      storage_account = var.azure_export.storage_account
      container       = var.azure_export.container
      path            = var.azure_export.path

      federated_identity_config {
        client_id = var.azure_export.client_id
        tenant_id = var.azure_export.tenant_id
      }
    }

    gcs_data_sink {
      bucket_name = google_storage_bucket.files.name
      path        = "azure/"
    }

    object_conditions {
      max_time_elapsed_since_last_modification = "3024000s"
    }

    transfer_options {
      overwrite_when = "DIFFERENT"
    }
  }

  schedule {
    schedule_start_date {
      year  = 2026
      month = 12
      day   = 1
    }

    start_time_of_day {
      hours   = 6
      minutes = 0
      seconds = 0
      nanos   = 0
    }
  }

  depends_on = [
    google_service_account_iam_member.agent_uses_transfer,
    google_storage_bucket_iam_member.transfer_files,
  ]
}

# ---------------------------------------------------------------------------
# BigQuery: one FOCUS table for all clouds, a small one for the dashboard, and
# the advice
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset" "cost" {
  #checkov:skip=CKV_GCP_81:Google encrypts the tables with keys that it manages. A key of your own adds a cost and a key that can lock you out, so add one when a rule of yours asks for it.
  dataset_id  = "focus_cost"
  location    = var.region
  description = "Costs of all clouds in FOCUS 1.2, and the advice made from them."

  depends_on = [google_project_service.api]
}

resource "google_bigquery_table" "focus_costs" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id  = google_bigquery_dataset.cost.dataset_id
  table_id    = "focus_costs"
  description = "One row for each charge, from every provider."
  schema      = jsonencode(concat(local.focus_schema, local.own_schema))

  # A query has to name the days it wants, or BigQuery refuses it. That keeps
  # one careless query from reading years of bills.
  require_partition_filter = true
  deletion_protection      = true

  time_partitioning {
    type  = "DAY"
    field = "ChargePeriodStart"
  }

  clustering = ["ProviderName", "x_CostCenter", "ServiceName"]
}

resource "google_bigquery_table" "daily_cost" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id          = google_bigquery_dataset.cost.dataset_id
  table_id            = "daily_cost"
  description         = "Costs added up by day, for the dashboard. The pipeline writes it after focus_costs."
  deletion_protection = true

  schema = jsonencode([
    { name = "Day", type = "DATE", mode = "REQUIRED" },
    { name = "ProviderName", type = "STRING", mode = "REQUIRED" },
    { name = "ServiceName", type = "STRING", mode = "NULLABLE" },
    { name = "SubAccountName", type = "STRING", mode = "NULLABLE" },
    { name = "BillingCurrency", type = "STRING", mode = "REQUIRED" },
    { name = "x_CostCenter", type = "STRING", mode = "NULLABLE" },
    { name = "x_Environment", type = "STRING", mode = "NULLABLE" },
    { name = "x_Owner", type = "STRING", mode = "NULLABLE" },
    { name = "x_Application", type = "STRING", mode = "NULLABLE" },
    { name = "BilledCost", type = "NUMERIC", mode = "NULLABLE" },
    { name = "EffectiveCost", type = "NUMERIC", mode = "NULLABLE" },
    { name = "ListCost", type = "NUMERIC", mode = "NULLABLE" },
    { name = "x_LoadedAt", type = "TIMESTAMP", mode = "REQUIRED" },
  ])

  time_partitioning {
    type  = "DAY"
    field = "Day"
  }
}

resource "google_bigquery_table" "advice" {
  #checkov:skip=CKV_GCP_80:The table uses keys that Google manages, for the reason given at its dataset.
  dataset_id          = google_bigquery_dataset.cost.dataset_id
  table_id            = "advice"
  description         = "What the weekly job suggested, to whom, and what came of it."
  deletion_protection = true

  schema = jsonencode([
    { name = "run_date", type = "DATE", mode = "REQUIRED" },
    { name = "provider", type = "STRING", mode = "REQUIRED" },
    { name = "kind", type = "STRING", mode = "REQUIRED", description = "idle, oversized or unused commitment" },
    { name = "resource_id", type = "STRING", mode = "NULLABLE" },
    { name = "owner", type = "STRING", mode = "NULLABLE" },
    { name = "suggestion", type = "STRING", mode = "REQUIRED" },
    { name = "source", type = "STRING", mode = "REQUIRED", description = "Where the finding came from" },
    { name = "cost_last_30_days", type = "NUMERIC", mode = "NULLABLE" },
    { name = "currency", type = "STRING", mode = "NULLABLE" },
    { name = "decision", type = "STRING", mode = "NULLABLE", description = "What the owner decided" },
  ])

  time_partitioning {
    type  = "DAY"
    field = "run_date"
  }
}

# Google's own recommendations land here once you switch their export on.
resource "google_bigquery_dataset" "recommendations" {
  #checkov:skip=CKV_GCP_81:This dataset uses keys that Google manages, like the one with the costs.
  dataset_id  = "google_recommendations"
  location    = var.region
  description = "The daily export of Google Cloud recommendations."

  depends_on = [google_project_service.api]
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
# Dataflow: converts every export to FOCUS 1.2 and matches the tags
# ---------------------------------------------------------------------------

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

resource "google_bigquery_dataset_iam_member" "pipeline_writes_cost" {
  dataset_id = google_bigquery_dataset.cost.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.pipeline.member
}

resource "google_bigquery_dataset_iam_member" "pipeline_reads_google" {
  count = var.google_focus_dataset == null ? 0 : 1

  dataset_id = var.google_focus_dataset
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.pipeline.member
}

resource "google_storage_bucket_iam_member" "pipeline_reads_files" {
  bucket = google_storage_bucket.files.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.pipeline.member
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
  name         = "templates/focus-daily.json"
  bucket       = google_storage_bucket.work.name
  content_type = "application/json"

  content = jsonencode({
    image = var.pipeline_image
    sdkInfo = {
      language = "PYTHON"
    }
    metadata = {
      name        = "focus-daily"
      description = "Converts the exports of three clouds to one FOCUS table."
      parameters = [
        {
          name     = "files"
          label    = "Cost files"
          helpText = "The bucket with the folders aws and azure."
        },
        {
          name     = "tag_dictionary"
          label    = "Tag dictionary"
          helpText = "The CSV file that maps tag names to columns."
        },
        {
          name       = "google_focus_dataset"
          label      = "Google FOCUS dataset"
          helpText   = "The dataset of the Cloud Billing FOCUS export."
          isOptional = true
        },
        {
          name     = "output_dataset"
          label    = "Output dataset"
          helpText = "The dataset with focus_costs and daily_cost."
        },
      ]
    }
  })
}

resource "google_project_iam_member" "scheduler_dataflow" {
  #checkov:skip=CKV_GCP_49:This role starts and stops Dataflow jobs in this project. It lets the scheduler use one service account, the one of the pipeline, through the grant below.
  project = var.project_id
  role    = "roles/dataflow.developer"
  member  = google_service_account.scheduler.member
}

resource "google_service_account_iam_member" "scheduler_uses_pipeline" {
  service_account_id = google_service_account.pipeline.name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.scheduler.member
}

resource "google_storage_bucket_iam_member" "scheduler_reads_template" {
  bucket = google_storage_bucket.work.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.scheduler.member
}

# Every day at 08:00 UTC, two hours after the files start to arrive. A second
# job of the same name cannot start while one is running.
resource "google_cloud_scheduler_job" "pipeline" {
  name             = "${local.name}-daily"
  description      = "Starts the Dataflow job that loads the costs."
  region           = var.region
  schedule         = "0 8 * * *"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://dataflow.googleapis.com/v1b3/projects/${var.project_id}/locations/${var.region}/flexTemplates:launch"

    headers = {
      "Content-Type" = "application/json"
    }

    body = base64encode(jsonencode({
      launchParameter = {
        jobName              = "focus-daily"
        containerSpecGcsPath = "gs://${google_storage_bucket.work.name}/${google_storage_bucket_object.template.name}"
        parameters = merge(
          {
            files          = "gs://${google_storage_bucket.files.name}"
            tag_dictionary = "gs://${google_storage_bucket.files.name}/${google_storage_bucket_object.tag_dictionary.name}"
            output_dataset = "${var.project_id}.${google_bigquery_dataset.cost.dataset_id}"
          },
          {
            for name, dataset in { google_focus_dataset = var.google_focus_dataset } :
            name => "${var.project_id}.${dataset}" if dataset != null
          },
        )
        environment = {
          serviceAccountEmail = google_service_account.pipeline.email
          machineType         = "e2-standard-2"
          numWorkers          = 1
          maxWorkers          = 2
          subnetwork          = "regions/${var.region}/subnetworks/${google_compute_subnetwork.pipeline.name}"
          ipConfiguration     = "WORKER_IP_PRIVATE"
          tempLocation        = "gs://${google_storage_bucket.work.name}/tmp"
          stagingLocation     = "gs://${google_storage_bucket.work.name}/staging"
        }
      }
    }))

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [
    google_project_iam_member.pipeline,
    google_project_iam_member.scheduler_dataflow,
    google_service_account_iam_member.scheduler_uses_pipeline,
  ]
}

# ---------------------------------------------------------------------------
# Cloud Run: the weekly rightsizing job. It writes advice and changes nothing.
# ---------------------------------------------------------------------------

resource "google_project_iam_member" "advice_queries" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.advice.member
}

resource "google_bigquery_dataset_iam_member" "advice_reads" {
  for_each = {
    cost            = google_bigquery_dataset.cost.dataset_id
    recommendations = google_bigquery_dataset.recommendations.dataset_id
  }

  dataset_id = each.value
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.advice.member
}

resource "google_bigquery_table_iam_member" "advice_writes" {
  dataset_id = google_bigquery_dataset.cost.dataset_id
  table_id   = google_bigquery_table.advice.table_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.advice.member
}

resource "google_storage_bucket_iam_member" "advice_reads_files" {
  bucket = google_storage_bucket.files.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.advice.member
}

# The address of the chat channel that gets the advice. Whoever has it can post
# there, so it is a secret. You add its value by hand, and it never reaches the
# Terraform state.
resource "google_secret_manager_secret" "webhook" {
  secret_id = "${local.name}-advice-webhook"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_iam_member" "advice_webhook" {
  secret_id = google_secret_manager_secret.webhook.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.advice.member
}

resource "google_cloud_run_v2_job" "advice" {
  name                = "${local.name}-advice"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1

    template {
      service_account = google_service_account.advice.email
      max_retries     = 1
      timeout         = "1800s"

      containers {
        image = var.advice_image

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        env {
          name  = "COST_DATASET"
          value = "${var.project_id}.${google_bigquery_dataset.cost.dataset_id}"
        }

        env {
          name  = "RECOMMENDATIONS_DATASET"
          value = "${var.project_id}.${google_bigquery_dataset.recommendations.dataset_id}"
        }

        env {
          name  = "FILES_BUCKET"
          value = google_storage_bucket.files.name
        }

        # The job reads the secret itself when it runs, so it can be built
        # before the secret has a value.
        env {
          name  = "WEBHOOK_SECRET"
          value = google_secret_manager_secret.webhook.id
        }

        env {
          name  = "LOOKBACK_DAYS"
          value = "30"
        }
      }
    }
  }

  depends_on = [google_project_service.api]
}

resource "google_cloud_run_v2_job_iam_member" "scheduler_runs_advice" {
  location = google_cloud_run_v2_job.advice.location
  name     = google_cloud_run_v2_job.advice.name
  role     = "roles/run.invoker"
  member   = google_service_account.scheduler.member
}

resource "google_cloud_scheduler_job" "advice" {
  name             = "${local.name}-weekly"
  description      = "Starts the rightsizing job."
  region           = var.region
  schedule         = "0 12 * * 1"
  time_zone        = "Etc/UTC"
  attempt_deadline = "180s"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.advice.id}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_runs_advice]
}

# ---------------------------------------------------------------------------
# The people who build the dashboard. They read, and change nothing.
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset_iam_member" "readers" {
  dataset_id = google_bigquery_dataset.cost.dataset_id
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
  display_name = "Budget of the cost platform"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.api]
}

resource "google_billing_budget" "this" {
  billing_account = var.billing_account_id
  display_name    = "Multi-cloud cost platform (${var.name_suffix})"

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

output "transfer_identity" {
  description = "The number that goes into the trust policy of the AWS role, and into the federated credential in Azure."
  value       = google_service_account.transfer.unique_id
}

output "files_bucket" {
  description = "Where the cost files arrive. The tag dictionary is in its folder tags."
  value       = google_storage_bucket.files.name
}

output "cost_dataset" {
  description = "The dataset the dashboard reads."
  value       = "${var.project_id}.${google_bigquery_dataset.cost.dataset_id}"
}

output "recommendations_dataset" {
  description = "Where the export of Google Cloud recommendations has to go."
  value       = "${var.project_id}.${google_bigquery_dataset.recommendations.dataset_id}"
}

output "webhook_secret" {
  description = "Add the address of your chat channel to this secret."
  value       = google_secret_manager_secret.webhook.id
}
