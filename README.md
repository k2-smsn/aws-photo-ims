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
   C:\webDev\tools\mysql\bin\mysql -uroot -h127.0.0.1 -e "CREATE USER 'photo_ims'@'localhost' IDENTIFIED BY 'photo_ims_dev'; CREATE USER 'photo_ims'@'127.0.0.1' IDENTIFIED BY 'photo_ims_dev'; GRANT ALL ON photo_ims.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1'; GRANT ALL ON photo_ims_test.* TO 'photo_ims'@'localhost', 'photo_ims'@'127.0.0.1';"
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

## Repository layout

| Folder | Contents |
|---|---|
| `backend/` | Express API (`src/`), scripts (`scripts/`), tests (`tests/`) |
| `frontend/` | React app |
| `database/` | `schema.sql`, `seed.sql`, numbered change scripts in `changes/` |
| `infra/` | Terraform and deploy files for AWS |
| `docs/` | ERD, project plan, build log, manual checklist |
| `scripts/` | start and stop scripts for the portable MySQL server |
