#!/bin/bash
# DEPLOY THE API ON THE INSTANCE
# Runs as root through Systems Manager. It fetches the deploy key and the repository address from Parameter Store,
# clones or updates the code, writes `backend/.env` from the parameters under `/photo-ims/env/`, builds, loads the
# schema into an empty database, makes sure the API's own database user has its rights, reloads the API under
# PM2, and writes the Nginx config that admits only this site's CloudFront distribution. The master database login
# is written to `backend/.env.admin` only while those two steps run.
set -euo pipefail

PROJECT=photo-ims
APP_DIR=/opt/photo-ims/app
REGION=$(TOKEN=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60") \
  && curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/placement/region)
export AWS_DEFAULT_REGION=$REGION

as_app() { sudo -u photoims -H env PATH="/usr/local/bin:/usr/bin:/bin" "$@"; }

REPO=$(aws ssm get-parameter --name "/$PROJECT/deploy/git-repo" --query Parameter.Value --output text)
if [ "$REPO" = "not-set" ]; then
  echo "Set git_repo_ssh_url in terraform.tfvars and apply first" >&2
  exit 1
fi

install -d -m 700 -o photoims -g photoims /home/photoims/.ssh
aws ssm get-parameter --name "/$PROJECT/deploy/ssh-private-key" --with-decryption --query Parameter.Value --output text \
  > /home/photoims/.ssh/deploy_key
chmod 600 /home/photoims/.ssh/deploy_key
chown photoims:photoims /home/photoims/.ssh/deploy_key
ssh-keyscan -t ed25519 github.com > /home/photoims/.ssh/known_hosts 2>/dev/null
chown photoims:photoims /home/photoims/.ssh/known_hosts
export GIT_SSH_COMMAND="ssh -i /home/photoims/.ssh/deploy_key -o IdentitiesOnly=yes"

if [ -d "$APP_DIR/.git" ]; then
  as_app env GIT_SSH_COMMAND="$GIT_SSH_COMMAND" git -C "$APP_DIR" pull --ff-only
else
  as_app env GIT_SSH_COMMAND="$GIT_SSH_COMMAND" git clone "$REPO" "$APP_DIR"
fi

ENV_FILE=$APP_DIR/backend/.env
aws ssm get-parameters-by-path --path "/$PROJECT/env/" --with-decryption --recursive \
  --query "Parameters[].[Name,Value]" --output text \
  | while IFS=$'\t' read -r name value; do printf '%s="%s"\n' "$(basename "$name")" "$value"; done > "$ENV_FILE.new"
if grep -q '="CHANGE_ME"' "$ENV_FILE.new"; then
  rm "$ENV_FILE.new"
  echo "Set the PayMongo parameters in Parameter Store before deploying" >&2
  exit 1
fi
install -m 600 -o photoims -g photoims "$ENV_FILE.new" "$ENV_FILE"
rm "$ENV_FILE.new"

ADMIN_FILE=$APP_DIR/backend/.env.admin
trap 'rm -f "$ADMIN_FILE" "$ADMIN_FILE.new"' EXIT
install -m 600 /dev/null "$ADMIN_FILE.new"
aws ssm get-parameters-by-path --path "/$PROJECT/db-admin/" --with-decryption \
  --query "Parameters[].[Name,Value]" --output text \
  | while IFS=$'\t' read -r name value; do printf '%s="%s"\n' "$(basename "$name")" "$value"; done > "$ADMIN_FILE.new"
install -m 600 -o photoims -g photoims "$ADMIN_FILE.new" "$ADMIN_FILE"
rm "$ADMIN_FILE.new"

cd "$APP_DIR"
as_app npm ci --workspace backend --include-workspace-root
as_app npm run build --workspace backend
cd backend
as_app npm run db:init || echo "Database already has its tables"
as_app npm run db:app-user
rm -f "$ADMIN_FILE"
if as_app pm2 describe photo-ims-api >/dev/null 2>&1; then
  as_app pm2 reload photo-ims-api --update-env
else
  as_app pm2 start dist/src/server.js --name photo-ims-api
fi
as_app pm2 save

# NGINX
# Rewritten on each deploy, because the bootstrap script runs only at first boot. Only requests that carry the
# distribution's `X-Origin-Verify` value reach the API; any other request, such as one from another CloudFront
# distribution aimed at this instance, gets 403. The value sits in a file only root can read and is removed before
# the request reaches the API. If the new config fails `nginx -t`, the previous one is put back and the running
# Nginx is left as it was.
ORIGIN_SECRET=$(aws ssm get-parameter --name "/$PROJECT/origin/verify-header" --with-decryption \
  --query Parameter.Value --output text)
if ! [[ "$ORIGIN_SECRET" =~ ^[A-Za-z0-9]{32,}$ ]]; then
  echo "The origin secret in Parameter Store is missing or malformed; run terraform apply first" >&2
  exit 1
fi

SITE_CONF=/etc/nginx/conf.d/photo-ims.conf
ORIGIN_CONF=/etc/nginx/photo-ims-origin.conf
cp "$SITE_CONF" "$SITE_CONF.previous"
[ -f "$ORIGIN_CONF" ] && cp -p "$ORIGIN_CONF" "$ORIGIN_CONF.previous"

install -m 600 /dev/null "$ORIGIN_CONF"
cat > "$ORIGIN_CONF" <<NGINX
if (\$http_x_origin_verify != "$ORIGIN_SECRET") {
  return 403;
}
NGINX
cat > "$SITE_CONF" <<'NGINX'
server_tokens off;

server {
  listen 80 default_server;
  server_name _;
  client_max_body_size 2m;
  include /etc/nginx/photo-ims-origin.conf;

  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Origin-Verify "";
    proxy_read_timeout 60s;
  }

  location / {
    return 404;
  }
}
NGINX

if ! nginx -t; then
  cp "$SITE_CONF.previous" "$SITE_CONF"
  if [ -f "$ORIGIN_CONF.previous" ]; then cp -p "$ORIGIN_CONF.previous" "$ORIGIN_CONF"; else rm -f "$ORIGIN_CONF"; fi
  echo "The new Nginx config failed its test; the previous one is back in place" >&2
  exit 1
fi
systemctl reload nginx
rm -f "$SITE_CONF.previous" "$ORIGIN_CONF.previous"
echo "Nginx accepts API requests from this site's CloudFront distribution only"
