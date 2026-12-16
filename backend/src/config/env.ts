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
  // Proxies in front of the API whose X-Forwarded-For entries are trusted for the client address: the Vite proxy
  // locally, CloudFront and Nginx on AWS.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  // API calls one client address may make in a minute. Browser tests raise it, because every test runs from one
  // address.
  API_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(300),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
  DB_TEST_NAME: z.string().min(1).default("photo_ims_test"),
  DB_SSL: z.enum(["off", "local", "verify"]).default("off"),
  DB_SSL_CA: z.string().optional(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  EMAIL_DRIVER: z.enum(["console", "file", "ses"]).default("console"),
  // Folder for the `file` email driver, relative to `backend/` or absolute.
  EMAIL_OUTBOX_DIR: z.string().default(""),
  EMAIL_FROM: z.string().min(3).default("Someone Photography <no-reply@example.com>"),
  AWS_REGION: z.string().default("ap-southeast-2"),
  PAYMONGO_SECRET_KEY: z.string().default(""),
  PAYMONGO_WEBHOOK_SECRET: z.string().default(""),
  PAYMONGO_API_BASE: z.url().default("https://api.paymongo.com"),
  PAYMONGO_PAYMENT_METHODS: z.string().default("card,gcash,paymaya,grab_pay,qrph"),
  PAYMONGO_REFUNDS_ENABLED: z.stringbool().default(false),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("storage"),
  S3_BUCKET: z.string().default(""),
});

let cachedConfig: Config | undefined;

function parseConfig(env: NodeJS.ProcessEnv): Config {
  const config = configSchema.parse(env);
  requireProductionSecrets(config);
  return config;
}

// The S3 driver needs its bucket. Locally PayMongo may run on its fake driver, but production must talk to the
// real service.
function requireProductionSecrets(config: Config): void {
  if (config.STORAGE_DRIVER === "s3" && !config.S3_BUCKET) {
    throw new Error("S3_BUCKET is required when STORAGE_DRIVER is s3");
  }
  if (config.NODE_ENV !== "production") return;
  if (!config.PAYMONGO_SECRET_KEY || !config.PAYMONGO_WEBHOOK_SECRET) {
    throw new Error("PAYMONGO_SECRET_KEY and PAYMONGO_WEBHOOK_SECRET are required in production");
  }
}

// Variables already set in the real environment win over the file, so a test run or a shell can override them.
function applyMissingValues(values: NodeJS.Dict<string>): void {
  for (const [key, value] of Object.entries(values)) {
    process.env[key] ??= value;
  }
}
