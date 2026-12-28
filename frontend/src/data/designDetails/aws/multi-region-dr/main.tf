# Multi-Region DR
#
# Everything in the diagram, as one Terraform root: the same application tier
# in two regions, an Aurora global database whose second cluster follows the
# first, an S3 bucket that is copied to the other region, and Route 53 records
# that move users when the primary region stops answering.
#
# The standby is small on purpose. One server and a small database wait there,
# and a person promotes the database. Read the "Deployment steps" on the page
# before you apply this: they also say what to do on the bad day.
#
# Keep the state file outside the primary region, or you cannot change
# anything on the day you need to.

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
      Design    = "multi-region-dr"
      ManagedBy = "terraform"
    }
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "region" {
  description = "The primary region. It serves all users on a normal day."
  type        = string
  default     = "us-east-1"
}

variable "standby_region" {
  description = "The region that waits. Take one far enough away not to share the same disaster."
  type        = string
  default     = "us-west-2"

  validation {
    condition     = var.standby_region != var.region
    error_message = "The standby has to be in another region."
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
    primary = string
    standby = string
  })

  validation {
    condition = (
      startswith(var.certificate_arns.primary, "arn:aws:acm:${var.region}:") &&
      startswith(var.certificate_arns.standby, "arn:aws:acm:${var.standby_region}:")
    )
    error_message = "Each load balancer needs a certificate from its own region."
  }
}

variable "server_image_ids" {
  description = "An arm64 machine image with your application in it, copied to each region. Its root disk is /dev/xvda, as on Amazon Linux. It must serve HTTPS on 443, answer 200 on /healthz while the database is read-only, and read its settings from /etc/app.env."
  type = object({
    primary = string
    standby = string
  })
}

variable "instance_type" {
  description = "The size of each server, the same in both regions."
  type        = string
  default     = "t4g.medium"
}

variable "standby_servers" {
  description = "How many servers wait in the standby region. More of them cost more and need less time to take over."
  type        = number
  default     = 1

  validation {
    condition     = var.standby_servers >= 1 && var.standby_servers <= 6
    error_message = "Keep one to six servers. With none, the standby answers nobody."
  }
}

variable "standby_database_min_acu" {
  description = "The least capacity the standby database keeps, in Aurora capacity units of about 2 GB of memory. Raise it to 8 or more once it is the primary."
  type        = number
  default     = 1
}

variable "database_admin_password" {
  description = "The first password of the database administrator. It ends up in the state file, so change it after the first apply."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.database_admin_password) >= 20
    error_message = "Use at least 20 characters."
  }
}

variable "hold_in_standby" {
  description = "Set true after a failover. Users then stay in the standby region even when the primary answers again."
  type        = bool
  default     = false
}

variable "alert_email" {
  description = "Who hears that the database copy is late, or that users arrive in the standby region. This person decides about a failover."
  type        = string
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against. It counts the whole account."
  type        = number
  default     = 520
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

data "aws_caller_identity" "current" {}

locals {
  # Both regions are built from the same lines below, so they stay alike. What
  # differs is here.
  sites = {
    primary = { region = var.region, cidr = "10.30.0.0/16", servers = 2 }
    standby = { region = var.standby_region, cidr = "10.40.0.0/16", servers = var.standby_servers }
  }

  # Three layers of subnets for each site, in Availability Zones a and b.
  subnets = merge(flatten([
    for name, site in local.sites : [
      for t, tier in ["public", "app", "database"] : {
        for i, letter in ["a", "b"] : "${name}-${tier}-${letter}" => {
          site = name
          tier = tier
          cidr = cidrsubnet(site.cidr, 8, t * 10 + i)
          zone = "${site.region}${letter}"
        }
      }
    ]
  ])...)

  database_user = "app_user"

  # Each region talks to its own database cluster only, so nothing in the
  # application changes when the standby is promoted.
  clusters = {
    primary = aws_rds_cluster.primary
    standby = aws_rds_cluster.standby
  }
}

# ---------------------------------------------------------------------------
# Network: in each region, a VPC with public, application and database subnets
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here. There are no
# flow logs, because the example keeps to recovery.
#
# trivy:ignore:AWS-0178
resource "aws_vpc" "main" {
  #checkov:skip=CKV2_AWS_11:The example keeps to recovery. The Global Load Balancing design shows flow logs for two regions.
  for_each = local.sites

  region               = each.value.region
  cidr_block           = each.value.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "vpc-dr-${each.key}" }
}

