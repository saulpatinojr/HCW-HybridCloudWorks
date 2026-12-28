# RI & Savings Plan Automation
#
# What the diagram shows inside the FinOps project, as one Terraform root:
# tables for use, prices and commitments, a job that works out proposals, an
# email to the people who decide, and a daily check for terms that end.
#
# NOTHING IN THIS FILE CAN BUY. It makes no call that purchases anything. It
# holds no key for AWS or Azure. The two jobs may run queries, read these
# tables, write a proposal or a reminder, and start the simulation. None of
# their roles includes buying a commitment, on Google Cloud or elsewhere. A
# person approves, and a person buys in the console of that cloud.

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

  # The budget API wants to know which project a call belongs to.
  user_project_override = true
  billing_project       = var.project_id

  default_labels = {
    design     = "ri-savings-plan-automation"
    managed-by = "terraform"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The project for FinOps. Use one of its own, linked to the billing account."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Use the ID of the project, for example finops-example, and not its name or number."
  }
}

variable "region" {
  description = "Where the tables are kept and the jobs run."
  type        = string
  default     = "us-central1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits. They keep two copies in one project apart."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "coverage_target" {
  description = "How much of the steady use to cover with commitments. The rest stays on demand, so there is room for a change."
  type        = number
  default     = 0.75

  validation {
    condition     = var.coverage_target >= 0.7 && var.coverage_target <= 0.85
    error_message = "Use a number from 0.70 to 0.85."
  }
}

variable "approver_emails" {
  description = "Who gets the proposals: one address for finance and one for the platform team, for example."
  type        = set(string)

  validation {
    condition     = length(var.approver_emails) > 0 && alltrue([for email in var.approver_emails : can(regex("^[^@ ]+@[^@ ]+$", email))])
    error_message = "Name at least one email address."
  }
}

variable "approvers" {
  description = "Who may read the proposals and write down decisions, prices and new commitments. For example group:finops-approvers@example.com."
  type        = set(string)

  validation {
    condition     = alltrue([for member in var.approvers : can(regex("^(group|user):[^@ ]+@[^@ ]+$", member))])
    error_message = "Start each with group: or user:. A decision is made by people, so a service account is not accepted."
  }
}

variable "use_loaders" {
  description = "The accounts that load the hourly use of each cloud. For example serviceAccount:loader@finops-example.iam.gserviceaccount.com."
  type        = set(string)
  default     = []

  validation {
    condition     = alltrue([for member in var.use_loaders : can(regex("^(group|user|serviceAccount):[^@ ]+@[^@ ]+$", member))])
    error_message = "Start each with group:, user: or serviceAccount:. Access for everybody is not accepted."
  }
}

variable "job_image" {
  description = "Google's own image of the Google Cloud CLI, fixed to one build. This is 596.0.2-stable. Google removes builds after a year, so move to a newer one before then."
  type        = string
  default     = "gcr.io/google.com/cloudsdktool/google-cloud-cli@sha256:b4da8a04eb8ea922f0451c971b906e3a893b26a9517e4a00b6a146c7cad41cd1"

  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.job_image))
    error_message = "Name the image by its digest, so that it cannot change under you."
  }
}

variable "billing_account_id" {
  description = "The billing account this project is paid from, for the budget. For example 000000-AAAAAA-000000."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account_id))
    error_message = "Use three groups of six characters, for example 000000-AAAAAA-000000."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against, in the currency of the billing account. The design costs less than one dollar."
  type        = number
  default     = 2
}

variable "budget_email" {
  description = "Who hears about the budget, and about a job that failed."
  type        = string
}

locals {
  name    = "commitments-${var.name_suffix}"
  dataset = "commitments_${var.name_suffix}"
  tables  = "${var.project_id}.${local.dataset}"
}

# ---------------------------------------------------------------------------
# The project: APIs, and the identities that do the work
# ---------------------------------------------------------------------------

data "google_project" "this" {
  project_id = var.project_id
}

