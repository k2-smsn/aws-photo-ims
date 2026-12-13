import { afterAll } from "vitest";
import { closePool } from "../src/db/pool.ts";
import { useTestEnvironment } from "./test-env.ts";

useTestEnvironment();

afterAll(async () => {
  await closePool();
});
