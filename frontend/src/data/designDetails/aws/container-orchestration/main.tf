# Container Orchestration
#
# Everything in the diagram, as one Terraform root: two image repositories, an
# ECS cluster with two services on Fargate in private subnets of two zones, a
# role for each task, a load balancer with HTTPS, VPC endpoints in place of a
# way out to the internet, names from AWS Cloud Map, and automatic scaling.
#
# Read the "Deployment steps" on the page before you apply it. The services
# need images that are already pushed, so it takes two applies.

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
      Design    = "container-orchestration"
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

variable "vpc_cidr" {
  description = "The address range of the network. Pick one that your other networks do not use."
  type        = string
  default     = "10.40.0.0/16"

  validation {
    condition     = can(cidrsubnet(var.vpc_cidr, 4, 9)) && try(tonumber(split("/", var.vpc_cidr)[1]) <= 23, false)
    error_message = "Use an IPv4 range of /23 or larger, such as 10.40.0.0/16. A load balancer does not fit in the subnets of a smaller one."
  }
}

variable "zones" {
  description = "The two Availability Zones to use, in the region above."
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]

  validation {
    condition     = length(distinct(var.zones)) == 2 && length(var.zones) == 2
    error_message = "Name two different zones."
  }
}

variable "certificate_arn" {
  description = "The ARN of the certificate for your domain, from AWS Certificate Manager in the same region."
  type        = string

  validation {
    condition     = can(regex("^arn:aws[a-z-]*:acm:", var.certificate_arn))
    error_message = "Use the full ARN of a certificate in AWS Certificate Manager."
  }
}

variable "image_digests" {
  description = "Leave empty for the first apply. Then give the digest of each pushed image, sha256: and 64 characters, and apply again."
  type = object({
    orders = string
    stock  = string
  })
  default = null

  validation {
    condition     = var.image_digests == null ? true : alltrue([for digest in values(var.image_digests) : can(regex("^sha256:[0-9a-f]{64}$", digest))])
    error_message = "A digest is sha256: and then 64 characters from 0 to 9 and a to f."
  }
}

variable "secret_arns" {
  description = "Secrets you already have in AWS Secrets Manager, encrypted with the key AWS manages: the ARN for orders, for stock, or for both. A task finds its own in the variable APP_SECRET."
  type        = map(string)
  default     = {}

  validation {
    condition     = alltrue([for name in keys(var.secret_arns) : contains(["orders", "stock"], name)])
    error_message = "The names are orders and stock."
  }
}

variable "health_check_path" {
  description = "A page of both applications that answers 200 when the application works."
  type        = string
  default     = "/healthz"
}

variable "min_tasks" {
  description = "The fewest tasks of each service. Two keeps one in each zone."
  type        = number
  default     = 2

  validation {
    condition     = var.min_tasks >= 2
    error_message = "Use 2 or more, so that each zone has a task."
  }
}

variable "max_tasks" {
  description = "The most tasks of each service, which also limits the bill."
  type        = number
  default     = 6
}

variable "monthly_budget_usd" {
  description = "The monthly amount the budget alerts are measured against."
  type        = number
  default     = 180
}

variable "budget_email" {
  description = "Who hears about the budget."
  type        = string
}

data "aws_caller_identity" "current" {}

locals {
  name = "shop-${var.name_suffix}"
  port = 8080

  services = toset(["orders", "stock"])

  # Nothing runs until both images are there.
  running = var.image_digests == null ? toset([]) : local.services

  # What the applications find in their environment.
  environment = {
    orders = [{ name = "STOCK_URL", value = "http://stock:${local.port}" }]
    stock  = []
  }
}

# ---------------------------------------------------------------------------
# Network: a public subnet and a private one in each of two zones
# ---------------------------------------------------------------------------

# The lines that start with "checkov:skip" or "trivy:ignore" are for security
# scanners. Each says why a rule of theirs is not followed here.
#
# Flow logs record every connection and are billed by the GB.
# trivy:ignore:AWS-0178
resource "aws_vpc" "main" {
  #checkov:skip=CKV2_AWS_11:Flow logs are billed by the GB and are not in this design. Turn them on when you must show who talked to whom.
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = local.name
  }
}

# The group that AWS makes for every network, with all of its rules taken out.
resource "aws_default_security_group" "unused" {
  vpc_id = aws_vpc.main.id
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = local.name
  }
}

# Only the load balancer lives here.
resource "aws_subnet" "public" {
  count = 2

  vpc_id            = aws_vpc.main.id
  availability_zone = var.zones[count.index]
  cidr_block        = cidrsubnet(var.vpc_cidr, 4, count.index)

  tags = {
    Name = "${local.name}-public-${var.zones[count.index]}"
  }
}

