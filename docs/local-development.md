# Local development

Everything runs on one machine without an AWS or PayMongo account. The quick start is in the
[README](../README.md#getting-started); this page covers the database setup, the environment variables and the
local stand-ins for AWS and PayMongo.

## Requirements

- Node.js 24 LTS and npm 11
- MySQL 8.4, from Docker or as the portable Windows server below

## MySQL with Docker

```sh
docker compose up -d
```

`docker-compose.yml` starts MySQL 8.4 with the application user and the grants for the development, test and
browser-test databases.

## MySQL on Windows without Docker

The portable MySQL 8.4 ZIP runs without an installer. The scripts in `scripts/` expect it in a
`tools\mysql` folder next to the repository folder, so `C:\dev\tools\mysql` for a clone in `C:\dev\photo-ims`.
Pass `-MysqlHome <folder>` to use another place.

First-time setup:

1. Download the MySQL 8.4 LTS "Windows (x86, 64-bit), ZIP Archive" and extract it so that
   `C:\dev\tools\mysql\bin\mysqld.exe` exists.
2. Create `C:\dev\tools\mysql\my.ini`:

   ```ini
   [mysqld]
   basedir=C:/dev/tools/mysql
   datadir=C:/dev/tools/mysql/data
   port=3306
   bind-address=127.0.0.1
   character-set-server=utf8mb4
   collation-server=utf8mb4_0900_ai_ci
   default-time-zone=+00:00
   lower_case_table_names=2
   log-error=C:/dev/tools/mysql/mysqld.err
   ```

   `lower_case_table_names=2` keeps the UPPER_CASE table names as written, like RDS on Linux. It can only be set
   before the data folder is created.
3. Initialize the data folder (root gets an empty password; the server only listens on 127.0.0.1):

   ```powershell
   C:\dev\tools\mysql\bin\mysqld --defaults-file=C:\dev\tools\mysql\my.ini --initialize-insecure --console
   ```

4. Start the server and create the application user:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\mysql-start.ps1
   C:\dev\tools\mysql\bin\mysql -uroot -h127.0.0.1 -e "CREATE USER 'photo_ims'@'localhost' IDENTIFIED BY 'photo_ims_dev'; CREATE USER 'photo_ims'@'127.0.0.1' IDENTIFIED BY 'photo_ims_dev'; GRANT ALL ON photo_ims.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_test.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_e2e.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_e2e_demo.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1';"
   ```

Every day:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\mysql-start.ps1   # start
powershell -ExecutionPolicy Bypass -File scripts\mysql-stop.ps1    # clean shutdown
```

With MySQL 8.4 the first login of a user needs TLS. `DB_SSL=local` encrypts the connection with the local
server's own self-signed certificate. On RDS the setting is `verify`, with `DB_SSL_CA` pointing to the RDS CA
bundle.

## Databases

| Database | Used by | Created by |
|---|---|---|
| `photo_ims` | `npm run dev` | `npm run db:reset -w backend` |
| `photo_ims_test` | `npm test` | `npm run db:reset -w backend` |
| `photo_ims_e2e`, `photo_ims_e2e_demo` | `npm run e2e` | the browser test servers, on every start |

`db:reset` drops and recreates the first two from `database/schema.sql` and `database/seed.sql`. Locally one
development user has every right on these databases, because the tests drop and recreate them. On AWS the API uses
a user with fewer rights (`npm run db:app-user`, see `docs/deployment.md`).

## Accounts and demo data

```sh
npm run seed:admin -w backend -- --email admin@example.com --password '<a strong password>'
npm run seed:demo -w backend
```

`seed:demo` runs on a fresh database after `db:reset`. It creates a manager, two photographers and six customers
(all on `@demo.example.com`, password `DemoPass123`), a catalog, and bookings in every state: pending review,
schedule proposed, quotation sent, awaiting deposit with a cash ticket, expired, rejected, a job in the pool,
claimed, in progress, in post-processing, ready for delivery, three completed deals with feedback over the last
three months, and a cancellation with its refund. It goes through the real API with the local test checkout, so
it needs `PAYMONGO_SECRET_KEY` empty.

Staff accounts made in the app get a set-password link by email; locally the email prints in the API terminal.

## Environment variables

`backend/.env.example` lists every variable. The ones that differ between local and AWS:

| Variable | Local | AWS |
|---|---|---|
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | local MySQL | RDS, from SSM |
| `DB_SSL`, `DB_SSL_CA` | `local` | `verify` with the RDS CA bundle |
| `JWT_SECRET` | any 32 or more characters | random, from SSM |
| `APP_URL` | `http://localhost:5173` | the CloudFront URL |
| `EMAIL_DRIVER`, `EMAIL_FROM` | `console` | `ses` with the verified sender |
| `STORAGE_DRIVER`, `S3_BUCKET` | `local` (files in `backend/storage/`) | `s3` with the media bucket |
| `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET` | empty for the local test checkout | PayMongo test keys, from SSM |
| `PAYMONGO_REFUNDS_ENABLED` | `false` (refunds simulated) | `true` (PayMongo test mode refunds) |
| `TRUST_PROXY_HOPS` | `1` (Vite proxy) | `2` (CloudFront and Nginx) |

Business settings (deposit percent, deadlines, link lifetimes, upload size) are rows in `SYSTEM_CONFIGURATIONS`
and change on the admin's Settings page.

## Payments locally

With `PAYMONGO_SECRET_KEY` empty, "Pay" opens a local test checkout page instead of PayMongo, and its "Pay" button
goes through the same webhook handler as a real PayMongo event.

To use PayMongo test mode instead, set `PAYMONGO_SECRET_KEY` (an `sk_test_` key) and `PAYMONGO_WEBHOOK_SECRET`.
PayMongo cannot reach `localhost`, so after paying, send the signed event yourself:

```sh
npm run simulate:webhook -w backend -- --payment <PaymentID>
```

## Scheduled jobs

A scheduler inside the API runs every minute. It expires unpaid deposits (the booking becomes `EXPIRED` and the
invoice `VOID`), unused checkout sessions, unanswered quotations and unanswered schedule proposals.
