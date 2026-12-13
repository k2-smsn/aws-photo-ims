import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

// TEST TARGETS
// The browser tests run against their own API and Vite pair, each with its own database, so they never touch the
// development data. `main` starts from an empty catalog for the checklist parts; `demo` starts from `seed:demo`
// for the full run by role. The ports stay clear of the usual development ports 3000 and 5173.

export type TargetName = "main" | "demo";

export interface Target {
  name: TargetName;
  apiPort: number;
  webPort: number;
  database: string;
}

export const TARGETS: Record<TargetName, Target> = {
  main: { name: "main", apiPort: 3210, webPort: 5210, database: "photo_ims_e2e" },
  demo: { name: "demo", apiPort: 3211, webPort: 5211, database: "photo_ims_e2e_demo" },
};

export interface Account {
  email: string;
  password: string;
  name: string;
}

// The first admin, made by `seed:admin` when each test API starts.
export const ADMIN: Account = {
  email: "admin@example.com",
  password: "AdminPass123",
  name: "admin@example.com",
};

export const E2E_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = resolve(E2E_ROOT, "..");

export function apiUrl(target: Target): string {
  return `http://localhost:${target.apiPort}`;
}

export function webUrl(target: Target): string {
  return `http://localhost:${target.webPort}`;
}

// Files a test run writes, such as the email outbox and the cached logins, live under `e2e/.run/<target>`.
export function runDir(target: Target): string {
  return join(E2E_ROOT, ".run", target.name);
}

export function outboxDir(target: Target): string {
  return join(runDir(target), "outbox");
}

export function storageDir(target: Target): string {
  return join(runDir(target), "storage");
}

// Database settings come from `backend/.env`, the same file the API reads, with the test database name.
export function databaseSettings(target: Target) {
  const env = readBackendEnv();
  return {
    host: env.DB_HOST ?? "127.0.0.1",
    port: Number(env.DB_PORT ?? 3306),
    user: env.DB_USER ?? "photo_ims",
    password: env.DB_PASSWORD ?? "photo_ims_dev",
    database: target.database,
  };
}

function readBackendEnv(): NodeJS.Dict<string> {
  const path = join(REPO_ROOT, "backend", ".env");
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}