resource "aws_subnet" "main" {
  for_each = local.subnets

  region            = local.sites[each.value.site].region
  vpc_id            = aws_vpc.main[each.value.site].id
  cidr_block        = each.value.cidr
  availability_zone = each.value.zone

  tags = { Name = "dr-${each.key}" }
}

resource "aws_internet_gateway" "main" {
  for_each = local.sites

  region = each.value.region
  vpc_id = aws_vpc.main[each.key].id

  tags = { Name = "igw-dr-${each.key}" }
}

# Only the subnets of the load balancer have a route to the internet.
resource "aws_route_table" "public" {
  for_each = local.sites

  region = each.value.region
  vpc_id = aws_vpc.main[each.key].id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main[each.key].id
  }

  tags = { Name = "dr-${each.key}-public" }
}

resource "aws_route_table" "app" {
  for_each = local.sites

  region = each.value.region
  vpc_id = aws_vpc.main[each.key].id

  tags = { Name = "dr-${each.key}-app" }
}

resource "aws_route_table_association" "public" {
  for_each = { for key, subnet in local.subnets : key => subnet if subnet.tier == "public" }

  region         = local.sites[each.value.site].region
  subnet_id      = aws_subnet.main[each.key].id
  route_table_id = aws_route_table.public[each.value.site].id
}

resource "aws_route_table_association" "app" {
  for_each = { for key, subnet in local.subnets : key => subnet if subnet.tier == "app" }

  region         = local.sites[each.value.site].region
  subnet_id      = aws_subnet.main[each.key].id
  route_table_id = aws_route_table.app[each.value.site].id
}

# The servers reach their bucket through here. It has no hourly price.
resource "aws_vpc_endpoint" "s3" {
  for_each = local.sites

  region            = each.value.region
  vpc_id            = aws_vpc.main[each.key].id
  service_name      = "com.amazonaws.${each.value.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.app[each.key].id]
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
  name        = "dr-load-balancer"
  description = "HTTPS from users and from the Route 53 health checkers"
  vpc_id      = aws_vpc.main[each.key].id
}

resource "aws_security_group" "servers" {
  #checkov:skip=CKV2_AWS_5:It is in use in both regions. The scanner only follows the first of two copies.
  for_each = local.sites

  region      = each.value.region
  name        = "dr-servers"
  description = "HTTPS from the load balancer, out to the database and the bucket"
  vpc_id      = aws_vpc.main[each.key].id
}

resource "aws_security_group" "database" {
  #checkov:skip=CKV2_AWS_5:It is in use in both regions. The scanner only follows the first of two copies.
  for_each = local.sites

  region      = each.value.region
  name        = "dr-database"
  description = "PostgreSQL from the servers"
  vpc_id      = aws_vpc.main[each.key].id
}

# A public website lets everybody in on 443.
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

