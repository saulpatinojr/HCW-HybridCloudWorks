# Global Load Balancing
#
# Everything in the diagram, as one Terraform root: AWS Global Accelerator with
# two fixed addresses, and the same stack in two regions behind it. Each region
# has AWS WAF, an internal Application Load Balancer and servers in two
# Availability Zones. A Route 53 record points your name at the accelerator.
#
# Read the "Deployment steps" on the page before you apply it: each region
# needs its own certificate and its own copy of your server image first.

terraform {
  required_version = ">= 1.9"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

# One provider serves both regions: every regional resource below names its own.
provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Design    = "global-load-balancing"
      ManagedBy = "terraform"
    }
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "region" {
  description = "The first region."
  type        = string
  default     = "us-east-1"
}

variable "second_region" {
  description = "The second region. Both serve users all the time."
  type        = string
  default     = "us-west-2"

  validation {
    condition     = var.second_region != var.region
    error_message = "Two copies in one region do not survive the loss of that region."
  }
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the globally unique names yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "domain_name" {
  description = "The name your users type, for example app.example.com."
  type        = string
}

variable "hosted_zone_id" {
  description = "The ID of the Route 53 hosted zone that holds that name."
  type        = string
}

variable "certificate_arns" {
  description = "A certificate for domain_name in AWS Certificate Manager, one in each region. A certificate works only in its own region."
  type = object({
    first  = string
    second = string
  })

  validation {
    condition = (
      startswith(var.certificate_arns.first, "arn:aws:acm:${var.region}:") &&
      startswith(var.certificate_arns.second, "arn:aws:acm:${var.second_region}:")
    )
    error_message = "Each load balancer needs a certificate from its own region."
  }
}

variable "server_image_ids" {
  description = "An arm64 machine image with your application in it, copied to each region. Its root disk is /dev/xvda, as on Amazon Linux. It must serve HTTPS on 443 and answer 200 on /healthz."
  type = object({
    first  = string
    second = string
  })
}

variable "instance_type" {
  description = "The size of each server."
  type        = string
  default     = "t4g.medium"
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. It counts the whole account."
  type        = number
  default     = 270
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id

  # Everything regional below is built once for each of these two.
  sites = {
    first  = { region = var.region, cidr = "10.10.0.0/16" }
    second = { region = var.second_region, cidr = "10.20.0.0/16" }
  }

  # Two private subnets for each site, in Availability Zones a and b.
  subnets = merge([
    for name, site in local.sites : {
      for i, letter in ["a", "b"] : "${name}-${letter}" => {
        site = name
        cidr = cidrsubnet(site.cidr, 8, i)
        zone = "${site.region}${letter}"
      }
    }
  ]...)

  # AWS keeps these rule groups up to date.
  managed_rules = {
    AWSManagedRulesAmazonIpReputationList = 20
    AWSManagedRulesKnownBadInputsRuleSet  = 30
    AWSManagedRulesCommonRuleSet          = 40
  }
}

# ---------------------------------------------------------------------------
# Network: in each region, a VPC with two private subnets and no way out
# ---------------------------------------------------------------------------

resource "aws_vpc" "main" {
  for_each = local.sites

  region               = each.value.region
  cidr_block           = each.value.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "vpc-global-lb" }
}

resource "aws_subnet" "private" {
  for_each = local.subnets

  region            = local.sites[each.value.site].region
  vpc_id            = aws_vpc.main[each.value.site].id
  cidr_block        = each.value.cidr
  availability_zone = each.value.zone

  tags = { Name = "private-${each.value.zone}" }
}

# Global Accelerator only sends traffic into a VPC that has an internet gateway.
# No route leads to it, so the servers cannot reach the internet, and the
# internet reaches the load balancer only through the accelerator.
resource "aws_internet_gateway" "main" {
  for_each = local.sites

  region = each.value.region
  vpc_id = aws_vpc.main[each.key].id

  tags = { Name = "igw-global-lb" }
}

# The group AWS makes with every VPC. Without rules it lets nothing through.
resource "aws_default_security_group" "closed" {
  for_each = local.sites

  region = each.value.region
  vpc_id = aws_vpc.main[each.key].id
}

resource "aws_security_group" "load_balancer" {
  #checkov:skip=CKV2_AWS_5:It is in use in both regions. The scanner only follows the first of two copies.
  for_each = local.sites

  region      = each.value.region
  name        = "global-lb-load-balancer"
  description = "HTTPS from users, through the accelerator"
  vpc_id      = aws_vpc.main[each.key].id
}

