import type { Db } from "../db/query.ts";
import { execute } from "../db/query.ts";
import { AppError } from "./app-error.ts";

// TRANSACTION STATUS CHANGES
// Every change of TransactionStatus goes through `changeTransactionStatus`, which writes SERVICE_STATUS_HISTORY
// in the same transaction. The UPDATE only matches the expected current status, so concurrent changes cannot
// both succeed.

export type TransactionStatus =
  | "AWAITING_DEPOSIT"
  | "AVAILABLE"
  | "CLAIMED"
  | "IN_PROGRESS"
  | "POST_PROCESSING"
  | "READY_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED";

export interface TransactionStatusChange {
  transactionId: number;
  from: TransactionStatus;
  to: TransactionStatus;
  userId: number | null;
  reason?: string | null;
}

export async function changeTransactionStatus(db: Db, change: TransactionStatusChange): Promise<void> {
  await updateStatusIfCurrent(db, change);
  await recordTransactionStatus(
    db,
    change.transactionId,
    change.from,
    change.to,
    change.userId,
    change.reason ?? null,
  );
}

export async function recordTransactionStatus(
  db: Db,
  transactionId: number,
  from: TransactionStatus | null,
  to: TransactionStatus,
  userId: number | null,
  reason: string | null,
): Promise<void> {
  await execute(
    db,
    `INSERT INTO SERVICE_STATUS_HISTORY (TransactionID, UpdatedByUserID, PreviousStatus, NewStatus, Reason)
     VALUES (?, ?, ?, ?, ?)`,
    [transactionId, userId, from, to, reason],
  );
}

async function updateStatusIfCurrent(db: Db, change: TransactionStatusChange): Promise<void> {
  const result = await execute(
    db,
    "UPDATE SERVICE_TRANSACTIONS SET TransactionStatus = ? WHERE TransactionID = ? AND TransactionStatus = ?",
    [change.to, change.transactionId, change.from],
  );
  if (result.affectedRows !== 1) {
    throw new AppError(409, "INVALID_STATE", "The job changed in the meantime. Reload and try again.");
  }
}
