# Testing

Three layers: API tests for every business rule, browser tests for every feature in Firefox, and a read-only
smoke test of the deployed site.

| Layer | Tool | Command | Count | Runs against |
|---|---|---|---|---|
| API | Vitest and supertest | `npm test` | 179 | `photo_ims_test` |
| Browser | Playwright, Firefox | `npm run e2e` | 65 | `photo_ims_e2e` and `photo_ims_e2e_demo` |
| Deployed site | Playwright, Firefox | `npm run test:aws -w e2e` | 5 | the CloudFront URL, read only |

Static checks: `npm run typecheck` (tsc in the three workspaces), `npm run lint` (ESLint) and
`npm run format:check` (Prettier).

GitHub Actions (`.github/workflows/ci.yml`) runs the static checks and the API tests on every push to `main` and
every pull request, against a MySQL 8.4 service container. The browser tests run in GitHub Actions only when
started by hand (Actions, Browser tests, Run workflow; `.github/workflows/e2e.yml`), because a full run takes
about 15 minutes; the HTML report is kept as an artifact of the run. The deployed-site smoke test runs only from a
developer machine, because it needs the stack to be running.

## API tests

`backend/tests/` holds one file per area (accounts, catalog, bookings, transactions, payments, jobs, deliveries,
refunds, support, reports, the schema rules, the webhook event parser, the request guards that run before every
route, and the database user's rights). Rules are tested from up to four sides:

- the happy path,
- a caller without the permission (403),
- a caller who does not own the record (404, so the record's existence is not revealed),
- the action in a state that does not allow it (409).

The tests call the real Express app through supertest against a real MySQL database, so SQL, constraints,
transactions and locks are tested as they run in production. `tests/global-setup.ts` recreates
`photo_ims_test` from `schema.sql` and `seed.sql` before the run. Files share the database, so they run one after
another. Email uses the console driver, storage uses the local driver, and PayMongo uses the fake driver;
`schema-rules.test.ts` checks the CHECK and UNIQUE constraints straight in SQL.

## Browser tests

`e2e/tests/` holds one spec per feature: app shell, accounts, catalog, bookings, invoices, payments, job pool,
deliveries, cancellations and refunds, support, reports, the full journey from registration to feedback, and a
tour of the demo studio by role.

```sh
npx playwright install firefox                     # once: the Firefox build Playwright drives
npm run e2e                                        # every spec, about 12 minutes
npm test -w e2e -- tests/payments.spec.ts          # one spec
npm run report -w e2e                              # the HTML report of the last run
```

`npm run e2e` starts its own two API and Vite pairs and never touches the development database or the servers on
ports 3000 and 5173:

| Pair | API | Site | Database | Specs |
|---|---|---|---|---|
| main | 3210 | 5210 | `photo_ims_e2e`, empty catalog | every feature spec |
| demo | 3211 | 5211 | `photo_ims_e2e_demo`, loaded by `seed:demo` | `demo-tour.spec.ts` |

Each API recreates its database and an admin (`admin@example.com`, `AdminPass123`) when it starts. It writes emails
as files (`EMAIL_DRIVER=file`) so the tests can open verification and reset links, uses the local test checkout
instead of PayMongo, and keeps uploads under `e2e/.run/`. The MySQL user needs the grants for both databases
(see [local-development.md](local-development.md)).

Tests set up what a step needs through the same API the pages call, then check the step itself in the browser.
Two checks wait for the one-minute scheduler (deposit expiry and download link expiry), which is most of the run
time. `E2E_REUSE=1` keeps using test servers that are already running while writing tests; the demo tour changes
its data, so restart the demo API before running it again.

## Deployed site

`npm run test:aws -w e2e` reads the site address from `E2E_AWS_URL` or from the Terraform output `site_url`. It
checks that the site loads over HTTPS, that the API behind CloudFront reaches the database, that a deep link loads
the app, that the login page renders, and that an unknown API route answers with a JSON 404. It writes nothing.

A payment with a PayMongo test card, the S3 upload and download, and SES email are checked by hand on the deployed
site, because they need real third-party services.
