import type { Pool, PoolConnection, ResultSetHeader } from "mysql2/promise";

// QUERY HELPERS
// Every query is parameterized: values travel separately from the SQL text, so user input never becomes SQL.
// A function that accepts `Db` works both on the pool and inside `withTransaction`.

export type Db = Pool | PoolConnection;
export type SqlValue = string | number | boolean | Date | null | undefined | SqlValue[];

export async function queryRows<T>(db: Db, sql: string, params: SqlValue[] = []): Promise<T[]> {
  const [rows] = await db.query(sql, params);
  return rows as T[];
}

export async function queryOne<T>(db: Db, sql: string, params: SqlValue[] = []): Promise<T | undefined> {
  const rows = await queryRows<T>(db, sql, params);
  return rows[0];
}

export async function execute(db: Db, sql: string, params: SqlValue[] = []): Promise<ResultSetHeader> {
  const [result] = await db.query<ResultSetHeader>(sql, params);
  return result;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "ER_DUP_ENTRY";
}
