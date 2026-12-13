import { readFile } from "node:fs/promises";
import { createConnection, type Connection } from "mysql2/promise";
import type { Config } from "../src/config/env.ts";
import { sslOptions } from "../src/db/ssl.ts";

// Drops a database, creates it again, and loads `database/schema.sql` and `database/seed.sql` into it.
export async function resetDatabase(config: Config, databaseName: string): Promise<void> {
  const sql = await readSqlFiles();
  const connection = await connectWithoutDatabase(config);
  try {
    await recreateDatabase(connection, databaseName);
    await connection.query(sql);
  } finally {
    await connection.end();
  }
}

const SQL_FILES = ["schema.sql", "seed.sql"];

async function readSqlFiles(): Promise<string> {
  const texts = await Promise.all(SQL_FILES.map((name) => readFile(databaseFolderFile(name), "utf8")));
  return texts.join("\n");
}

function databaseFolderFile(name: string): URL {
  return new URL(`../../database/${name}`, import.meta.url);
}

async function connectWithoutDatabase(config: Config): Promise<Connection> {
  return createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    ssl: sslOptions(config),
    multipleStatements: true,
  });
}

// The name is checked against a strict pattern because a database name cannot be a query parameter.
async function recreateDatabase(connection: Connection, databaseName: string): Promise<void> {
  assertSafeName(databaseName);
  await connection.query(`DROP DATABASE IF EXISTS \`${databaseName}\``);
  await connection.query(
    `CREATE DATABASE \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
  );
  await connection.query(`USE \`${databaseName}\``);
  await connection.query("SET time_zone = '+00:00'");
}

function assertSafeName(databaseName: string): void {
  if (!/^[A-Za-z0-9_]+$/.test(databaseName)) throw new Error(`Unsafe database name: ${databaseName}`);
}
