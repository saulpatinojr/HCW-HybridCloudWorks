# Chargeback & Allocation
#
# What the diagram shows inside the FinOps project, as one Terraform root: the
# dataset for the Cloud Billing export, a job that measures use and splits the
# shared costs every day, and the tables that finance and the teams read.
#
# The clusters, the network hub and the ledger are yours already, so they are
# not built here. Read the "Deployment steps" on the page before you apply
# this: the export itself is switched on by a person in the console.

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
    design     = "chargeback-allocation"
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
  description = "Where the tables are kept and the job runs. The Cloud Billing export does not support every region."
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

variable "billing_account_id" {
  description = "The billing account whose costs are split, for example 000000-AAAAAA-000000."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account_id))
    error_message = "Use three groups of six characters, for example 000000-AAAAAA-000000."
  }
}

variable "cluster_project_ids" {
  description = "The projects that hold shared GKE clusters. All their cost is split by use: Cloud Logging by log volume, the rest by CPU and memory."
  type        = list(string)

  validation {
    condition     = length(var.cluster_project_ids) > 0
    error_message = "Name at least one project with a shared cluster."
  }
}

variable "network_project_ids" {
  description = "The projects that hold the network hub. Their cost is split by the bytes each team's pods send."
  type        = list(string)
  default     = []
}

