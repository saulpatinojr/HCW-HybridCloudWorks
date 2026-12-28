# Budget & Policy Framework
#
# Everything in the diagram, as one Terraform root: budgets on the billing
# account, on folders, on cost centers and on projects, a Pub/Sub topic they
# all write to, a function that reads the rules, the emails to the owner and
# to finance, and the two automatic limits for sandbox projects.
#
# The limits work inside one folder, the sandbox folder. The function has no
# rights anywhere else, so it cannot touch production, even by mistake.
# Read the "Deployment steps" on the page before you apply this.

terraform {
  required_version = ">= 1.9"

  required_providers {
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}

# The budget API wants to know which project a call is for, so the last two
# lines are needed.
provider "google" {
  project               = var.project_id
  region                = var.region
  billing_project       = var.project_id
  user_project_override = true

  default_labels = {
    design     = "budget-policy-framework"
    managed-by = "terraform"
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "project_id" {
  description = "The FinOps project. The topic, the function and the alerts are built in it."
  type        = string
}

variable "region" {
  description = "The region of the function and of its bucket."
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
  description = "The number of your organization. The rule for machine types and the tag that switches it on are defined there."
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.organization_id))
    error_message = "Use the number alone, for example 123456789012."
  }
}

variable "billing_account_id" {
  description = "The billing account the budgets belong to, for example 012345-6789AB-CDEF01."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account_id))
    error_message = "Use three groups of six characters with a dash between them."
  }
}

variable "sandbox_folder_id" {
  description = "The number of the folder that holds sandbox and lab projects, and nothing else. The automatic limits work in this folder only."
  type        = string

  validation {
    condition     = can(regex("^[0-9]+$", var.sandbox_folder_id))
    error_message = "Use the number alone, for example 345678901234."
  }
}

# For example, in terraform.tfvars:
#
#   budgets = {
#     everything = {
#       amount_usd  = 20000
#       owner_email = "cloud-lead@example.com"
#     }
#     marketing = {
#       amount_usd  = 3000
#       owner_email = "marketing-lead@example.com"
#       cost_center = "marketing"
#     }
#     lab-one = {
#       amount_usd  = 200
#       owner_email = "lab-owner@example.com"
#       project_id  = "example-lab-one"
#       sandbox     = true
#     }
#   }
variable "budgets" {
  description = "One entry for each budget. Give it one of folder_id, cost_center or project_id, or none of them for the whole billing account. Set sandbox to true for a project in the sandbox folder that may be limited automatically."
  type = map(object({
    amount_usd  = number
    owner_email = string
    folder_id   = optional(string)
    cost_center = optional(string)
    project_id  = optional(string)
    sandbox     = optional(bool, false)
  }))

  validation {
    condition     = alltrue([for name in keys(var.budgets) : can(regex("^[a-z][a-z0-9-]{0,29}$", name))])
    error_message = "Name a budget with at most 30 lowercase letters, digits and dashes, starting with a letter."
  }

  validation {
    condition     = alltrue([for b in values(var.budgets) : length(compact([b.folder_id, b.cost_center, b.project_id])) <= 1])
    error_message = "Give a budget one of folder_id, cost_center or project_id, or none."
  }

  validation {
    condition     = alltrue([for b in values(var.budgets) : b.project_id != null if b.sandbox])
    error_message = "A sandbox budget needs a project_id."
  }

  validation {
    condition     = alltrue([for b in values(var.budgets) : b.amount_usd >= 1 && floor(b.amount_usd) == b.amount_usd])
    error_message = "Use whole dollars, 1 or more."
  }
}

variable "finance_email" {
  description = "Who hears about every budget that reaches 100%, next to its owner."
  type        = string
}

variable "chat_channels" {
  description = "Chat channels that hear the same as finance. Connect Slack or Google Chat under Monitoring > Alerting > Edit notification channels first, then put the full names here: projects/.../notificationChannels/..."
  type        = list(string)
  default     = []
}

