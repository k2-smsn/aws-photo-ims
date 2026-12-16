import { afterAll, beforeEach } from "vitest";
import { closePool } from "../src/db/pool.ts";
import { apiLimiter } from "../src/middleware/api-limit.ts";
import { emailLimiter, loginLimiter, tokenLimiter } from "../src/modules/auth/routes.ts";
import { useTestEnvironment } from "./test-env.ts";

useTestEnvironment();

// Rate limits would leak between tests that reuse the same client address.
beforeEach(() => {
  loginLimiter.reset();
  emailLimiter.reset();
  tokenLimiter.reset();
  apiLimiter.reset();
});

afterAll(async () => {
  await closePool();
});
