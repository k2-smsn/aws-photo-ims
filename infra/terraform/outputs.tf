# OUTPUTS
# What the deploy scripts and the runbook need after `terraform apply`.

output "site_url" {
  value = local.app_url
}

output "paymongo_webhook_url" {
  value = "${local.app_url}/api/webhooks/paymongo"
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.site.id
}

output "frontend_bucket" {
  value = aws_s3_bucket.frontend.bucket
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "api_instance_id" {
  value = aws_instance.api.id
}

output "rds_endpoint" {
  value = aws_db_instance.main.address
}

output "deploy_public_key" {
  description = "Add this in GitHub as a read-only deploy key of the repository."
  value       = tls_private_key.deploy.public_key_openssh
}

output "region" {
  value = var.region
}
