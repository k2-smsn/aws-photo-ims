import { createPool, type Pool, type PoolOptions } from "mysql2/promise";
import { getConfig, type Config } from "../config/env.ts";
import { sslOptions } from "./ssl.ts";

// DATABASE CONNECTION POOL
// Every connection works in UTC. DECIMAL values arrive as strings, so money never passes through a float.
// DATE columns arrive as `YYYY-MM-DD` strings, so an event date never shifts by a time zone.

export function getPool(): Pool {
  pool ??= openPool(getConfig());
  return pool;
}

export async function closePool(): Promise<void> {
  if (!pool) return;
  await pool.end();
  pool = undefined;
}

let pool: Pool | undefined;

function openPool(config: Config): Pool {
  const created = createPool(buildPoolOptions(config));
  setUtcOnEveryConnection(created);
  return created;
}

function buildPoolOptions(config: Config): PoolOptions {
  return {
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    ssl: sslOptions(config),
    timezone: "Z",
    dateStrings: ["DATE"],
    decimalNumbers: false,
    connectionLimit: 10,
    waitForConnections: true,
  };
}

// The pool emits the callback-style connection, so the query uses the callback API.
function setUtcOnEveryConnection(created: Pool): void {
  created.pool.on("connection", (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });
}