resource "aws_subnet" "private" {
  count = 2

  vpc_id            = aws_vpc.main.id
  availability_zone = var.zones[count.index]
  cidr_block        = cidrsubnet(var.vpc_cidr, 4, count.index + 8)

  tags = {
    Name = "${local.name}-private-${var.zones[count.index]}"
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${local.name}-public"
  }
}

resource "aws_route" "public_internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.main.id
}

resource "aws_route_table_association" "public" {
  count = 2

  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# It has no route to the internet. A task that must call out needs a NAT
# gateway, which this design does not have.
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${local.name}-private"
  }
}

resource "aws_route_table_association" "private" {
  count = 2

  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}

# ---------------------------------------------------------------------------
# Who may talk to whom
# ---------------------------------------------------------------------------

resource "aws_security_group" "load_balancer" {
  name        = "${local.name}-load-balancer"
  description = "The load balancer: HTTPS in, the orders tasks out"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${local.name}-load-balancer"
  }
}

resource "aws_security_group" "tasks" {
  for_each = local.services

  name        = "${local.name}-${each.key}"
  description = "The tasks of the ${each.key} service"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${local.name}-${each.key}"
  }
}

resource "aws_security_group" "endpoints" {
  name        = "${local.name}-endpoints"
  description = "The VPC endpoints: HTTPS in from the tasks"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${local.name}-endpoints"
  }
}

# The site is for everyone, so its one open port is too.
# trivy:ignore:AWS-0107
resource "aws_vpc_security_group_ingress_rule" "https_from_users" {
  security_group_id = aws_security_group.load_balancer.id
  description       = "HTTPS from anywhere"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_egress_rule" "load_balancer_to_orders" {
  security_group_id            = aws_security_group.load_balancer.id
  description                  = "To the orders tasks"
  referenced_security_group_id = aws_security_group.tasks["orders"].id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
}

resource "aws_vpc_security_group_ingress_rule" "orders_from_load_balancer" {
  security_group_id            = aws_security_group.tasks["orders"].id
  description                  = "From the load balancer"
  referenced_security_group_id = aws_security_group.load_balancer.id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
}

resource "aws_vpc_security_group_egress_rule" "orders_to_stock" {
  security_group_id            = aws_security_group.tasks["orders"].id
  description                  = "To the stock tasks"
  referenced_security_group_id = aws_security_group.tasks["stock"].id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
}

resource "aws_vpc_security_group_ingress_rule" "stock_from_orders" {
  security_group_id            = aws_security_group.tasks["stock"].id
  description                  = "From the orders tasks"
  referenced_security_group_id = aws_security_group.tasks["orders"].id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
}

resource "aws_vpc_security_group_egress_rule" "tasks_to_endpoints" {
  for_each = local.services

  security_group_id            = aws_security_group.tasks[each.key].id
  description                  = "To the VPC endpoints"
  referenced_security_group_id = aws_security_group.endpoints.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_egress_rule" "tasks_to_s3" {
  for_each = local.services

  security_group_id = aws_security_group.tasks[each.key].id
  description       = "To the image layers in Amazon S3"
  prefix_list_id    = aws_vpc_endpoint.s3.prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_ingress_rule" "endpoints_from_tasks" {
  for_each = local.services

  security_group_id            = aws_security_group.endpoints.id
  description                  = "From the ${each.key} tasks"
  referenced_security_group_id = aws_security_group.tasks[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

# ---------------------------------------------------------------------------
# VPC endpoints: the AWS services the tasks need, without the internet
# ---------------------------------------------------------------------------

# Each one is billed by the hour in each zone. The first two are for images,
# then logs and secrets. The last one is how Service Connect gets its settings.
resource "aws_vpc_endpoint" "interface" {
  for_each = toset(["ecr.api", "ecr.dkr", "logs", "secretsmanager", "ecs-agent"])

  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${var.region}.${each.key}"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.endpoints.id]
  private_dns_enabled = true

  tags = {
    Name = "${local.name}-${each.key}"
  }
}

# ECR keeps the layers of an image in a bucket of its own. This endpoint is
# free, and it opens that bucket and no other.
data "aws_iam_policy_document" "image_layers" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["arn:aws:s3:::prod-${var.region}-starport-layer-bucket/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }
  }
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]
  policy            = data.aws_iam_policy_document.image_layers.json

  tags = {
    Name = "${local.name}-s3"
  }
}

# ---------------------------------------------------------------------------
# Amazon ECR: where the pipeline pushes the images
# ---------------------------------------------------------------------------

resource "aws_ecr_repository" "services" {
  for_each = local.services

  name                 = "${local.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
  }
}

resource "aws_ecr_lifecycle_policy" "services" {
  for_each = local.services

  repository = aws_ecr_repository.services[each.key].name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the newest 30 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 30
      }
      action = { type = "expire" }
    }]
  })
}

