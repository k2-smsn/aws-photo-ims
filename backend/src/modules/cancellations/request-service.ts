import { execute, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { notifyPermissionHolders } from "../../lib/notify.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { findCancellation, hasPendingRequest } from "./repo.ts";

// ASKING TO CANCEL
// A customer asks to cancel a deal that has a transaction and is not finished; a manager decides. While a request
// is PENDING no second one can be made, and the customer may withdraw it.

const CLOSED_STATUSES = ["COMPLETED", "CANCELLED"];

export async function requestCancellation(
  auth: AuthContext,
  transactionId: number,
  reason: string,
): Promise<number> {
  return withTransaction(async (connection) => {
    const transaction = await lockOwnTransaction(connection, auth, transactionId);
    if (CLOSED_STATUSES.includes(transaction.TransactionStatus)) {
      throw new AppError(409, "INVALID_STATE", "This booking is already finished or cancelled");
    }
    if (await hasPendingRequest(connection, transactionId)) {
      throw new AppError(409, "REQUEST_PENDING", "A cancellation request is already waiting for review");
    }
    const result = await execute(
      connection,
      "INSERT INTO CANCELLATION_REQUESTS (TransactionID, CustomerID, RequestReason) VALUES (?, ?, ?)",
      [transactionId, auth.customerId, reason],
    );
    await notifyPermissionHolders(connection, "cancellation.review", {
      title: `Cancellation requested for booking #${transaction.BookingID}`,
      message: `The customer asked to cancel booking #${transaction.BookingID}. Reason: ${reason}`,
      type: "CANCELLATION",
    });
    return result.insertId;
  });
}

export async function withdrawCancellation(auth: AuthContext, requestId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const request = await findCancellation(connection, requestId, true);
    if (!request || request.CustomerID !== auth.customerId)
      throw new AppError(404, "NOT_FOUND", "Request not found");
    if (request.RequestStatus !== "PENDING")
      throw new AppError(409, "INVALID_STATE", "This request was already decided");
    await execute(
      connection,
      "UPDATE CANCELLATION_REQUESTS SET RequestStatus = 'WITHDRAWN' WHERE CancellationRequestID = ?",
      [requestId],
    );
  });
}

async function lockOwnTransaction(db: Db, auth: AuthContext, transactionId: number) {
  const row = await queryOne<{ TransactionStatus: string; BookingID: number; CustomerID: number }>(
    db,
    `SELECT t.TransactionStatus, t.BookingID, b.CustomerID FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID
     WHERE t.TransactionID = ? FOR UPDATE OF t`,
    [transactionId],
  );
  if (!row || row.CustomerID !== auth.customerId)
    throw new AppError(404, "NOT_FOUND", "Transaction not found");
  return row;
}
