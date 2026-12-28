# Waste Identification & Alerts
#
# Everything in the diagram, as one Terraform root: a daily scan with read-only
# access, a classifier, the tables they write to, a weekly digest with a page
# where owners answer, and a clean-up job that only an answer can start.
#
# The clean-up job starts with no rights at all. It gets them when you name a
# folder in cleanup_folder_ids, so you can run the first weeks read-only.
#
# The containers are Google's public samples until you put your own images in
# their place. The samples find nothing and delete nothing.
# Read the "Deployment steps" on the page before you apply this.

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

# The budget API wants to know which project a call is for, so the lines
# billing_project and user_project_override are needed.
provider "google" {
  project               = var.project_id
  region                = var.region
  billing_project       = var.project_id
  user_project_override = true

  default_labels = local.labels
}

# For one resource that is not in the main provider: the identity of
# Identity-Aware Proxy.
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
  description = "The FinOps project. Everything is built in it, and the snapshots of deleted disks are kept in it."
  type        = string
}

variable "region" {
  description = "The region of the jobs, the page and the tables."
  type        = string
  default     = "us-central1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits. They keep the names of two copies apart."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "organization_id" {
  description = "The number of your organization. The scan may look at every project in it."
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.organization_id))
    error_message = "Use the number alone, for example 123456789012."
  }
}

variable "aws_account_ids" {
  description = "The AWS accounts to scan. Each needs the read-only role from the deployment steps. Leave it empty to skip AWS."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for id in var.aws_account_ids : can(regex("^[0-9]{12}$", id))])
    error_message = "An AWS account ID has twelve digits."
  }
}

variable "aws_role_name" {
  description = "The name of the read-only role in each AWS account."
  type        = string
  default     = "waste-scan-read-only"
}

variable "azure" {
  description = "The Microsoft Entra tenant and the app that may read your subscriptions. Leave it empty to skip Azure."
  type = object({
    tenant_id = string
    client_id = string
  })
  default = null
}

variable "cleanup_folder_ids" {
  description = "The numbers of the Google Cloud folders in which the clean-up job may delete an approved disk and stop an approved machine. Leave it empty for the first weeks, and the job can do neither."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for id in var.cleanup_folder_ids : can(regex("^[0-9]+$", id))])
    error_message = "Use the numbers alone, for example 345678901234."
  }
}

variable "owners_group" {
  description = "The Google group whose members may open the page with the findings, for example workload-owners@example.com."
  type        = string
}

variable "owner_label" {
  description = "The label or tag that names the owner of a resource, in all three clouds."
  type        = string
  default     = "owner"
}

variable "keep_label" {
  description = "A resource with this label or tag is never reported."
  type        = string
  default     = "keep"
}

variable "quiet_days" {
  description = "How many days a resource has to be unused before it is reported."
  type        = number
  default     = 30

  validation {
    condition     = var.quiet_days >= 14 && var.quiet_days <= 30
    error_message = "Use 14 to 30. The tables keep a little more than 30 days."
  }
}

variable "snapshot_days" {
  description = "How long the snapshot of a deleted disk should be kept. Google bills an archive snapshot for 90 days at least."
  type        = number
  default     = 90

  validation {
    condition     = var.snapshot_days >= 90
    error_message = "Use 90 or more."
  }
}

variable "time_zone" {
  description = "The time zone of the schedule."
  type        = string
  default     = "America/Chicago"
}

variable "job_image" {
  description = "The container of each job. Put in your own images, with their digest, in place of Google's public sample."
  type = object({
    scan     = string
    classify = string
    digest   = string
    cleanup  = string
  })
  default = {
    scan     = "us-docker.pkg.dev/cloudrun/container/job"
    classify = "us-docker.pkg.dev/cloudrun/container/job"
    digest   = "us-docker.pkg.dev/cloudrun/container/job"
    cleanup  = "us-docker.pkg.dev/cloudrun/container/job"
  }
}

variable "page_image" {
  description = "The container of the page where owners answer. Put in your own image, with its digest, in place of Google's public sample."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "alert_email" {
  description = "Who hears when a job fails."
  type        = string
}

variable "billing_account_id" {
  description = "The billing account of this project, for example 012345-6789AB-CDEF01."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account_id))
    error_message = "Use three groups of six characters with a dash between them."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against, in whole dollars."
  type        = number
  default     = 35
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

