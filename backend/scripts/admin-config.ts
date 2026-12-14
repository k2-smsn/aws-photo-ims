import { resolve } from "node:path";
import { getConfig, loadEnvFile, type Config } from "../src/config/env.ts";

// The settings for scripts that change the database itself, such as `db:init` and `db:app-user`. On AWS the
// deploy writes the master login to `.env.admin` as DB_ADMIN_USER and DB_ADMIN_PASSWORD for the length of the
// deploy, while `.env` holds the API's own user. Locally there is no `.env.admin`, and the one development user
// from `.env` is used.
export function adminConfig(): Config {
  loadEnvFile(resolve(process.cwd(), ".env"));
  loadEnvFile(resolve(process.cwd(), ".env.admin"));
  return withAdminLogin(getConfig(), process.env.DB_ADMIN_USER, process.env.DB_ADMIN_PASSWORD);
}

function withAdminLogin(config: Config, user: string | undefined, password: string | undefined): Config {
  if (!user) return config;
  return { ...config, DB_USER: user, DB_PASSWORD: password ?? "" };
}