resource "aws_vpc_security_group_egress_rule" "servers_to_database" {
  for_each = local.sites

  region                       = each.value.region
  security_group_id            = aws_security_group.servers[each.key].id
  description                  = "PostgreSQL to the database"
  referenced_security_group_id = aws_security_group.database[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_egress_rule" "servers_to_s3" {
  for_each = local.sites

  region            = each.value.region
  security_group_id = aws_security_group.servers[each.key].id
  description       = "HTTPS to S3, through the gateway endpoint"
  prefix_list_id    = aws_vpc_endpoint.s3[each.key].prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_ingress_rule" "servers_to_database" {
  for_each = local.sites

  region                       = each.value.region
  security_group_id            = aws_security_group.database[each.key].id
  description                  = "PostgreSQL from the servers"
  referenced_security_group_id = aws_security_group.servers[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

# ---------------------------------------------------------------------------
# Encryption: a key in each region, for its database and its bucket
# ---------------------------------------------------------------------------

resource "aws_kms_key" "data" {
  #checkov:skip=CKV2_AWS_64:The default key policy leaves it to IAM in this account, and the roles below say who may use the key.
  for_each = local.sites

  region                  = each.value.region
  description             = "Database and files of the ${each.key} region"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

# ---------------------------------------------------------------------------
# Database: one global database, a primary cluster and a copy that follows it
# ---------------------------------------------------------------------------

resource "aws_rds_global_cluster" "main" {
  global_cluster_identifier = "dr-${var.name_suffix}"
  engine                    = "aurora-postgresql"
  engine_version            = "17.7"
  database_name             = "app"
  storage_encrypted         = true
  deletion_protection       = true
}

resource "aws_db_subnet_group" "database" {
  for_each = local.sites

  region     = each.value.region
  name       = "dr-${var.name_suffix}"
  subnet_ids = [for key, subnet in local.subnets : aws_subnet.main[key].id if subnet.site == each.key && subnet.tier == "database"]
}

resource "aws_rds_cluster" "primary" {
  #checkov:skip=CKV2_AWS_8:Aurora backs itself up all the time and keeps 7 days. Add AWS Backup when you need one place for all backups.
  #checkov:skip=CKV2_AWS_27:Logging every query fills the logs with your users' data. Errors are logged.
  region                    = var.region
  cluster_identifier        = "dr-primary-${var.name_suffix}"
  global_cluster_identifier = aws_rds_global_cluster.main.id
  engine                    = aws_rds_global_cluster.main.engine
  engine_version            = aws_rds_global_cluster.main.engine_version
  database_name             = aws_rds_global_cluster.main.database_name
  master_username           = "dbadmin"
  master_password           = var.database_admin_password
  db_subnet_group_name      = aws_db_subnet_group.database["primary"].name
  vpc_security_group_ids    = [aws_security_group.database["primary"].id]

  # The servers sign in with their role, so no password is kept on them.
  iam_database_authentication_enabled = true

  storage_encrypted               = true
  kms_key_id                      = aws_kms_key.data["primary"].arn
  backup_retention_period         = 7
  copy_tags_to_snapshot           = true
  deletion_protection             = true
  final_snapshot_identifier       = "dr-primary-${var.name_suffix}-final"
  enabled_cloudwatch_logs_exports = ["postgresql"]

  # A failover swaps the two roles. These lines keep Terraform from trying to
  # swap them back.
  lifecycle {
    ignore_changes = [engine_version, replication_source_identifier]
  }
}

# Aurora Global Database needs a memory-optimized class. This is one of the
# smallest. One instance is enough for the example, and not for a real system:
# add a second one in the other zone before people depend on it.
resource "aws_rds_cluster_instance" "primary" {
  #checkov:skip=CKV_AWS_118:The measurements CloudWatch takes by itself are enough here. Enhanced monitoring adds the ones of the operating system.
  #checkov:skip=CKV_AWS_226:The setting has no effect in a global database. You upgrade it yourself.
  region                          = var.region
  identifier                      = "dr-primary-${var.name_suffix}-1"
  cluster_identifier              = aws_rds_cluster.primary.id
  engine                          = aws_rds_cluster.primary.engine
  engine_version                  = aws_rds_cluster.primary.engine_version
  instance_class                  = "db.r6g.large"
  db_subnet_group_name            = aws_db_subnet_group.database["primary"].name
  copy_tags_to_snapshot           = true
  performance_insights_enabled    = true
  performance_insights_kms_key_id = aws_kms_key.data["primary"].arn
}

# Read-only until somebody promotes it.
resource "aws_rds_cluster" "standby" {
  #checkov:skip=CKV2_AWS_8:As for the primary cluster.
  #checkov:skip=CKV2_AWS_27:As for the primary cluster.
  region                    = var.standby_region
  cluster_identifier        = "dr-standby-${var.name_suffix}"
  global_cluster_identifier = aws_rds_global_cluster.main.id
  engine                    = aws_rds_global_cluster.main.engine
  engine_version            = aws_rds_global_cluster.main.engine_version
  db_subnet_group_name      = aws_db_subnet_group.database["standby"].name
  vpc_security_group_ids    = [aws_security_group.database["standby"].id]

  iam_database_authentication_enabled = true

  storage_encrypted               = true
  kms_key_id                      = aws_kms_key.data["standby"].arn
  backup_retention_period         = 7
  copy_tags_to_snapshot           = true
  deletion_protection             = true
  skip_final_snapshot             = true
  enabled_cloudwatch_logs_exports = ["postgresql"]

  # It waits at the lower number and grows by itself to the higher one.
  serverlessv2_scaling_configuration {
    min_capacity = var.standby_database_min_acu
    max_capacity = 16
  }

  lifecycle {
    ignore_changes = [engine_version, replication_source_identifier]
  }

  depends_on = [aws_rds_cluster_instance.primary]
}

resource "aws_rds_cluster_instance" "standby" {
  #checkov:skip=CKV_AWS_118:As for the primary instance.
  #checkov:skip=CKV_AWS_226:The setting has no effect in a global database. You upgrade it yourself.
  #checkov:skip=CKV_AWS_353:AWS advises 2 capacity units or more for it, and this one waits at 1. Turn it on when it becomes the primary.
  region                = var.standby_region
  identifier            = "dr-standby-${var.name_suffix}-1"
  cluster_identifier    = aws_rds_cluster.standby.id
  engine                = aws_rds_cluster.standby.engine
  engine_version        = aws_rds_cluster.standby.engine_version
  instance_class        = "db.serverless"
  db_subnet_group_name  = aws_db_subnet_group.database["standby"].name
  copy_tags_to_snapshot = true
}

# ---------------------------------------------------------------------------
# Files: a bucket in each region, copied one way
# ---------------------------------------------------------------------------

# Only the servers read these buckets, so there is no log of who reads them.
#
# trivy:ignore:AWS-0089
resource "aws_s3_bucket" "files" {
  #checkov:skip=CKV_AWS_18:Only the servers read it. Turn on access logs or CloudTrail data events if you must prove who read what.
  #checkov:skip=CKV_AWS_144:The primary bucket is copied to the standby one, below. The scanner asks the same of the copy.
  #checkov:skip=CKV2_AWS_62:Nothing waits for a new file.
  for_each = local.sites

  region = each.value.region
  bucket = "dr-files-${each.key}-${var.name_suffix}"
}

resource "aws_s3_bucket_public_access_block" "files" {
  for_each = local.sites

  region                  = each.value.region
  bucket                  = aws_s3_bucket.files[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "files" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.files[each.key].id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "files" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.files[each.key].id

  rule {
    bucket_key_enabled = true

    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.data[each.key].arn
    }
  }
}

# Lifecycle rules are not copied with the files, so each bucket gets its own.
resource "aws_s3_bucket_lifecycle_configuration" "files" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.files[each.key].id

  rule {
    id     = "old-versions-30-days"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.files]
}

data "aws_iam_policy_document" "files_tls_only" {
  for_each = local.sites

  statement {
    sid     = "TlsOnly"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.files[each.key].arn,
      "${aws_s3_bucket.files[each.key].arn}/*",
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

resource "aws_s3_bucket_policy" "files" {
  for_each = local.sites

  region = each.value.region
  bucket = aws_s3_bucket.files[each.key].id
  policy = data.aws_iam_policy_document.files_tls_only[each.key].json

  depends_on = [aws_s3_bucket_public_access_block.files]
}

resource "aws_iam_role" "replication" {
  name = "dr-replication-${var.name_suffix}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "s3.amazonaws.com" }
      Condition = {
        StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id }
      }
    }]
  })
}

