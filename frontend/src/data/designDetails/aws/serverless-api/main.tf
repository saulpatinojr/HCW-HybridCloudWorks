# Serverless API
#
# Everything in the diagram, as one Terraform root: an HTTP API that checks
# tokens and limits requests, one Lambda function for each route, a DynamoDB
# table with point-in-time recovery, a function that follows the changes in the
# table, and the logs, alarms and traces.
#
# The functions hold a few placeholder lines until you deploy your own code.
# Read the "Deployment steps" on the page before you apply this.

terraform {
  required_version = ">= 1.9"

  required_providers {
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Design    = "serverless-api"
      ManagedBy = "terraform"
    }
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "region" {
  description = "The region everything is built in."
  type        = string
  default     = "us-east-1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits. They keep two copies in one account apart."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "jwt_issuer" {
  description = "Your own sign-in service: its issuer address, the audiences and the scopes a token must have. Leave it empty and a Cognito user pool is built."
  type = object({
    issuer   = string
    audience = list(string)
    scopes   = list(string)
  })
  default = null

  validation {
    condition     = var.jwt_issuer == null || startswith(try(var.jwt_issuer.issuer, ""), "https://")
    error_message = "The issuer is an address that starts with https://."
  }
}

variable "web_origins" {
  description = "The addresses of websites whose pages may call the API from a browser, for example https://app.example.com. Mobile apps need none."
  type        = list(string)
  default     = []
}

variable "requests_per_second" {
  description = "The steady rate the API aims to stay under. Requests over it get the answer 429."
  type        = number
  default     = 100

  validation {
    condition     = var.requests_per_second >= 1
    error_message = "Use 1 or more."
  }
}

variable "reserved_concurrency" {
  description = "How many copies of one function may run at the same time. Use -1 for no limit, which a new account with a low quota needs."
  type        = number
  default     = 25

  validation {
    condition     = var.reserved_concurrency == -1 || var.reserved_concurrency >= 1
    error_message = "Use 1 or more, or -1 for no limit. Zero would stop the function."
  }
}

variable "log_retention_days" {
  description = "How long logs are kept."
  type        = number
  default     = 30

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365], var.log_retention_days)
    error_message = "Use a number of days that CloudWatch Logs offers: 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180 or 365."
  }
}

variable "alert_email" {
  description = "Who hears about errors. AWS sends this address a message to confirm first."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 42
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

locals {
  name = "orders-api-${var.name_suffix}"

  # One function for each route, and each may do only what its route needs.
  routes = {
    get-order = {
      route   = "GET /orders/{id}"
      actions = ["dynamodb:GetItem"]
    }
    create-order = {
      route   = "POST /orders"
      actions = ["dynamodb:PutItem"]
    }
  }

  # Where tokens come from: your own service, or the user pool below. The scope
  # is one that Cognito puts in access tokens and not in ID tokens, so an ID
  # token is turned away.
  tokens = var.jwt_issuer != null ? var.jwt_issuer : {
    issuer   = "https://${aws_cognito_user_pool.main[0].endpoint}"
    audience = [aws_cognito_user_pool_client.app[0].id]
    scopes   = ["aws.cognito.signin.user.admin"]
  }
}

# ---------------------------------------------------------------------------
# Sign-in: a Cognito user pool, unless you have a sign-in service already
# ---------------------------------------------------------------------------

resource "aws_cognito_user_pool" "main" {
  count = var.jwt_issuer == null ? 1 : 0

  name                     = local.name
  user_pool_tier           = "ESSENTIALS"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "OPTIONAL"
  deletion_protection      = "ACTIVE"

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = false
    require_uppercase                = true
    temporary_password_validity_days = 7
  }

  software_token_mfa_configuration {
    enabled = true
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }
}

# A web page or a phone app cannot keep a secret, so this client has none.
resource "aws_cognito_user_pool_client" "app" {
  count = var.jwt_issuer == null ? 1 : 0

  name                          = "web-and-mobile"
  user_pool_id                  = aws_cognito_user_pool.main[0].id
  generate_secret               = false
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true
  access_token_validity         = 60
  id_token_validity             = 60
  refresh_token_validity        = 30

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
}