variable "team_fixed_shares" {
  description = "The teams, and the share of each in percent of what nobody can measure. A team has the name of its Kubernetes namespace."
  type        = map(number)

  validation {
    condition     = length(var.team_fixed_shares) > 0 && try(abs(sum(values(var.team_fixed_shares)) - 100), 100) < 0.001
    error_message = "The shares have to add up to 100."
  }

  validation {
    condition     = alltrue([for team in keys(var.team_fixed_shares) : can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?$", team))])
    error_message = "Use the names of Kubernetes namespaces: lowercase letters, digits and dashes."
  }
}

variable "readers" {
  description = "Who may read the results: the teams, finance and the account your ledger signs in with. For example group:finops-readers@example.com."
  type        = set(string)

  validation {
    condition     = alltrue([for reader in var.readers : can(regex("^(group|user|serviceAccount):[^@ ]+@[^@ ]+$", reader))])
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

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against, in the currency of the billing account."
  type        = number
  default     = 11
}

variable "budget_email" {
  description = "Who hears about the budget, and about a split that failed."
  type        = string
}

# ---------------------------------------------------------------------------
# The rules of the split, in one place
# ---------------------------------------------------------------------------

locals {
  name    = "chargeback-${var.name_suffix}"
  dataset = "chargeback_${var.name_suffix}"

  # Google names the table of the detailed export after the billing account.
  export_table = join(".", [
    var.project_id,
    google_bigquery_dataset.billing_export.dataset_id,
    "gcp_billing_export_resource_v1_${replace(var.billing_account_id, "-", "_")}",
  ])

  # What each shared pool is measured by. The weights of a pool add up to 1.
  # Support has no measure, so all of it goes by the fixed shares.
  split_rules = [
    { pool = "clusters", metric = "cpu", weight = 0.5 },
    { pool = "clusters", metric = "memory", weight = 0.5 },
    { pool = "network", metric = "bytes_sent", weight = 1 },
    { pool = "logging", metric = "log_bytes", weight = 1 },
    { pool = "support", metric = "none", weight = 1 },
  ]

  # One day of use for each namespace. Cloud Monitoring samples these once a
  # minute, so a sum of samples times 60 is an amount for the whole day.
  use_queries = {
    cpu        = "sum by (namespace_name) (increase(kubernetes_io:container_cpu_core_usage_time{monitored_resource=\"k8s_container\"}[1d]))"
    memory     = "sum by (namespace_name) (sum_over_time(kubernetes_io:container_memory_used_bytes{monitored_resource=\"k8s_container\",memory_type=\"non-evictable\"}[1d])) * 60"
    bytes_sent = "sum by (namespace_name) (increase(kubernetes_io:pod_network_sent_bytes_count{monitored_resource=\"k8s_pod\"}[1d]))"
    log_bytes  = "sum by (namespace_name) (increase(logging_googleapis_com:byte_count{monitored_resource=\"k8s_container\"}[1d]))"
  }

  # What the nodes could have given. The part that nobody used is idle.
  capacity_queries = {
    cpu    = "sum(sum_over_time(kubernetes_io:node_cpu_allocatable_cores{monitored_resource=\"k8s_node\"}[1d])) * 60"
    memory = "sum(sum_over_time(kubernetes_io:node_memory_allocatable_bytes{monitored_resource=\"k8s_node\"}[1d])) * 60"
  }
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

resource "google_service_account" "split" {
  account_id   = "split-${var.name_suffix}"
  display_name = "Splits the shared costs"

  depends_on = [google_project_service.needed]
}

resource "google_service_account" "scheduler" {
  account_id   = "split-timer-${var.name_suffix}"
  display_name = "Starts the split job, and nothing else"

  depends_on = [google_project_service.needed]
}

# The job may run queries here, and read measurements where the clusters are.
resource "google_project_iam_member" "split_runs_queries" {
  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.split.member
}

resource "google_project_iam_member" "split_reads_metrics" {
  for_each = toset(var.cluster_project_ids)

  project = each.value
  role    = "roles/monitoring.viewer"
  member  = google_service_account.split.member
}

# ---------------------------------------------------------------------------
# BigQuery: the bill as Google sends it
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" are for a security scanner. Each
# says why a rule of its is not followed here.
#
# Empty at first. Google adds an account of its own to this dataset when a
# person switches the export on, so access is only ever added here.
resource "google_bigquery_dataset" "billing_export" {
  #checkov:skip=CKV_GCP_81:BigQuery encrypts everything with keys that Google holds. A key of your own costs money, and losing it loses the bill. Add one when a rule asks you to control the key.
  dataset_id                 = "billing_export_${var.name_suffix}"
  description                = "The detailed Cloud Billing export. Only the split job reads it."
  location                   = var.region
  delete_contents_on_destroy = false

  depends_on = [google_project_service.needed]
}

resource "google_bigquery_dataset_iam_member" "split_reads_bill" {
  dataset_id = google_bigquery_dataset.billing_export.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.split.member
}

# ---------------------------------------------------------------------------
# BigQuery: the rules, the measurements and the results
# ---------------------------------------------------------------------------

resource "google_bigquery_dataset" "chargeback" {
  #checkov:skip=CKV_GCP_81:BigQuery encrypts everything with keys that Google holds. A key of your own costs money, and losing it loses the bill. Add one when a rule asks you to control the key.
  dataset_id                 = local.dataset
  description                = "Shared costs by team, with the rules that split them."
  location                   = var.region
  delete_contents_on_destroy = false

  depends_on = [google_project_service.needed]
}

resource "google_bigquery_dataset_iam_member" "split_writes_results" {
  dataset_id = google_bigquery_dataset.chargeback.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.split.member
}

resource "google_bigquery_dataset_iam_member" "readers" {
  for_each = var.readers

  dataset_id = google_bigquery_dataset.chargeback.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = each.value
}

resource "google_project_iam_member" "readers_run_queries" {
  for_each = var.readers

  project = var.project_id
  role    = "roles/bigquery.jobUser"
  member  = each.value
}

resource "google_bigquery_table" "measured_use" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "measured_use"
  description         = "What each namespace used, one row for each day and measure. The team called (idle) is what nobody used."
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "day"
  }

  schema = jsonencode([
    { name = "day", type = "DATE", mode = "REQUIRED" },
    { name = "metric", type = "STRING", mode = "REQUIRED" },
    { name = "team", type = "STRING", mode = "REQUIRED" },
    { name = "amount", type = "FLOAT", mode = "REQUIRED" },
  ])
}

resource "google_bigquery_table" "allocated_costs" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "allocated_costs"
  description         = "Every cost of an invoice month with its team, after credits. The method is direct, measured or fixed."
  deletion_protection = true

  time_partitioning {
    type  = "MONTH"
    field = "invoice_month"
  }

  schema = jsonencode([
    { name = "invoice_month", type = "DATE", mode = "REQUIRED" },
    { name = "pool", type = "STRING", mode = "REQUIRED" },
    { name = "team", type = "STRING", mode = "REQUIRED" },
    { name = "method", type = "STRING", mode = "REQUIRED" },
    { name = "cost", type = "NUMERIC", mode = "REQUIRED" },
  ])
}

# You load this one: how many orders, or active users, a team had in a month.
resource "google_bigquery_table" "business_numbers" {
  #checkov:skip=CKV_GCP_80:Encrypted with keys that Google holds, like the dataset it is in.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "business_numbers"
  description         = "One row for each month, team and measure, such as orders. The month is its first day."
  deletion_protection = true

  schema = jsonencode([
    { name = "month", type = "DATE", mode = "REQUIRED" },
    { name = "team", type = "STRING", mode = "REQUIRED" },
    { name = "measure", type = "STRING", mode = "REQUIRED" },
    { name = "amount", type = "NUMERIC", mode = "REQUIRED" },
  ])
}

# The rules are views, so a team reads the same numbers that the job uses.
resource "google_bigquery_table" "split_rules" {
  #checkov:skip=CKV_GCP_80:A view holds no data, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view holds no data. Terraform can make it again at any time.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "split_rules"
  description         = "What each shared pool is measured by."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT pool, metric, weight
      FROM UNNEST(ARRAY<STRUCT<pool STRING, metric STRING, weight FLOAT64>>[
        ${join(",\n  ", [for rule in local.split_rules : "('${rule.pool}', '${rule.metric}', ${rule.weight})"])}
      ])
    SQL
  }
}

