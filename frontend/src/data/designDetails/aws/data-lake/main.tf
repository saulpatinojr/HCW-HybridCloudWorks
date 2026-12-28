# Data Lake Architecture
#
# Everything in the diagram, as one Terraform root: an encrypted Amazon S3
# bucket with a bronze, a silver and a gold prefix, an AWS Glue crawler and a
# daily AWS Glue job, the Data Catalog with permissions held by AWS Lake
# Formation, and an Amazon Athena workgroup that stops a query that reads too
# much. The example data is a list of orders. Change the job and the two
# curated tables to fit your own.
#
# Lake Formation has one settings page for each account and region, and this
# file writes it: it replaces the list of administrators, and new databases are
# no longer open to everybody who has IAM rights. Use an account where nobody
# uses Lake Formation yet, or add its administrators to lake_admin_arns first.

terraform {
  required_version = ">= 1.9"

  required_providers {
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
      Project = "data-lake"
    }
  }
}

# ---------------------------------------------------------------------------
# What you fill in
# ---------------------------------------------------------------------------

variable "region" {
  description = "The region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "name_suffix" {
  description = "Three to eight lowercase letters or digits that make the globally unique bucket names yours."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{3,8}$", var.name_suffix))
    error_message = "Use three to eight lowercase letters or digits."
  }
}

variable "source_role_arns" {
  description = "The IAM roles of the systems that bring data. They may write to the bronze prefix and nothing else. The roles have to exist."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for arn in var.source_role_arns : can(regex("^arn:aws:iam::[0-9]{12}:role/", arn))])
    error_message = "Use full ARNs of IAM roles, such as arn:aws:iam::111122223333:role/orders-export."
  }
}

variable "analyst_role_name" {
  description = "The name of the IAM role your analysts already sign in with. It gets the right to run queries and to read the curated tables."
  type        = string

  validation {
    condition     = !startswith(var.analyst_role_name, "AWSReservedSSO_")
    error_message = "A role that IAM Identity Center made can't be changed here. Name a role of your own that your analysts may use."
  }
}

variable "lake_admin_arns" {
  description = "Other people or roles who administer Lake Formation, as ARNs. Whoever runs Terraform is added by itself."
  type        = list(string)
  default     = []
}

variable "first_day" {
  description = "The first day you have data for, such as 2027-01-01. Athena looks for one folder for each day since."
  type        = string
  default     = "2027-01-01"

  validation {
    condition     = can(regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}$", var.first_day))
    error_message = "Write the day as year, month and day: 2027-01-01."
  }
}

variable "query_scan_limit_gb" {
  description = "Athena stops a query once it has read this many GB. At $5 for each TB, 100 GB is about 50 cents."
  type        = number
  default     = 100

  validation {
    condition     = var.query_scan_limit_gb >= 1 && floor(var.query_scan_limit_gb) == var.query_scan_limit_gb
    error_message = "Use a whole number of GB, 1 or more."
  }
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 35
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.budget_email))
    error_message = "Use one email address."
  }
}

data "aws_caller_identity" "current" {}

# The role behind the session that runs Terraform.
data "aws_iam_session_context" "current" {
  arn = data.aws_caller_identity.current.arn
}

data "aws_iam_role" "analysts" {
  name = var.analyst_role_name
}

locals {
  account_id  = data.aws_caller_identity.current.account_id
  lake_bucket = "data-lake-${var.name_suffix}"

  catalog_arn = "arn:aws:glue:${var.region}:${local.account_id}"
  glue_logs   = "arn:aws:logs:${var.region}:${local.account_id}:log-group:/aws-glue/*"

  # The columns of the curated tables. The job below writes the same ones.
  curated_tables = {
    orders = {
      description = "One row for each order, without duplicates."
      location    = "silver/orders"
      columns = {
        order_id    = "string"
        customer_id = "string"
        country     = "string"
        ordered_at  = "timestamp"
        amount      = "decimal(12,2)"
      }
    }
    daily_sales = {
      description = "Orders and revenue for each country and day."
      location    = "gold/daily_sales"
      columns = {
        country = "string"
        orders  = "bigint"
        revenue = "decimal(22,2)"
      }
    }
  }
}

# ---------------------------------------------------------------------------
# One key for the lake and for what the Glue job and the crawler write in logs
# ---------------------------------------------------------------------------