variable "sandbox_machine_types" {
  description = "The machine types somebody can still create in a sandbox that is at 80% of its budget."
  type        = list(string)
  default     = ["e2-micro", "e2-small", "e2-medium", "e2-standard-2"]

  validation {
    condition     = length(var.sandbox_machine_types) > 0 && alltrue([for t in var.sandbox_machine_types : can(regex("^[a-z0-9-]+$", t))])
    error_message = "Name at least one machine type, for example e2-medium."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount for this FinOps project itself, in whole dollars."
  type        = number
  default     = 10
}

variable "budget_email" {
  description = "Who hears about the budget of this FinOps project."
  type        = string
}

locals {
  name = "budget-guard-${var.name_suffix}"

  # Where an alert email points the reader.
  budgets_page = "https://console.cloud.google.com/billing/${var.billing_account_id}/budgets"

  owners = toset([for b in values(var.budgets) : b.owner_email])

  # The log lines of the function, which the alerts below look for.
  function_log = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.name}\""
}

data "google_project" "scoped" {
  for_each = { for name, b in var.budgets : name => b.project_id if b.project_id != null }

  project_id = each.value
}

data "google_project" "finops" {
  project_id = var.project_id
}

resource "google_project_service" "needed" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudbilling.googleapis.com",
    "cloudbuild.googleapis.com",
    "cloudfunctions.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "compute.googleapis.com",
    "eventarc.googleapis.com",
    "iam.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "orgpolicy.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "storage.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ---------------------------------------------------------------------------
# 1. Cloud Billing budgets
# ---------------------------------------------------------------------------

# A budget of this kind warns. It never stops a service or a charge.
resource "google_billing_budget" "team" {
  for_each = var.budgets

  billing_account = var.billing_account_id
  display_name    = each.key

  budget_filter {
    calendar_period        = "MONTH"
    credit_types_treatment = "INCLUDE_ALL_CREDITS"
    projects               = each.value.project_id == null ? null : ["projects/${data.google_project.scoped[each.key].number}"]
    resource_ancestors     = each.value.folder_id == null ? null : ["folders/${each.value.folder_id}"]
    labels                 = each.value.cost_center == null ? null : { cost-center = each.value.cost_center }
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(each.value.amount_usd)
    }
  }

  # What was spent.
  dynamic "threshold_rules" {
    for_each = [0.5, 0.8, 1.0, 1.2]

    content {
      threshold_percent = threshold_rules.value
      spend_basis       = "CURRENT_SPEND"
    }
  }

  # What the month is heading for.
  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }

  # The function tells the owner. For the budget of the whole account, Google
  # also emails the billing administrators itself, so somebody still hears of
  # it when the function is broken.
  all_updates_rule {
    pubsub_topic                   = google_pubsub_topic.budgets.id
    schema_version                 = "1.0"
    disable_default_iam_recipients = length(compact([each.value.folder_id, each.value.cost_center, each.value.project_id])) > 0
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# 2. Pub/Sub, the rules, and the function that reads them
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
resource "google_pubsub_topic" "budgets" {
  #checkov:skip=CKV_GCP_83:Google encrypts every message with a key of its own. The messages hold a budget's name and its totals. Take a key of your own when a rule asks for it.
  name = local.name

  depends_on = [google_project_service.needed]
}

# One bucket for three things: the code, the rules, and a small file for each
# alert that went out, so nobody gets the same one twice.
# Google encrypts it with a key of its own. It holds code, email addresses and
# budget names, and no billing data.
# trivy:ignore:GCP-0066
resource "google_storage_bucket" "guard" {
  #checkov:skip=CKV_GCP_62:The audit log of Cloud Storage says who read what. An access log would need a second bucket.
  name                        = "${local.name}-${data.google_project.finops.number}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      age            = 100
      matches_prefix = ["told/"]
    }

    action {
      type = "Delete"
    }
  }

  lifecycle_rule {
    condition {
      num_newer_versions = 5
      with_state         = "ARCHIVED"
    }

    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.needed]
}

# Which budget belongs to whom, and where the function may act.
resource "google_storage_bucket_object" "rules" {
  name         = "rules.json"
  bucket       = google_storage_bucket.guard.name
  content_type = "application/json"

  content = jsonencode({
    for name, b in var.budgets : basename(google_billing_budget.team[name].name) => {
      name    = name
      owner   = b.owner_email
      project = b.project_id
      number  = b.project_id == null ? null : data.google_project.scoped[name].number
      sandbox = b.sandbox
    }
  })
}

