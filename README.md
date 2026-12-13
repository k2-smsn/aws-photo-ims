# Photography Service IMS

Information management system for a photography business: service catalog, bookings, quotations, invoices,
online and cash payments, an employee job pool, deliveries, cancellations, refunds and support.

Backend: Node.js 24, Express and TypeScript with raw SQL through `mysql2`. Frontend: React, Vite, React Router
and Tailwind CSS. Database: MySQL 8.4 (Amazon RDS in production).

The database design is in `docs/ERD_SPEC_v2.md`; the build plan is in `docs/PROJECT_PLAN.md`.

## Requirements

- Node.js 24 LTS and npm 11
- MySQL 8.4, either the portable Windows server below or Docker

## Local MySQL without Docker (Windows)

The portable MySQL 8.4 ZIP lives outside the repository in `C:\webDev\tools\mysql`.

First-time setup:

1. Download the MySQL 8.4 LTS "Windows (x86, 64-bit), ZIP Archive" and extract it so that
   `C:\webDev\tools\mysql\bin\mysqld.exe` exists.
2. Create `C:\webDev\tools\mysql\my.ini`:

   ```ini
   [mysqld]
   basedir=C:/webDev/tools/mysql
   datadir=C:/webDev/tools/mysql/data
   port=3306
   bind-address=127.0.0.1
   character-set-server=utf8mb4
   collation-server=utf8mb4_0900_ai_ci
   default-time-zone=+00:00
   lower_case_table_names=2
   log-error=C:/webDev/tools/mysql/mysqld.err
   ```

   `lower_case_table_names=2` keeps the UPPER_CASE table names as written, like RDS on Linux. It can only be set
   before the data folder is created.
3. Initialize the data folder (root gets an empty password; the server only listens on 127.0.0.1):

   ```powershell
   C:\webDev\tools\mysql\bin\mysqld --defaults-file=C:\webDev\tools\mysql\my.ini --initialize-insecure --console
   ```
4. Start the server and create the application user:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\mysql-start.ps1
   C:\webDev\tools\mysql\bin\mysql -uroot -h127.0.0.1 -e "CREATE USER 'photo_ims'@'localhost' IDENTIFIED BY 'photo_ims_dev'; CREATE USER 'photo_ims'@'127.0.0.1' IDENTIFIED BY 'photo_ims_dev'; GRANT ALL ON photo_ims.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_test.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_e2e.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_e2e_demo.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1';"
   ```

Every day:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\mysql-start.ps1   # start
powershell -ExecutionPolicy Bypass -File scripts\mysql-stop.ps1    # clean shutdown
```

## Local MySQL with Docker

```sh
docker compose up -d
```

## Setup

```sh
npm install                      # installs both apps (npm workspaces)
cp backend/.env.example backend/.env
npm run db:reset -w backend      # recreates photo_ims and photo_ims_test from schema.sql and seed.sql
```

With MySQL 8.4 the first login of a user needs TLS. `DB_SSL=local` encrypts the connection to the local
server's own self-signed certificate. On RDS the setting is `verify` with `DB_SSL_CA` pointing to the RDS CA
bundle.

## Run

```sh
npm run dev -w backend     # API on http://localhost:3000
npm run dev -w frontend    # site on http://localhost:5173, forwards /api to the backend
```

## Accounts and demo data

```sh
npm run seed:admin -w backend -- --email admin@example.com --password '<a strong password>'
npm run seed:demo -w backend     # sample studio; run on a fresh database after db:reset
```

`seed:demo` creates a manager, two photographers and six customers (all on `@demo.example.com`, password
`DemoPass123`), a catalog, and bookings in every status: pending review, schedule proposed, quotation sent,
awaiting deposit with a cash ticket, expired, rejected, a job in the pool, claimed, in progress, in
post-processing, ready for delivery, three completed deals with feedback spread over the last three months, and a
cancellation with its refund. It goes through the real API with the local test checkout, so it needs
`PAYMONGO_SECRET_KEY` empty.

| Account | Role | Can |
|---|---|---|
| `maria.santos@demo.example.com` | Manager | review bookings, quote, release deliveries, refunds, dashboard, audit log |
| `paolo.reyes@demo.example.com`, `ana.cruz@demo.example.com` | Employee | job pool, own jobs, deliveries |
| `ella.garcia@demo.example.com` and five more | Customer | book, pay, download, cancel, support, feedback |
| the `seed:admin` account | Admin | accounts, roles, settings, full audit log |

Staff accounts made in the app get a set-password link by email; locally emails print in the API terminal.

## Environment variables

`backend/.env.example` lists every variable. The ones that matter most:

