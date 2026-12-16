# Someone Photography IMS

[![CI](https://github.com/k2-smsn/aws-photo-ims/actions/workflows/ci.yml/badge.svg)](https://github.com/k2-smsn/aws-photo-ims/actions/workflows/ci.yml)

An information management system for Someone Photography, a photography studio: customers book shoots and pay
online, photographers claim jobs from a shared pool and deliver the photos, and managers run the studio from one
dashboard. It covers the whole life of a booking, from the first request to the final download and feedback.

Built with Node.js, Express, React and MySQL, all in TypeScript, and deployed on AWS with Terraform.

**Live demo:** https://d3nky9kpw869aj.cloudfront.net (see [Demo accounts](#demo-accounts); the stack may be
paused to save cost)

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Tests](#tests)
- [Deployment](#deployment)
- [Design decisions](#design-decisions)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)

## Features

**Customers**

- Register with email verification, log in, reset a forgotten password, edit their profile.
- Book a catalog service or send a custom request; answer schedule proposals and quotations.
- Pay the deposit and the balance online through PayMongo Checkout, or arrange a cash payment.
- Download the finished photos through a short-lived link and acknowledge the delivery.
- Request a cancellation and a refund, open support tickets, leave feedback, and get in-app notifications.

**Photographers (employees)**

- See the job pool and claim jobs, with a check that refuses a job that overlaps one they already hold.
- Move their own jobs forward (in progress, post-processing, ready for delivery) and upload the photos as a ZIP.
- Accept cash payment tickets and record the receipt; answer support tickets assigned to them.

**Managers**

- Manage the service catalog (fixed or starting-at prices).
- Review bookings: approve, reject, propose another schedule, send versioned quotations.
- Assign, reassign or remove photographers; review and release deliveries, with an audited override when the
  invoice is not fully paid.
- Review cancellations and refunds, handle support tickets, request new employee accounts.
- Dashboard with revenue, bookings and unpaid balances, CSV exports, feedback and the business audit log.

**Admins**

- Create, activate and deactivate accounts; process employee account requests.
- Edit the permissions of each role and the system settings (deposit percent, deadlines, link lifetimes, upload
  size).
- Read the full audit log, logins included.

**Behind the scenes**

- Every status change writes a history row; sensitive actions write the audit log.
- A scheduler expires unpaid deposits, unused checkouts, quotations and schedule proposals every minute.
- Emails go through Amazon SES (or print to the console in development).

## Tech stack

| Layer | Choice |
|---|---|
| Backend | Node.js 24, Express 5, TypeScript (strict, ES modules), zod for validation, raw SQL through `mysql2/promise` |
| Frontend | React 19, React Router, Vite, Tailwind CSS |
| Database | MySQL 8.4 (Amazon RDS in production), InnoDB, 32 tables |
| Auth | JWT in an httpOnly cookie, bcrypt password hashes, permission codes per role |
| Payments | PayMongo Checkout Sessions (test mode) and signed webhooks |
| Cloud | AWS: CloudFront, S3, EC2, RDS, SES, SSM Parameter Store, Budgets; Terraform |
| Tests | Vitest and supertest (180 API tests), Playwright in Firefox (66 browser tests) |

## Architecture

```mermaid
flowchart TB
    user["Browser<br/>customer, employee, manager, admin"]
    paymongo["PayMongo<br/>test mode"]

    subgraph aws["AWS, ap-southeast-2"]
        cf["CloudFront<br/>HTTPS"]
        fe[("S3: frontend<br/>private, Origin Access Control")]
        subgraph ec2["EC2, Amazon Linux 2023<br/>port 80 from CloudFront only"]
            nginx["Nginx"] --> api["Node.js and Express<br/>under PM2"]
        end
        rds[("RDS for MySQL 8.4<br/>private, TLS, encrypted")]
        media[("S3: media<br/>private, presigned URLs")]
        ses["SES<br/>email"]
        ssm["SSM Parameter Store<br/>secrets"]
    end

    user -->|"HTTPS"| cf
    cf -->|"default /*"| fe
    cf -->|"/api/*, uncached"| nginx
    api -->|"3306, from the API only"| rds
    api -->|"presign upload and download"| media
    user -.->|"upload and download ZIP<br/>with presigned URL"| media
    api --> ses
    api -->|"read on deploy"| ssm
    api -->|"checkout sessions, refunds"| paymongo
    paymongo -->|"webhook /api/webhooks/paymongo"| cf
```

- **One origin for the browser.** CloudFront serves the React app from a private S3 bucket and forwards `/api/*`
  to the API, so the session cookie stays first-party and no CORS is needed for the API.
- **Nothing on the server is reachable directly.** The EC2 security group accepts HTTP only from CloudFront's
  origin-facing addresses. Those addresses are shared by every CloudFront customer, so the site's distribution
  also adds a secret `X-Origin-Verify` header (kept in Parameter Store, never in git) and Nginx refuses any request
  without it, including one from another distribution aimed at the server. There is no SSH (administration goes
  through Systems Manager), and RDS accepts connections only from the API's security group.
- **Files never pass through the API.** The browser uploads and downloads delivery ZIPs straight to and from S3
  with presigned URLs, issued after an ownership check. An upload link only accepts the exact size the API
  approved, and uploads that are never accepted are removed by an S3 lifecycle rule after two days. The database
  stores only the object key.
- **Secrets stay out of the code.** The API's environment is written from SSM Parameter Store on each deploy;
  secrets are SecureString parameters.
- **Cost guard.** An AWS Budget emails at 80 percent of the forecast and at 100 percent of the actual monthly limit.

More in [docs/architecture.md](docs/architecture.md) (request flows, booking and job states, payments, security)
and [docs/database.md](docs/database.md) (ERD and data dictionary).

## Demo accounts

The live demo and `npm run seed:demo` hold a sample studio with bookings in every state. Every demo account uses
the password `DemoPass123`.

| Account | Role | Try |
|---|---|---|
| `maria.santos@demo.example.com` | Manager | booking queue, quotations, deliveries, refunds, dashboard |
| `paolo.reyes@demo.example.com`, `ana.cruz@demo.example.com` | Photographer | job pool, my jobs, upload a delivery |
| `ella.garcia@demo.example.com` | Customer | bookings, invoices, downloads, support |

Payments run in PayMongo test mode, so no real money moves: use a
[PayMongo test card](https://developers.paymongo.com/docs/testing) such as `4343 4343 4343 4345`. Email on the
live demo goes through the SES sandbox, which delivers only to verified addresses, so new sign-ups cannot receive
their verification email; use the demo accounts instead.

## Getting started

Requirements: Node.js 24 and npm 11, and MySQL 8.4 (`docker compose up -d` starts one; a Windows setup without
Docker is in [docs/local-development.md](docs/local-development.md)).

```sh
npm install                                  # backend, frontend and e2e (npm workspaces)
cp backend/.env.example backend/.env
npm run db:reset -w backend                  # create photo_ims and photo_ims_test from schema.sql and seed.sql
npm run seed:admin -w backend -- --email admin@example.com --password '<a strong password>'
npm run seed:demo -w backend                 # optional: the demo studio above
npm run dev -w backend                       # API on http://localhost:3000
npm run dev -w frontend                      # site on http://localhost:5173, forwards /api to the API
```

Locally nothing needs an AWS or PayMongo account: emails print in the API terminal, files are stored under
`backend/storage/`, and with `PAYMONGO_SECRET_KEY` empty, "Pay" opens a local test checkout that goes through the
same webhook handler as PayMongo. Every environment variable is listed in `backend/.env.example` and explained in
[docs/local-development.md](docs/local-development.md).

## Tests

```sh
npm test                 # 180 API tests: Vitest and supertest against the photo_ims_test database
npm run e2e              # 66 browser tests: Playwright in Firefox, about 12 minutes
npm run test:aws -w e2e  # read-only smoke test of the deployed site
npm run typecheck        # tsc in backend, frontend and e2e
npm run lint             # ESLint
npm run format:check     # Prettier
```

The API tests cover each business rule with its happy path, a refused permission, a wrong owner and an invalid
state. The browser tests start their own API and Vite servers on separate ports and databases, so they never touch
development data. GitHub Actions runs the type checks, lint, the Prettier check and the API tests on every push
and pull request ([.github/workflows/ci.yml](.github/workflows/ci.yml)); the browser tests run there when started
by hand ([.github/workflows/e2e.yml](.github/workflows/e2e.yml)). Details in [docs/testing.md](docs/testing.md).

## Deployment

All AWS resources are Terraform in `infra/terraform/`. Deploys run through Systems Manager, without SSH:

```sh
terraform -chdir=infra/terraform apply
bash infra/scripts/deploy-backend.sh     # pull, build, write .env from SSM, reload under PM2
bash infra/scripts/deploy-frontend.sh    # build, upload to S3, invalidate CloudFront
```

The runbook, with the one-time steps, the cost and the teardown, is [docs/deployment.md](docs/deployment.md).

## Design decisions

- **One-to-many relationships only.** Every relationship is a foreign key on the child table, and one-to-one uses
  a UNIQUE foreign key. There is no many-to-many relationship anywhere in the schema.
- **Raw, parameterized SQL.** No ORM: queries go through `mysql2/promise` with placeholders, so the SQL that runs
  is the SQL in the code. Multi-table writes run in one transaction, and rows two people can change at once are
  locked with `SELECT ... FOR UPDATE` in a fixed order (invoice first) so concurrent writers cannot deadlock.
- **Only the webhook marks a payment as paid.** The success page only polls. The webhook checks the
  `Paymongo-Signature` HMAC on the raw body, confirms the checkout session with PayMongo's API, and is
  idempotent, so a retried or replayed event cannot pay an invoice twice.
- **Rules live in the database where they can.** CHECK constraints for every status, UNIQUE keys for "one accepted
  quotation per booking" and "one invoice per transaction", and computed columns for subtotals and balances.
- **History instead of deletes.** Records are deactivated or change status, never deleted. Every status change
  writes a history table in the same transaction, and sensitive actions write the audit log.
- **Least privilege for the database.** On AWS the API connects as a user that cannot delete business records,
  change tables or manage users; the master login is used only by the deploy.
- **Permissions, not role names.** Routes check permission codes stored per role, so an admin can change what a
  role may do without a deploy. Customer routes also check that the record belongs to the caller.
- **Money is never a float.** Amounts are `DECIMAL(10,2)` in MySQL and strings or integer centavos in TypeScript.
- **Settings are data.** Deposit percent, deadlines and link lifetimes live in `SYSTEM_CONFIGURATIONS`.
- **Drivers for local work.** Email (`console` or `ses`), storage (`local` or `s3`) and PayMongo (fake or real)
  switch by environment variable, so the full flow runs on a laptop.

## Project structure

```
backend/      Express API
  src/
    modules/  one folder per area (bookings, payments, jobs, deliveries, ...): routes and services
    lib/      audit log, email and storage drivers, PayMongo client, money, settings
    middleware/  authentication, permissions, validation, rate limits, errors
    jobs/     the minute scheduler for expiries and pending refunds
  scripts/    database reset and setup, the API's database user, admin and demo seeding, webhook simulator
  tests/      Vitest and supertest
frontend/     React app (pages by role, shared components, API client)
e2e/          Playwright browser tests and the AWS smoke test
database/     schema.sql and seed.sql
infra/        Terraform, EC2 bootstrap and deploy scripts
docs/         architecture, database, deployment, testing, local development
scripts/      start and stop scripts for a portable MySQL server on Windows
```

## Known limitations

- CloudFront reaches EC2 over plain HTTP, because the EC2 hostname cannot get a public TLS certificate and the
  demo has no domain of its own. Only this site's distribution gets through (secret origin header), but the hop
  itself, including that header, is not encrypted. Production would add a domain with a certificate on the origin
  (Let's Encrypt on Nginx, or ACM on a load balancer). CloudFront VPC origins were considered and left out: the
  instance would need a NAT gateway or instance for GitHub, npm and PayMongo, and the hop would still be HTTP.
- One EC2 instance and a single-AZ RDS instance, so there is no automatic failover. The design scales by adding a
  load balancer, more instances and Multi-AZ RDS, without database changes.
- PayMongo runs in test mode, so payments and refunds move no real money. Refunds of the demo data's sample
  online payments fail on PayMongo, which does not know them; a manager can pay those out in cash instead.
- SES is in the sandbox, so it delivers only to verified addresses.
- One role per account; several roles per account would need a role assignment table.
- Registration says when an email already has an account, which keeps sign-up clear but lets someone test whether
  an address is registered (rate limited). Password reset and resend answer the same either way.
- Rate limits are kept in memory on the one server: login attempts per client address and email, and every API
  call to 300 a minute per address. There is no tight login limit per address alone, which would lock out offices
  that share one address; several servers would need a shared store such as Redis.
- The servers run in Sydney (`ap-southeast-2`). From the Philippines each API call spends about 200 ms on the
  network and under 10 ms in the API; a nearer region such as Singapore would cut most of that.