# The function. It runs each time Cloud Billing reports on a budget, which is
# several times a day, and not only when a threshold is passed.
# In this text a dollar sign before a brace is written twice for Terraform.
data "archive_file" "guard" {
  type        = "zip"
  output_path = "${path.module}/budget-guard.zip"

  source {
    filename = "package.json"

    content = jsonencode({
      name         = "budget-guard"
      main         = "index.mjs"
      type         = "module"
      dependencies = { "@google-cloud/functions-framework" = "^5.0.5" }
    })
  }

  source {
    filename = "index.mjs"

    content = <<-JS
      import functions from '@google-cloud/functions-framework';

      const { BUCKET, TAG_VALUE } = process.env;
      const LEVELS = [120, 100, 80, 50];
      const LIMIT_NEW_MACHINES_AT = 80;
      const STOP_MACHINES_AT = 100;
      const IDENTITY = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
      const STORAGE = 'https://storage.googleapis.com';
      const TAGS = 'https://cloudresourcemanager.googleapis.com/v3';
      const COMPUTE = 'https://compute.googleapis.com/compute/v1';

      // One call to a Google API. A status in "expected" is an answer, not a fault.
      async function call(method, url, body, expected = []) {
        const id = await fetch(IDENTITY, { headers: { 'Metadata-Flavor': 'Google' } });
        const { access_token } = await id.json();
        const res = await fetch(url, {
          method,
          headers: { Authorization: `Bearer $${access_token}`, 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body),
        });
        if (res.ok) return res.json();
        if (expected.includes(res.status)) return null;
        throw new Error(`$${method} $${url} gave $${res.status}: $${await res.text()}`);
      }

      const readRules = () => call('GET', `$${STORAGE}/storage/v1/b/$${BUCKET}/o/rules.json?alt=media`);

      // True once for each alert. Writing a file that is there already gives 412.
      async function firstTime(alert) {
        const name = encodeURIComponent(`told/$${alert}`);
        const url = `$${STORAGE}/upload/storage/v1/b/$${BUCKET}/o?uploadType=media&ifGenerationMatch=0&name=$${name}`;
        return (await call('POST', url, {}, [412])) !== null;
      }

      // The tag on the project switches the Organization Policy on. Off again
      // when a new month starts or somebody raises the budget.
      async function limitNewMachines(number, on) {
        const parent = `//cloudresourcemanager.googleapis.com/projects/$${number}`;
        const list = await call('GET', `$${TAGS}/tagBindings?pageSize=300&parent=$${encodeURIComponent(parent)}`);
        const tag = (list.tagBindings ?? []).find(({ tagValue }) => tagValue === TAG_VALUE);
        if (on && !tag) {
          await call('POST', `$${TAGS}/tagBindings`, { parent, tagValue: TAG_VALUE }, [409]);
          return 'New machines are limited to small types.';
        }
        if (!on && tag) {
          await call('DELETE', `$${TAGS}/$${tag.name}`);
          return 'The limit on new machines is gone.';
        }
        return '';
      }

      // Stops what runs. Deletes nothing. A machine of an instance group would be
      // repaired by its group, and one with a Local SSD would lose that disk, so
      // both are named in the message and left to the owner.
      async function stopMachines(project) {
        const stopped = [];
        const left = [];
        let page = '';
        do {
          const url = `$${COMPUTE}/projects/$${project}/aggregated/instances?filter=$${encodeURIComponent('status = RUNNING')}`;
          const list = await call('GET', url + (page && `&pageToken=$${encodeURIComponent(page)}`));
          for (const vm of Object.values(list.items ?? {}).flatMap(({ instances }) => instances ?? [])) {
            const inGroup = vm.metadata?.items?.some(({ key }) => key === 'created-by');
            const localDisk = vm.disks?.some(({ type }) => type === 'SCRATCH');
            if (inGroup || localDisk) {
              left.push(vm.name);
              continue;
            }
            const zone = vm.zone.split('/').pop();
            await call('POST', `$${COMPUTE}/projects/$${project}/zones/$${zone}/instances/$${vm.name}/stop`);
            stopped.push(vm.name);
          }
          page = list.nextPageToken;
        } while (page);
        return { stopped, left };
      }

      functions.cloudEvent('guard', async ({ data }) => {
        const { attributes, data: body } = data.message;
        const rule = (await readRules())[attributes?.budgetId];
        if (!rule) return;

        const report = JSON.parse(Buffer.from(body, 'base64').toString());
        const { costAmount, budgetAmount, currencyCode, costIntervalStart } = report;
        const level = LEVELS.find((percent) => costAmount * 100 >= percent * budgetAmount) ?? 0;

        const did = [];
        let left = [];
        if (rule.sandbox) {
          did.push(await limitNewMachines(rule.number, level >= LIMIT_NEW_MACHINES_AT));
          if (level >= STOP_MACHINES_AT) {
            const machines = await stopMachines(rule.project);
            left = machines.left;
            if (machines.stopped.length) did.push(`Stopped: $${machines.stopped.join(', ')}.`);
          }
        }
        const actions = did.filter(Boolean).join(' ');

        // A raised budget is a new amount, so its alerts start again.
        const month = `$${attributes.budgetId}/$${costIntervalStart.slice(0, 7)}/$${budgetAmount}`;
        const passed = level > 0 && (await firstTime(`$${month}/$${level}`));
        const heading = report.forecastThresholdExceeded >= 1 && (await firstTime(`$${month}/forecast`));
        if (!passed && !heading && !actions) return;

        const spent = `$${costAmount.toFixed(2)} of $${budgetAmount} $${currencyCode} spent so far this month.`;
        const forecast = heading ? 'This month is heading for more than the budget.' : '';
        const rest = passed && left.length ? `Still running, look at them yourself: $${left.join(', ')}.` : '';
        // One line in the log. The alerts of Cloud Monitoring turn it into an email.
        console.log(JSON.stringify({
          severity: 'NOTICE',
          event: 'budget-alert',
          budget: rule.name,
          level: String(level),
          tell_finance: passed && level >= 100 ? 'yes' : 'no',
          message: [spent, forecast, actions, rest].filter(Boolean).join(' '),
        }));
      });
    JS
  }
}

