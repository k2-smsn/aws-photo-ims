import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadEnvFile } from "../src/config/env.ts";

// Points the whole process at the test database before any application module reads its settings.
export function useTestEnvironment(): void {
  process.env.NODE_ENV = "test";
  loadEnvFile(resolve(process.cwd(), ".env"));
  process.env.DB_NAME = process.env.DB_TEST_NAME ?? "photo_ims_test";
  process.env.JWT_SECRET ??= "test-only-secret-that-is-at-least-32-characters";
  process.env.EMAIL_DRIVER = "console";
  process.env.EMAIL_OUTBOX_DIR = join(tmpdir(), "photo-ims-test-outbox");
  process.env.PAYMONGO_SECRET_KEY = "";
  process.env.PAYMONGO_WEBHOOK_SECRET = "whsk_test_secret";
  process.env.STORAGE_DRIVER = "local";
  process.env.STORAGE_LOCAL_DIR = join(tmpdir(), "photo-ims-test-storage");
}
