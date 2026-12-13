import type { PoolConnection } from "mysql2/promise";
import { getPool } from "./pool.ts";

// DATABASE TRANSACTIONS
// Every write that touches more than one table runs inside `withTransaction`. The work commits only when the
// callback finishes; any error rolls everything back and is thrown again to the caller.

export async function withTransaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    return await runInTransaction(connection, work);
  } finally {
    connection.release();
  }
}

async function runInTransaction<T>(
  connection: PoolConnection,
  work: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  await connection.beginTransaction();
  try {
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}