resource "google_storage_bucket_object" "code" {
  name   = "code/budget-guard-${data.archive_file.guard.output_md5}.zip"
  bucket = google_storage_bucket.guard.name
  source = data.archive_file.guard.output_path
}

# Builds the function, and does nothing else.
resource "google_service_account" "build" {
  account_id   = "${local.name}-build"
  display_name = "Builds the budget function"

  depends_on = [google_project_service.needed]
}

resource "google_project_iam_member" "build" {
  for_each = toset(["roles/artifactregistry.writer", "roles/logging.logWriter"])

  project = var.project_id
  role    = each.value
  member  = google_service_account.build.member
}

resource "google_storage_bucket_iam_member" "build_reads_code" {
  bucket = google_storage_bucket.guard.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.build.member
}

# Runs the function. What it may do in projects is further down, and holds for
# the sandbox folder only.
resource "google_service_account" "guard" {
  account_id   = local.name
  display_name = "Reads budget messages and limits sandboxes"

  depends_on = [google_project_service.needed]
}

# It may read the bucket and add files. It may not change the rules.
resource "google_storage_bucket_iam_member" "guard" {
  for_each = toset(["roles/storage.objectViewer", "roles/storage.objectCreator"])

  bucket = google_storage_bucket.guard.name
  role   = each.value
  member = google_service_account.guard.member
}