resource "google_bigquery_table" "team_shares" {
  #checkov:skip=CKV_GCP_80:A view holds no data, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view holds no data. Terraform can make it again at any time.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "team_shares"
  description         = "The share of each team in what nobody can measure."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT team, percent / 100 AS fixed_share
      FROM UNNEST(ARRAY<STRUCT<team STRING, percent FLOAT64>>[
        ${join(",\n  ", [for team, percent in var.team_fixed_shares : "('${team}', ${percent})"])}
      ])
    SQL
  }
}

resource "google_bigquery_table" "unit_costs" {
  #checkov:skip=CKV_GCP_80:A view holds no data, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view holds no data. Terraform can make it again at any time.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "unit_costs"
  description         = "The cost of a team divided by one of its business numbers, such as the cost of one order."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT
        numbers.month,
        numbers.team,
        numbers.measure,
        SUM(costs.cost) AS cost,
        ANY_VALUE(numbers.amount) AS amount,
        SAFE_DIVIDE(SUM(costs.cost), ANY_VALUE(numbers.amount)) AS cost_of_one
      FROM `${var.project_id}.${local.dataset}.business_numbers` AS numbers
      JOIN `${var.project_id}.${local.dataset}.allocated_costs` AS costs
        ON costs.team = numbers.team AND costs.invoice_month = numbers.month
      GROUP BY numbers.month, numbers.team, numbers.measure
    SQL
  }

  depends_on = [
    google_bigquery_table.allocated_costs,
    google_bigquery_table.business_numbers,
  ]
}

# A month shows up here on day 11 of the next one. The job stops changing it
# after day 10, so the ledger never books a number that still moves.
resource "google_bigquery_table" "journal_entries" {
  #checkov:skip=CKV_GCP_80:A view holds no data, so there is nothing to encrypt.
  #checkov:skip=CKV_GCP_121:A view holds no data. Terraform can make it again at any time.
  dataset_id          = google_bigquery_dataset.chargeback.dataset_id
  table_id            = "journal_entries"
  description         = "One entry for each closed month, team and pool, for the finance ledger."
  deletion_protection = false

  view {
    use_legacy_sql = false

    query = <<-SQL
      SELECT invoice_month, team, pool, ROUND(SUM(cost), 2) AS amount
      FROM `${var.project_id}.${local.dataset}.allocated_costs`
      WHERE CURRENT_DATE('UTC') >= DATE_ADD(DATE_ADD(invoice_month, INTERVAL 1 MONTH), INTERVAL 10 DAY)
      GROUP BY invoice_month, team, pool
    SQL
  }

  depends_on = [google_bigquery_table.allocated_costs]
}

# ---------------------------------------------------------------------------
# Cloud Run: measure yesterday, then split the months that are still open
# ---------------------------------------------------------------------------