# ---------------------------------------------------------------------------
# Roles: one that starts a task, and one that the application itself has
# ---------------------------------------------------------------------------

data "aws_iam_policy_document" "tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

# ECS uses this one to pull the image, write the logs and fetch the secret.
resource "aws_iam_role" "start" {
  for_each = local.services

  name               = "${local.name}-${each.key}-start"
  assume_role_policy = data.aws_iam_policy_document.tasks_assume.json
}

# Signing in to ECR has no resource to name, so that action carries a star.
# trivy:ignore:AWS-0057
data "aws_iam_policy_document" "start" {
  for_each = local.services

  statement {
    sid       = "SignInToEcr"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid = "PullItsOwnImage"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:GetDownloadUrlForLayer",
    ]
    resources = [aws_ecr_repository.services[each.key].arn]
  }

  statement {
    sid       = "ItsOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.services[each.key].arn}:*"]
  }

  dynamic "statement" {
    for_each = contains(keys(var.secret_arns), each.key) ? [var.secret_arns[each.key]] : []

    content {
      sid       = "ItsOwnSecret"
      actions   = ["secretsmanager:GetSecretValue"]
      resources = [statement.value]
    }
  }
}

# trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "start" {
  for_each = local.services

  name   = "start-the-task"
  role   = aws_iam_role.start[each.key].id
  policy = data.aws_iam_policy_document.start[each.key].json
}

# Your application acts with this one. It may do nothing yet. Give each role
# only what its own application calls, such as one table or one queue.
resource "aws_iam_role" "task" {
  for_each = local.services

  name               = "${local.name}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.tasks_assume.json
}

# ---------------------------------------------------------------------------
# Amazon ECS on AWS Fargate
# ---------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "services" {
  #checkov:skip=CKV_AWS_158:CloudWatch Logs encrypts every log with a key of its own. A key of yours costs money and adds a way to lose the logs.
  #checkov:skip=CKV_AWS_338:Thirty days are enough to find a fault. Keep them longer when a rule asks you for a year.
  for_each = local.services

  name              = "/ecs/${local.name}/${each.key}"
  retention_in_days = 30
}

# The names that tasks call each other by.
resource "aws_service_discovery_http_namespace" "main" {
  name        = local.name
  description = "Names of the services, for Service Connect"
}

resource "aws_ecs_cluster" "main" {
  #checkov:skip=CKV_AWS_65:ECS measures CPU and memory of each service for free, and scaling uses that. Container Insights adds numbers for each task and is billed by the metric.
  name = local.name

  service_connect_defaults {
    namespace = aws_service_discovery_http_namespace.main.arn
  }
}

# The images are for Arm, which costs less than x86 on Fargate. Service Connect
# adds a small proxy to each task, and about half of the CPU here is for it.
resource "aws_ecs_task_definition" "services" {
  for_each = local.running

  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.start[each.key].arn
  task_role_arn            = aws_iam_role.task[each.key].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name                   = "app"
    image                  = "${aws_ecr_repository.services[each.key].repository_url}@${var.image_digests[each.key]}"
    essential              = true
    user                   = "10001"
    readonlyRootFilesystem = true
    environment            = local.environment[each.key]
    secrets                = [for name, arn in var.secret_arns : { name = "APP_SECRET", valueFrom = arn } if name == each.key]

    portMappings = [{
      name          = "http"
      containerPort = local.port
      protocol      = "tcp"
      appProtocol   = "http"
    }]

    # Runs inside the container, so the image has to bring wget.
    healthCheck = {
      command     = ["CMD-SHELL", "wget -q -O /dev/null http://localhost:${local.port}${var.health_check_path} || exit 1"]
      interval    = 15
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.services[each.key].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "app"
      }
    }
  }])
}

resource "aws_ecs_service" "stock" {
  count = var.image_digests == null ? 0 : 1

  name                               = "stock"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.services["stock"].arn
  launch_type                        = "FARGATE"
  desired_count                      = var.min_tasks
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  availability_zone_rebalancing      = "ENABLED"
  propagate_tags                     = "SERVICE"

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.tasks["stock"].id]
    assign_public_ip = false
  }

  # New tasks that do not start put the old version back.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  # Other tasks in the namespace now reach it at http://stock:8080.
  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.main.arn

    service {
      port_name      = "http"
      discovery_name = "stock"

      client_alias {
        dns_name = "stock"
        port     = local.port
      }
    }

    log_configuration {
      log_driver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.services["stock"].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "proxy"
      }
    }
  }

  # Scaling changes the number of tasks. Terraform must not put it back.
  lifecycle {
    ignore_changes = [desired_count]
  }

  depends_on = [
    aws_iam_role_policy.start,
    aws_vpc_endpoint.interface,
    aws_vpc_endpoint.s3,
  ]
}

