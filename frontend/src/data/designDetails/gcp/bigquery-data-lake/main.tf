# BigQuery Data Lake
#
# Everything in the diagram but Looker, as one Terraform root: a Cloud Storage
# bucket for the raw files, a nightly load and one SQL query that turn them
# into a BigQuery table, policy tags on the columns with personal data, views
# for the analysts, a key of your own, and the scans of Knowledge Catalog.
#
# The table and the query are a small example with orders, for you to replace.
# Looker is bought from Google and connected by a person. Read the "Deployment
# steps" on the page before you apply this.

terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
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
    design     = "bigquery-data-lake"
    managed-by = "terraform"
  }
}

# Only for the identity of Knowledge Catalog, which is a beta resource.
provider "google-beta" {
  project               = var.project_id
  region                = var.region
  billing_project       = var.project_id
  user_project_override = true
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The ID of the Google Cloud project everything is built in. The project has to exist, with billing turned on."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Use the ID of the project, such as my-data-project. It has 6 to 30 lowercase letters, digits or hyphens."
  }
}

variable "region" {
  description = "The region everything is built in. The files, the tables and the key have to be in the same one."
  type        = string
  default     = "us-central1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.region))
    error_message = "Use the name of one region, such as us-central1. US and EU are not regions."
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

variable "source_members" {
  description = "The systems that bring files, for example serviceAccount:shop@my-shop-project.iam.gserviceaccount.com. They may add files and do nothing else."
  type        = set(string)
  default     = []
}

variable "analyst_group" {
  description = "The address of the Google group of your analysts. They may query the views."
  type        = string
}

variable "personal_data_group" {
  description = "The address of the Google group of the few people who may read the whole table, with the columns that hold personal data."
  type        = string
}

variable "alert_email" {
  description = "Who hears when a check of the data fails."
  type        = string
}

variable "coldline_after_days" {
  description = "How many days a raw file stays in Standard storage before it moves to Coldline, where storing costs a fifth and reading costs money."
  type        = number
  default     = 90

  validation {
    condition     = var.coldline_after_days >= 30
    error_message = "Use 30 days or more. Moving a file costs money too."
  }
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
  description = "The monthly amount the budget alerts are measured against. Raise it by what Looker costs you if you buy it in this project."
  type        = number
  default     = 45
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

data "google_project" "main" {}

locals {
  apis = toset([
    "bigquery.googleapis.com",
    "bigquerydatatransfer.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudkms.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "datacatalog.googleapis.com",
    "dataplex.googleapis.com",
    "iam.googleapis.com",
    "monitoring.googleapis.com",
    "storage.googleapis.com",
  ])

  # The same columns for the landing table and the clean one. Only the loader can
  # open the landing table, so only the clean one gets the policy tag.
  order_columns = [
    { name = "order_id", type = "STRING", mode = "REQUIRED", description = "One for each order." },
    { name = "ordered_at", type = "TIMESTAMP", mode = "REQUIRED", description = "When the order was placed, in UTC." },
    { name = "customer_id", type = "STRING", mode = "NULLABLE", description = "A number that means nothing outside the shop." },
    { name = "customer_email", type = "STRING", mode = "NULLABLE", description = "Personal data. A policy tag closes this column in the clean table." },
    { name = "country", type = "STRING", mode = "NULLABLE", description = "Two letters, such as US." },
    { name = "amount_usd", type = "NUMERIC", mode = "NULLABLE", description = "What the customer paid." },
  ]

  personal_columns = ["customer_email"]

  # Knowledge Catalog looks at yesterday only, so a scan reads one partition.
  yesterday = "order_date = DATE_SUB(CURRENT_DATE('UTC'), INTERVAL 1 DAY)"
}

resource "google_project_service" "apis" {
  for_each = local.apis

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# Cloud KMS: one key of your own for the files and the tables
# ---------------------------------------------------------------------------

# A key ring can never be deleted, so its name stays taken after a destroy.
resource "google_kms_key_ring" "lake" {
  name     = "data-lake-${var.name_suffix}"
  location = var.region

  depends_on = [google_project_service.apis]
}

resource "google_kms_crypto_key" "lake" {
  name            = "lake"
  key_ring        = google_kms_key_ring.lake.id
  rotation_period = "7776000s"

  # Without this key nobody can read the lake again.
  lifecycle {
    prevent_destroy = true
  }
}

data "google_storage_project_service_account" "main" {
  depends_on = [google_project_service.apis]
}

data "google_bigquery_default_service_account" "main" {
  depends_on = [google_project_service.apis]
}

resource "google_project_service_identity" "catalog" {
  provider = google-beta

  service = "dataplex.googleapis.com"

  depends_on = [google_project_service.apis]
}

# Google's own services use the key for you. No person gets a right to it.
resource "google_kms_crypto_key_iam_member" "services" {
  for_each = {
    storage  = data.google_storage_project_service_account.main.member
    bigquery = "serviceAccount:${data.google_bigquery_default_service_account.main.email}"
    catalog  = "serviceAccount:${google_project_service_identity.catalog.email}"
  }

  crypto_key_id = google_kms_crypto_key.lake.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = each.value
}

# ---------------------------------------------------------------------------
# Cloud Storage: the raw files, as they came
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
resource "google_storage_bucket" "raw" {
  #checkov:skip=CKV_GCP_62:Access logs of a bucket need a second bucket and somebody who reads them. Turn on the Data Access audit logs of Cloud Storage when you want to know who read a file.
  name                        = "${var.project_id}-raw-${var.name_suffix}"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  encryption {
    default_kms_key_name = google_kms_crypto_key.lake.id
  }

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

  lifecycle_rule {
    action {
      type          = "SetStorageClass"
      storage_class = "COLDLINE"
    }
    condition {
      age                   = var.coldline_after_days
      matches_storage_class = ["STANDARD"]
      with_state            = "LIVE"
    }
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

resource "google_storage_bucket_iam_member" "sources" {
  for_each = var.source_members

  bucket = google_storage_bucket.raw.name
  role   = "roles/storage.objectCreator"
  member = each.value
}

# ---------------------------------------------------------------------------
# Policy tags: who may read a column with personal data
# ---------------------------------------------------------------------------

resource "google_data_catalog_taxonomy" "sensitivity" {
  region                 = var.region
  display_name           = "data-lake-${var.name_suffix}"
  description            = "How careful to be with a column."
  activated_policy_types = ["FINE_GRAINED_ACCESS_CONTROL"]

  depends_on = [google_project_service.apis]
}

resource "google_data_catalog_policy_tag" "personal" {
  taxonomy     = google_data_catalog_taxonomy.sensitivity.id
  display_name = "personal-data"
  description  = "Says who a person is or how to reach them."
}

# The query that writes the table gets it too, because it may have to read what
# is there already.
resource "google_data_catalog_policy_tag_iam_member" "readers" {
  for_each = {
    people = "group:${var.personal_data_group}"
    loader = google_service_account.loader.member
  }

  policy_tag = google_data_catalog_policy_tag.personal.name
  role       = "roles/datacatalog.categoryFineGrainedReader"
  member     = each.value
}

# ---------------------------------------------------------------------------
# BigQuery: a landing table, the clean table, and views for the analysts
# ---------------------------------------------------------------------------

# Each dataset lists everybody who may use it. The basic roles of the project,
# such as Viewer, open none of them.

# Holds one day of files for as long as the query needs them.
resource "google_bigquery_dataset" "landing" {
  dataset_id  = "landing_${var.name_suffix}"
  description = "The files of the last day, before they are cleaned."
  location    = var.region

  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }

  access {
    role          = "OWNER"
    special_group = "projectOwners"
  }

  access {
    role          = "WRITER"
    user_by_email = google_service_account.loader.email
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

resource "google_bigquery_table" "landing_orders" {
  #checkov:skip=CKV_GCP_121:Every night overwrites this table, so there is nothing in it to protect.
  dataset_id          = google_bigquery_dataset.landing.dataset_id
  table_id            = "orders"
  description         = "Overwritten every night."
  deletion_protection = false
  schema              = jsonencode(local.order_columns)

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }
}

resource "google_bigquery_dataset" "lake" {
  dataset_id  = "lake_${var.name_suffix}"
  description = "Clean tables. Analysts reach them through the views in the other dataset."
  location    = var.region

  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }

  access {
    role          = "OWNER"
    special_group = "projectOwners"
  }

  access {
    role          = "WRITER"
    user_by_email = google_service_account.loader.email
  }

  access {
    role           = "READER"
    group_by_email = var.personal_data_group
  }

  access {
    role          = "READER"
    user_by_email = google_project_service_identity.catalog.email
  }

  # Makes every view in the dataset for reports an authorized view.
  access {
    dataset {
      dataset {
        project_id = var.project_id
        dataset_id = google_bigquery_dataset.reports.dataset_id
      }
      target_types = ["VIEWS"]
    }
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

# One partition for each day. A query has to say which days it wants.
resource "google_bigquery_table" "orders" {
  dataset_id               = google_bigquery_dataset.lake.dataset_id
  table_id                 = "orders"
  description              = "One row for each order."
  deletion_protection      = true
  require_partition_filter = true
  clustering               = ["country", "customer_id"]

  schema = jsonencode(concat(
    [{ name = "order_date", type = "DATE", mode = "REQUIRED", description = "The day of the order, in UTC." }],
    [for column in local.order_columns : merge(column, {
      for key, value in { policyTags = { names = [google_data_catalog_policy_tag.personal.name] } } : key => value
      if contains(local.personal_columns, column.name)
    })],
  ))

  time_partitioning {
    type  = "DAY"
    field = "order_date"
  }

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }
}

resource "google_bigquery_dataset" "reports" {
  dataset_id  = "reports_${var.name_suffix}"
  description = "Views for people and for Looker. They hold no data of their own."
  location    = var.region

  default_encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }

  access {
    role          = "OWNER"
    special_group = "projectOwners"
  }

  access {
    role           = "READER"
    group_by_email = var.analyst_group
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

# It leaves the email address out, and goes back two years at most.
resource "google_bigquery_table" "orders_view" {
  #checkov:skip=CKV_GCP_80:A view holds no data. The table it reads is encrypted with your key.
  #checkov:skip=CKV_GCP_121:A view can be made again from this file at any time.
  dataset_id          = google_bigquery_dataset.reports.dataset_id
  table_id            = "orders"
  description         = "Orders of the last two years, without personal data."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT order_date, order_id, ordered_at, customer_id, country, amount_usd
      FROM `${var.project_id}.${google_bigquery_table.orders.dataset_id}.${google_bigquery_table.orders.table_id}`
      WHERE order_date >= DATE_SUB(CURRENT_DATE('UTC'), INTERVAL 2 YEAR)
    SQL
  }
}

# Being allowed to run a query opens no data. The datasets above decide that.
resource "google_project_iam_member" "query_jobs" {
  for_each = {
    analysts = "group:${var.analyst_group}"
    people   = "group:${var.personal_data_group}"
    loader   = google_service_account.loader.member
  }

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = each.value
}

# ---------------------------------------------------------------------------
# Load and transform: every night, for the day before
# ---------------------------------------------------------------------------

resource "google_service_account" "loader" {
  account_id   = "lake-loader-${var.name_suffix}"
  display_name = "Loads and cleans the files of the data lake"

  depends_on = [google_project_service.apis]
}

resource "google_storage_bucket_iam_member" "loader" {
  bucket = google_storage_bucket.raw.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.loader.member
}

# Loading is free. It reads the folder of yesterday, such as
# orders/dt=2027-01-31, and overwrites the landing table.
resource "google_bigquery_data_transfer_config" "load" {
  display_name           = "data-lake-${var.name_suffix}-load"
  location               = var.region
  data_source_id         = "google_cloud_storage"
  schedule               = "every day 02:00"
  destination_dataset_id = google_bigquery_dataset.landing.dataset_id
  service_account_name   = google_service_account.loader.email

  params = {
    data_path_template              = "gs://${google_storage_bucket.raw.name}/orders/dt={run_time-24h|\"%Y-%m-%d\"}/*.json"
    destination_table_name_template = google_bigquery_table.landing_orders.table_id
    file_format                     = "JSON"
    max_bad_records                 = "0"
    write_disposition               = "MIRROR"
  }

  encryption_configuration {
    kms_key_name = google_kms_crypto_key.lake.id
  }

  depends_on = [
    google_project_iam_member.query_jobs,
    google_storage_bucket_iam_member.loader,
  ]
}

# Running it twice gives the same table. An order that comes with the files of
# the next day still finds its place. One that comes later is left out.
resource "google_bigquery_data_transfer_config" "transform" {
  display_name         = "data-lake-${var.name_suffix}-transform"
  location             = var.region
  data_source_id       = "scheduled_query"
  schedule             = "every day 03:00"
  service_account_name = google_service_account.loader.email

  params = {
    query = <<-SQL
      MERGE `${var.project_id}.${google_bigquery_table.orders.dataset_id}.${google_bigquery_table.orders.table_id}` AS lake
      USING (
        SELECT DATE(ordered_at, 'UTC') AS order_date, *
        FROM `${var.project_id}.${google_bigquery_table.landing_orders.dataset_id}.${google_bigquery_table.landing_orders.table_id}`
        WHERE DATE(ordered_at, 'UTC') BETWEEN DATE_SUB(@run_date, INTERVAL 2 DAY) AND DATE_SUB(@run_date, INTERVAL 1 DAY)
        QUALIFY ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY ordered_at DESC) = 1
      ) AS new
      ON lake.order_id = new.order_id
        AND lake.order_date = new.order_date
        AND lake.order_date BETWEEN DATE_SUB(@run_date, INTERVAL 2 DAY) AND DATE_SUB(@run_date, INTERVAL 1 DAY)
      WHEN MATCHED THEN UPDATE SET
        ordered_at = new.ordered_at,
        customer_id = new.customer_id,
        customer_email = new.customer_email,
        country = new.country,
        amount_usd = new.amount_usd
      WHEN NOT MATCHED THEN
        INSERT (order_date, order_id, ordered_at, customer_id, customer_email, country, amount_usd)
        VALUES (order_date, order_id, ordered_at, customer_id, customer_email, country, amount_usd)
    SQL
  }

  depends_on = [
    google_data_catalog_policy_tag_iam_member.readers,
    google_project_iam_member.query_jobs,
  ]
}

# ---------------------------------------------------------------------------
# Knowledge Catalog: what is in the lake, and is it any good
# ---------------------------------------------------------------------------

# Two roles that Google made for this: to read the files, and to write down
# what they hold as tables that point at them.
resource "google_storage_bucket_iam_member" "catalog" {
  bucket = google_storage_bucket.raw.name
  role   = "roles/dataplex.discoveryServiceAgent"
  member = "serviceAccount:${google_project_service_identity.catalog.email}"
}

resource "google_project_iam_member" "catalog" {
  project = var.project_id
  role    = "roles/dataplex.discoveryPublishingServiceAgent"
  member  = "serviceAccount:${google_project_service_identity.catalog.email}"
}

resource "google_dataplex_datascan" "files" {
  data_scan_id = "lake-files-${var.name_suffix}"
  display_name = "Finds the columns of the raw files"
  location     = var.region

  data {
    resource = "//storage.googleapis.com/projects/${var.project_id}/buckets/${google_storage_bucket.raw.name}"
  }

  execution_spec {
    trigger {
      schedule {
        cron = "TZ=Etc/UTC 0 1 * * *"
      }
    }
  }

  data_discovery_spec {
    bigquery_publishing_config {
      table_type = "EXTERNAL"
      location   = var.region
    }
  }

  depends_on = [
    google_project_iam_member.catalog,
    google_storage_bucket_iam_member.catalog,
  ]
}

resource "google_dataplex_datascan" "profile" {
  data_scan_id = "lake-profile-${var.name_suffix}"
  display_name = "Describes the values in the orders of yesterday"
  location     = var.region

  data {
    resource = "//bigquery.googleapis.com/projects/${var.project_id}/datasets/${google_bigquery_table.orders.dataset_id}/tables/${google_bigquery_table.orders.table_id}"
  }

  execution_spec {
    trigger {
      schedule {
        cron = "TZ=Etc/UTC 0 4 * * *"
      }
    }
  }

  data_profile_spec {
    row_filter                 = local.yesterday
    catalog_publishing_enabled = true

    exclude_fields {
      field_names = local.personal_columns
    }
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

resource "google_dataplex_datascan" "quality" {
  data_scan_id = "lake-quality-${var.name_suffix}"
  display_name = "Checks the orders of yesterday"
  location     = var.region

  data {
    resource = "//bigquery.googleapis.com/projects/${var.project_id}/datasets/${google_bigquery_table.orders.dataset_id}/tables/${google_bigquery_table.orders.table_id}"
  }

  execution_spec {
    trigger {
      schedule {
        cron = "TZ=Etc/UTC 0 5 * * *"
      }
    }
  }

  data_quality_spec {
    row_filter                 = local.yesterday
    catalog_publishing_enabled = true

    # No rows means that no files came, or that the load or the query failed.
    rules {
      name        = "yesterday-is-there"
      description = "There is at least one order."
      dimension   = "COMPLETENESS"

      # A row in the answer means that the check has failed.
      sql_assertion {
        sql_statement = <<-SQL
          SELECT orders
          FROM (
            SELECT COUNT(*) AS orders
            FROM `${var.project_id}.${google_bigquery_table.orders.dataset_id}.${google_bigquery_table.orders.table_id}`
            WHERE ${local.yesterday}
          )
          WHERE orders = 0
        SQL
      }
    }

    rules {
      name        = "one-row-for-each-order"
      description = "No order is there twice."
      column      = "order_id"
      dimension   = "UNIQUENESS"

      uniqueness_expectation {}
    }

    rules {
      name        = "amount-is-not-negative"
      description = "An amount is there and is not below zero."
      column      = "amount_usd"
      dimension   = "VALIDITY"

      range_expectation {
        min_value = "0"
      }
    }

    post_scan_actions {
      notification_report {
        recipients {
          emails = [var.alert_email]
        }

        score_threshold_trigger {
          score_threshold = 100
        }

        job_failure_trigger {}
      }
    }
  }

  depends_on = [google_kms_crypto_key_iam_member.services]
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "budget" {
  display_name = "Data lake budget ${var.name_suffix}"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.apis]
}

resource "google_billing_budget" "main" {
  billing_account = var.billing_account_id
  display_name    = "data-lake-${var.name_suffix}"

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

  depends_on = [google_project_service.apis]
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "raw_folder" {
  description = "Where a source puts the files of one day. Put the day in place of 2027-01-31."
  value       = "gs://${google_storage_bucket.raw.name}/orders/dt=2027-01-31/"
}

output "reports_dataset" {
  description = "Connect Looker to this dataset, and let everybody sign in with their own Google account."
  value       = "${var.project_id}.${google_bigquery_dataset.reports.dataset_id}"
}

output "transfer_configs" {
  description = "The nightly load and the nightly query. Start both by hand to do a day again."
  value = {
    load      = google_bigquery_data_transfer_config.load.name
    transform = google_bigquery_data_transfer_config.transform.name
  }
}