# ---------------------------------------------------------------------------
# Amazon DynamoDB: the orders, and a stream of what changes in them
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
resource "aws_dynamodb_table" "orders" {
  #checkov:skip=CKV_AWS_119:DynamoDB encrypts every table with a key that AWS owns, for free. Take a key of your own when you must control or audit its use.
  name                        = local.name
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "id"
  stream_enabled              = true
  stream_view_type            = "NEW_AND_OLD_IMAGES"
  deletion_protection_enabled = true

  attribute {
    name = "id"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
  }
}

# ---------------------------------------------------------------------------
# AWS Lambda: one function for each route
# ---------------------------------------------------------------------------

# A placeholder that says it is one. Deploy your own code over it.
data "archive_file" "route_placeholder" {
  type        = "zip"
  output_path = "${path.module}/route-placeholder.zip"

  source {
    filename = "index.mjs"

    content = <<-JS
      export const handler = async (event) => ({
        statusCode: 501,
        body: JSON.stringify({ message: 'No code yet', route: event.routeKey }),
      });
    JS
  }
}

data "aws_iam_policy_document" "lambda_assumes" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_cloudwatch_log_group" "routes" {
  #checkov:skip=CKV_AWS_158:CloudWatch Logs encrypts every log with a key of its own. A key of yours costs money and adds a way to lose the logs.
  #checkov:skip=CKV_AWS_338:Thirty days are enough to find a fault. Raise log_retention_days when a rule asks you for a year.
  for_each = local.routes

  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_iam_role" "routes" {
  for_each = local.routes

  name               = "${local.name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.lambda_assumes.json
}

# X-Ray has no resource to name, so its two actions carry a star.
# trivy:ignore:AWS-0057
data "aws_iam_policy_document" "routes" {
  for_each = local.routes

  statement {
    sid       = "ThisTableOnly"
    actions   = each.value.actions
    resources = [aws_dynamodb_table.orders.arn]
  }

  statement {
    sid       = "ItsOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.routes[each.key].arn}:*"]
  }

  statement {
    sid       = "SendTraces"
    actions   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
    resources = ["*"]
  }
}

# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "routes" {
  for_each = local.routes

  name   = "what-this-route-needs"
  role   = aws_iam_role.routes[each.key].id
  policy = data.aws_iam_policy_document.routes[each.key].json
}

resource "aws_lambda_function" "routes" {
  #checkov:skip=CKV_AWS_116:API Gateway waits for the answer of these functions, so a failure goes back to the caller. A dead-letter queue is for work that nobody waits for.
  #checkov:skip=CKV_AWS_117:The function calls only AWS services over TLS. A private network would add cost and nothing to reach in it.
  #checkov:skip=CKV_AWS_173:The one variable is the name of the table, which is no secret. Lambda encrypts it with a key of its own.
  #checkov:skip=CKV_AWS_272:Signed code needs a signing profile in your pipeline. Add it when you have one.
  for_each = local.routes

  function_name                  = "${local.name}-${each.key}"
  description                    = each.value.route
  role                           = aws_iam_role.routes[each.key].arn
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "index.handler"
  filename                       = data.archive_file.route_placeholder.output_path
  source_code_hash               = data.archive_file.route_placeholder.output_base64sha256
  memory_size                    = 256
  timeout                        = 10
  reserved_concurrent_executions = var.reserved_concurrency

  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.orders.name
    }
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.routes[each.key].name
  }

  tracing_config {
    mode = "Active"
  }

  # Your pipeline deploys the code. Terraform must not put the placeholder back.
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [aws_iam_role_policy.routes]
}

# ---------------------------------------------------------------------------
# DynamoDB Streams: work that can happen a moment later
# ---------------------------------------------------------------------------

# Where Lambda writes down which changes it gave up on.
resource "aws_sqs_queue" "failed_changes" {
  name                      = "${local.name}-failed-changes"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}