# A task knows only the names that were there when it started, so the service
# that calls comes after the one that answers.
resource "aws_ecs_service" "orders" {
  count = var.image_digests == null ? 0 : 1

  name                               = "orders"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.services["orders"].arn
  launch_type                        = "FARGATE"
  desired_count                      = var.min_tasks
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  availability_zone_rebalancing      = "ENABLED"
  propagate_tags                     = "SERVICE"
  health_check_grace_period_seconds  = 60

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.tasks["orders"].id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.orders.arn
    container_name   = "app"
    container_port   = local.port
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  # It only calls, so it registers no name of its own.
  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.main.arn

    log_configuration {
      log_driver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.services["orders"].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "proxy"
      }
    }
  }

  lifecycle {
    ignore_changes = [desired_count]
  }

  depends_on = [
    aws_ecs_service.stock,
    aws_iam_role_policy.start,
    aws_lb_listener.https,
    aws_vpc_endpoint.interface,
    aws_vpc_endpoint.s3,
  ]
}

# ---------------------------------------------------------------------------
# Application Load Balancer: HTTPS from the users to the orders tasks
# ---------------------------------------------------------------------------

# Users come from the internet, so the load balancer has a public address.
# trivy:ignore:AWS-0053
resource "aws_lb" "main" {
  #checkov:skip=CKV_AWS_91:Access logs need a bucket with a policy of its own, which is not in this design. Turn them on when you must know who called.
  #checkov:skip=CKV2_AWS_28:A web application firewall is not in this design. Put AWS WAF in front before you open the site to everyone.
  name                       = local.name
  load_balancer_type         = "application"
  internal                   = false
  security_groups            = [aws_security_group.load_balancer.id]
  subnets                    = aws_subnet.public[*].id
  drop_invalid_header_fields = true
  enable_deletion_protection = true

  depends_on = [aws_route.public_internet]
}

# HTTPS ends at the load balancer. The last step to the task is plain HTTP
# inside the network. To encrypt it too, give the application a certificate and
# change the protocol.
resource "aws_lb_target_group" "orders" {
  name                 = local.name
  vpc_id               = aws_vpc.main.id
  target_type          = "ip"
  protocol             = "HTTP"
  port                 = local.port
  deregistration_delay = 60

  health_check {
    path                = var.health_check_path
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

# There is no listener on port 80, so nobody can reach the site without TLS.
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09"
  certificate_arn   = var.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.orders.arn
  }
}

# ---------------------------------------------------------------------------
# Application Auto Scaling: more tasks when it gets busy, fewer when it is not
# ---------------------------------------------------------------------------

resource "aws_appautoscaling_target" "services" {
  for_each = local.running

  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${each.key}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.min_tasks
  max_capacity       = var.max_tasks

  depends_on = [aws_ecs_service.orders, aws_ecs_service.stock]
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each = local.running

  name               = "${each.key}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.services[each.key].service_namespace
  resource_id        = aws_appautoscaling_target.services[each.key].resource_id
  scalable_dimension = aws_appautoscaling_target.services[each.key].scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "memory" {
  for_each = local.running

  name               = "${each.key}-memory"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.services[each.key].service_namespace
  resource_id        = aws_appautoscaling_target.services[each.key].resource_id
  scalable_dimension = aws_appautoscaling_target.services[each.key].scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value = 75

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
  }
}

# Only the orders service has a load balancer that counts its requests. The
# target is 600 a minute for each task. Set it from a load test of your own.
resource "aws_appautoscaling_policy" "requests" {
  count = var.image_digests == null ? 0 : 1

  name               = "orders-requests"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.services["orders"].service_namespace
  resource_id        = aws_appautoscaling_target.services["orders"].resource_id
  scalable_dimension = aws_appautoscaling_target.services["orders"].scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value = 600

    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.main.arn_suffix}/${aws_lb_target_group.orders.arn_suffix}"
    }
  }
}

# ---------------------------------------------------------------------------
# A budget that speaks up. It does not stop anything from running.
# ---------------------------------------------------------------------------

# It counts everything in the account, so it fits an account that holds only
# this. In a shared one, add a cost_filter on the tag Design.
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

output "repository_urls" {
  description = "Your pipeline pushes the image of each service here, before the second apply."
  value       = { for name, repository in aws_ecr_repository.services : name => repository.repository_url }
}

output "load_balancer_name" {
  description = "Point your domain at this name, with an alias record in Route 53 or a CNAME record elsewhere."
  value       = aws_lb.main.dns_name
}

output "task_role_names" {
  description = "Give each application its rights by adding a policy to its own role."
  value       = { for name, role in aws_iam_role.task : name => role.name }
}