data "aws_iam_policy_document" "replication" {
  statement {
    sid       = "ReadTheRules"
    actions   = ["s3:GetReplicationConfiguration", "s3:ListBucket"]
    resources = [aws_s3_bucket.files["primary"].arn]
  }

  statement {
    sid = "ReadTheFiles"
    actions = [
      "s3:GetObjectVersionAcl",
      "s3:GetObjectVersionForReplication",
      "s3:GetObjectVersionTagging",
    ]
    resources = ["${aws_s3_bucket.files["primary"].arn}/*"]
  }

  statement {
    sid       = "WriteTheCopies"
    actions   = ["s3:ReplicateDelete", "s3:ReplicateObject", "s3:ReplicateTags"]
    resources = ["${aws_s3_bucket.files["standby"].arn}/*"]
  }

  statement {
    sid       = "OpenTheFiles"
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.data["primary"].arn]
  }

  # A bucket key is checked with Decrypt before S3 encrypts with it.
  statement {
    sid       = "EncryptTheCopies"
    actions   = ["kms:Decrypt", "kms:Encrypt"]
    resources = [aws_kms_key.data["standby"].arn]
  }
}

resource "aws_iam_role_policy" "replication" {
  name   = "copy-files-to-standby"
  role   = aws_iam_role.replication.id
  policy = data.aws_iam_policy_document.replication.json
}