data "archive_file" "stream_placeholder" {
  type        = "zip"
  output_path = "${path.module}/stream-placeholder.zip"

  source {
    filename = "index.mjs"

    content = <<-JS
      export const handler = async (event) => {
        console.log(JSON.stringify({ changes: event.Records.length }));
        return { batchItemFailures: [] };
      };
    JS
  }
}

resource "aws_cloudwatch_log_group" "stream" {
  #checkov:skip=CKV_AWS_158:As for the logs of the routes above.
  #checkov:skip=CKV_AWS_338:As for the logs of the routes above.
  name              = "/aws/lambda/${local.name}-stream"
  retention_in_days = var.log_retention_days
}

resource "aws_iam_role" "stream" {
  name               = "${local.name}-stream"
  assume_role_policy = data.aws_iam_policy_document.lambda_assumes.json
}

# The star stands for the date in the name of the stream, and for the log
# streams of one group.
# trivy:ignore:AWS-0057
data "aws_iam_policy_document" "stream" {
  statement {
    sid = "ReadThisStream"
    actions = [
      "dynamodb:DescribeStream",
      "dynamodb:GetRecords",
      "dynamodb:GetShardIterator",
      "dynamodb:ListStreams",
    ]
    resources = ["${aws_dynamodb_table.orders.arn}/stream/*"]
  }

  statement {
    sid       = "ReportFailedChanges"
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.failed_changes.arn]
  }

  statement {
    sid       = "ItsOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.stream.arn}:*"]
  }
}

# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "stream" {
  name   = "what-the-stream-processor-needs"
  role   = aws_iam_role.stream.id
  policy = data.aws_iam_policy_document.stream.json
}

# It sends no traces of its own, because each one costs money and nobody waits
# for this function.
resource "aws_lambda_function" "stream" {
  #checkov:skip=CKV_AWS_116:What it cannot do goes to the queue above, which the event source mapping names. A dead-letter queue of the function is for another kind of call.
  #checkov:skip=CKV_AWS_117:As for the functions of the routes above.
  #checkov:skip=CKV_AWS_272:As for the functions of the routes above.
  function_name                  = "${local.name}-stream"
  description                    = "Follows the changes in the table."
  role                           = aws_iam_role.stream.arn
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "index.handler"
  filename                       = data.archive_file.stream_placeholder.output_path
  source_code_hash               = data.archive_file.stream_placeholder.output_base64sha256
  memory_size                    = 256
  timeout                        = 30
  reserved_concurrent_executions = var.reserved_concurrency

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.stream.name
  }

  tracing_config {
    mode = "PassThrough"
  }

  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }

  depends_on = [aws_iam_role_policy.stream]
}

# One bad change must not hold up the ones behind it for a day. Lambda cuts the
# batch in half to find it, tries five more times, and moves on.
resource "aws_lambda_event_source_mapping" "stream" {
  event_source_arn               = aws_dynamodb_table.orders.stream_arn
  function_name                  = aws_lambda_function.stream.arn
  starting_position              = "TRIM_HORIZON"
  batch_size                     = 100
  bisect_batch_on_function_error = true
  maximum_retry_attempts         = 5
  function_response_types        = ["ReportBatchItemFailures"]

  destination_config {
    on_failure {
      destination_arn = aws_sqs_queue.failed_changes.arn
    }
  }
}

# ---------------------------------------------------------------------------
# Amazon API Gateway: the front door
# ---------------------------------------------------------------------------

# An HTTP API costs less than a third of a REST API. It has no AWS WAF, no
# usage plans and no traces of its own. Take a REST API when you need those.
resource "aws_apigatewayv2_api" "main" {
  name          = local.name
  protocol_type = "HTTP"

  dynamic "cors_configuration" {
    for_each = length(var.web_origins) > 0 ? [1] : []

    content {
      allow_origins = var.web_origins
      allow_methods = ["GET", "POST"]
      allow_headers = ["authorization", "content-type"]
      max_age       = 3600
    }
  }
}

resource "aws_apigatewayv2_authorizer" "jwt" {
  api_id           = aws_apigatewayv2_api.main.id
  name             = "jwt"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    issuer   = local.tokens.issuer
    audience = local.tokens.audience
  }
}

