# Deployment on AWS

The whole stack is Terraform in `infra/terraform/`. The examples use the AWS CLI profile `photo-ims-cli`; use any
profile with rights to create the resources below. State stays in that folder and is git-ignored, as is
`terraform.tfvars`. The architecture diagram is in [architecture.md](architecture.md).

## Region

Everything runs in **ap-southeast-2 (Sydney)**, the default of `var.region`. The account this was built in only
allows that region through a service control policy; any region with the services below works.

## Before the first apply

1. Copy `infra/terraform/terraform.tfvars.example` to `terraform.tfvars` and fill in the budget email, the SES sender
   address and the SSH address of the GitHub repository the instance deploys from.
2. All local checks pass: `npm test`, `npm run e2e`, `npm run lint`, `npm run typecheck`.

## Apply

```sh
export AWS_PROFILE=photo-ims-cli
terraform -chdir=infra/terraform init
terraform -chdir=infra/terraform plan
terraform -chdir=infra/terraform apply
```

RDS takes about ten minutes and CloudFront about five. Then:

1. **Budget**: AWS emails the budget address once; nothing to confirm.
2. **SES**: open the verification email sent to the sender address and click the link. While SES is in the sandbox,
   verify each test recipient too:
   `aws ses verify-email-identity --region ap-southeast-2 --email-address someone@example.com`.
3. **Deploy key**: `terraform -chdir=infra/terraform output -raw deploy_public_key`, then in GitHub open the
   repository, Settings, Deploy keys, Add key (read-only).
4. **PayMongo** (test mode): store the test secret key from Developers, API keys. In Git Bash prefix the command
   with `MSYS_NO_PATHCONV=1`, or Git Bash turns `/photo-ims/...` into a Windows path.

   ```sh
   aws ssm put-parameter --region ap-southeast-2 --overwrite --name /photo-ims/env/PAYMONGO_SECRET_KEY --value sk_test_...
   ```

   The dashboard may have no webhook page; the webhook is then created through the API. Its reply holds the
   signing secret (`data.attributes.secret_key`, `whsk_...`), which goes in SSM the same way:

   ```sh
   curl -u sk_test_...: https://api.paymongo.com/v1/webhooks -H "Content-Type: application/json" \
     -d '{"data":{"attributes":{"url":"<paymongo_webhook_url output>","events":["checkout_session.payment.paid"]}}}'
   aws ssm put-parameter --region ap-southeast-2 --overwrite --name /photo-ims/env/PAYMONGO_WEBHOOK_SECRET --value whsk_...
   ```

## Deploy

From the repository root, after pushing `main`:

```sh
bash infra/scripts/deploy-backend.sh    # pull on EC2, write .env from SSM, build, load schema, API user, PM2 reload
bash infra/scripts/deploy-frontend.sh   # build, upload to S3, invalidate CloudFront
```

The first backend deploy loads `schema.sql` and `seed.sql` into the empty RDS database (`npm run db:init` refuses a
database that already has tables). Create the first admin from a Session Manager shell:

```sh
aws ssm start-session --region ap-southeast-2 --target "$(terraform -chdir=infra/terraform output -raw api_instance_id)"
sudo -iu photoims
cd /opt/photo-ims/app/backend && npm run seed:admin -- --email admin@example.com --password '<a strong password>'
```

Session Manager needs the Session Manager plugin for the AWS CLI on the machine you run it from.

### Database users

The API connects as `photo_ims_app`, which may SELECT, INSERT and UPDATE in `photo_ims` and DELETE only from
`ROLE_PERMISSIONS` (removing a permission from a role). It cannot drop or alter tables, delete business records or
the audit log, or manage users, so a flaw in the API cannot be used for any of that. The rights are listed in
`backend/scripts/app-user-grants.ts`, and a backend test fails if the API deletes from any other table.

The RDS master login lives under `/photo-ims/db-admin/` in SSM, outside the API's environment. Each deploy writes it
to `backend/.env.admin` only while `npm run db:init` and `npm run db:app-user` run, then removes it.
`db:app-user` creates the API user if needed, sets its password from SSM, and grants its rights again, so they
always match the code.

