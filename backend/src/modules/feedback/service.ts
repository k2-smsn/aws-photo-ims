import { getPool } from "../../db/pool.ts";
import { execute, isDuplicateKeyError, queryOne, queryRows } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import type { AuthContext } from "../../middleware/auth.ts";

// CUSTOMER FEEDBACK
// One rating from 1 to 5 with an optional comment per COMPLETED transaction, by the transaction's customer. The
// UNIQUE key on TransactionID refuses a second one even when two arrive at once.

export interface FeedbackRow {
  FeedbackID: number;
  TransactionID: number;
  CustomerID: number;
  CustomerName: string;
  Rating: number;
  Comment: string | null;
  SubmittedAt: Date;
  EmployeeName: string | null;
  ServiceNameSnapshot: string | null;
  EventDate: string;
}

export async function submitFeedback(
  auth: AuthContext,
  transactionId: number,
  rating: number,
  comment: string | null,
): Promise<number> {
  const transaction = await queryOne<{ CustomerID: number; TransactionStatus: string }>(
    getPool(),
    "SELECT b.CustomerID, t.TransactionStatus FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID WHERE t.TransactionID = ?",
    [transactionId],
  );
  if (!transaction || transaction.CustomerID !== auth.customerId)
    throw new AppError(404, "NOT_FOUND", "Transaction not found");
  if (transaction.TransactionStatus !== "COMPLETED")
    throw new AppError(409, "NOT_COMPLETED", "Feedback opens once the job is completed");
  try {
    const result = await execute(
      getPool(),
      "INSERT INTO CUSTOMER_FEEDBACK (TransactionID, CustomerID, Rating, Comment) VALUES (?, ?, ?, ?)",
      [transactionId, auth.customerId, rating, comment],
    );
    return result.insertId;
  } catch (error) {
    if (isDuplicateKeyError(error))
      throw new AppError(409, "FEEDBACK_EXISTS", "Feedback for this booking was already sent");
    throw error;
  }
}

export async function listFeedback(filter: { customerId?: number }): Promise<FeedbackRow[]> {
  return queryRows<FeedbackRow>(
    getPool(),
    `SELECT f.*, c.FullName AS CustomerName, e.FullName AS EmployeeName, b.ServiceNameSnapshot, b.EventDate
     FROM CUSTOMER_FEEDBACK f
     JOIN CUSTOMERS c ON c.CustomerID = f.CustomerID
     JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = f.TransactionID
     JOIN BOOKINGS b ON b.BookingID = t.BookingID
     LEFT JOIN EMPLOYEES e ON e.EmployeeID = t.EmployeeID
     WHERE (? IS NULL OR f.CustomerID = ?)
     ORDER BY f.SubmittedAt DESC LIMIT 500`,
    [filter.customerId ?? null, filter.customerId ?? null],
  );
}