# Files that were there before this rule are not copied. New ones are, and S3
# promises no time for it without Replication Time Control, which costs extra.
resource "aws_s3_bucket_replication_configuration" "files" {
  region = var.region
  bucket = aws_s3_bucket.files["primary"].id
  role   = aws_iam_role.replication.arn

  rule {
    id     = "everything-to-standby"
    status = "Enabled"

    filter {}

    delete_marker_replication {
      status = "Enabled"
    }

    # Without this block S3 skips files that are encrypted with a KMS key.
    source_selection_criteria {
      sse_kms_encrypted_objects {
        status = "Enabled"
      }
    }

    destination {
      bucket        = aws_s3_bucket.files["standby"].arn
      storage_class = "STANDARD"

      encryption_configuration {
        replica_kms_key_id = aws_kms_key.data["standby"].arn
      }
    }
  }

  depends_on = [aws_s3_bucket_versioning.files, aws_iam_role_policy.replication]
}

# ---------------------------------------------------------------------------
# Application tier: in each region, a load balancer and a group of servers
# ---------------------------------------------------------------------------

# Your users come from the internet, so the load balancer is public.
#
# trivy:ignore:AWS-0053
resource "aws_lb" "main" {
  #checkov:skip=CKV_AWS_91:The example keeps to recovery. The Global Load Balancing design shows access logs for two regions.
  #checkov:skip=CKV2_AWS_28:The example keeps to recovery. The Global Load Balancing design shows AWS WAF for two regions.
  for_each = local.sites

  region             = each.value.region
  name               = "dr-${each.key}-${var.name_suffix}"
  load_balancer_type = "application"
  internal           = false
  security_groups    = [aws_security_group.load_balancer[each.key].id]
  subnets            = [for key, subnet in local.subnets : aws_subnet.main[key].id if subnet.site == each.key && subnet.tier == "public"]

  drop_invalid_header_fields = true
  enable_deletion_protection = true

  depends_on = [aws_route_table_association.public]
}

resource "aws_lb_target_group" "servers" {
  for_each = local.sites

  region               = each.value.region
  name                 = "dr-${each.key}-${var.name_suffix}"
  vpc_id               = aws_vpc.main[each.key].id
  port                 = 443
  protocol             = "HTTPS"
  deregistration_delay = 60

  health_check {
    protocol            = "HTTPS"
    path                = "/healthz"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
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

resource "aws_iam_role" "servers" {
  for_each = local.sites

  name = "dr-servers-${each.key}-${var.name_suffix}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

# The servers of a region can use the bucket, the key and the database of that
# region, and nothing in the other one.
data "aws_iam_policy_document" "servers" {
  for_each = local.sites

  statement {
    sid       = "Files"
    actions   = ["s3:DeleteObject", "s3:GetObject", "s3:PutObject"]
    resources = ["${aws_s3_bucket.files[each.key].arn}/*"]
  }

  statement {
    sid       = "ListFiles"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.files[each.key].arn]
  }

  statement {
    sid       = "FileKey"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.data[each.key].arn]

    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["s3.${each.value.region}.amazonaws.com"]
    }
  }

  statement {
    sid       = "SignInToTheDatabase"
    actions   = ["rds-db:connect"]
    resources = ["arn:aws:rds-db:${each.value.region}:${data.aws_caller_identity.current.account_id}:dbuser:${local.clusters[each.key].cluster_resource_id}/${local.database_user}"]
  }
}

