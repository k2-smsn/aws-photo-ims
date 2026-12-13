import { resolve } from "node:path";
import { loadEnvFile } from "../src/config/env.ts";

// Points the whole process at the test database before any application module reads its settings.
export function useTestEnvironment(): void {
  process.env.NODE_ENV = "test";
  loadEnvFile(resolve(process.cwd(), ".env"));
  process.env.DB_NAME = process.env.DB_TEST_NAME ?? "photo_ims_test";
}