resource "google_cloudfunctions2_function" "guard" {
  name        = local.name
  location    = var.region
  description = "Tells people about budgets, and limits sandbox projects."

  build_config {
    runtime         = "nodejs24"
    entry_point     = "guard"
    service_account = google_service_account.build.id

    source {
      storage_source {
        bucket = google_storage_bucket.guard.name
        object = google_storage_bucket_object.code.name
      }
    }
  }

  # One message at a time, so the same machine is not stopped twice.
  service_config {
    service_account_email            = google_service_account.guard.email
    available_cpu                    = "1"
    available_memory                 = "512M"
    timeout_seconds                  = 300
    max_instance_count               = 1
    max_instance_request_concurrency = 1
    ingress_settings                 = "ALLOW_INTERNAL_ONLY"
    all_traffic_on_latest_revision   = true

    environment_variables = {
      BUCKET    = google_storage_bucket.guard.name
      TAG_VALUE = google_tags_tag_value.over.id
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = google_pubsub_topic.budgets.id
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = google_service_account.guard.email
  }

  depends_on = [
    google_project_iam_member.build,
    google_storage_bucket_iam_member.build_reads_code,
    google_storage_bucket_iam_member.guard,
  ]
}

# Pub/Sub hands the message over as this account, so it has to be let in.
resource "google_cloud_run_v2_service_iam_member" "trigger" {
  name     = google_cloudfunctions2_function.guard.name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.guard.member
}

# ---------------------------------------------------------------------------
# 2. Cloud Monitoring: the emails to the owner and to finance
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "owner" {
  for_each = local.owners

  display_name = "Budget owner ${each.value}"
  type         = "email"
  labels       = { email_address = each.value }

  depends_on = [google_project_service.needed]
}

resource "google_monitoring_notification_channel" "finance" {
  display_name = "Finance"
  type         = "email"
  labels       = { email_address = var.finance_email }

  depends_on = [google_project_service.needed]
}

# The owner hears about each threshold of their own budget.
resource "google_monitoring_alert_policy" "owner" {
  for_each = var.budgets

  display_name          = "Budget ${each.key}"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.owner[each.value.owner_email].id]

  conditions {
    display_name = "The function reported on this budget"

    condition_matched_log {
      filter = "${local.function_log} AND jsonPayload.event=\"budget-alert\" AND jsonPayload.budget=\"${each.key}\""

      label_extractors = {
        level  = "EXTRACT(jsonPayload.level)"
        report = "EXTRACT(jsonPayload.message)"
      }
    }
  }

  alert_strategy {
    auto_close           = "1800s"
    notification_prompts = ["OPENED"]

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "Budget **${each.key}**: $${log.extracted_label.report}\n\nFind out why. If the spend is right, ask finance to raise the budget. All budgets: ${local.budgets_page}"
  }
}

# Finance and the chat channel hear about every budget that is used up.
resource "google_monitoring_alert_policy" "finance" {
  display_name          = "Budgets at 100% or more"
  combiner              = "OR"
  notification_channels = concat([google_monitoring_notification_channel.finance.id], var.chat_channels)

  conditions {
    display_name = "A budget is used up"

    condition_matched_log {
      filter = "${local.function_log} AND jsonPayload.event=\"budget-alert\" AND jsonPayload.tell_finance=\"yes\""

      label_extractors = {
        budget = "EXTRACT(jsonPayload.budget)"
        level  = "EXTRACT(jsonPayload.level)"
        report = "EXTRACT(jsonPayload.message)"
      }
    }
  }

  alert_strategy {
    auto_close           = "1800s"
    notification_prompts = ["OPENED"]

    notification_rate_limit {
      period = "300s"
    }
  }

  documentation {
    mime_type = "text/markdown"
    content   = "Budget **$${log.extracted_label.budget}**: $${log.extracted_label.report}\n\nIts owner has the same message. All budgets: ${local.budgets_page}"
  }
}

