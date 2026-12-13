import { getConfig } from "../src/config/env.ts";
import { resetDatabase } from "../scripts/reset-database.ts";
import { useTestEnvironment } from "./test-env.ts";

// Every test run starts from a freshly loaded test database.
export default async function setup(): Promise<void> {
  useTestEnvironment();
  const config = getConfig();
  await resetDatabase(config, config.DB_NAME);
}
