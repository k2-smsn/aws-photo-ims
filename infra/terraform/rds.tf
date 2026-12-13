# DATABASE
# RDS for MySQL 8.4, private and encrypted, keeping automated backups for db_backup_retention_days. The parameter
# group requires TLS and keeps the server in UTC, which the app also sets on every connection.

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = "${var.project}-db"
  subnet_ids = data.aws_subnets.default.ids
}

resource "aws_db_parameter_group" "mysql84" {
  name   = "${var.project}-mysql84"
  family = "mysql8.4"

  parameter {
    name  = "require_secure_transport"
    value = "1"
  }

  parameter {
    name  = "time_zone"
    value = "UTC"
  }
}

resource "aws_db_instance" "main" {
  identifier                 = "${var.project}-db"
  engine                     = "mysql"
  engine_version             = "8.4"
  instance_class             = var.db_instance_class
  allocated_storage          = 20
  storage_type               = "gp3"
  storage_encrypted          = true
  db_name                    = "photo_ims"
  username                   = "photo_ims_admin"
  password                   = random_password.db.result
  db_subnet_group_name       = aws_db_subnet_group.main.name
  parameter_group_name       = aws_db_parameter_group.mysql84.name
  vpc_security_group_ids     = [aws_security_group.db.id]
  publicly_accessible        = false
  multi_az                   = false
  backup_retention_period    = var.db_backup_retention_days
  deletion_protection        = var.rds_deletion_protection
  skip_final_snapshot        = false
  final_snapshot_identifier  = "${var.project}-db-final"
  auto_minor_version_upgrade = true
  apply_immediately          = true
}