resource "google_project_service" "needed" {
  for_each = toset([
    "bigquery.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "cloudscheduler.googleapis.com",
    "iam.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

resource "google_service_account" "simulation" {
  account_id   = "simulation-${var.name_suffix}"
  display_name = "Works out proposals. It cannot buy."

  depends_on = [google_project_service.needed]
}

resource "google_service_account" "monitor" {
  account_id   = "expiry-${var.name_suffix}"
  display_name = "Checks the end dates. It cannot buy."

  depends_on = [google_project_service.needed]
}

resource "google_service_account" "scheduler" {
  account_id   = "expiry-timer-${var.name_suffix}"
  display_name = "Starts the daily check, and nothing else"

  depends_on = [google_project_service.needed]
}

# This role runs queries. It holds no permission to buy BigQuery capacity.
resource "google_project_iam_member" "jobs_run_queries" {
  for_each = {
    simulation = google_service_account.simulation.member
    monitor    = google_service_account.monitor.member
  }

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = each.value
}

resource "google_project_iam_member" "people_run_queries" {
  for_each = var.approvers

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = each.value
}

# ---------------------------------------------------------------------------
# BigQuery: use, prices, commitments and what people decided
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
resource "google_bigquery_dataset" "commitments" {
  #checkov:skip=CKV_GCP_81:BigQuery encrypts everything with keys that Google holds. A key of your own costs money, and losing it loses the records. Add one when a rule asks you to control the key.
  dataset_id                 = local.dataset
  description                = "Steady use, commitments and proposals of three clouds."
  location                   = var.region
  delete_contents_on_destroy = false

  depends_on = [google_project_service.needed]
}

# A scope is what one commitment can cover, such as "Compute Savings Plan" or
# "D-series, West Europe". Use the same words in all of these tables.
resource "google_bigquery_table" "use_hourly" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "use_hourly"
  description         = "You load this: what the use of one hour costs on demand, covered by a commitment or not."
  deletion_protection = true

  # The longest look back is 90 days. Older hours are deleted after 120.
  time_partitioning {
    type          = "DAY"
    field         = "usage_hour"
    expiration_ms = 120 * 24 * 60 * 60 * 1000
  }

  schema = jsonencode([
    { name = "usage_hour", type = "TIMESTAMP", mode = "REQUIRED" },
    { name = "cloud", type = "STRING", mode = "REQUIRED" },
    { name = "scope", type = "STRING", mode = "REQUIRED" },
    { name = "on_demand_cost", type = "NUMERIC", mode = "REQUIRED" },
  ])
}

resource "google_bigquery_table" "terms" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "terms"
  description         = "People fill this: the terms on offer. The price_ratio is the committed price divided by the on-demand price."
  deletion_protection = true

  schema = jsonencode([
    { name = "cloud", type = "STRING", mode = "REQUIRED" },
    { name = "scope", type = "STRING", mode = "REQUIRED" },
    { name = "plan", type = "STRING", mode = "REQUIRED" },
    { name = "years", type = "INTEGER", mode = "REQUIRED" },
    { name = "price_ratio", type = "NUMERIC", mode = "REQUIRED" },
    { name = "read_on", type = "DATE", mode = "REQUIRED" },
  ])
}

# A person adds a row here after buying. That is how the monitor learns of it.
resource "google_bigquery_table" "commitments" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "commitments"
  description         = "People fill this: what was bought. The covers_per_hour is the on-demand value it covers in one hour."
  deletion_protection = true

  schema = jsonencode([
    { name = "commitment_id", type = "STRING", mode = "REQUIRED" },
    { name = "cloud", type = "STRING", mode = "REQUIRED" },
    { name = "scope", type = "STRING", mode = "REQUIRED" },
    { name = "plan", type = "STRING", mode = "REQUIRED" },
    { name = "covers_per_hour", type = "NUMERIC", mode = "REQUIRED" },
    { name = "start_date", type = "DATE", mode = "REQUIRED" },
    { name = "end_date", type = "DATE", mode = "REQUIRED" },
    { name = "bought_by", type = "STRING", mode = "REQUIRED" },
  ])
}