locals {
  # Asks Cloud Monitoring what each namespace used yesterday (UTC).
  measure_script = <<-PYTHON
    import collections, datetime, json, os, urllib.parse, urllib.request

    def ask(url, headers, form=None):
        data = urllib.parse.urlencode(form).encode() if form else None
        with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=120) as answer:
            return json.load(answer)

    token = ask(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        {"Metadata-Flavor": "Google"},
    )["access_token"]
    midnight = datetime.datetime.now(datetime.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    day = (midnight - datetime.timedelta(days=1)).date().isoformat()

    def measure(query):
        found = collections.Counter()
        for project in json.loads(os.environ["CLUSTER_PROJECTS"]):
            answer = ask(
                f"https://monitoring.googleapis.com/v1/projects/{project}/location/global/prometheus/api/v1/query",
                {"Authorization": f"Bearer {token}"},
                {"query": query, "time": midnight.timestamp()},
            )
            for series in answer["data"]["result"]:
                found[series["metric"].get("namespace_name", "")] += float(series["value"][1])
        return found

    capacity = json.loads(os.environ["CAPACITY_QUERIES"])
    for metric, query in json.loads(os.environ["USE_QUERIES"]).items():
        used = measure(query)
        if metric in capacity:
            total = sum(measure(capacity[metric]).values())
            if not total:
                raise SystemExit(f"No {metric} measurements for {day}. Is a cluster running?")
            used["(idle)"] = max(total - sum(used.values()), 0)
        for team, amount in used.items():
            print(json.dumps({"day": day, "metric": metric, "team": team or "(none)", "amount": amount}))
  PYTHON

  split_sql = <<-SQL
    DECLARE month_start DATE DEFAULT PARSE_DATE('%Y%m', @month);

    -- The invoice of the month after credits, and the pool each row falls in.
    CREATE TEMP TABLE bill AS
    SELECT pool, IF(pool = 'direct', IFNULL(owner, 'unassigned'), NULL) AS team, SUM(net_cost) AS cost
    FROM (
      SELECT
        CASE
          WHEN project.id IS NULL THEN 'support'
          WHEN project.id IN UNNEST(${jsonencode(var.cluster_project_ids)})
            THEN IF(service.description = 'Cloud Logging', 'logging', 'clusters')
          WHEN project.id IN UNNEST(ARRAY<STRING>${jsonencode(var.network_project_ids)}) THEN 'network'
          ELSE 'direct'
        END AS pool,
        (SELECT label.value FROM UNNEST(project.labels) AS label WHERE label.key = 'team' LIMIT 1) AS owner,
        CAST(cost AS NUMERIC)
          + IFNULL((SELECT SUM(CAST(credit.amount AS NUMERIC)) FROM UNNEST(credits) AS credit), 0) AS net_cost
      FROM `${local.export_table}`
      WHERE invoice.month = @month
        AND _PARTITIONTIME >= TIMESTAMP(DATE_SUB(month_start, INTERVAL 1 MONTH))
    )
    GROUP BY 1, 2;

    -- Each team's share of each pool. Use comes first. What no team used, idle
    -- capacity and system namespaces included, goes by the fixed shares.
    CREATE TEMP TABLE shares AS
    WITH used AS (
      SELECT metric, team, SUM(amount) AS amount
      FROM `${var.project_id}.${local.dataset}.measured_use`
      WHERE day BETWEEN month_start AND LAST_DAY(month_start)
      GROUP BY metric, team
    ),
    totals AS (
      SELECT metric, SUM(amount) AS total FROM used GROUP BY metric
    ),
    by_use AS (
      SELECT
        rules.pool,
        teams.team,
        teams.fixed_share,
        SUM(rules.weight * IFNULL(SAFE_DIVIDE(used.amount, totals.total), 0)) AS measured
      FROM `${var.project_id}.${local.dataset}.split_rules` AS rules
      CROSS JOIN `${var.project_id}.${local.dataset}.team_shares` AS teams
      LEFT JOIN totals ON totals.metric = rules.metric
      LEFT JOIN used ON used.metric = rules.metric AND used.team = teams.team
      GROUP BY 1, 2, 3
    )
    SELECT pool, team, measured, (1 - SUM(measured) OVER (PARTITION BY pool)) * fixed_share AS fixed
    FROM by_use;

    CREATE TEMP TABLE allocated AS
    SELECT pool, team, 'direct' AS method, cost FROM bill WHERE pool = 'direct'
    UNION ALL
    SELECT bill.pool, shares.team, parts.method, bill.cost * CAST(parts.share AS NUMERIC)
    FROM bill
    JOIN shares ON shares.pool = bill.pool
    CROSS JOIN UNNEST(ARRAY<STRUCT<method STRING, share FLOAT64>>[
      ('measured', shares.measured), ('fixed', shares.fixed)
    ]) AS parts;

    ASSERT ABS(
      (SELECT IFNULL(SUM(cost), 0) FROM allocated) - (SELECT IFNULL(SUM(cost), 0) FROM bill)
    ) < 0.01 AS 'The split does not add up to the bill, so nothing was changed.';

    BEGIN TRANSACTION;
    DELETE FROM `${var.project_id}.${local.dataset}.allocated_costs` WHERE invoice_month = month_start;
    INSERT INTO `${var.project_id}.${local.dataset}.allocated_costs` (invoice_month, pool, team, method, cost)
    SELECT month_start, pool, team, method, cost FROM allocated;
    COMMIT TRANSACTION;
  SQL

  # Up to day 10 the month before is still open too, because an invoice is out
  # by its fifth business day and late use can still change it until then.
  job_script = <<-BASH
    set -euo pipefail
    trap 'if [ $? -ne 0 ]; then echo "{\"severity\":\"ERROR\",\"message\":\"The split failed. The lines above say why.\"}"; fi' EXIT
    export BIGQUERYRC=/tmp/bigqueryrc
    printf 'project_id = %s\nlocation = %s\n' "$PROJECT_ID" "$LOCATION" > "$BIGQUERYRC"

    python="$(gcloud info --format='value(basic.python_location)')"
    "$python" -c "$MEASURE" > /tmp/use.json
    bq load --replace --source_format=NEWLINE_DELIMITED_JSON \
      "$DATASET.measured_use\$$(date -u -d yesterday +%Y%m%d)" /tmp/use.json

    first="$(date -u +%Y-%m-01)"
    months="$(date -u +%Y%m)"
    if [ "$(date -u +%-d)" -le 10 ]; then
      months="$(date -u -d "$first -1 day" +%Y%m) $months"
    fi
    for month in $months; do
      printf '%s' "$SPLIT" | bq query --use_legacy_sql=false --parameter="month:STRING:$month"
    done
  BASH
}