locals {
  name = "waste-${var.name_suffix}"

  labels = {
    design     = "waste-identification-alerts"
    managed-by = "terraform"
  }

  # What every container is told.
  settings = {
    PROJECT_ID  = var.project_id
    DATASET     = google_bigquery_dataset.waste.dataset_id
    OWNER_LABEL = var.owner_label
    KEEP_LABEL  = var.keep_label
    QUIET_DAYS  = tostring(var.quiet_days)
  }

  # The three jobs that run on a schedule. The clean-up job is not one of them.
  scheduled = {
    scan = {
      about    = "Lists disks, addresses and machines in all three clouds."
      schedule = "0 2 * * *"
      timeout  = "3600s"
      settings = {
        ORGANIZATION_ID = var.organization_id
        AWS_ACCOUNTS    = join(",", var.aws_account_ids)
        AWS_ROLE_NAME   = var.aws_role_name
        AZURE_TENANT_ID = try(var.azure.tenant_id, "")
        AZURE_CLIENT_ID = try(var.azure.client_id, "")
      }
    }
    classify = {
      about    = "Marks what nobody has used, two hours after the scan."
      schedule = "0 4 * * *"
      timeout  = "900s"
      settings = {}
    }
    digest = {
      about    = "Sends each owner the list of what was found, every Monday."
      schedule = "0 8 * * 1"
      timeout  = "900s"
      settings = {
        PAGE_URL    = google_cloud_run_v2_service.page.uri
        MAIL_SECRET = google_secret_manager_secret.mail.id
      }
    }
  }
}

data "google_project" "finops" {
  project_id = var.project_id
}