resource "aws_kms_key" "lake" {
  description             = "Encrypts the data lake and the logs of AWS Glue"
  enable_key_rotation     = true
  deletion_window_in_days = 30

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        {
          Sid       = "AccountDecidesWithIam"
          Effect    = "Allow"
          Principal = { AWS = "arn:aws:iam::${local.account_id}:root" }
          Action    = "kms:*"
          Resource  = "*"
        },
        {
          Sid       = "GlueLogs"
          Effect    = "Allow"
          Principal = { Service = "logs.${var.region}.amazonaws.com" }
          Action    = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"]
          Resource  = "*"
          Condition = {
            ArnLike = { "kms:EncryptionContext:aws:logs:arn" = local.glue_logs }
          }
        },
      ],
      length(var.source_role_arns) == 0 ? [] : [
        {
          Sid       = "SourcesWriteThroughS3"
          Effect    = "Allow"
          Principal = { AWS = var.source_role_arns }
          Action    = ["kms:GenerateDataKey", "kms:Decrypt"]
          Resource  = "*"
          Condition = {
            StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" }
          }
        },
      ],
    )
  })
}

resource "aws_kms_alias" "lake" {
  name          = "alias/data-lake"
  target_key_id = aws_kms_key.lake.key_id
}

# ---------------------------------------------------------------------------
# Amazon S3: the lake, with one prefix for each stage of the data
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
resource "aws_s3_bucket" "lake" {
  #checkov:skip=CKV_AWS_144:A copy in another region doubles the storage bill. Add replication when you can't load the raw data again from its source.
  #checkov:skip=CKV2_AWS_62:The job runs on a schedule, so nothing listens for new files.
  bucket = local.lake_bucket
}

resource "aws_s3_bucket_public_access_block" "lake" {
  bucket                  = aws_s3_bucket.lake.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "lake" {
  bucket = aws_s3_bucket.lake.id

  rule {
    # One request to AWS KMS covers many files, which keeps that bill small.
    bucket_key_enabled = true

    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.lake.arn
    }
  }
}

resource "aws_s3_bucket_versioning" "lake" {
  bucket = aws_s3_bucket.lake.id

  versioning_configuration {
    status = "Enabled"
  }
}

# S3 Intelligent-Tiering moves a file nobody reads to a cheaper tier after 30
# and after 90 days, and back when somebody does. Its two archive tiers are off
# unless you turn them on, and they should stay off: Athena can't read a file
# in them until somebody has restored it.
resource "aws_s3_bucket_lifecycle_configuration" "lake" {
  bucket = aws_s3_bucket.lake.id

  rule {
    id     = "tier-every-file"
    status = "Enabled"

    filter {}

    transition {
      days          = 0
      storage_class = "INTELLIGENT_TIERING"
    }

    # A file that was replaced or deleted can be brought back for this long.
    noncurrent_version_expiration {
      noncurrent_days = 30
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.lake]
}

resource "aws_s3_bucket_policy" "lake" {
  bucket = aws_s3_bucket.lake.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        {
          Sid       = "OnlyEncryptedConnections"
          Effect    = "Deny"
          Principal = "*"
          Action    = "s3:*"
          Resource  = [aws_s3_bucket.lake.arn, "${aws_s3_bucket.lake.arn}/*"]
          Condition = {
            Bool = { "aws:SecureTransport" = "false" }
          }
        },
        {
          # A file that names no encryption gets the key of the lake. One that
          # names a weaker kind is refused.
          Sid       = "NoOtherEncryption"
          Effect    = "Deny"
          Principal = "*"
          Action    = "s3:PutObject"
          Resource  = "${aws_s3_bucket.lake.arn}/*"
          Condition = {
            Null            = { "s3:x-amz-server-side-encryption" = "false" }
            StringNotEquals = { "s3:x-amz-server-side-encryption" = "aws:kms" }
          }
        },
      ],
      length(var.source_role_arns) == 0 ? [] : [
        {
          Sid       = "SourcesWriteRawFiles"
          Effect    = "Allow"
          Principal = { AWS = var.source_role_arns }
          Action    = "s3:PutObject"
          Resource  = "${aws_s3_bucket.lake.arn}/bronze/*"
        },
      ],
    )
  })

  depends_on = [aws_s3_bucket_public_access_block.lake]
}