resource "google_bigquery_table" "proposals" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "proposals"
  description         = "What the simulation suggests. A row here buys nothing."
  deletion_protection = true

  schema = jsonencode([
    { name = "run_id", type = "STRING", mode = "REQUIRED" },
    { name = "cloud", type = "STRING", mode = "REQUIRED" },
    { name = "scope", type = "STRING", mode = "REQUIRED" },
    { name = "steady_30_days", type = "NUMERIC", mode = "REQUIRED" },
    { name = "steady_60_days", type = "NUMERIC", mode = "REQUIRED" },
    { name = "steady_90_days", type = "NUMERIC", mode = "REQUIRED" },
    { name = "covered_already", type = "NUMERIC", mode = "REQUIRED" },
    { name = "plan", type = "STRING", mode = "REQUIRED" },
    { name = "years", type = "INTEGER", mode = "REQUIRED" },
    { name = "covers_per_hour", type = "NUMERIC", mode = "REQUIRED" },
    { name = "cost_per_hour", type = "NUMERIC", mode = "REQUIRED" },
    { name = "break_even_month", type = "INTEGER", mode = "REQUIRED" },
    { name = "place", type = "INTEGER", mode = "REQUIRED" },
  ])
}

resource "google_bigquery_table" "decisions" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "decisions"
  description         = "People fill this: approved or declined, by whom and why."
  deletion_protection = true

  schema = jsonencode([
    { name = "run_id", type = "STRING", mode = "REQUIRED" },
    { name = "cloud", type = "STRING", mode = "REQUIRED" },
    { name = "scope", type = "STRING", mode = "REQUIRED" },
    { name = "plan", type = "STRING", mode = "REQUIRED" },
    { name = "decision", type = "STRING", mode = "REQUIRED" },
    { name = "decided_by", type = "STRING", mode = "REQUIRED" },
    { name = "decided_on", type = "DATE", mode = "REQUIRED" },
    { name = "reason", type = "STRING", mode = "NULLABLE" },
  ])
}

resource "google_bigquery_table" "reminders" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "reminders"
  description         = "What the monitor told people already, so that it says it once."
  deletion_protection = true

  schema = jsonencode([
    { name = "subject", type = "STRING", mode = "REQUIRED" },
    { name = "reason", type = "STRING", mode = "REQUIRED" },
    { name = "sent_on", type = "DATE", mode = "REQUIRED" },
  ])
}

# Three days back, because the bills of the last days are not complete yet.
resource "google_bigquery_table" "underused" {
  #checkov:skip=CKV_GCP_80:A view holds no data, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view holds no data. Terraform can make it again at any time.
  dataset_id          = google_bigquery_dataset.commitments.dataset_id
  table_id            = "underused"
  description         = "Commitments that cover more than the average hour used, three days ago."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      WITH running AS (
        SELECT cloud, scope, SUM(covers_per_hour) AS covers_per_hour
        FROM `${local.tables}.commitments`
        WHERE CURRENT_DATE('UTC') BETWEEN start_date AND end_date
        GROUP BY cloud, scope
      ),
      used AS (
        SELECT cloud, scope, SUM(on_demand_cost) / 24 AS used_per_hour
        FROM `${local.tables}.use_hourly`
        WHERE DATE(usage_hour) = DATE_SUB(CURRENT_DATE('UTC'), INTERVAL 3 DAY)
        GROUP BY cloud, scope
      )
      SELECT
        running.cloud,
        running.scope,
        running.covers_per_hour,
        IFNULL(used.used_per_hour, 0) AS used_per_hour
      FROM running
      LEFT JOIN used ON used.cloud = running.cloud AND used.scope = running.scope
      WHERE IFNULL(used.used_per_hour, 0) < running.covers_per_hour
    SQL
  }

  depends_on = [
    google_bigquery_table.commitments,
    google_bigquery_table.use_hourly,
  ]
}

