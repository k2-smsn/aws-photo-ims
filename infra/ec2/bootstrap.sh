#!/bin/bash
# FIRST BOOT OF THE API INSTANCE
# Terraform passes this file as user data and fills in the Node.js version. It installs Node.js, PM2, Nginx and
# git, downloads the RDS certificate bundle, and creates the `photoims` user that runs the API. The code arrives
# later through `infra/scripts/deploy-backend.sh`.
set -euo pipefail

dnf install -y nginx git tar xz

NODE_DIR=/opt/node-v${node_version}
if [ ! -d "$NODE_DIR" ]; then
  curl -fsSL "https://nodejs.org/dist/v${node_version}/node-v${node_version}-linux-x64.tar.xz" -o /tmp/node.tar.xz
  mkdir -p "$NODE_DIR"
  tar -xJf /tmp/node.tar.xz -C "$NODE_DIR" --strip-components=1
  rm /tmp/node.tar.xz
fi
for tool in node npm npx; do ln -sf "$NODE_DIR/bin/$tool" "/usr/local/bin/$tool"; done
npm install -g pm2
ln -sf "$NODE_DIR/bin/pm2" /usr/local/bin/pm2

id photoims >/dev/null 2>&1 || useradd --create-home --shell /bin/bash photoims
mkdir -p /opt/photo-ims /etc/photo-ims
chown photoims:photoims /opt/photo-ims
curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o /etc/photo-ims/rds-ca.pem
chmod 644 /etc/photo-ims/rds-ca.pem

# Nginx passes requests to the API on port 3000. Files go straight to S3 through presigned URLs, so bodies stay
# small here. Nginx leaves its version out of headers and error pages. The first deploy replaces this config with
# one that also refuses requests without the CloudFront origin secret.
cat > /etc/nginx/conf.d/photo-ims.conf <<'NGINX'
server_tokens off;

server {
  listen 80 default_server;
  server_name _;
  client_max_body_size 2m;

  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 60s;
  }

  location / {
    return 404;
  }
}
NGINX
sed -i 's/^\(\s*\)listen\s*80;/\1listen 8080;/; s/^\(\s*\)listen\s*\[::\]:80;/\1listen [::]:8080;/' /etc/nginx/nginx.conf
systemctl enable --now nginx

# PM2 starts again with the saved API process after a reboot.
env PATH="$PATH:/usr/local/bin" pm2 startup systemd -u photoims --hp /home/photoims