resource "google_project_service" "needed" {
  for_each = toset([
    "bigquery.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudasset.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "cloudscheduler.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "iap.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "recommender.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# An identity for each part, with what that part needs
# ---------------------------------------------------------------------------

resource "google_service_account" "part" {
  for_each = {
    scan     = "Reads the three clouds"
    classify = "Marks what is unused"
    digest   = "Sends the weekly list"
    page     = "Shows the findings and records the answers"
    cleanup  = "Snapshots and deletes what an owner approved"
    schedule = "Starts the scheduled jobs"
  }

  account_id   = "${local.name}-${each.key}"
  display_name = each.value

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# 1. Inventory scan: read-only, everywhere
# ---------------------------------------------------------------------------

# Three viewer roles on the organization. None of them can change anything.
resource "google_organization_iam_member" "scan_reads" {
  for_each = toset([
    "roles/cloudasset.viewer",
    "roles/monitoring.viewer",
    "roles/recommender.viewer",
  ])

  org_id = var.organization_id
  role   = each.value
  member = google_service_account.part["scan"].member
}

# The calls to those services are counted on this project.
resource "google_project_iam_member" "scan_calls" {
  project = var.project_id
  role    = "roles/serviceusage.serviceUsageConsumer"
  member  = google_service_account.part["scan"].member
}

# In AWS and Azure the same service account signs in with a token from Google,
# so no key of either cloud is stored. The roles there are made by hand; the
# output scan_identity has the number they have to trust.

resource "google_cloud_run_v2_job" "scheduled" {
  for_each = local.scheduled

  name                = "${local.name}-${each.key}"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.part[each.key].email
      timeout         = each.value.timeout
      max_retries     = 1

      containers {
        image = var.job_image[each.key]

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        dynamic "env" {
          for_each = merge(local.settings, each.value.settings)

          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# Cloud Scheduler: the scan and the classifier every day, the digest weekly
# ---------------------------------------------------------------------------

resource "google_cloud_run_v2_job_iam_member" "schedule_starts" {
  for_each = local.scheduled

  name     = google_cloud_run_v2_job.scheduled[each.key].name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.part["schedule"].member
}

resource "google_cloud_scheduler_job" "scheduled" {
  for_each = local.scheduled

  name        = "${local.name}-${each.key}"
  description = each.value.about
  region      = var.region
  schedule    = each.value.schedule
  time_zone   = var.time_zone

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.scheduled[each.key].id}:run"

    oauth_token {
      service_account_email = google_service_account.part["schedule"].email
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.schedule_starts]
}

# ---------------------------------------------------------------------------
# 2. BigQuery: 30 days of use, the findings, and who said what
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
resource "google_bigquery_dataset" "waste" {
  #checkov:skip=CKV_GCP_81:Google encrypts the tables with a key of its own. They hold names of resources and how busy they are. Take a key of your own when a rule asks for it.
  dataset_id  = "waste_${var.name_suffix}"
  location    = var.region
  description = "What is unused, who owns it, and what was decided."

  depends_on = [google_project_service.needed]
}

locals {
  # Every table names a resource in the same way.
  resource_columns = [
    { name = "cloud", type = "STRING", mode = "REQUIRED", description = "aws, azure or google" },
    { name = "account", type = "STRING", mode = "REQUIRED", description = "Account, subscription or project" },
    { name = "resource_id", type = "STRING", mode = "REQUIRED", description = "The full ID in its cloud" },
  ]

  tables = {
    inventory = {
      about     = "One row a day for each disk, address and machine, with its use on that day."
      day       = "scan_day"
      keep_days = 35
      columns = [
        { name = "scan_day", type = "DATE", mode = "REQUIRED", description = "The day of the scan" },
        { name = "kind", type = "STRING", mode = "REQUIRED", description = "disk, address or machine" },
        { name = "name", type = "STRING", mode = "NULLABLE", description = "Its short name" },
        { name = "location", type = "STRING", mode = "NULLABLE", description = "Region or zone" },
        { name = "owner", type = "STRING", mode = "NULLABLE", description = "From the owner label" },
        { name = "keep", type = "BOOL", mode = "NULLABLE", description = "It has the keep label" },
        { name = "attached", type = "BOOL", mode = "NULLABLE", description = "Something uses this disk or address" },
        { name = "size_gb", type = "FLOAT", mode = "NULLABLE", description = "Size of a disk" },
        { name = "cpu_max", type = "FLOAT", mode = "NULLABLE", description = "Busiest hour of a machine, 0 to 1" },
        { name = "network_bytes", type = "INTEGER", mode = "NULLABLE", description = "In and out on that day" },
        { name = "advice", type = "STRING", mode = "NULLABLE", description = "What the cloud itself recommends" },
      ]
    }
    findings = {
      about     = "What the classifier marked, and why."
      day       = "found_day"
      keep_days = 400
      columns = [
        { name = "found_day", type = "DATE", mode = "REQUIRED", description = "The day it was marked" },
        { name = "kind", type = "STRING", mode = "REQUIRED", description = "disk, address or machine" },
        { name = "owner", type = "STRING", mode = "NULLABLE", description = "Who is asked" },
        { name = "reason", type = "STRING", mode = "REQUIRED", description = "In a sentence the owner understands" },
        { name = "unused_since", type = "DATE", mode = "NULLABLE", description = "The first quiet day that is known" },
        { name = "monthly_cost_usd", type = "NUMERIC", mode = "NULLABLE", description = "At list price" },
      ]
    }
    decisions = {
      about     = "What an owner answered on the page. The clean-up job reads this and nothing else."
      day       = "decided_day"
      keep_days = 400
      columns = [
        { name = "decided_day", type = "DATE", mode = "REQUIRED", description = "The day of the answer" },
        { name = "answer", type = "STRING", mode = "REQUIRED", description = "keep or let_go" },
        { name = "decided_by", type = "STRING", mode = "REQUIRED", description = "The signed-in person" },
      ]
    }
    cleanups = {
      about     = "What the clean-up job did, and the snapshot it took."
      day       = "done_day"
      keep_days = 400
      columns = [
        { name = "done_day", type = "DATE", mode = "REQUIRED", description = "The day it was done" },
        { name = "action", type = "STRING", mode = "REQUIRED", description = "deleted, stopped or skipped" },
        { name = "why", type = "STRING", mode = "NULLABLE", description = "Why it was skipped" },
        { name = "snapshot", type = "STRING", mode = "NULLABLE", description = "The snapshot to restore from" },
        { name = "snapshot_ends", type = "DATE", mode = "NULLABLE", description = "When a person may delete the snapshot" },
      ]
    }
  }

  # Which part reads or writes which table.
  table_access = {
    scan-writes-inventory     = { part = "scan", table = "inventory", role = "roles/bigquery.dataEditor" }
    classify-reads-inventory  = { part = "classify", table = "inventory", role = "roles/bigquery.dataViewer" }
    classify-writes-findings  = { part = "classify", table = "findings", role = "roles/bigquery.dataEditor" }
    classify-reads-decisions  = { part = "classify", table = "decisions", role = "roles/bigquery.dataViewer" }
    digest-reads-findings     = { part = "digest", table = "findings", role = "roles/bigquery.dataViewer" }
    digest-reads-cleanups     = { part = "digest", table = "cleanups", role = "roles/bigquery.dataViewer" }
    page-reads-findings       = { part = "page", table = "findings", role = "roles/bigquery.dataViewer" }
    page-writes-decisions     = { part = "page", table = "decisions", role = "roles/bigquery.dataEditor" }
    cleanup-reads-decisions   = { part = "cleanup", table = "decisions", role = "roles/bigquery.dataViewer" }
    cleanup-writes-its-result = { part = "cleanup", table = "cleanups", role = "roles/bigquery.dataEditor" }
  }
}

resource "google_bigquery_table" "waste" {
  #checkov:skip=CKV_GCP_80:As for the dataset above.
  for_each = local.tables

  dataset_id          = google_bigquery_dataset.waste.dataset_id
  table_id            = each.key
  description         = each.value.about
  deletion_protection = true
  schema              = jsonencode(concat(each.value.columns, local.resource_columns))

  time_partitioning {
    type          = "DAY"
    field         = each.value.day
    expiration_ms = each.value.keep_days * 24 * 60 * 60 * 1000
  }
}

resource "google_bigquery_table_iam_member" "part" {
  for_each = local.table_access

  dataset_id = google_bigquery_dataset.waste.dataset_id
  table_id   = google_bigquery_table.waste[each.value.table].table_id
  role       = each.value.role
  member     = google_service_account.part[each.value.part].member
}

# To run a query at all.
resource "google_project_iam_member" "queries" {
  for_each = toset(["scan", "classify", "digest", "page", "cleanup"])

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.part[each.value].member
}

# ---------------------------------------------------------------------------
# 3. Weekly digest: a message with a link, and the page behind it
# ---------------------------------------------------------------------------

# The key of the mail or chat service that carries the digest. Terraform makes
# the empty secret. You add the value by hand, so it is never in the state.
resource "google_secret_manager_secret" "mail" {
  secret_id = "${local.name}-mail"

  replication {
    auto {}
  }

  depends_on = [google_project_service.needed]
}

resource "google_secret_manager_secret_iam_member" "digest" {
  secret_id = google_secret_manager_secret.mail.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.part["digest"].member
}

# The page asks for a sign-in before it shows anything, because Identity-Aware
# Proxy stands in front of it.
resource "google_cloud_run_v2_service" "page" {
  name                = "${local.name}-page"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  iap_enabled         = true
  deletion_protection = false

  template {
    service_account = google_service_account.part["page"].email
    timeout         = "60s"

    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    containers {
      image = var.page_image

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      dynamic "env" {
        for_each = merge(local.settings, { CLEANUP_JOB = google_cloud_run_v2_job.cleanup.id })

        content {
          name  = env.key
          value = env.value
        }
      }
    }
  }

  depends_on = [google_project_service.needed]
}

resource "google_project_service_identity" "iap" {
  provider = google-beta

  project = var.project_id
  service = "iap.googleapis.com"

  depends_on = [google_project_service.needed]
}

# Only the proxy may call the page, and only this group gets past the proxy.
resource "google_cloud_run_v2_service_iam_member" "proxy" {
  name     = google_cloud_run_v2_service.page.name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_project_service_identity.iap.member
}

resource "google_iap_web_cloud_run_service_iam_member" "owners" {
  project                = var.project_id
  location               = var.region
  cloud_run_service_name = google_cloud_run_v2_service.page.name
  role                   = "roles/iap.httpsResourceAccessor"
  member                 = "group:${var.owners_group}"
}

# ---------------------------------------------------------------------------
# 4. Clean-up job: a snapshot first, and only after a person said yes
# ---------------------------------------------------------------------------

resource "google_cloud_run_v2_job" "cleanup" {
  name                = "${local.name}-cleanup"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.part["cleanup"].email
      timeout         = "3600s"
      max_retries     = 0

      containers {
        image = var.job_image.cleanup

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        dynamic "env" {
          for_each = merge(local.settings, {
            SNAPSHOT_PROJECT = var.project_id
            SNAPSHOT_TYPE    = "ARCHIVE"
            SNAPSHOT_DAYS    = tostring(var.snapshot_days)
          })

          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [google_project_service.needed]
}

# No schedule starts it. The page does, when an owner lets something go.
resource "google_cloud_run_v2_job_iam_member" "page_starts_cleanup" {
  name     = google_cloud_run_v2_job.cleanup.name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.part["page"].member
}

# The one role in this file that can delete something. It covers a disk and
# nothing else, and it is given in the folders you name. With no folder, the
# role is not even made.
resource "google_organization_iam_custom_role" "cleanup" {
  count = length(var.cleanup_folder_ids) > 0 ? 1 : 0

  org_id      = var.organization_id
  role_id     = "wasteCleanup_${var.name_suffix}"
  title       = "Waste clean-up"
  description = "Copies and deletes a disk, and stops a machine. It cannot delete a machine, an address or a snapshot."
  permissions = [
    "compute.disks.createSnapshot",
    "compute.disks.delete",
    "compute.disks.get",
    "compute.instances.get",
    "compute.instances.stop",
    "compute.zoneOperations.get",
  ]
}

resource "google_folder_iam_member" "cleanup" {
  for_each = toset(var.cleanup_folder_ids)

  folder = "folders/${each.value}"
  role   = google_organization_iam_custom_role.cleanup[0].name
  member = google_service_account.part["cleanup"].member
}

# The snapshots land in this project and not beside the disk, so they are still
# there when somebody deletes the project of the disk. The job can make them
# and cannot delete them.
resource "google_project_iam_custom_role" "snapshots" {
  role_id     = "wasteSnapshots_${var.name_suffix}"
  title       = "Waste snapshots"
  description = "Makes snapshots in this project and labels them. It cannot delete one."
  permissions = [
    "compute.globalOperations.get",
    "compute.snapshots.create",
    "compute.snapshots.get",
    "compute.snapshots.setLabels",
  ]

  depends_on = [google_project_service.needed]
}

resource "google_project_iam_member" "snapshots" {
  project = var.project_id
  role    = google_project_iam_custom_role.snapshots.name
  member  = google_service_account.part["cleanup"].member
}

# ---------------------------------------------------------------------------
# Alerts and the budget
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "alerts" {
  display_name = "Waste scan"
  type         = "email"
  labels       = { email_address = var.alert_email }

  depends_on = [google_project_service.needed]
}

resource "google_monitoring_notification_channel" "budget" {
  display_name = "Waste scan budget"
  type         = "email"
  labels       = { email_address = var.budget_email }

  depends_on = [google_project_service.needed]
}

resource "google_monitoring_alert_policy" "failed" {
  display_name          = "A waste job fails"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.alerts.id]

  conditions {
    display_name = "A job wrote an error"

    condition_matched_log {
      filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=~\"^${local.name}-\" AND severity>=ERROR"

      label_extractors = {
        job = "EXTRACT(resource.labels.job_name)"
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"

    notification_rate_limit {
      period = "3600s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "The job $${log.extracted_label.job} wrote an error. Read its log before the next digest goes out: a day without a scan makes the list wrong."
  }
}

resource "google_billing_budget" "main" {
  billing_account = var.billing_account_id
  display_name    = local.name

  budget_filter {
    calendar_period = "MONTH"
    projects        = ["projects/${data.google_project.finops.number}"]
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
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# What you need afterwards
# ---------------------------------------------------------------------------

output "scan_identity" {
  description = "The number that the AWS role and the Microsoft Entra app have to trust. It belongs to the service account of the scan."
  value       = google_service_account.part["scan"].unique_id
}

output "page_url" {
  description = "Where owners look at the findings and answer."
  value       = google_cloud_run_v2_service.page.uri
}

output "mail_secret" {
  description = "Add the key of your mail or chat service to this secret."
  value       = google_secret_manager_secret.mail.id
}

output "tables" {
  description = "What each container reads and writes."
  value       = { for name, table in google_bigquery_table.waste : name => "${table.project}.${table.dataset_id}.${table.table_id}" }
}
