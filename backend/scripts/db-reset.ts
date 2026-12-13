import { resolve } from "node:path";
import { getConfig, loadEnvFile } from "../src/config/env.ts";
import { resetDatabase } from "./reset-database.ts";

// `npm run db:reset` recreates the development database and the test database from schema.sql and seed.sql.
// It refuses to run in production, where it would erase real records.
export async function main(): Promise<void> {
  loadEnvFile(resolve(process.cwd(), ".env"));
  const config = getConfig();
  refuseProduction(config.NODE_ENV);
  for (const name of [config.DB_NAME, config.DB_TEST_NAME]) {
    await resetDatabase(config, name);
    console.log(`Reset database ${name}`);
  }
}

function refuseProduction(nodeEnv: string): void {
  if (nodeEnv === "production") throw new Error("db:reset is disabled in production");
}

await main();