resource "aws_security_group" "servers" {
  #checkov:skip=CKV2_AWS_5:It is in use in both regions. The scanner only follows the first of two copies.
  for_each = local.sites

  region      = each.value.region
  name        = "global-lb-servers"
  description = "HTTPS from the load balancer, and nothing out"
  vpc_id      = aws_vpc.main[each.key].id
}

# The accelerator keeps the address of each user, so the group has to let all
# of them in. The load balancer has no public address of its own.
#
# trivy:ignore:AWS-0107
resource "aws_vpc_security_group_ingress_rule" "users_to_load_balancer" {
  for_each = local.sites

  region            = each.value.region
  security_group_id = aws_security_group.load_balancer[each.key].id
  description       = "HTTPS from anywhere"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_egress_rule" "load_balancer_to_servers" {
  for_each = local.sites

  region                       = each.value.region
  security_group_id            = aws_security_group.load_balancer[each.key].id
  description                  = "HTTPS to the servers"
  referenced_security_group_id = aws_security_group.servers[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_ingress_rule" "load_balancer_to_servers" {
  for_each = local.sites

  region                       = each.value.region
  security_group_id            = aws_security_group.servers[each.key].id
  description                  = "HTTPS from the load balancer"
  referenced_security_group_id = aws_security_group.load_balancer[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

# ---------------------------------------------------------------------------
# Logs: one bucket in each region, for requests, blocks and network flows
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# Load balancer logs can only be encrypted with keys that S3 manages, and a log
# file is written once, so versions and access logs of the bucket add nothing.
#
# trivy:ignore:AWS-0089 trivy:ignore:AWS-0090 trivy:ignore:AWS-0132
resource "aws_s3_bucket" "logs" {
  #checkov:skip=CKV_AWS_18:This is the bucket the logs go to. Logging it would never end.
  #checkov:skip=CKV_AWS_21:Each log file is written once and never changed.
  #checkov:skip=CKV_AWS_144:Each region keeps its own logs. A copy in the other one adds little.
  #checkov:skip=CKV_AWS_145:Load balancer logs can only be encrypted with keys that S3 manages.
  #checkov:skip=CKV2_AWS_62:Nothing waits for a new log file.
  for_each = local.sites

  region = each.value.region

  # AWS WAF writes only to a bucket whose name starts like this.
  bucket = "aws-waf-logs-global-lb-${each.key}-${var.name_suffix}"
}

resource "aws_s3_bucket_public_access_block" "logs" {
  for_each = local.sites

  region                  = each.value.region
  bucket                  = aws_s3_bucket.logs[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# The key that S3 manages, because load balancer logs accept no other.
# trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "logs" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.logs[each.key].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "logs" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.logs[each.key].id

  rule {
    id     = "keep-30-days"
    status = "Enabled"

    filter {}

    expiration {
      days = 30
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

data "aws_iam_policy_document" "logs" {
  for_each = local.sites

  statement {
    sid       = "LoadBalancerLogs"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.logs[each.key].arn}/alb/AWSLogs/${local.account_id}/*"]

    principals {
      type        = "Service"
      identifiers = ["logdelivery.elasticloadbalancing.amazonaws.com"]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:elasticloadbalancing:${each.value.region}:${local.account_id}:loadbalancer/*"]
    }
  }

  # AWS WAF and the network flow logs both arrive through this service.
  statement {
    sid       = "WafAndFlowLogs"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.logs[each.key].arn}/AWSLogs/${local.account_id}/*"]

    principals {
      type        = "Service"
      identifiers = ["delivery.logs.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "s3:x-amz-acl"
      values   = ["bucket-owner-full-control"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:logs:${each.value.region}:${local.account_id}:*"]
    }
  }

  statement {
    sid       = "WafAndFlowLogsCheck"
    actions   = ["s3:GetBucketAcl"]
    resources = [aws_s3_bucket.logs[each.key].arn]

    principals {
      type        = "Service"
      identifiers = ["delivery.logs.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:logs:${each.value.region}:${local.account_id}:*"]
    }
  }

  statement {
    sid     = "TlsOnly"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.logs[each.key].arn,
      "${aws_s3_bucket.logs[each.key].arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "logs" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.logs[each.key].id
  policy = data.aws_iam_policy_document.logs[each.key].json

  depends_on = [aws_s3_bucket_public_access_block.logs]
}

resource "aws_flow_log" "main" {
  for_each = local.sites

  region               = each.value.region
  vpc_id               = aws_vpc.main[each.key].id
  traffic_type         = "ALL"
  log_destination_type = "s3"
  log_destination      = aws_s3_bucket.logs[each.key].arn

  depends_on = [aws_s3_bucket_policy.logs]
}

# ---------------------------------------------------------------------------
# Load balancer: in each region, ends TLS and spreads requests over two zones
# ---------------------------------------------------------------------------

resource "aws_lb" "main" {
  for_each = local.sites

  region             = each.value.region
  name               = "global-lb-${var.name_suffix}"
  load_balancer_type = "application"
  internal           = true
  security_groups    = [aws_security_group.load_balancer[each.key].id]
  subnets            = [for key, subnet in local.subnets : aws_subnet.private[key].id if subnet.site == each.key]

  drop_invalid_header_fields = true
  enable_deletion_protection = true

  access_logs {
    bucket  = aws_s3_bucket.logs[each.key].id
    prefix  = "alb"
    enabled = true
  }

  depends_on = [aws_s3_bucket_policy.logs]
}

# The accelerator follows these health checks. It has none of its own for a
# load balancer.
resource "aws_lb_target_group" "servers" {
  for_each = local.sites

  region               = each.value.region
  name                 = "global-lb-${var.name_suffix}"
  vpc_id               = aws_vpc.main[each.key].id
  port                 = 443
  protocol             = "HTTPS"
  deregistration_delay = 60

  health_check {
    protocol            = "HTTPS"
    path                = "/healthz"
    matcher             = "200"
    interval            = 10
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 2
  }
}

resource "aws_lb_listener" "https" {
  for_each = local.sites

  region            = each.value.region
  load_balancer_arn = aws_lb.main[each.key].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09"
  certificate_arn   = var.certificate_arns[each.key]

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.servers[each.key].arn
  }
}

# ---------------------------------------------------------------------------
# AWS WAF: the same rules on both load balancers
# ---------------------------------------------------------------------------

resource "aws_wafv2_web_acl" "main" {
  #checkov:skip=CKV_AWS_192:AWSManagedRulesKnownBadInputsRuleSet, listed in managed_rules above, holds the Log4j rules.
  for_each = local.sites

  region      = each.value.region
  name        = "global-lb-${var.name_suffix}"
  description = "Blocks known attacks and addresses that ask too often"
  scope       = "REGIONAL"

  default_action {
    allow {}
  }

  rule {
    name     = "rate-limit"
    priority = 10

    action {
      block {}
    }

    statement {
      rate_based_statement {
        aggregate_key_type    = "IP"
        evaluation_window_sec = 300
        limit                 = 2000
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "rate-limit"
      sampled_requests_enabled   = true
    }
  }

  dynamic "rule" {
    for_each = local.managed_rules
    iterator = group

    content {
      name     = group.key
      priority = group.value

      override_action {
        none {}
      }

      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = group.key
        }
      }

      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = group.key
        sampled_requests_enabled   = true
      }
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "global-lb"
    sampled_requests_enabled   = true
  }
}

resource "aws_wafv2_web_acl_association" "load_balancer" {
  for_each = local.sites

  region       = each.value.region
  resource_arn = aws_lb.main[each.key].arn
  web_acl_arn  = aws_wafv2_web_acl.main[each.key].arn
}

# Only blocked requests are kept, and never the sign-in details in them.
resource "aws_wafv2_web_acl_logging_configuration" "main" {
  for_each = local.sites

  region                  = each.value.region
  resource_arn            = aws_wafv2_web_acl.main[each.key].arn
  log_destination_configs = [aws_s3_bucket.logs[each.key].arn]

  logging_filter {
    default_behavior = "DROP"

    filter {
      behavior    = "KEEP"
      requirement = "MEETS_ANY"

      condition {
        action_condition {
          action = "BLOCK"
        }
      }
    }
  }

  redacted_fields {
    single_header {
      name = "authorization"
    }
  }

  redacted_fields {
    single_header {
      name = "cookie"
    }
  }

  depends_on = [aws_s3_bucket_policy.logs]
}

# ---------------------------------------------------------------------------
# Servers: in each region, two to six, replaced when they stop answering
# ---------------------------------------------------------------------------

resource "aws_launch_template" "servers" {
  for_each = local.sites

  region                 = each.value.region
  name_prefix            = "global-lb-"
  image_id               = var.server_image_ids[each.key]
  instance_type          = var.instance_type
  vpc_security_group_ids = [aws_security_group.servers[each.key].id]
  update_default_version = true

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  block_device_mappings {
    device_name = "/dev/xvda"

    ebs {
      volume_type           = "gp3"
      volume_size           = 20
      encrypted             = true
      delete_on_termination = true
    }
  }

  tag_specifications {
    resource_type = "instance"
    tags          = { Name = "global-lb-server", Design = "global-load-balancing" }
  }

  tag_specifications {
    resource_type = "volume"
    tags          = { Name = "global-lb-server", Design = "global-load-balancing" }
  }
}

resource "aws_autoscaling_group" "servers" {
  for_each = local.sites

  region                    = each.value.region
  name                      = "global-lb-${var.name_suffix}"
  min_size                  = 2
  max_size                  = 6
  vpc_zone_identifier       = [for key, subnet in local.subnets : aws_subnet.private[key].id if subnet.site == each.key]
  target_group_arns         = [aws_lb_target_group.servers[each.key].arn]
  health_check_type         = "ELB"
  health_check_grace_period = 180

  launch_template {
    id      = aws_launch_template.servers[each.key].id
    version = aws_launch_template.servers[each.key].latest_version
  }

  # A new image replaces the servers a few at a time, and is taken back when
  # the new ones do not get healthy.
  instance_refresh {
    strategy = "Rolling"

    preferences {
      min_healthy_percentage = 100
      max_healthy_percentage = 150
      auto_rollback          = true
    }
  }

  tag {
    key                 = "Name"
    value               = "global-lb-server"
    propagate_at_launch = false
  }
}

resource "aws_autoscaling_policy" "cpu" {
  for_each = local.sites

  region                 = each.value.region
  name                   = "keep-cpu-near-50-percent"
  autoscaling_group_name = aws_autoscaling_group.servers[each.key].name
  policy_type            = "TargetTrackingScaling"

  target_tracking_configuration {
    target_value = 50

    predefined_metric_specification {
      predefined_metric_type = "ASGAverageCPUUtilization"
    }
  }
}

# ---------------------------------------------------------------------------
# The front door: two fixed addresses, and the name that points at them
# ---------------------------------------------------------------------------

resource "aws_globalaccelerator_accelerator" "main" {
  #checkov:skip=CKV_AWS_75:The network flow logs and the load balancer logs of each region hold the same connections.
  name            = "global-lb-${var.name_suffix}"
  ip_address_type = "IPV4"
  enabled         = true
}

resource "aws_globalaccelerator_listener" "https" {
  accelerator_arn = aws_globalaccelerator_accelerator.main.arn
  protocol        = "TCP"

  port_range {
    from_port = 443
    to_port   = 443
  }
}

# Both groups take traffic. Lower traffic_dial_percentage to move users out of
# a region by hand, for example before work on it.
resource "aws_globalaccelerator_endpoint_group" "main" {
  for_each = local.sites

  listener_arn            = aws_globalaccelerator_listener.https.arn
  endpoint_group_region   = each.value.region
  traffic_dial_percentage = 100

  endpoint_configuration {
    endpoint_id                    = aws_lb.main[each.key].arn
    client_ip_preservation_enabled = true
    weight                         = 128
  }

  depends_on = [
    aws_internet_gateway.main,
    aws_lb_listener.https,
    aws_wafv2_web_acl_association.load_balancer,
  ]
}

resource "aws_route53_record" "app" {
  zone_id = var.hosted_zone_id
  name    = var.domain_name
  type    = "A"

  alias {
    name                   = aws_globalaccelerator_accelerator.main.dns_name
    zone_id                = aws_globalaccelerator_accelerator.main.hosted_zone_id
    evaluate_target_health = false
  }
}

# ---------------------------------------------------------------------------
# Spending: an email before the month gets out of hand
# ---------------------------------------------------------------------------

resource "aws_budgets_budget" "monthly" {
  name         = "global-lb-${var.name_suffix}"
  budget_type  = "COST"
  time_unit    = "MONTHLY"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "ACTUAL"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.budget_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "FORECASTED"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.budget_email]
  }
}

output "static_addresses" {
  description = "The two addresses your users connect to. They stay the same for as long as the accelerator exists."
  value       = flatten(aws_globalaccelerator_accelerator.main.ip_sets[*].ip_addresses)
}

output "accelerator_dns_name" {
  description = "The accelerator's own name, for a test before DNS points at it."
  value       = aws_globalaccelerator_accelerator.main.dns_name
}

output "log_buckets" {
  description = "Where each region keeps its logs."
  value       = { for name, bucket in aws_s3_bucket.logs : name => bucket.id }
}
