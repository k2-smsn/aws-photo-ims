import type { PoolConnection } from "mysql2/promise";
import type { Db } from "./query.ts";
import { getPool } from "./pool.ts";

// DATABASE TRANSACTIONS
// Every write that touches more than one table runs inside `withTransaction`. The work commits only when the
// callback finishes; any error rolls everything back and is thrown again to the caller. Side effects outside the
// database, such as emails, are registered with `afterCommit` and run only once the commit succeeded.

export async function withTransaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    const result = await runInTransaction(connection, work);
    await runAfterCommit(connection);
    return result;
  } finally {
    pendingCallbacks.delete(connection);
    connection.release();
  }
}

// Outside a transaction the callback runs at once, because there is nothing left to wait for.
export async function afterCommit(db: Db, callback: () => Promise<void>): Promise<void> {
  const queue = pendingCallbacks.get(db as PoolConnection);
  if (queue) queue.push(callback);
  else await runSafely(callback);
}

const pendingCallbacks = new WeakMap<PoolConnection, (() => Promise<void>)[]>();

async function runInTransaction<T>(
  connection: PoolConnection,
  work: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  await connection.beginTransaction();
  pendingCallbacks.set(connection, []);
  try {
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function runAfterCommit(connection: PoolConnection): Promise<void> {
  const queue = pendingCallbacks.get(connection) ?? [];
  pendingCallbacks.delete(connection);
  for (const callback of queue) await runSafely(callback);
}

// The data is already saved, so a failing side effect is logged instead of failing the request.
async function runSafely(callback: () => Promise<void>): Promise<void> {
  try {
    await callback();
  } catch (error) {
    console.error("After-commit task failed", error);
  }
}