resource "google_cloud_run_v2_job" "split" {
  name                = local.name
  location            = var.region
  deletion_protection = false

  template {
    template {
      service_account = google_service_account.split.email
      timeout         = "1800s"
      max_retries     = 1

      containers {
        image   = var.job_image
        command = ["/bin/bash", "-c"]
        args    = [local.job_script]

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
            DATASET          = google_bigquery_dataset.chargeback.dataset_id
            CLUSTER_PROJECTS = jsonencode(var.cluster_project_ids)
            USE_QUERIES      = jsonencode(local.use_queries)
            CAPACITY_QUERIES = jsonencode(local.capacity_queries)
            MEASURE          = local.measure_script
            SPLIT            = local.split_sql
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
    google_bigquery_table.allocated_costs,
    google_bigquery_table.measured_use,
    google_bigquery_table.split_rules,
    google_bigquery_table.team_shares,
    google_project_service.needed,
  ]
}

# ---------------------------------------------------------------------------
# Cloud Scheduler: once a day
# ---------------------------------------------------------------------------

resource "google_cloud_run_v2_job_iam_member" "scheduler_starts_split" {
  name     = google_cloud_run_v2_job.split.name
  location = google_cloud_run_v2_job.split.location
  role     = "roles/run.invoker"
  member   = google_service_account.scheduler.member
}

resource "google_cloud_scheduler_job" "daily" {
  name        = local.name
  description = "Measures yesterday and splits the open months."
  region      = var.region
  schedule    = "0 9 * * *"
  time_zone   = "Etc/UTC"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/${google_cloud_run_v2_job.split.id}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [google_cloud_run_v2_job_iam_member.scheduler_starts_split]
}

# ---------------------------------------------------------------------------
# An email when the split fails, and a budget for this design itself
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "email" {
  display_name = "FinOps: ${local.name}"
  type         = "email"

  labels = {
    email_address = var.budget_email
  }

  depends_on = [google_project_service.needed]
}

resource "google_monitoring_alert_policy" "split_failed" {
  display_name          = "${local.name}: the split failed"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  conditions {
    display_name = "The job wrote an error"

    condition_matched_log {
      filter = "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"${google_cloud_run_v2_job.split.name}\" AND severity>=ERROR"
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
    content   = "The shared costs were not split today. Until this is fixed the tables show the last good run. Look at the logs of the Cloud Run job ${google_cloud_run_v2_job.split.name}."
  }
}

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
    monitoring_notification_channels = [google_monitoring_notification_channel.email.name]
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# What you need afterwards
# ---------------------------------------------------------------------------

output "billing_export_dataset" {
  description = "Pick this dataset when you switch on the detailed export in the console."
  value       = google_bigquery_dataset.billing_export.dataset_id
}

output "split_job" {
  description = "The Cloud Run job. Run it by hand once, after the export has data."
  value       = google_cloud_run_v2_job.split.name
}

output "results_dataset" {
  description = "The dataset for Data Studio and for the ledger."
  value       = google_bigquery_dataset.chargeback.dataset_id
}
