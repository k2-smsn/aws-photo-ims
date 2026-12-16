import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Starts one test API for the browser tests: `node scripts/start-api.mjs main` or `demo`. It empties the run
// folder of the target, recreates its database from schema.sql and seed.sql, creates the first admin, loads the
// demo data for `demo`, then runs the API until Playwright stops it. The ports and names match
// `e2e/support/env.ts`.
const TARGETS = {
  main: { apiPort: 3210, webPort: 5210, database: "photo_ims_e2e" },
  demo: { apiPort: 3211, webPort: 5211, database: "photo_ims_e2e_demo" },
};
const ADMIN = { email: "admin@example.com", password: "AdminPass123" };

const e2eRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(e2eRoot, "..");

main();

function main() {
  const name = readTargetName();
  const env = apiEnvironment(name, TARGETS[name]);
  resetRunFolder(env);
  runStep("npm run db:reset -w backend", env);
  runStep(`npm run seed:admin -w backend -- --email ${ADMIN.email} --password ${ADMIN.password}`, env);
  if (name === "demo") runStep("npm run seed:demo -w backend", env);
  startServer(env);
}

function readTargetName() {
  const name = process.argv[2];
  if (!(name in TARGETS)) throw new Error(`Usage: start-api.mjs ${Object.keys(TARGETS).join(" | ")}`);
  return name;
}

// The API also reads `backend/.env`, but a variable set here wins, so the database, ports, email and payments
// are always the test ones. An empty PayMongo key selects the local test checkout.
function apiEnvironment(name, target) {
  const runDir = join(e2eRoot, ".run", name);
  return {
    ...process.env,
    NODE_ENV: "development",
    PORT: String(target.apiPort),
    APP_URL: `http://localhost:${target.webPort}`,
    TRUST_PROXY_HOPS: "1",
    API_REQUESTS_PER_MINUTE: "100000",
    DB_NAME: target.database,
    DB_TEST_NAME: target.database,
    EMAIL_DRIVER: "file",
    EMAIL_OUTBOX_DIR: join(runDir, "outbox"),
    PAYMONGO_SECRET_KEY: "",
    PAYMONGO_WEBHOOK_SECRET: "whsk_e2e_secret",
    PAYMONGO_REFUNDS_ENABLED: "false",
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: join(runDir, "storage"),
    E2E_RUN_DIR: runDir,
  };
}

function resetRunFolder(env) {
  rmSync(env.E2E_RUN_DIR, { recursive: true, force: true });
  mkdirSync(env.EMAIL_OUTBOX_DIR, { recursive: true });
}

function runStep(command, env) {
  const result = spawnSync(command, { cwd: repoRoot, env, shell: true, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`"${command}" failed with exit code ${result.status}`);
}

// Playwright stops the whole process tree when the run ends.
function startServer(env) {
  const server = spawn("npx tsx src/server.ts", {
    cwd: join(repoRoot, "backend"),
    env,
    shell: true,
    stdio: "inherit",
  });
  server.on("exit", (code) => process.exit(code ?? 0));
}
