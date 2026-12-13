import { afterAll, beforeEach } from "vitest";
import { closePool } from "../src/db/pool.ts";
import { emailLimiter, loginLimiter } from "../src/modules/auth/routes.ts";
import { useTestEnvironment } from "./test-env.ts";

useTestEnvironment();

// Rate limits would leak between tests that reuse the same client address.
beforeEach(() => {
  loginLimiter.reset();
  emailLimiter.reset();
});

afterAll(async () => {
  await closePool();
});