# ---------------------------------------------------------------------------
# Who may read and write which table
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset_iam_member" "readers" {
  for_each = merge(
    { for member in var.approvers : member => member },
    {
      simulation = google_service_account.simulation.member
      monitor    = google_service_account.monitor.member
    },
  )

  dataset_id = google_bigquery_dataset.commitments.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = each.value
}

resource "google_bigquery_table_iam_member" "simulation_writes_proposals" {
  dataset_id = google_bigquery_dataset.commitments.dataset_id
  table_id   = google_bigquery_table.proposals.table_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.simulation.member
}

resource "google_bigquery_table_iam_member" "monitor_writes_reminders" {
  dataset_id = google_bigquery_dataset.commitments.dataset_id
  table_id   = google_bigquery_table.reminders.table_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.monitor.member
}

# Only people write prices, decisions and commitments. The jobs cannot.
resource "google_bigquery_table_iam_member" "people_write" {
  for_each = {
    for pair in setproduct(["terms", "decisions", "commitments"], var.approvers) :
    "${pair[0]} ${pair[1]}" => { table = pair[0], member = pair[1] }
  }

  dataset_id = google_bigquery_dataset.commitments.dataset_id
  table_id   = each.value.table
  role       = "roles/bigquery.dataEditor"
  member     = each.value.member

  depends_on = [
    google_bigquery_table.commitments,
    google_bigquery_table.decisions,
    google_bigquery_table.terms,
  ]
}

resource "google_bigquery_table_iam_member" "loaders_write_use" {
  for_each = var.use_loaders

  dataset_id = google_bigquery_dataset.commitments.dataset_id
  table_id   = google_bigquery_table.use_hourly.table_id
  role       = "roles/bigquery.dataEditor"
  member     = each.value
}

resource "google_project_iam_member" "loaders_run_queries" {
  for_each = var.use_loaders

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = each.value
}

# ---------------------------------------------------------------------------
# Cloud Run: the simulation
# ---------------------------------------------------------------------------

