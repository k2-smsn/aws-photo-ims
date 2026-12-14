# INPUTS
# Set the values without defaults in `terraform.tfvars`, which is git-ignored. `terraform.tfvars.example` lists
# them.

variable "project" {
  description = "Name prefix for every resource."
  type        = string
  default     = "photo-ims"
}

variable "region" {
  description = "AWS region for all regional resources."
  type        = string
  default     = "ap-southeast-2"
}

variable "aws_profile" {
  description = "AWS CLI profile Terraform uses."
  type        = string
  default     = "photo-ims-cli"
}

variable "budget_email" {
  description = "Address that receives the monthly budget alerts."
  type        = string
}

variable "monthly_budget_usd" {
  description = "Monthly cost budget in US dollars."
  type        = number
  default     = 20
}

variable "ses_sender_email" {
  description = "Address the app sends email from; SES emails it a verification link."
  type        = string
}

variable "paymongo_refunds_enabled" {
  description = "Send refunds of online payments to PayMongo; when false they are recorded as simulated test refunds."
  type        = bool
  default     = true
}

variable "db_instance_class" {
  description = "RDS instance size."
  type        = string
  default     = "db.t4g.micro"
}

variable "ec2_instance_type" {
  description = "EC2 instance size for the API."
  type        = string
  default     = "t3.small"
}

variable "db_backup_retention_days" {
  description = "Days of RDS automated backups. AWS free plan accounts allow at most 1; raise to 7 on a paid plan."
  type        = number
  default     = 1
}

variable "rds_deletion_protection" {
  description = "Keeps RDS from being deleted. Set to false and apply before `terraform destroy`."
  type        = bool
  default     = true
}

variable "git_repo_ssh_url" {
  description = "SSH URL of the private repository the EC2 instance deploys from, such as git@github.com:owner/photo-ims.git."
  type        = string
  default     = ""
}

variable "node_version" {
  description = "Node.js release installed on the API instance."
  type        = string
  default     = "24.18.0"
}
