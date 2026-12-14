# PARAMETERS
# Everything under `/photo-ims/env/` becomes the API's environment on each deploy. Secrets are SecureString. The
# two PayMongo secrets start as `CHANGE_ME` and are set from the PayMongo dashboard with
# `aws ssm put-parameter --overwrite`; Terraform then leaves their values alone. The deploy refuses to start the
# API while either still reads `CHANGE_ME`.

resource "random_password" "jwt" {
  length  = 48
  special = false
}

resource "tls_private_key" "deploy" {
  algorithm = "ED25519"
}

locals {
  app_url = "https://${aws_cloudfront_distribution.site.domain_name}"

  plain_env = {
    NODE_ENV         = "production"
    PORT             = "3000"
    APP_URL          = local.app_url
    TRUST_PROXY_HOPS = "2"
    DB_HOST          = aws_db_instance.main.address
    DB_PORT          = tostring(aws_db_instance.main.port)
    DB_USER          = aws_db_instance.main.username
    DB_NAME          = aws_db_instance.main.db_name
    DB_SSL           = "verify"
    DB_SSL_CA        = "/etc/photo-ims/rds-ca.pem"
    EMAIL_DRIVER     = "ses"
    EMAIL_FROM       = "Photography Studio <${var.ses_sender_email}>"
    AWS_REGION       = var.region
    STORAGE_DRIVER   = "s3"
    S3_BUCKET        = aws_s3_bucket.media.bucket

    PAYMONGO_REFUNDS_ENABLED = tostring(var.paymongo_refunds_enabled)
  }

  secret_env = {
    DB_PASSWORD = random_password.db.result
    JWT_SECRET  = random_password.jwt.result
  }
}

resource "aws_ssm_parameter" "plain_env" {
  for_each = local.plain_env
  name     = "/${var.project}/env/${each.key}"
  type     = "String"
  value    = each.value
}

resource "aws_ssm_parameter" "secret_env" {
  for_each = local.secret_env
  name     = "/${var.project}/env/${each.key}"
  type     = "SecureString"
  value    = each.value
}

resource "aws_ssm_parameter" "paymongo" {
  for_each = toset(["PAYMONGO_SECRET_KEY", "PAYMONGO_WEBHOOK_SECRET"])
  name     = "/${var.project}/env/${each.key}"
  type     = "SecureString"
  value    = "CHANGE_ME"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "deploy_key" {
  name  = "/${var.project}/deploy/ssh-private-key"
  type  = "SecureString"
  value = tls_private_key.deploy.private_key_openssh
}

resource "aws_ssm_parameter" "git_repo" {
  name  = "/${var.project}/deploy/git-repo"
  type  = "String"
  value = var.git_repo_ssh_url == "" ? "not-set" : var.git_repo_ssh_url
}