locals {
  # Both jobs start like this. A job that stops early writes an error, and
  # the alert below turns that into an email.
  job_start = <<-BASH
    set -euo pipefail
    trap 'if [ $? -ne 0 ]; then echo "{\"severity\":\"ERROR\",\"message\":\"The job failed. The lines above say why.\"}"; fi' EXIT
    export BIGQUERYRC=/tmp/bigqueryrc
    printf 'project_id = %s\nlocation = %s\n' "$PROJECT_ID" "$LOCATION" > "$BIGQUERYRC"

    run_sql() { printf '%s' "$1" | bq query --use_legacy_sql=false "$${@:2}"; }
    number() { printf '%s' "$1" | bq --quiet query --use_legacy_sql=false --format=csv "$${@:2}" | tail -n 1; }
    tell() { echo "{\"severity\":\"NOTICE\",\"event\":\"$1\",\"summary\":\"$2\"}"; }
  BASH

  simulation_sql = <<-SQL
    -- 90 days, or 2,160 hours. The last three days are left out, because their
    -- bills are not complete.
    DECLARE last_hour TIMESTAMP DEFAULT
      TIMESTAMP_SUB(TIMESTAMP_TRUNC(CURRENT_TIMESTAMP(), DAY), INTERVAL 73 HOUR);
    DECLARE first_hour TIMESTAMP DEFAULT TIMESTAMP_SUB(last_hour, INTERVAL 2159 HOUR);

    -- Steady use is what 95 of 100 hours reach. An hour without a row is an
    -- hour without use, so it counts as zero.
    CREATE TEMP TABLE steady AS
    WITH used AS (
      SELECT cloud, scope, usage_hour, SUM(on_demand_cost) AS cost
      FROM `${local.tables}.use_hourly`
      WHERE usage_hour BETWEEN first_hour AND last_hour
      GROUP BY cloud, scope, usage_hour
    ),
    scopes AS (
      SELECT DISTINCT cloud, scope FROM used
    ),
    slots AS (
      SELECT scopes.cloud, scopes.scope, slot, IFNULL(used.cost, 0) AS cost
      FROM scopes
      CROSS JOIN UNNEST(GENERATE_TIMESTAMP_ARRAY(first_hour, last_hour, INTERVAL 1 HOUR)) AS slot
      LEFT JOIN used
        ON used.cloud = scopes.cloud AND used.scope = scopes.scope AND used.usage_hour = slot
    )
    SELECT
      cloud,
      scope,
      APPROX_QUANTILES(IF(slot > TIMESTAMP_SUB(last_hour, INTERVAL 720 HOUR), cost, NULL), 20)[OFFSET(1)] AS days_30,
      APPROX_QUANTILES(IF(slot > TIMESTAMP_SUB(last_hour, INTERVAL 1440 HOUR), cost, NULL), 20)[OFFSET(1)] AS days_60,
      APPROX_QUANTILES(cost, 20)[OFFSET(1)] AS days_90
    FROM slots
    GROUP BY cloud, scope;

    -- What is missing to reach the target. A commitment that ends within 60
    -- days does not count any more, so its renewal is part of the proposal.
    CREATE TEMP TABLE gaps AS
    WITH running AS (
      SELECT cloud, scope, SUM(covers_per_hour) AS covered
      FROM `${local.tables}.commitments`
      WHERE end_date > DATE_ADD(CURRENT_DATE('UTC'), INTERVAL 60 DAY)
      GROUP BY cloud, scope
    )
    SELECT
      steady.*,
      IFNULL(running.covered, 0) AS covered,
      ROUND(LEAST(steady.days_30, steady.days_60, steady.days_90) * NUMERIC '${var.coverage_target}' - IFNULL(running.covered, 0), 2) AS missing
    FROM steady
    LEFT JOIN running ON running.cloud = steady.cloud AND running.scope = steady.scope;

    -- A term is paid for whether you use it or not. Its break-even month is the
    -- first one by which on demand would have cost as much as the whole term.
    INSERT INTO `${local.tables}.proposals` (
      run_id, cloud, scope, steady_30_days, steady_60_days, steady_90_days, covered_already,
      plan, years, covers_per_hour, cost_per_hour, break_even_month, place
    )
    SELECT
      @run_id, gaps.cloud, gaps.scope, gaps.days_30, gaps.days_60, gaps.days_90, gaps.covered,
      terms.plan,
      terms.years,
      gaps.missing,
      ROUND(gaps.missing * terms.price_ratio, 4),
      CAST(CEIL(terms.years * 12 * terms.price_ratio) AS INT64),
      ROW_NUMBER() OVER (
        PARTITION BY gaps.cloud, gaps.scope ORDER BY terms.years * 12 * terms.price_ratio, terms.plan
      )
    FROM gaps
    JOIN `${local.tables}.terms` AS terms ON terms.cloud = gaps.cloud AND terms.scope = gaps.scope
    WHERE gaps.missing > 0;
  SQL

  simulation_script = <<-BASH
    run_id="$(date -u +%Y%m%d-%H%M%S)"
    run_sql "$SIMULATE" --parameter="run_id:STRING:$run_id"
    scopes="$(number "$COUNT_SCOPES" --parameter="run_id:STRING:$run_id")"
    tell commitment_proposal "Run $run_id has options for $scopes kinds of use. Nothing was bought."
  BASH
}

