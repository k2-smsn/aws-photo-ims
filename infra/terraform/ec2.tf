# API INSTANCE
# One Amazon Linux 2023 instance runs the API under PM2 behind Nginx. The bootstrap script installs the tools;
# `infra/scripts/deploy-backend.sh` puts the code on it later through Systems Manager, so the instance never needs
# SSH.

data "aws_ssm_parameter" "al2023_ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "api" {
  ami                         = data.aws_ssm_parameter.al2023_ami.value
  instance_type               = var.ec2_instance_type
  subnet_id                   = data.aws_subnets.default.ids[0]
  vpc_security_group_ids      = [aws_security_group.api.id]
  iam_instance_profile        = aws_iam_instance_profile.api.name
  associate_public_ip_address = true
  user_data_replace_on_change = false
  user_data = templatefile("${path.module}/../ec2/bootstrap.sh", {
    node_version = var.node_version
  })

  metadata_options {
    http_tokens   = "required"
    http_endpoint = "enabled"
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
  }

  tags = {
    Name = "${var.project}-api"
  }

  # The bootstrap script runs only at first boot, and changing it on a running instance would stop and start it.
  # Later changes reach the running instance through Run Command instead.
  lifecycle {
    ignore_changes = [ami, user_data]
  }
}

resource "aws_eip" "api" {
  instance = aws_instance.api.id
  domain   = "vpc"
}
