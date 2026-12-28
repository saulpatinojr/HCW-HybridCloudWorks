# Event-Driven Serverless Integration Mesh
#
# Everything in the diagram, as one Terraform root: an Event Grid topic for
# your apps and one for Azure's own events, three filtered subscriptions, a
# Service Bus queue with an alert on its dead letters, two function apps that
# sleep when there is no work, and Application Insights.
#
# Read the "Deployment steps" on the page before you apply it: Event Grid can
# only push to a function that is already there, so it takes two applies.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
  }
}

provider "azurerm" {
  subscription_id = var.subscription_id

  # The storage account below accepts no keys, so Terraform signs in to it too.
  storage_use_azuread = true

  # Version 5 of the provider registers nothing unless you list it.
  resource_providers_to_register = [
    "Microsoft.Consumption",
    "Microsoft.EventGrid",
    "Microsoft.Insights",
    "Microsoft.OperationalInsights",
    "Microsoft.ServiceBus",
    "Microsoft.Storage",
    "Microsoft.Web",
  ]

  features {}
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "subscription_id" {
  description = "The subscription to deploy into."
  type        = string
}

variable "location" {
  description = "The region. It has to be the one your source storage account is in."
  type        = string
  default     = "eastus2"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the globally unique names yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "source_storage_account_id" {
  description = "The resource ID of the storage account you already have, whose new files become events."
  type        = string

  validation {
    condition     = can(regex("(?i)/providers/Microsoft.Storage/storageAccounts/", var.source_storage_account_id))
    error_message = "Use the full resource ID of a storage account."
  }
}

variable "publisher_principal_ids" {
  description = "The apps that may publish events: a name of your choice and the object ID of each app's managed identity."
  type        = map(string)
  default     = {}
}

variable "command_event_types" {
  description = "Event types from your apps that are commands: work that must be done, and must not be lost."
  type        = list(string)
  default     = ["Contoso.Orders.OrderPlaced"]
}

variable "notification_subject_prefix" {
  description = "Events from your apps whose subject starts with this go straight to the event handler."
  type        = string
  default     = "/orders/status/"
}

variable "event_function_name" {
  description = "The name your code gives to its Event Grid function."
  type        = string
  default     = "OnEvent"
}

variable "event_function_deployed" {
  description = "Leave false for the first apply. Set true once your code is in the event handler, and apply again."
  type        = bool
  default     = false
}

variable "alert_emails" {
  description = "Who hears about messages in the dead-letter queue: a name of your choice and an address for each."
  type        = map(string)

  validation {
    condition     = length(var.alert_emails) > 0
    error_message = "Name at least one person. An alert that nobody gets is no alert."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 42
}

variable "budget_start_date" {
  description = "The first day of the month you deploy in, for example 2027-01-01T00:00:00Z."
  type        = string
}

variable "budget_emails" {
  description = "Who hears about the budget."
  type        = list(string)
}

locals {
  # Two function apps, so that each has only the rights of its own job.
  handlers = {
    events = {
      # Event Grid calls this one. It needs no address of anything.
    }
    commands = {
      # The function reads the queue through the connection "ServiceBus". A
      # name with this ending holds an address, so there is no key to store.
      ServiceBus__fullyQualifiedNamespace = "${azurerm_servicebus_namespace.main.name}.servicebus.windows.net"
      COMMAND_QUEUE_NAME                  = azurerm_servicebus_queue.commands.name
    }
  }
}

resource "azurerm_resource_group" "main" {
  name     = "rg-event-mesh"
  location = var.location
}

# ---------------------------------------------------------------------------
# Application Insights: one trace from the publisher to the last function
# ---------------------------------------------------------------------------

# Traces are kept for 90 days, which is free. The 30 days below are for anything
# else you send here.
resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-event-mesh"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

# The cap is there for a loop that writes logs without end.
resource "azurerm_application_insights" "main" {
  name                         = "appi-event-mesh"
  location                     = azurerm_resource_group.main.location
  resource_group_name          = azurerm_resource_group.main.name
  application_type             = "web"
  workspace_id                 = azurerm_log_analytics_workspace.main.id
  local_authentication_enabled = false
  daily_data_cap_in_gb         = 1
}

# ---------------------------------------------------------------------------
# Storage the functions need to run, and a place for events nobody took
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# trivy:ignore:AZU-0012 trivy:ignore:AZU-0057
resource "azurerm_storage_account" "functions" {
  #checkov:skip=CKV_AZURE_33:It holds no queues.
  #checkov:skip=CKV_AZURE_35:The functions reach it over its public name, because this design has no virtual network. It accepts no keys, only identities with a role.
  #checkov:skip=CKV_AZURE_59:As above. To close it, put the functions in a virtual network and give the account a private endpoint.
  #checkov:skip=CKV_AZURE_206:It holds code you can deploy again and events that wait for a person. A copy in another region adds little.
  #checkov:skip=CKV2_AZURE_1:Keys that Azure manages are enough for code packages and undelivered events.
  #checkov:skip=CKV2_AZURE_33:This design has no virtual network to put a private endpoint in.
  name                              = "stmesh${var.name_suffix}"
  location                          = azurerm_resource_group.main.location
  resource_group_name               = azurerm_resource_group.main.name
  account_tier                      = "Standard"
  account_replication_type          = "ZRS"
  min_tls_version                   = "TLS1_2"
  shared_access_key_enabled         = false
  default_to_oauth_authentication   = true
  allow_nested_items_to_be_public   = false
  infrastructure_encryption_enabled = true

  blob_properties {
    delete_retention_policy {
      days = 7
    }

    container_delete_retention_policy {
      days = 7
    }
  }

  sas_policy {
    expiration_period = "01.00:00:00"
  }
}

# Each app has a container of its own, or one would overwrite the other's code.
resource "azurerm_storage_container" "code" {
  #checkov:skip=CKV2_AZURE_21:Reads here are the platform fetching the code package.
  for_each = local.handlers

  name                  = "code-${each.key}"
  storage_account_id    = azurerm_storage_account.functions.id
  container_access_type = "private"
}

resource "azurerm_storage_container" "undelivered" {
  #checkov:skip=CKV2_AZURE_21:Reads here are a person looking at undelivered events. Add storage logs if you must prove who did.
  name                  = "undelivered-events"
  storage_account_id    = azurerm_storage_account.functions.id
  container_access_type = "private"
}

# ---------------------------------------------------------------------------
# Azure Service Bus: the queue for work that must not be lost
# ---------------------------------------------------------------------------

# Standard has all that this design uses: queues, dead letters, duplicate
# detection and sign-in without keys. Premium costs about $677 a month for
# each messaging unit. You need it for a private endpoint, for messages over
# 256 KB, or for capacity that is yours alone.
resource "azurerm_servicebus_namespace" "main" {
  #checkov:skip=CKV_AZURE_199:A second layer of encryption needs the Premium tier. Azure encrypts the messages at rest in Standard too.
  #checkov:skip=CKV_AZURE_201:A key of your own needs the Premium tier.
  #checkov:skip=CKV_AZURE_204:A closed public address needs a private endpoint, and that needs the Premium tier. Every caller signs in with Microsoft Entra ID.
  name                = "sb-mesh-${var.name_suffix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "Standard"
  local_auth_enabled  = false
  minimum_tls_version = "1.2"

  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_servicebus_queue" "commands" {
  name                                 = "commands"
  namespace_id                         = azurerm_servicebus_namespace.main.id
  lock_duration                        = "PT1M"
  max_delivery_count                   = 10
  default_message_ttl                  = "P14D"
  dead_lettering_on_message_expiration = true

  # As long as Event Grid keeps trying, so a second delivery is dropped.
  requires_duplicate_detection            = true
  duplicate_detection_history_time_window = "P1D"
}

# ---------------------------------------------------------------------------
# Azure Functions: two apps on Flex Consumption
# ---------------------------------------------------------------------------

# A Flex Consumption plan holds one app.
resource "azurerm_service_plan" "handlers" {
  #checkov:skip=CKV_AZURE_212:It starts from nothing on purpose. You pay when there is work.
  #checkov:skip=CKV_AZURE_225:Zones keep two instances running for each function all day. Turn them on when a late start costs you more than that.
  for_each = local.handlers

  name                = "plan-mesh-${each.key}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  os_type             = "Linux"
  sku_name            = "FC1"
}

resource "azurerm_function_app_flex_consumption" "handlers" {
  for_each = local.handlers

  name                = "func-mesh-${each.key}-${var.name_suffix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  service_plan_id     = azurerm_service_plan.handlers[each.key].id
  https_only          = true

  runtime_name    = "node"
  runtime_version = "24"

  # At most 40 at once, so a flood of events has a ceiling on the bill.
  instance_memory_in_mb  = 512
  maximum_instance_count = 40

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.functions.primary_blob_endpoint}${azurerm_storage_container.code[each.key].name}"
  storage_authentication_type = "SystemAssignedIdentity"

  webdeploy_publish_basic_authentication_enabled = false

  identity {
    type = "SystemAssigned"
  }

  app_settings = merge(each.value, {
    AzureWebJobsStorage__accountName          = azurerm_storage_account.functions.name
    APPLICATIONINSIGHTS_AUTHENTICATION_STRING = "Authorization=AAD"
  })

  site_config {
    application_insights_connection_string = azurerm_application_insights.main.connection_string
    http2_enabled                          = true
    minimum_tls_version                    = "1.2"
    scm_minimum_tls_version                = "1.2"
  }
}

# What the platform itself needs: its keys and locks, and its own warnings.
resource "azurerm_role_assignment" "host_storage" {
  for_each = local.handlers

  scope                = azurerm_storage_account.functions.id
  role_definition_name = "Storage Blob Data Owner"
  principal_id         = azurerm_function_app_flex_consumption.handlers[each.key].identity[0].principal_id
}

resource "azurerm_role_assignment" "host_diagnostics" {
  for_each = local.handlers

  scope                = azurerm_storage_account.functions.id
  role_definition_name = "Storage Table Data Contributor"
  principal_id         = azurerm_function_app_flex_consumption.handlers[each.key].identity[0].principal_id
}

resource "azurerm_role_assignment" "handlers_send_traces" {
  for_each = local.handlers

  scope                = azurerm_application_insights.main.id
  role_definition_name = "Monitoring Metrics Publisher"
  principal_id         = azurerm_function_app_flex_consumption.handlers[each.key].identity[0].principal_id
}

# Reading takes only Data Receiver. Counting the messages that wait, which is
# what decides how many instances to start, takes Data Owner.
resource "azurerm_role_assignment" "commands_read_queue" {
  scope                = azurerm_servicebus_namespace.main.id
  role_definition_name = "Azure Service Bus Data Owner"
  principal_id         = azurerm_function_app_flex_consumption.handlers["commands"].identity[0].principal_id
}

# ---------------------------------------------------------------------------
# Azure Event Grid: a topic for your apps, and one for Azure's own events
# ---------------------------------------------------------------------------

# CloudEvents, because that format can carry the traceparent of a request.
resource "azurerm_eventgrid_topic" "domain" {
  #checkov:skip=CKV_AZURE_193:Your apps publish over its public name, because this design has no virtual network. Each one signs in with Microsoft Entra ID.
  name                = "evgt-mesh-${var.name_suffix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  input_schema        = "CloudEventSchemaV1_0"
  local_auth_enabled  = false
  minimum_tls_version = "1.2"

  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_eventgrid_system_topic" "storage" {
  name                = "evgst-mesh-storage"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  source_resource_id  = var.source_storage_account_id
  topic_type          = "Microsoft.Storage.StorageAccounts"

  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_role_assignment" "publishers" {
  for_each = var.publisher_principal_ids

  scope                = azurerm_eventgrid_topic.domain.id
  role_definition_name = "EventGrid Data Sender"
  principal_id         = each.value
}

resource "azurerm_role_assignment" "publishers_send_traces" {
  for_each = var.publisher_principal_ids

  scope                = azurerm_application_insights.main.id
  role_definition_name = "Monitoring Metrics Publisher"
  principal_id         = each.value
}

resource "azurerm_role_assignment" "topic_sends_commands" {
  scope                = azurerm_servicebus_queue.commands.id
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = azurerm_eventgrid_topic.domain.identity[0].principal_id
}

resource "azurerm_role_assignment" "topic_keeps_undelivered" {
  scope                = azurerm_storage_account.functions.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_eventgrid_topic.domain.identity[0].principal_id
}

resource "azurerm_role_assignment" "system_topic_keeps_undelivered" {
  scope                = azurerm_storage_account.functions.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_eventgrid_system_topic.storage.identity[0].principal_id
}

# Azure's own events, by type: a new file goes to the event handler.
resource "azurerm_eventgrid_system_topic_event_subscription" "blob_created" {
  count = var.event_function_deployed ? 1 : 0

  name                  = "blob-created-to-handler"
  system_topic          = azurerm_eventgrid_system_topic.storage.name
  resource_group_name   = azurerm_resource_group.main.name
  event_delivery_schema = "CloudEventSchemaV1_0"
  included_event_types  = ["Microsoft.Storage.BlobCreated"]

  # Event Grid fetches the function's system key by itself.
  azure_function_endpoint {
    function_id = "${azurerm_function_app_flex_consumption.handlers["events"].id}/functions/${var.event_function_name}"
  }

  retry_policy {
    max_delivery_attempts = 10
    event_time_to_live    = 1440
  }

  storage_blob_dead_letter_destination {
    storage_account_id          = azurerm_storage_account.functions.id
    storage_blob_container_name = azurerm_storage_container.undelivered.name
  }

  dead_letter_identity {
    type = "SystemAssigned"
  }

  depends_on = [azurerm_role_assignment.system_topic_keeps_undelivered]
}

# Your apps' events, by type: a command goes to the queue.
resource "azurerm_eventgrid_event_subscription" "commands" {
  name                  = "commands-to-queue"
  scope                 = azurerm_eventgrid_topic.domain.id
  event_delivery_schema = "CloudEventSchemaV1_0"
  included_event_types  = var.command_event_types
  service_bus_queue_id  = azurerm_servicebus_queue.commands.id

  delivery_identity {
    type = "SystemAssigned"
  }

  # Hands the trace on, so the function that reads the queue continues it.
  delivery_property {
    header_name  = "Diagnostic-Id"
    type         = "Dynamic"
    source_field = "traceparent"
  }

  retry_policy {
    max_delivery_attempts = 10
    event_time_to_live    = 1440
  }

  storage_blob_dead_letter_destination {
    storage_account_id          = azurerm_storage_account.functions.id
    storage_blob_container_name = azurerm_storage_container.undelivered.name
  }

  dead_letter_identity {
    type = "SystemAssigned"
  }

  depends_on = [
    azurerm_role_assignment.topic_keeps_undelivered,
    azurerm_role_assignment.topic_sends_commands,
  ]
}

# Your apps' events, by subject: news goes straight to the event handler.
resource "azurerm_eventgrid_event_subscription" "notifications" {
  count = var.event_function_deployed ? 1 : 0

  name                  = "notifications-to-handler"
  scope                 = azurerm_eventgrid_topic.domain.id
  event_delivery_schema = "CloudEventSchemaV1_0"

  subject_filter {
    subject_begins_with = var.notification_subject_prefix
  }

  azure_function_endpoint {
    function_id = "${azurerm_function_app_flex_consumption.handlers["events"].id}/functions/${var.event_function_name}"
  }

  retry_policy {
    max_delivery_attempts = 10
    event_time_to_live    = 1440
  }

  storage_blob_dead_letter_destination {
    storage_account_id          = azurerm_storage_account.functions.id
    storage_blob_container_name = azurerm_storage_container.undelivered.name
  }

  dead_letter_identity {
    type = "SystemAssigned"
  }

  depends_on = [azurerm_role_assignment.topic_keeps_undelivered]
}

# ---------------------------------------------------------------------------
# An alert as soon as one command could not be done
# ---------------------------------------------------------------------------

resource "azurerm_monitor_action_group" "on_call" {
  name                = "ag-event-mesh"
  resource_group_name = azurerm_resource_group.main.name
  short_name          = "eventmesh"

  dynamic "email_receiver" {
    for_each = var.alert_emails

    content {
      name                    = email_receiver.key
      email_address           = email_receiver.value
      use_common_alert_schema = true
    }
  }
}

resource "azurerm_monitor_metric_alert" "dead_letters" {
  name                = "commands-dead-lettered"
  resource_group_name = azurerm_resource_group.main.name
  scopes              = [azurerm_servicebus_namespace.main.id]
  description         = "A command failed ten times or expired. It waits in the dead-letter queue for a person."
  severity            = 1
  frequency           = "PT5M"
  window_size         = "PT15M"

  criteria {
    metric_namespace = "Microsoft.ServiceBus/namespaces"
    metric_name      = "DeadletteredMessages"
    aggregation      = "Maximum"
    operator         = "GreaterThan"
    threshold        = 0

    dimension {
      name     = "EntityName"
      operator = "Include"
      values   = [azurerm_servicebus_queue.commands.name]
    }
  }

  action {
    action_group_id = azurerm_monitor_action_group.on_call.id
  }
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

resource "azurerm_consumption_budget_resource_group" "main" {
  name              = "budget-event-mesh"
  resource_group_id = azurerm_resource_group.main.id
  amount            = var.monthly_budget_usd
  time_grain        = "Monthly"

  time_period {
    start_date = var.budget_start_date
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 80
    threshold_type = "Actual"
    contact_emails = var.budget_emails
  }

  notification {
    enabled        = true
    operator       = "GreaterThanOrEqualTo"
    threshold      = 100
    threshold_type = "Forecasted"
    contact_emails = var.budget_emails
  }
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "event_handler_name" {
  description = "Deploy the code with your Event Grid function here, before the second apply."
  value       = azurerm_function_app_flex_consumption.handlers["events"].name
}

output "command_handler_name" {
  description = "Deploy the code with your Service Bus function here."
  value       = azurerm_function_app_flex_consumption.handlers["commands"].name
}

output "topic_endpoint" {
  description = "Your apps publish their events to this address."
  value       = azurerm_eventgrid_topic.domain.endpoint
}

output "undelivered_events" {
  description = "Look here for events that Event Grid could not deliver."
  value       = "${azurerm_storage_account.functions.primary_blob_endpoint}${azurerm_storage_container.undelivered.name}"
}
