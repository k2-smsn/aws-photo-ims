#!/bin/bash
# DEPLOY THE FRONTEND
# Builds the React app, uploads it to the frontend bucket and clears the CloudFront cache. Hashed assets are cached
# for a year; `index.html` is never cached, so a new deploy shows at once. Run from the repository root.
set -euo pipefail

export AWS_PROFILE=${AWS_PROFILE:-photo-ims-cli}
TF="terraform -chdir=infra/terraform"
BUCKET=$($TF output -raw frontend_bucket)
DISTRIBUTION=$($TF output -raw cloudfront_distribution_id)

npm run build --workspace frontend
aws s3 sync frontend/dist "s3://$BUCKET" --delete --exclude index.html --cache-control "public,max-age=31536000,immutable"
aws s3 cp frontend/dist/index.html "s3://$BUCKET/index.html" --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION" --paths "/*" --query Invalidation.Id --output text
