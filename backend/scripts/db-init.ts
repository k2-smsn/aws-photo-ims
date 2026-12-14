import { createConnection } from "mysql2/promise";
import type { Config } from "../src/config/env.ts";
import { sslOptions } from "../src/db/ssl.ts";
import { adminConfig } from "./admin-config.ts";
import { resetDatabase } from "./reset-database.ts";

// `npm run db:init` loads schema.sql and seed.sql into DB_NAME only when that database has no tables yet, such as
// a new RDS instance. Unlike `db:reset` it may run in production, because it never touches existing records. It
// logs in as the master user on AWS, because the API's own user cannot create tables.
export async function main(): Promise<void> {
  const config = adminConfig();
  const tables = await countTables(config);
  if (tables > 0) throw new Error(`${config.DB_NAME} already has ${tables} tables; nothing was changed`);
  await resetDatabase(config, config.DB_NAME);
  console.log(`Loaded schema and seed into ${config.DB_NAME}`);
}

async function countTables(config: Config): Promise<number> {
  const connection = await createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    ssl: sslOptions(config),
  });
  try {
    const [rows] = await connection.query(
      "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = ?",
      [config.DB_NAME],
    );
    return Number((rows as { total: number }[])[0]?.total ?? 0);
  } finally {
    await connection.end();
  }
}

await main();