resource "aws_apigatewayv2_integration" "routes" {
  for_each = local.routes

  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_method     = "POST"
  integration_uri        = aws_lambda_function.routes[each.key].invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 11000
}

resource "aws_apigatewayv2_route" "routes" {
  for_each = local.routes

  api_id               = aws_apigatewayv2_api.main.id
  route_key            = each.value.route
  target               = "integrations/${aws_apigatewayv2_integration.routes[each.key].id}"
  authorization_type   = "JWT"
  authorizer_id        = aws_apigatewayv2_authorizer.jwt.id
  authorization_scopes = local.tokens.scopes
}

# Only this API may call the function, and only for its own route.
resource "aws_lambda_permission" "routes" {
  for_each = local.routes

  statement_id  = "ApiGatewayInvokes"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.routes[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/${replace(each.value.route, " ", "")}"
}

resource "aws_cloudwatch_log_group" "access" {
  #checkov:skip=CKV_AWS_158:As for the logs of the routes above.
  #checkov:skip=CKV_AWS_338:As for the logs of the routes above.
  name              = "/aws/vendedlogs/${local.name}-access"
  retention_in_days = var.log_retention_days
}

# The limits are for the whole API and not for each caller. API Gateway treats
# them as a target, so a few requests more can get through.
resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = var.requests_per_second
    throttling_burst_limit = var.requests_per_second * 2
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.access.arn
    format = jsonencode({
      requestId        = "$context.requestId"
      time             = "$context.requestTime"
      ip               = "$context.identity.sourceIp"
      route            = "$context.routeKey"
      status           = "$context.status"
      latencyMs        = "$context.responseLatency"
      authorizerError  = "$context.authorizer.error"
      integrationError = "$context.integrationErrorMessage"
    })
  }
}

# ---------------------------------------------------------------------------
# Amazon CloudWatch: two alarms that reach a person
# ---------------------------------------------------------------------------

# The messages name an alarm and hold nothing of your customers.
# trivy:ignore:AWS-0095
resource "aws_sns_topic" "alarms" {
  #checkov:skip=CKV_AWS_26:An alarm cannot send through the key that AWS manages for SNS, and the messages name an alarm and no customer. Use a key of your own if you must.
  name = "${local.name}-alarms"
}

resource "aws_sns_topic_subscription" "alarms" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "server_errors" {
  alarm_name          = "${local.name}-server-errors"
  alarm_description   = "Callers got five or more server errors within five minutes. Start with the access log."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  dimensions = {
    ApiId = aws_apigatewayv2_api.main.id
  }
}

resource "aws_cloudwatch_metric_alarm" "failed_changes" {
  alarm_name          = "${local.name}-failed-changes"
  alarm_description   = "The stream processor gave up on a change. The message says where it is in the stream, which keeps it for 24 hours."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  dimensions = {
    QueueName = aws_sqs_queue.failed_changes.name
  }
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

# It counts everything in the account, because traces carry no tag to filter by.
resource "aws_budgets_budget" "main" {
  name         = local.name
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.budget_email]
  }
}

# ---------------------------------------------------------------------------
# What you need next
# ---------------------------------------------------------------------------

output "api_endpoint" {
  description = "Your clients call this address."
  value       = aws_apigatewayv2_api.main.api_endpoint
}

output "function_names" {
  description = "Deploy the code of each route to the function with its name, and the stream processor to the last one."
  value = merge(
    { for key, fn in aws_lambda_function.routes : local.routes[key].route => fn.function_name },
    { "stream" = aws_lambda_function.stream.function_name },
  )
}

output "user_pool" {
  description = "Your apps need these two IDs to sign people in. Empty when you use a sign-in service of your own."
  value = var.jwt_issuer == null ? {
    user_pool_id = aws_cognito_user_pool.main[0].id
    client_id    = aws_cognito_user_pool_client.app[0].id
  } : null
}

output "failed_changes_queue" {
  description = "Look here for changes that the stream processor gave up on."
  value       = aws_sqs_queue.failed_changes.url
}
