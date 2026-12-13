import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { z } from "zod";

// APPLICATION SETTINGS FROM THE ENVIRONMENT
// Values come from environment variables. Locally they may come from `backend/.env`. Business settings, such as
// the deposit percent, live in SYSTEM_CONFIGURATIONS instead.

export type Config = z.infer<typeof configSchema>;

export function getConfig(): Config {
  cachedConfig ??= parseConfig(process.env);
  return cachedConfig;
}

export function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  const values = parseEnv(readFileSync(path, "utf8"));
  applyMissingValues(values);
}

const configSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.url().default("http://localhost:5173"),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
  DB_TEST_NAME: z.string().min(1).default("photo_ims_test"),
  DB_SSL: z.enum(["off", "local", "verify"]).default("off"),
  DB_SSL_CA: z.string().optional(),
});

let cachedConfig: Config | undefined;

function parseConfig(env: NodeJS.ProcessEnv): Config {
  return configSchema.parse(env);
}

// Variables already set in the real environment win over the file, so a test run or a shell can override them.
function applyMissingValues(values: NodeJS.Dict<string>): void {
  for (const [key, value] of Object.entries(values)) {
    process.env[key] ??= value;
  }
}