resource "google_cloud_run_v2_job" "simulation" {
  name                = "${local.name}-simulation"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.simulation.email
      timeout         = "900s"
      max_retries     = 0

      containers {
        image   = var.job_image
        command = ["/bin/bash", "-c"]
        args    = [join("\n", [local.job_start, local.simulation_script])]

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        dynamic "env" {
          for_each = {
            PROJECT_ID   = var.project_id
            LOCATION     = var.region
            SIMULATE     = local.simulation_sql
            COUNT_SCOPES = "SELECT COUNT(DISTINCT CONCAT(cloud, ' ', scope)) FROM `${local.tables}.proposals` WHERE run_id = @run_id"
          }

          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [
    google_bigquery_table.commitments,
    google_bigquery_table.proposals,
    google_bigquery_table.terms,
    google_bigquery_table.use_hourly,
    google_project_service.needed,
  ]
}

# ---------------------------------------------------------------------------
# Cloud Run: the expiry monitor
# ---------------------------------------------------------------------------

locals {
  # Commitments that end within 60 days and were not flagged before.
  ending_sql = <<-SQL
    FROM `${local.tables}.commitments` AS bought
    WHERE bought.end_date BETWEEN CURRENT_DATE('UTC') AND DATE_ADD(CURRENT_DATE('UTC'), INTERVAL 60 DAY)
      AND NOT EXISTS (
        SELECT 1 FROM `${local.tables}.reminders` AS sent
        WHERE sent.reason = 'ending' AND sent.subject = bought.commitment_id
      )
  SQL

  # Commitments that are not used in full, at most one email in 30 days each.
  underused_sql = <<-SQL
    FROM `${local.tables}.underused` AS idle
    WHERE NOT EXISTS (
      SELECT 1 FROM `${local.tables}.reminders` AS sent
      WHERE sent.reason = 'underused'
        AND sent.subject = CONCAT(idle.cloud, ' ', idle.scope)
        AND sent.sent_on > DATE_SUB(CURRENT_DATE('UTC'), INTERVAL 30 DAY)
    )
  SQL

  # Starts the simulation, and no other job: the account may start only that.
  start_script = <<-PYTHON
    import json, os, urllib.request

    def post(url, headers, data=None):
        with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=60) as answer:
            return json.load(answer)

    token = post(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        {"Metadata-Flavor": "Google"},
    )["access_token"]
    post(
        f"https://run.googleapis.com/v2/{os.environ['SIMULATION_JOB']}:run",
        {"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        b"{}",
    )
  PYTHON

  monitor_script = <<-BASH
    ending="$(number "SELECT COUNT(*) $ENDING")"
    if [ "$ending" -gt 0 ]; then
      "$(gcloud info --format='value(basic.python_location)')" -c "$START_SIMULATION"
      run_sql "INSERT INTO $REMINDERS (subject, reason, sent_on) SELECT bought.commitment_id, 'ending', CURRENT_DATE('UTC') $ENDING"
      tell commitment_reminder "$ending commitments end within 60 days. A new simulation has started."
    fi

    if [ "$(number "$COUNT_STALE")" -gt 0 ]; then
      echo "A cloud has no use in the last four days. Check its daily load."
      exit 1
    fi

    underused="$(number "SELECT COUNT(*) $UNDERUSED")"
    if [ "$underused" -gt 0 ]; then
      run_sql "INSERT INTO $REMINDERS (subject, reason, sent_on) SELECT CONCAT(idle.cloud, ' ', idle.scope), 'underused', CURRENT_DATE('UTC') $UNDERUSED"
      tell commitment_reminder "$underused kinds of commitment cover more than you use. See the view underused."
    fi
  BASH
}

resource "google_cloud_run_v2_job" "monitor" {
  name                = "${local.name}-expiry"
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.monitor.email
      timeout         = "900s"
      max_retries     = 0

      containers {
        image   = var.job_image
        command = ["/bin/bash", "-c"]
        args    = [join("\n", [local.job_start, local.monitor_script])]

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        dynamic "env" {
          for_each = {
            PROJECT_ID       = var.project_id
            LOCATION         = var.region
            ENDING           = local.ending_sql
            UNDERUSED        = local.underused_sql
            REMINDERS        = "`${local.tables}.reminders`"
            COUNT_STALE      = "SELECT COUNT(*) FROM (SELECT cloud FROM `${local.tables}.use_hourly` GROUP BY cloud HAVING MAX(usage_hour) < TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 96 HOUR))"
            START_SIMULATION = local.start_script
            SIMULATION_JOB   = google_cloud_run_v2_job.simulation.id
          }

          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  depends_on = [
    google_bigquery_table.reminders,
    google_bigquery_table.underused,
  ]
}

resource "google_cloud_run_v2_job_iam_member" "monitor_starts_simulation" {
  name     = google_cloud_run_v2_job.simulation.name
  location = google_cloud_run_v2_job.simulation.location
  role     = "roles/run.invoker"
  member   = google_service_account.monitor.member
}

# ---------------------------------------------------------------------------
# Cloud Scheduler: the check runs every day
# ---------------------------------------------------------------------------

resource "google_cloud_run_v2_job_iam_member" "scheduler_starts_monitor" {
  name     = google_cloud_run_v2_job.monitor.name
  location = google_cloud_run_v2_job.monitor.location
  role     = "roles/run.invoker"
  member   = google_service_account.scheduler.member
}

resource "google_cloud_scheduler_job" "daily" {
  name        = "${local.name}-expiry"
  description = "Looks for commitments that end soon or are not used."
  region      = var.region
  schedule    = "0 7 * * *"
  time_zone   = "Etc/UTC"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.monitor.id}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_starts_monitor]
}

# ---------------------------------------------------------------------------
# Cloud Monitoring: the proposal goes out as an email
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "approvers" {
  for_each = var.approver_emails

  display_name = "Commitment proposals: ${each.value}"
  type         = "email"

  labels = {
    email_address = each.value
  }

  depends_on = [google_project_service.needed]
}

resource "google_monitoring_notification_channel" "operator" {
  display_name = "FinOps: ${local.name}"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.needed]
}

# The jobs write one line to their log, and these policies turn it into mail.
resource "google_monitoring_alert_policy" "to_people" {
  for_each = {
    commitment_proposal = {
      title = "A commitment proposal waits for a decision"
      job   = google_cloud_run_v2_job.simulation.name
      text  = "Read the options in the table proposals, with this run ID. Then write approved or declined in the table decisions. Nobody has bought anything. After an approval a person buys in the console of that cloud, and adds the new term to the table commitments."
    }
    commitment_reminder = {
      title = "A commitment needs a look"
      job   = google_cloud_run_v2_job.monitor.name
      text  = "The tables commitments and underused show which ones. Nothing was bought or changed."
    }
  }

  display_name          = "${local.name}: ${each.value.title}"
  combiner              = "OR"
  notification_channels = [for channel in google_monitoring_notification_channel.approvers : channel.name]

  conditions {
    display_name = each.value.title

    condition_matched_log {
      filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${each.value.job}\" AND jsonPayload.event=\"${each.key}\""

      label_extractors = {
        summary = "EXTRACT(jsonPayload.summary)"
      }
    }
  }

  alert_strategy {
    auto_close = "86400s"

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "$${log.extracted_label.summary}\n\n${each.value.text}\n\nDataset: ${local.tables}"
  }
}

resource "google_monitoring_alert_policy" "job_failed" {
  display_name          = "${local.name}: a job failed"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.operator.name]

  conditions {
    display_name = "A job wrote an error"

    condition_matched_log {
      filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=(\"${google_cloud_run_v2_job.simulation.name}\" OR \"${google_cloud_run_v2_job.monitor.name}\") AND severity>=ERROR"
    }
  }

  alert_strategy {
    auto_close = "86400s"

    notification_rate_limit {
      period = "3600s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "The simulation or the daily check stopped early. Until it runs again, nobody is told about terms that end. Look at the logs of the Cloud Run job."
  }
}

# ---------------------------------------------------------------------------
# A budget for this design itself
# ---------------------------------------------------------------------------

resource "google_billing_budget" "design" {
  billing_account = var.billing_account_id
  display_name    = local.name

  budget_filter {
    projects        = ["projects/${data.google_project.this.number}"]
    calendar_period = "MONTH"
  }

  amount {
    specified_amount {
      units = tostring(var.monthly_budget_usd)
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
    monitoring_notification_channels = [google_monitoring_notification_channel.operator.name]
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# What you need afterwards
# ---------------------------------------------------------------------------

output "dataset" {
  description = "The dataset with the tables to fill and the proposals to read."
  value       = google_bigquery_dataset.commitments.dataset_id
}

output "simulation_job" {
  description = "The Cloud Run job that works out proposals. Run it by hand the first time."
  value       = google_cloud_run_v2_job.simulation.name
}