# A guard that fails in silence is worse than none.
resource "google_monitoring_alert_policy" "broken" {
  display_name          = "The budget function fails"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.own.id]

  conditions {
    display_name = "The function wrote an error"

    condition_matched_log {
      filter = "${local.function_log} AND severity>=ERROR"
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
    content   = "While this lasts, owners get no emails and sandboxes are not limited. Read the log of the Cloud Run service ${local.name}."
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# 3. Organization Policy: small machines only, in a sandbox near its limit
# ---------------------------------------------------------------------------

resource "google_tags_tag_key" "budget_state" {
  parent      = "organizations/${var.organization_id}"
  short_name  = "budget-state-${var.name_suffix}"
  description = "Set by the budget function on sandbox projects."

  depends_on = [google_project_service.needed]
}

resource "google_tags_tag_value" "over" {
  parent      = google_tags_tag_key.budget_state.id
  short_name  = "limited"
  description = "This project has used 80% of its budget or more."
}

# It looks at a machine when somebody creates it. Machines that are there
# already keep their type and keep running.
resource "google_org_policy_custom_constraint" "small_machines" {
  name           = "custom.sandboxMachineTypes${var.name_suffix}"
  parent         = "organizations/${var.organization_id}"
  display_name   = "Small machine types only"
  description    = "This sandbox is close to its budget, so it takes these machine types only: ${join(", ", var.sandbox_machine_types)}. Ask the owner of the budget."
  action_type    = "ALLOW"
  method_types   = ["CREATE"]
  resource_types = ["compute.googleapis.com/Instance"]
  condition      = join(" || ", [for t in var.sandbox_machine_types : "resource.machineType.endsWith('/machineTypes/${t}')"])

  depends_on = [google_project_service.needed]
}

# Off for the whole folder, and on for a project that carries the tag.
resource "google_org_policy_policy" "small_machines" {
  name   = "folders/${var.sandbox_folder_id}/policies/${google_org_policy_custom_constraint.small_machines.name}"
  parent = "folders/${var.sandbox_folder_id}"

  spec {
    rules {
      enforce = "FALSE"
    }

    rules {
      enforce = "TRUE"

      condition {
        title      = "Sandbox near its limit"
        expression = "resource.matchTagId('${google_tags_tag_key.budget_state.id}', '${google_tags_tag_value.over.id}')"
      }
    }
  }
}

# To put this one tag on a project, the function needs the user role on the tag
# and on the folder. The viewer role lets it see if the tag is there already.
# It cannot edit any policy.
resource "google_tags_tag_value_iam_member" "guard" {
  tag_value = google_tags_tag_value.over.name
  role      = "roles/resourcemanager.tagUser"
  member    = google_service_account.guard.member
}

resource "google_folder_iam_member" "guard_tags" {
  for_each = toset(["roles/resourcemanager.tagUser", "roles/resourcemanager.tagViewer"])

  folder = "folders/${var.sandbox_folder_id}"
  role   = each.value
  member = google_service_account.guard.member
}

# ---------------------------------------------------------------------------
# 4. Compute Engine: stop the machines of a sandbox that is at its limit
# ---------------------------------------------------------------------------

# See machines and stop them. Not start, change or delete.
resource "google_organization_iam_custom_role" "stop_machines" {
  org_id      = var.organization_id
  role_id     = "budgetGuardStop_${var.name_suffix}"
  title       = "Budget guard: stop machines"
  description = "Lists Compute Engine machines and stops them. It cannot delete anything."
  permissions = ["compute.instances.list", "compute.instances.stop"]
}

resource "google_folder_iam_member" "guard_stops" {
  folder = "folders/${var.sandbox_folder_id}"
  role   = google_organization_iam_custom_role.stop_machines.name
  member = google_service_account.guard.member
}

# ---------------------------------------------------------------------------
# The budget of this project itself
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "own" {
  display_name = "FinOps project"
  type         = "email"
  labels       = { email_address = var.budget_email }

  depends_on = [google_project_service.needed]
}

# This one emails without the function, so it works when the function does not.
resource "google_billing_budget" "own" {
  billing_account = var.billing_account_id
  display_name    = "${local.name} itself"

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
    monitoring_notification_channels = [google_monitoring_notification_channel.own.id]
    disable_default_iam_recipients   = true
  }

  depends_on = [google_project_service.needed]
}

# ---------------------------------------------------------------------------
# What you need afterwards
# ---------------------------------------------------------------------------

output "topic" {
  description = "Publish a test message here to try the function."
  value       = google_pubsub_topic.budgets.id
}

output "budget_ids" {
  description = "The ID of each budget, which a test message has to carry."
  value       = { for name, b in google_billing_budget.team : name => basename(b.name) }
}

output "function_name" {
  description = "The Cloud Run service whose log says what was done."
  value       = google_cloudfunctions2_function.guard.name
}

output "sandbox_tag" {
  description = "The tag that switches the limit on machine types on. Take it off a project to lift the limit by hand."
  value       = google_tags_tag_value.over.namespaced_name
}