Later deploys print a `db:init` refusal (the database already has its tables); that is expected. After each
deploy, the read-only smoke test checks the site, the app routes and the health check:

```sh
npm run test:aws -w e2e      # reads the URL from E2E_AWS_URL or the Terraform output site_url
```

## What Terraform creates

| Piece | Setting |
|---|---|
| Budget | USD 20 a month; email at 80% forecast and 100% actual |
| RDS for MySQL 8.4 | `db.t4g.micro`, 20 GB gp3, single-AZ, private, encrypted, TLS required, 1 day of backups (free plan limit, `db_backup_retention_days`), deletion protection |
| S3 | frontend bucket read only by CloudFront (Origin Access Control); media bucket private, CORS for PUT and GET from the site, lifecycle rules that remove uploads still tagged `upload=pending` after two days and unfinished multipart uploads after one |
| EC2 | Amazon Linux 2023 `t3.small`, Elastic IP, Nginx to Node on port 3000 under PM2, HTTP only from CloudFront's origin-facing prefix list, Nginx refuses requests without the origin secret, no SSH |
| IAM | instance role: S3 get, put, tag and list on the media bucket, `ses:SendEmail` only from the sender address, SSM parameters under `/photo-ims/`, Session Manager core |
| SSM | `/photo-ims/env/*` becomes the API's environment on deploy (secrets as SecureString), including the API's own database login and `PAYMONGO_REFUNDS_ENABLED` from `paymongo_refunds_enabled` (default true, so refunds go to PayMongo test mode); the RDS master login under `/photo-ims/db-admin/`; deploy key and repository address under `/photo-ims/deploy/`; the CloudFront origin secret at `/photo-ims/origin/verify-header` |
| SES | sender identity |
| CloudFront | default to the frontend bucket with app routes rewritten to `index.html` and a security headers policy (HSTS, nosniff, frame DENY, referrer policy, a CSP that allows only the site and the media bucket, a Permissions-Policy and Cross-Origin-Opener-Policy); `/api/catalog/*` to EC2 cached for up to a minute without cookies; `/api/*` to EC2, uncached, cookies and query strings forwarded, with a one-minute keep-alive to the origin; every request to EC2 carries the `X-Origin-Verify` secret, which replaces any header of that name a visitor sends |

The API trusts two proxy hops for the client address (CloudFront, then Nginx), set by `TRUST_PROXY_HOPS`. Nginx
hides its version (`server_tokens off`). The bootstrap script runs only at first boot, and Terraform ignores later
changes to it, because changing it would stop and start the instance; apply such changes to the running instance
with Run Command.

### Origin secret

CloudFront's origin-facing addresses are shared by every CloudFront distribution, so the security group alone would
let someone else's distribution reach the API. Terraform generates a random value (`random_password.origin_verify`),
stores it in Parameter Store and adds it to every request CloudFront sends to EC2 as `X-Origin-Verify`. Each
deploy rewrites the Nginx config from `infra/ec2/deploy.sh`: requests without the right value get 403, and the
header is removed before the request reaches Node. A config that fails `nginx -t` is rolled back. The webhook,
Session Manager and Run Command are unaffected: PayMongo calls through CloudFront, and Systems Manager does not
use Nginx. The value is still sent over the plain HTTP hop (see Known limitations in the README).

To check it, `curl http://localhost/api/health` on the instance answers 403, and 200 with the header.

To change the value, which causes up to about five minutes of 403s while CloudFront updates:

```sh
terraform -chdir=infra/terraform apply -replace=random_password.origin_verify
bash infra/scripts/deploy-backend.sh
```

## Cost and teardown

Roughly USD 30 to 40 a month if left running, less within the free tier. To remove everything:

1. Set `rds_deletion_protection = false` in `terraform.tfvars` and run `terraform apply`.
2. Empty both buckets: `aws s3 rm s3://<bucket> --recursive` for the frontend and media buckets.
3. `terraform -chdir=infra/terraform destroy`. RDS leaves a final snapshot named `photo-ims-db-final`; delete it in
   the RDS console when it is no longer wanted.