| Variable | Local | AWS |
|---|---|---|
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | local MySQL | RDS, from SSM |
| `DB_SSL`, `DB_SSL_CA` | `local` | `verify` with the RDS CA bundle |
| `JWT_SECRET` | any 32+ characters | random, from SSM |
| `APP_URL` | `http://localhost:5173` | the CloudFront URL |
| `EMAIL_DRIVER`, `EMAIL_FROM` | `console` | `ses` with the verified sender |
| `STORAGE_DRIVER`, `S3_BUCKET` | `local` (files in `backend/storage`) | `s3` with the media bucket |
| `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET` | empty for the test checkout | PayMongo test keys, from SSM |
| `PAYMONGO_REFUNDS_ENABLED` | `false` (refunds simulated) | `false` |
| `TRUST_PROXY_HOPS` | `1` (Vite proxy) | `2` (CloudFront and Nginx) |

Business settings (deposit percent, deadlines, link lifetimes, upload size) are in `SYSTEM_CONFIGURATIONS` and
change on the admin's Settings page.

## Payments locally

With `PAYMONGO_SECRET_KEY` empty in `backend/.env`, "Pay" opens a local test checkout page instead of PayMongo, and
its "Pay" button goes through the same webhook handler. To use PayMongo test mode, set `PAYMONGO_SECRET_KEY` (an
`sk_test_` key) and `PAYMONGO_WEBHOOK_SECRET` from the PayMongo dashboard. PayMongo cannot reach `localhost`, so after
paying, send the signed event yourself:

```sh
npm run simulate:webhook -w backend -- --payment <PaymentID>
```

Expiry checks (unpaid deposits, unused checkouts, quotations, schedule proposals) run every minute inside the API.

## Checks

```sh
npm test            # backend tests (Vitest and supertest against photo_ims_test)
npm run typecheck   # tsc in both apps
npm run lint        # ESLint
npm run format:check
npm run comments    # comment style checker
```

## Browser tests

`e2e/` holds Playwright tests that run `docs/MANUAL_CHECKLIST.md` in Firefox: one spec per part, plus a read-only check
of the deployed site.

```sh
npx playwright install firefox   # once: the Firefox build Playwright drives
npm run e2e                      # every part, about 15 minutes
npm test -w e2e -- tests/part05-payments.spec.ts   # one part
npm run report -w e2e            # the HTML report of the last run
npm run test:aws -w e2e          # read-only check of the CloudFront site
```

`npm run e2e` starts its own two API and Vite pairs and never touches the development database or the servers on
ports 3000 and 5173:

| Pair | API | Site | Database | Used by |
|---|---|---|---|---|
| main | 3210 | 5210 | `photo_ims_e2e`, empty catalog | Parts 0 to 11 |
| demo | 3211 | 5211 | `photo_ims_e2e_demo`, loaded by `seed:demo` | Part 12, the tour by role |

Each API recreates its database and admin (`admin@example.com`, `AdminPass123`) when it starts. It writes emails
as files (`EMAIL_DRIVER=file`) so the tests can open verification and reset links, uses the local test checkout
instead of PayMongo, and keeps uploads under `e2e/.run/`. The MySQL user needs the grants for the two databases
shown in the setup above. Two checks wait for the one-minute scheduler (deposit expiry and download link expiry),
so a full run takes a while. `E2E_REUSE=1` keeps using test servers that are already running, which helps while
writing tests; the demo tour changes its data, so restart the demo API before running it again.

`npm run test:aws -w e2e` reads the site address from `E2E_AWS_URL` or from the Terraform output `site_url`. It
only reads pages and the health check; the full journey with a PayMongo test card stays in the manual checklist.

## Deployment

AWS (RDS for MySQL, EC2, S3, CloudFront, SES, SSM Parameter Store) is Terraform in `infra/terraform/`. The runbook,
with the manual steps and teardown, is `infra/AWS_SETUP.md`:

```sh
terraform -chdir=infra/terraform apply      # AWS_PROFILE=photo-ims-cli
bash infra/scripts/deploy-backend.sh
bash infra/scripts/deploy-frontend.sh
```

## Known limitations

- CloudFront to EC2 traffic is plain HTTP inside AWS; production would add a domain with TLS on the origin or a
  load balancer.
- One EC2 instance and single-AZ RDS, so no automatic failover. It scales by adding a load balancer, more
  instances and Multi-AZ RDS without database changes.
- PayMongo refunds are simulated in test mode.
- SES in the sandbox delivers only to verified addresses.
- One role per account.

## Repository layout

| Folder | Contents |
|---|---|
| `backend/` | Express API (`src/`), scripts (`scripts/`), tests (`tests/`) |
| `frontend/` | React app |
| `e2e/` | Playwright browser tests (`tests/` per checklist part, `tests-aws/` for the deployed site) |
| `database/` | `schema.sql`, `seed.sql`, numbered change scripts in `changes/` |
| `infra/` | Terraform and deploy files for AWS |
| `docs/` | ERD, project plan, build log, manual checklist |
| `scripts/` | start and stop scripts for the portable MySQL server |