resource "aws_iam_role_policy" "servers" {
  for_each = local.sites

  name   = "files-and-database"
  role   = aws_iam_role.servers[each.key].id
  policy = data.aws_iam_policy_document.servers[each.key].json
}

resource "aws_iam_instance_profile" "servers" {
  for_each = local.sites

  name = "dr-servers-${each.key}-${var.name_suffix}"
  role = aws_iam_role.servers[each.key].name
}

resource "aws_launch_template" "servers" {
  for_each = local.sites

  region                 = each.value.region
  name_prefix            = "dr-${each.key}-"
  image_id               = var.server_image_ids[each.key]
  instance_type          = var.instance_type
  vpc_security_group_ids = [aws_security_group.servers[each.key].id]
  update_default_version = true

  iam_instance_profile {
    arn = aws_iam_instance_profile.servers[each.key].arn
  }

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

  # The name to write to is the reading name without "-ro". In the standby
  # region it takes writes only after the promotion.
  user_data = base64encode(<<-CONFIG
    #cloud-config
    write_files:
      - path: /etc/app.env
        permissions: "0644"
        content: |
          AWS_REGION=${each.value.region}
          DATABASE_NAME=${aws_rds_global_cluster.main.database_name}
          DATABASE_USER=${local.database_user}
          DATABASE_READ_HOST=${local.clusters[each.key].reader_endpoint}
          DATABASE_WRITE_HOST=${replace(local.clusters[each.key].reader_endpoint, ".cluster-ro-", ".cluster-")}
          FILES_BUCKET=${aws_s3_bucket.files[each.key].id}
  CONFIG
  )

  tag_specifications {
    resource_type = "instance"
    tags          = { Name = "dr-${each.key}-server", Design = "multi-region-dr" }
  }

  tag_specifications {
    resource_type = "volume"
    tags          = { Name = "dr-${each.key}-server", Design = "multi-region-dr" }
  }
}