resource "aws_s3_bucket_logging" "lake" {
  bucket        = aws_s3_bucket.lake.id
  target_bucket = aws_s3_bucket.support.id
  target_prefix = "access/"

  depends_on = [aws_s3_bucket_policy.support]
}

# ---------------------------------------------------------------------------
# A second bucket, for the code of the job and the access log of the lake
# ---------------------------------------------------------------------------

# Amazon S3 can't deliver an access log to a bucket that encrypts with a key of
# your own, so this one uses the key that S3 manages.
# trivy:ignore:AWS-0132
resource "aws_s3_bucket" "support" {
  #checkov:skip=CKV_AWS_18:This bucket holds the access log. Logging it into itself would never end.
  #checkov:skip=CKV_AWS_144:The code comes from this file, and the access log is kept for 90 days only.
  #checkov:skip=CKV_AWS_145:Amazon S3 can't deliver an access log to a bucket that encrypts with a key of your own.
  #checkov:skip=CKV2_AWS_62:Nothing listens for new files here.
  bucket = "${local.lake_bucket}-support"
}

resource "aws_s3_bucket_public_access_block" "support" {
  bucket                  = aws_s3_bucket.support.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# As above: the key that S3 manages, because of the access log.
# trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "support" {
  bucket = aws_s3_bucket.support.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "support" {
  bucket = aws_s3_bucket.support.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "support" {
  bucket = aws_s3_bucket.support.id

  rule {
    id     = "access-log-for-90-days"
    status = "Enabled"

    filter {
      prefix = "access/"
    }

    expiration {
      days = 90
    }
  }

  rule {
    id     = "old-versions-for-30-days"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.support]
}

resource "aws_s3_bucket_policy" "support" {
  bucket = aws_s3_bucket.support.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "OnlyEncryptedConnections"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.support.arn, "${aws_s3_bucket.support.arn}/*"]
        Condition = {
          Bool = { "aws:SecureTransport" = "false" }
        }
      },
      {
        Sid       = "AccessLogOfTheLake"
        Effect    = "Allow"
        Principal = { Service = "logging.s3.amazonaws.com" }
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.support.arn}/access/*"
        Condition = {
          ArnLike      = { "aws:SourceArn" = aws_s3_bucket.lake.arn }
          StringEquals = { "aws:SourceAccount" = local.account_id }
        }
      },
    ]
  })

  depends_on = [aws_s3_bucket_public_access_block.support]
}

# ---------------------------------------------------------------------------
# AWS Lake Formation: who may read which table
# ---------------------------------------------------------------------------

# No default permissions are named here, and that is on purpose: a new database
# is then closed until somebody is let in below.
resource "aws_lakeformation_data_lake_settings" "main" {
  admins = concat([data.aws_iam_session_context.current.issuer_arn], var.lake_admin_arns)
}

# Lake Formation reads files as this role and hands Athena short-lived access
# to them. The analysts have no rights on the bucket themselves.
resource "aws_iam_role" "lake_formation" {
  name = "data-lake-formation"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lakeformation.amazonaws.com" }
      Action    = ["sts:AssumeRole", "sts:SetContext"]
    }]
  })
}

# The star at the end of a path stands for every file in that place.
# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "lake_formation" {
  name = "read-the-lake"
  role = aws_iam_role.lake_formation.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.lake.arn
      },
      {
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.lake.arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = "kms:Decrypt"
        Resource = aws_kms_key.lake.arn
      },
    ]
  })
}

resource "aws_lakeformation_resource" "lake" {
  arn      = aws_s3_bucket.lake.arn
  role_arn = aws_iam_role.lake_formation.arn

  depends_on = [
    aws_iam_role_policy.lake_formation,
    aws_lakeformation_data_lake_settings.main,
  ]
}

# The crawler may make tables of raw files.
resource "aws_lakeformation_permissions" "crawler_database" {
  principal   = aws_iam_role.crawler.arn
  permissions = ["ALTER", "CREATE_TABLE", "DESCRIBE"]

  database {
    name = aws_glue_catalog_database.raw.name
  }

  depends_on = [aws_lakeformation_data_lake_settings.main]
}

resource "aws_lakeformation_permissions" "crawler_location" {
  principal   = aws_iam_role.crawler.arn
  permissions = ["DATA_LOCATION_ACCESS"]

  data_location {
    arn = aws_lakeformation_resource.lake.arn
  }
}

# The analysts may read every curated table, and no raw file.
resource "aws_lakeformation_permissions" "analysts_database" {
  principal   = data.aws_iam_role.analysts.arn
  permissions = ["DESCRIBE"]

  database {
    name = aws_glue_catalog_database.curated.name
  }

  depends_on = [aws_lakeformation_data_lake_settings.main]
}

resource "aws_lakeformation_permissions" "analysts_tables" {
  for_each = aws_glue_catalog_table.curated

  principal   = data.aws_iam_role.analysts.arn
  permissions = ["DESCRIBE", "SELECT"]

  table {
    database_name = each.value.database_name
    name          = each.value.name
  }

  depends_on = [aws_lakeformation_data_lake_settings.main]
}

# ---------------------------------------------------------------------------
# AWS Glue Data Catalog: what the tables look like
# ---------------------------------------------------------------------------

resource "aws_glue_catalog_database" "raw" {
  name        = "lake_raw"
  description = "Tables the crawler finds in the bronze prefix."

  depends_on = [aws_lakeformation_data_lake_settings.main]
}

resource "aws_glue_catalog_database" "curated" {
  name        = "lake_curated"
  description = "Tables the job writes to the silver and gold prefixes."

  depends_on = [aws_lakeformation_data_lake_settings.main]
}

# Parquet tables with one folder for each day. Athena works out the folders from
# the rule in the parameters, so no crawler has to find them.
resource "aws_glue_catalog_table" "curated" {
  for_each = local.curated_tables

  name          = each.key
  database_name = aws_glue_catalog_database.curated.name
  description   = each.value.description
  table_type    = "EXTERNAL_TABLE"

  parameters = {
    "classification"            = "parquet"
    "projection.enabled"        = "true"
    "projection.dt.type"        = "date"
    "projection.dt.format"      = "yyyy-MM-dd"
    "projection.dt.range"       = "${var.first_day},NOW"
    "storage.location.template" = "s3://${aws_s3_bucket.lake.bucket}/${each.value.location}/dt=$${dt}/"
  }

  partition_keys {
    name = "dt"
    type = "string"
  }

  storage_descriptor {
    location      = "s3://${aws_s3_bucket.lake.bucket}/${each.value.location}/"
    input_format  = "org.apache.hadoop.hive.ql.io.parquet.MapredParquetInputFormat"
    output_format = "org.apache.hadoop.hive.ql.io.parquet.MapredParquetOutputFormat"

    ser_de_info {
      serialization_library = "org.apache.hadoop.hive.ql.io.parquet.serde.ParquetHiveSerDe"
    }

    dynamic "columns" {
      for_each = each.value.columns

      content {
        name = columns.key
        type = columns.value
      }
    }
  }

  # Lake Formation checks the place of a table as the table is made.
  depends_on = [aws_lakeformation_resource.lake]
}

# ---------------------------------------------------------------------------
# AWS Glue: a crawler for the raw files, and the daily job
# ---------------------------------------------------------------------------

resource "aws_glue_security_configuration" "main" {
  name = "data-lake"

  encryption_configuration {
    cloudwatch_encryption {
      cloudwatch_encryption_mode = "SSE-KMS"
      kms_key_arn                = aws_kms_key.lake.arn
    }

    job_bookmarks_encryption {
      job_bookmarks_encryption_mode = "CSE-KMS"
      kms_key_arn                   = aws_kms_key.lake.arn
    }

    s3_encryption {
      s3_encryption_mode = "SSE-KMS"
      kms_key_arn        = aws_kms_key.lake.arn
    }
  }
}

locals {
  glue_trust = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "glue.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        StringEquals = { "aws:SourceAccount" = local.account_id }
      }
    }]
  })

  # Both the crawler and the job write encrypted logs.
  glue_log_statements = [
    {
      Effect   = "Allow"
      Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents", "logs:AssociateKmsKey"]
      Resource = local.glue_logs
    },
    {
      Effect   = "Allow"
      Action   = "glue:GetSecurityConfiguration"
      Resource = "*"
    },
  ]
}

resource "aws_iam_role" "crawler" {
  name               = "data-lake-crawler"
  assume_role_policy = local.glue_trust
}

# A star at the end of a name stands for every file, table or log in that place.
# GetDataAccess is the exception: AWS accepts no narrower resource for it.
# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "crawler" {
  name = "read-raw-files-and-describe-them"
  role = aws_iam_role.crawler.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(local.glue_log_statements, [
      {
        Effect   = "Allow"
        Action   = ["s3:GetBucketLocation", "s3:ListBucket"]
        Resource = aws_s3_bucket.lake.arn
      },
      {
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.lake.arn}/bronze/*"
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.lake.arn
      },
      {
        Effect = "Allow"
        Action = [
          "glue:BatchCreatePartition",
          "glue:BatchGetPartition",
          "glue:CreatePartition",
          "glue:CreatePartitionIndex",
          "glue:CreateTable",
          "glue:GetDatabase",
          "glue:GetPartition",
          "glue:GetPartitionIndexes",
          "glue:GetPartitions",
          "glue:GetTable",
          "glue:GetTables",
          "glue:UpdatePartition",
          "glue:UpdateTable",
        ]
        Resource = [
          "${local.catalog_arn}:catalog",
          "${local.catalog_arn}:database/${aws_glue_catalog_database.raw.name}",
          "${local.catalog_arn}:table/${aws_glue_catalog_database.raw.name}/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = "lakeformation:GetDataAccess"
        Resource = "*"
      },
    ])
  })
}

# Runs at 01:00 UTC. It looks only at folders that are new since its last run,
# and it writes a change of schema to its log and changes no table for it.
resource "aws_glue_crawler" "raw" {
  name                   = "data-lake-raw"
  database_name          = aws_glue_catalog_database.raw.name
  role                   = aws_iam_role.crawler.arn
  schedule               = "cron(0 1 * * ? *)"
  security_configuration = aws_glue_security_configuration.main.name

  s3_target {
    path = "s3://${aws_s3_bucket.lake.bucket}/bronze/"
  }

  recrawl_policy {
    recrawl_behavior = "CRAWL_NEW_FOLDERS_ONLY"
  }

  schema_change_policy {
    delete_behavior = "LOG"
    update_behavior = "LOG"
  }

  depends_on = [
    aws_iam_role_policy.crawler,
    aws_lakeformation_permissions.crawler_database,
    aws_lakeformation_permissions.crawler_location,
  ]
}

resource "aws_iam_role" "job" {
  name               = "data-lake-job"
  assume_role_policy = local.glue_trust
}

# A star at the end of a name stands for every file or log in that place.
# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "job" {
  name = "read-raw-files-and-write-curated-ones"
  role = aws_iam_role.job.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(local.glue_log_statements, [
      {
        Effect   = "Allow"
        Action   = ["s3:GetBucketLocation", "s3:ListBucket"]
        Resource = aws_s3_bucket.lake.arn
      },
      {
        Effect = "Allow"
        Action = "s3:GetObject"
        Resource = [
          "${aws_s3_bucket.lake.arn}/bronze/*",
          "${aws_s3_bucket.support.arn}/jobs/*",
        ]
      },
      {
        Effect = "Allow"
        Action = ["s3:DeleteObject", "s3:GetObject", "s3:PutObject"]
        Resource = [
          "${aws_s3_bucket.lake.arn}/silver/*",
          "${aws_s3_bucket.lake.arn}/gold/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.lake.arn
      },
    ])
  })
}

# A small job to start from. It reads one day of raw files, drops duplicates and
# rows without a number, and writes that day again from nothing. So running it
# twice for the same day gives the same tables.
resource "aws_s3_object" "job" {
  bucket     = aws_s3_bucket.support.id
  key        = "jobs/curate_orders.py"
  kms_key_id = aws_kms_key.lake.arn

  content = <<-PYTHON
    import sys
    from datetime import datetime, timedelta, timezone

    from awsglue.utils import getResolvedOptions
    from pyspark.sql import SparkSession
    from pyspark.sql import functions as F

    args = getResolvedOptions(sys.argv, ["LAKE", "DAY"])
    day = args["DAY"]
    if day == "yesterday":
        day = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()

    columns = (
        "order_id string, customer_id string, country string, "
        "ordered_at timestamp, amount decimal(12,2)"
    )
    bronze = f"{args['LAKE']}/bronze/orders/dt={day}/"
    silver = f"{args['LAKE']}/silver/orders/dt={day}/"
    gold = f"{args['LAKE']}/gold/daily_sales/dt={day}/"

    spark = SparkSession.builder.getOrCreate()

    # A few large files are cheaper to keep and faster to read than many small ones.
    orders = spark.read.schema(columns).json(bronze)
    orders = orders.where("order_id is not null").dropDuplicates(["order_id"])
    orders.coalesce(8).write.mode("overwrite").parquet(silver)

    sales = spark.read.parquet(silver).groupBy("country").agg(
        F.count("*").alias("orders"), F.sum("amount").alias("revenue")
    )
    sales.coalesce(1).write.mode("overwrite").parquet(gold)
  PYTHON
}

# Two workers are the smallest a Spark job takes. FLEX uses spare capacity at a
# lower price, and may start later.
resource "aws_glue_job" "curate" {
  name                   = "data-lake-curate-orders"
  role_arn               = aws_iam_role.job.arn
  glue_version           = "6.0"
  worker_type            = "G.1X"
  number_of_workers      = 2
  execution_class        = "FLEX"
  timeout                = 60
  max_retries            = 1
  security_configuration = aws_glue_security_configuration.main.name

  command {
    name            = "glueetl"
    python_version  = "3"
    script_location = "s3://${aws_s3_bucket.support.bucket}/${aws_s3_object.job.key}"
  }

  # Start a run with another DAY, such as 2027-01-31, to do that day again.
  default_arguments = {
    "--job-language" = "python"
    "--LAKE"         = "s3://${aws_s3_bucket.lake.bucket}"
    "--DAY"          = "yesterday"
  }

  depends_on = [aws_iam_role_policy.job]
}

resource "aws_glue_trigger" "daily" {
  name              = "data-lake-daily"
  type              = "SCHEDULED"
  schedule          = "cron(0 2 * * ? *)"
  start_on_creation = true

  actions {
    job_name = aws_glue_job.curate.name
  }
}

# ---------------------------------------------------------------------------
# Amazon Athena: SQL with a limit
# ---------------------------------------------------------------------------

# The engine is named, because the limit and the price for each TB belong to
# version 3. Results stay with Athena for 24 hours, free and encrypted, so
# there is no results bucket to pay for, close or empty.
#
# The scanner looks for a key on a results bucket, and there is no such bucket.
# trivy:ignore:AWS-0006
resource "aws_athena_workgroup" "analysts" {
  #checkov:skip=CKV_AWS_159:Athena keeps the results itself for 24 hours and encrypts them with a key that AWS owns. The rule looks for a bucket.
  name = "lake-analysts"

  configuration {
    enforce_workgroup_configuration    = true
    publish_cloudwatch_metrics_enabled = true
    bytes_scanned_cutoff_per_query     = var.query_scan_limit_gb * 1024 * 1024 * 1024

    engine_version {
      selected_engine_version = "Athena engine version 3"
    }

    managed_query_results_configuration {
      enabled = true
    }
  }
}

# Which tables an analyst may read is up to Lake Formation. This lets them ask.
# AWS accepts no narrower resource than a star for GetDataAccess.
# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "analysts" {
  name = "query-the-lake"
  role = data.aws_iam_role.analysts.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "athena:GetQueryExecution",
          "athena:GetQueryResults",
          "athena:GetQueryResultsStream",
          "athena:GetWorkGroup",
          "athena:ListQueryExecutions",
          "athena:StartQueryExecution",
          "athena:StopQueryExecution",
        ]
        Resource = aws_athena_workgroup.analysts.arn
      },
      {
        Effect = "Allow"
        Action = [
          "glue:GetDatabase",
          "glue:GetDatabases",
          "glue:GetPartitions",
          "glue:GetTable",
          "glue:GetTables",
        ]
        Resource = [
          "${local.catalog_arn}:catalog",
          "${local.catalog_arn}:database/${aws_glue_catalog_database.curated.name}",
          "${local.catalog_arn}:table/${aws_glue_catalog_database.curated.name}/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = "lakeformation:GetDataAccess"
        Resource = "*"
      },
    ]
  })
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running, and it
# counts everything in the account.
# ---------------------------------------------------------------------------

resource "aws_budgets_budget" "main" {
  name         = "data-lake"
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

output "drop_raw_files_here" {
  description = "Your sources put their files here, in one folder for each day: dt=2027-01-31/."
  value       = "s3://${aws_s3_bucket.lake.bucket}/bronze/orders/"
}

output "job_name" {
  description = "Start this job by hand to try it, or to do one day again."
  value       = aws_glue_job.curate.name
}

output "workgroup" {
  description = "The analysts choose this workgroup in Athena."
  value       = aws_athena_workgroup.analysts.name
}
