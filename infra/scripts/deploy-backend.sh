#!/bin/bash
# DEPLOY THE API
# Sends `infra/ec2/deploy.sh` to the API instance through Systems Manager Run Command and prints its output. Run
# from the repository root after pushing to the private repository.
set -euo pipefail

export AWS_PROFILE=${AWS_PROFILE:-photo-ims-cli}
TF="terraform -chdir=infra/terraform"
INSTANCE=$($TF output -raw api_instance_id)
REGION=$($TF output -raw region)
SCRIPT=$(base64 -w0 infra/ec2/deploy.sh)

COMMAND_ID=$(aws ssm send-command --region "$REGION" --instance-ids "$INSTANCE" \
  --document-name AWS-RunShellScript --comment "photo-ims deploy" \
  --parameters "{\"commands\":[\"echo $SCRIPT | base64 -d > /root/deploy.sh\",\"bash /root/deploy.sh\"],\"executionTimeout\":[\"1800\"]}" \
  --query Command.CommandId --output text)
echo "Deploy started: $COMMAND_ID"
aws ssm wait command-executed --region "$REGION" --command-id "$COMMAND_ID" --instance-id "$INSTANCE" || true
aws ssm get-command-invocation --region "$REGION" --command-id "$COMMAND_ID" --instance-id "$INSTANCE" \
  --query "[Status,StandardOutputContent,StandardErrorContent]" --output text