resource "aws_autoscaling_group" "servers" {
  for_each = local.sites

  region                    = each.value.region
  name                      = "dr-${each.key}-${var.name_suffix}"
  min_size                  = each.value.servers
  max_size                  = 6
  vpc_zone_identifier       = [for key, subnet in local.subnets : aws_subnet.main[key].id if subnet.site == each.key && subnet.tier == "app"]
  target_group_arns         = [aws_lb_target_group.servers[each.key].arn]
  health_check_type         = "ELB"
  health_check_grace_period = 180

  launch_template {
    id      = aws_launch_template.servers[each.key].id
    version = aws_launch_template.servers[each.key].latest_version
  }

  instance_refresh {
    strategy = "Rolling"

    preferences {
      min_healthy_percentage = 100
      max_healthy_percentage = 200
      auto_rollback          = true
    }
  }

  tag {
    key                 = "Name"
    value               = "dr-${each.key}-server"
    propagate_at_launch = false
  }

  depends_on = [aws_iam_role_policy.servers]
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
# Route 53: the primary while it answers, the standby when it does not
# ---------------------------------------------------------------------------

resource "aws_route53_health_check" "primary" {
  type              = "HTTPS"
  fqdn              = aws_lb.main["primary"].dns_name
  port              = 443
  resource_path     = "/healthz"
  request_interval  = 30
  failure_threshold = 3

  tags = { Name = "dr-primary-answers" }
}

# One healthy check is enough on a normal day. After a failover the switch asks
# for two of one, which can never be, so users stay where the data is.
resource "aws_route53_health_check" "primary_may_serve" {
  type                   = "CALCULATED"
  child_healthchecks     = [aws_route53_health_check.primary.id]
  child_health_threshold = var.hold_in_standby ? 2 : 1

  tags = { Name = "dr-primary-may-serve" }
}

resource "aws_route53_record" "app" {
  for_each = local.sites

  zone_id         = var.hosted_zone_id
  name            = var.domain_name
  type            = "A"
  set_identifier  = each.key
  health_check_id = each.key == "primary" ? aws_route53_health_check.primary_may_serve.id : null

  failover_routing_policy {
    type = each.key == "primary" ? "PRIMARY" : "SECONDARY"
  }

  alias {
    name                   = aws_lb.main[each.key].dns_name
    zone_id                = aws_lb.main[each.key].zone_id
    evaluate_target_health = true
  }
}

# ---------------------------------------------------------------------------
# Two alarms that wake the person who promotes the database
# ---------------------------------------------------------------------------

# They live in the standby region, which is the one that is still there.
#
# trivy:ignore:AWS-0095 trivy:ignore:AWS-0136
resource "aws_sns_topic" "alerts" {
  #checkov:skip=CKV_AWS_26:CloudWatch cannot send to a topic that is encrypted with the key AWS manages for SNS. The message holds the name of the alarm and a number.
  region = var.standby_region
  name   = "dr-alerts-${var.name_suffix}"
}

resource "aws_sns_topic_subscription" "alerts" {
  region    = var.standby_region
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# No news is bad news: when the measurements stop, the alarm goes off too.
resource "aws_cloudwatch_metric_alarm" "replication_lag" {
  region              = var.standby_region
  alarm_name          = "dr-${var.name_suffix}-database-copy-is-late"
  alarm_description   = "The standby database is more than 5 seconds behind the primary, or nothing is being measured any more."
  namespace           = "AWS/RDS"
  metric_name         = "AuroraGlobalDBReplicationLag"
  statistic           = "Maximum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 5000
  period              = 60
  evaluation_periods  = 5
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  dimensions = {
    DBClusterIdentifier = aws_rds_cluster.standby.cluster_identifier
  }
}

# On a normal day nobody comes here. When users arrive, Route 53 has moved them,
# and they can only read until somebody promotes the database.
resource "aws_cloudwatch_metric_alarm" "users_in_standby" {
  region              = var.standby_region
  alarm_name          = "dr-${var.name_suffix}-users-in-standby"
  alarm_description   = "More than 100 requests reached the standby region in 5 minutes. Look at the primary region now."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "RequestCount"
  statistic           = "Sum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 100
  period              = 300
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  dimensions = {
    LoadBalancer = aws_lb.main["standby"].arn_suffix
  }
}

# ---------------------------------------------------------------------------
# Spending: an email before the month gets out of hand
# ---------------------------------------------------------------------------

resource "aws_budgets_budget" "monthly" {
  name         = "dr-${var.name_suffix}"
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

# Write these down somewhere that does not depend on the primary region.

output "failover_command" {
  description = "On the bad day: promotes the standby database. The last writes that were not copied yet are lost."
  value       = "aws rds failover-global-cluster --region ${var.standby_region} --global-cluster-identifier ${aws_rds_global_cluster.main.id} --target-db-cluster-identifier ${aws_rds_cluster.standby.arn} --allow-data-loss"
}

output "hold_command" {
  description = "Right after a failover: keeps users in the standby region. Later, set hold_in_standby to true so that this file agrees."
  value       = "aws route53 update-health-check --health-check-id ${aws_route53_health_check.primary_may_serve.id} --health-threshold 2"
}

output "practice_command" {
  description = "For a drill, while both regions are healthy: swaps the two roles and loses nothing."
  value       = "aws rds switchover-global-cluster --region ${var.region} --global-cluster-identifier ${aws_rds_global_cluster.main.id} --target-db-cluster-identifier ${aws_rds_cluster.standby.arn}"
}
