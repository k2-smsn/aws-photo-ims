# Architecture

## Overview

The browser talks to one origin. CloudFront serves the React app from a private S3 bucket and forwards `/api/*`
to an Express API on EC2, which reads and writes MySQL on RDS, presigns S3 URLs for delivery files, sends email
through SES and creates PayMongo checkout sessions. PayMongo calls back through the same CloudFront address.

```mermaid
flowchart TB
    user["Browser<br/>customer, employee, manager, admin"]
    paymongo["PayMongo<br/>test mode"]

    subgraph aws["AWS, ap-southeast-2 (Sydney)"]
        cf["CloudFront<br/>HTTPS"]
        fe[("S3: frontend<br/>private, Origin Access Control")]
        subgraph ec2["EC2, Amazon Linux 2023<br/>port 80 from CloudFront only"]
            nginx["Nginx"] --> api["Node.js and Express<br/>under PM2"]
        end
        rds[("RDS for MySQL 8.4<br/>private, TLS, encrypted")]
        media[("S3: media<br/>private, presigned URLs")]
        ses["SES<br/>email"]
        ssm["SSM Parameter Store<br/>secrets"]
        budget["AWS Budget<br/>USD 20 alarm"]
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

| Piece | Role |
|---|---|
| CloudFront | HTTPS for the whole site. Default behaviour serves the frontend bucket, and a CloudFront Function rewrites app routes to `index.html`. `/api/*` goes to EC2, uncached, with cookies and query strings forwarded. The public catalog (`/api/catalog/*`) is the exception: the API marks it `s-maxage=60`, so the edge nearest the visitor answers it for up to a minute without cookies. |
| S3 frontend bucket | The built React app. Private; only CloudFront can read it, through Origin Access Control. |
| EC2 | Amazon Linux 2023, Nginx in front of Node.js under PM2. The security group accepts port 80 only from CloudFront's origin-facing prefix list, and Nginx answers 403 unless the request carries this distribution's secret `X-Origin-Verify` header, because those addresses are shared by every CloudFront distribution. No SSH: deploys and shells go through Systems Manager. |
| RDS for MySQL 8.4 | Private subnet, encrypted, TLS required, reachable only from the API's security group. |
| S3 media bucket | Delivery ZIPs. Private; the browser uploads and downloads with presigned URLs. CORS allows PUT and GET from the site only. |
| SES | Verification, password reset, staff invitations and status emails. |
| SSM Parameter Store | The API's environment, secrets as SecureString. Written to `backend/.env` on each deploy. |
| AWS Budgets | Monthly cost limit with email alerts. |

The instance role allows only what the API needs: get and put on the media bucket, `ses:SendEmail`, reading the
parameters under `/photo-ims/`, and the Systems Manager core policy.

## Backend layout

`backend/src/modules/<area>/` holds one folder per business area (accounts, bookings, payments, jobs,
deliveries, refunds and so on), each with its routes and services. Shared pieces live in `backend/src/lib/`:
the audit log, notifications, the email and storage drivers, the PayMongo client, money helpers, document
numbering and settings. `backend/src/db/` holds the pool and `withTransaction()`, and `backend/src/jobs/` the
minute scheduler.

A request goes through Helmet, a limit of 300 requests a minute per client address, a cross-site check, the
session check, `requirePermission()`, a zod schema for the body and query, then the service. The cross-site check
refuses any change (POST, PUT, PATCH, DELETE) that a browser started on another site, read from `Sec-Fetch-Site`
or, in older browsers, `Origin`; the PayMongo webhook is exempt and is judged by its signature. Services use raw parameterized SQL through `mysql2/promise`; every write that touches more
than one table runs inside `withTransaction()`, and rows two people can change at once are read with
`SELECT ... FOR UPDATE`. Errors become JSON with a stable shape in one error handler.

## Authentication and authorization

- Passwords are hashed with bcrypt. Customers must verify their email before logging in; staff accounts are
  created by an admin and verified when they use their emailed set-password link.
- A session is a signed JWT (HS256, 8 hours) in an httpOnly, SameSite=Lax cookie, so page scripts cannot read it
  and other sites cannot send it with their form posts. Over HTTPS the cookie is named `__Host-session`, so the
  browser keeps it only when it is Secure and set by this exact host, and no subdomain can plant one. `IsActive` is checked on every request, so deactivation
  takes effect at once.
- The token also carries a short keyed hash of the account's password hash. Changing or resetting the password
  changes it, so every other session of the account ends at once; the device that changed the password gets a
  fresh session.
- Routes check **permission codes** from `ROLE_PERMISSIONS`, never role names. An admin can change what a role
  may do on the Roles page without a deploy.
- Customer routes also check ownership: a record that is not the caller's answers 404, so its existence is not
  revealed. Employees can update only jobs assigned to them.
- Logins are limited to ten attempts in 15 minutes per client address and email, requests that send email
  (reset, resend) to five, and failed email link tokens (verify, reset) to twenty per address; successful and failed logins are written to `AUDIT_LOGS`.
- Verification and reset tokens are random 32-byte values; only their SHA-256 hash is stored.
- Every text field is trimmed, limited to its column length and refuses control characters other than tabs and
  line breaks; phone numbers must be 7 to 15 digits with common separators. The forms carry the same limits, so
  the browser stops a value before it is sent, but the API checks every value itself.
- On AWS the API's database user may read, add and change rows but not delete them, except in `ROLE_PERMISSIONS`,
  and cannot change tables or users. The master login is used only by the deploy (see `docs/deployment.md`).

## Booking, transaction and job

A booking is the customer's request; a service transaction is the job that exists once a booking is approved.
The transaction tracks the work, and its invoice tracks the money.

```
Customer creates booking ─► PENDING_REVIEW
   Manager rejects ─────────────────────────► REJECTED
   Manager proposes new schedule ──────────► SCHEDULE_PROPOSED
        customer accepts ─► booking date updated ─► PENDING_REVIEW
        customer rejects ─► PENDING_REVIEW (manager may propose again or reject)
   Manager approves:
        catalog service with FIXED price ──────────────┐
        CUSTOM request or STARTING_AT price ─► AWAITING_QUOTATION
             manager sends quotation ─► QUOTATION_SENT
                  customer rejects ─► AWAITING_QUOTATION (new version)
                  customer accepts ─► QuotedPrice set, older versions SUPERSEDED
                                                       ▼
        create SERVICE_TRANSACTIONS (AWAITING_DEPOSIT) + INVOICES + INVOICE_ITEMS
        booking ─► AWAITING_DEPOSIT, PaymentDeadline set
   Deposit paid and verified ─► booking CONFIRMED, transaction AVAILABLE (job pool)
   Deadline passes unpaid (cron) ─► booking EXPIRED, transaction CANCELLED, invoice VOID
   Transaction COMPLETED ─► booking COMPLETED
```

### Job states

```
AWAITING_DEPOSIT ─► AVAILABLE ─claim─► CLAIMED ─► IN_PROGRESS ─► POST_PROCESSING ─► READY_FOR_DELIVERY ─► COMPLETED
                       ▲               │ release / manager remove                     (delivery submitted)   (delivery released:
                       └───────────────┘                                                                      invoice PAID, or
                                                                                                              audited override)
Any state before COMPLETED ─► CANCELLED (approved cancellation request)
```

- An employee moves a job only forward, never back, and cannot claim a job that overlaps one they already hold on
  the same date. The same overlap check applies when a manager assigns a job.
- An employee cannot release a claimed job within `JOB_RELEASE_CUTOFF_HOURS` of the shoot.
- Releasing a delivery completes the transaction and the booking. An unpaid balance left after an override release
  stays on the invoice and shows under unpaid balances on the dashboard.

### Delivery release gate

A delivery can be released only when the invoice is `PAID`, unless a manager with `delivery.override` releases
it with an override reason, which is stored on the delivery and written to `AUDIT_LOGS`. One delivery is one ZIP
in S3 or one external link. The employee declares the file size, which the API checks against
`MAX_UPLOAD_SIZE_MB`, and uploads the ZIP straight to S3 with a presigned PUT URL. The URL's signature covers that
size as `Content-Length`, so S3 refuses a body of any other size; the API checks the stored object's size again
before it accepts the delivery. Uploads are tagged `upload=pending` and retagged `upload=accepted` when the
delivery is accepted; an S3 lifecycle rule removes files still pending after two days, so refused or abandoned
uploads do not pile up. The customer downloads it through a presigned GET URL issued after an ownership check,
valid for `DOWNLOAD_LINK_EXPIRY_MINUTES`.

## Payments

Online payments use PayMongo Checkout Sessions in test mode. Cash goes through payment tickets handled by staff.

1. The customer chooses to pay the deposit or the full balance. The API creates a `PENDING` payment and a checkout
   session, and only one online checkout stays open per invoice.
2. The customer pays on PayMongo's hosted page and comes back to a page that only polls the payment status.
3. PayMongo sends `checkout_session.payment.paid` to `POST /api/webhooks/paymongo`. The handler verifies the
   `Paymongo-Signature` HMAC on the raw body, then fetches the session from PayMongo's API, so the paid amount
   is PayMongo's own answer.
4. In one transaction it locks the invoice, then the payment; a payment that is already `PAID` is left as it is,
   so retries and replays are harmless. It marks the payment `PAID`, adds the amount to `AmountPaid`, and once the
   deposit is covered confirms the booking and puts the job in the pool.

Every writer locks the invoice before its payments, tickets, transaction and booking, so the webhook, checkout,
cash and expiry jobs cannot deadlock each other. Refunds never change the original payment or `AmountPaid`; they
are separate `REFUNDS` rows from a reviewed refund ticket, sent to PayMongo or paid in cash. An online refund is
reserved as `PENDING` before PayMongo is called, so it is never sent twice. If PayMongo refuses it (such as a
payment it does not know), the row becomes `FAILED` with PayMongo's reason shown to the manager, who can retry it
or pay the money out in cash with a receipt number instead.

### Edge cases

- **A payment that arrives late.** A webhook for a payment already marked `EXPIRED` or `CANCELLED` is still recorded
  as `PAID`, because the money was taken. If the invoice is `VOID` or the amount would exceed the balance, managers
  are notified to refund it; the invoice total is never exceeded.
- **Two signature formats.** `Paymongo-Signature` is accepted as the plain HMAC-SHA256 of the raw body and in the
  older `t=,te=,li=` form signed over the timestamp and body.
- **Releasing and removing jobs.** An employee may release a job only before starting it. Once work has started a
  manager removes or reassigns them: removal returns the job to the pool, reassignment keeps its status.
- **Revisions.** Asking for a revision keeps the job at `READY_FOR_DELIVERY`, because jobs never move back; the
  reason goes to the audit log and the employee's notification.
- **Due dates.** The deposit is due `PAYMENT_DEADLINE_HOURS` after approval; the balance is due by the start of the
  event day in Asia/Manila.

## Scheduled jobs

A scheduler inside the API runs every minute and expires unpaid deposits (the booking becomes `EXPIRED`, the
transaction `CANCELLED`, the invoice `VOID`), unused checkout sessions, unanswered quotations and unanswered
schedule proposals. Each expiry writes the same history rows as a manual change. It also asks PayMongo about
refunds still `PENDING` and records the ones that have settled as `SUCCEEDED` or `FAILED`.

## Time, money and settings

Times are stored in UTC and shown in Asia/Manila in the frontend. Money is `DECIMAL(10,2)` in MySQL and strings
or integer centavos in TypeScript; PayMongo amounts are centavos. Deposit percent, deadlines, link lifetimes and
the upload size are rows in `SYSTEM_CONFIGURATIONS`, edited on the admin's Settings page.
