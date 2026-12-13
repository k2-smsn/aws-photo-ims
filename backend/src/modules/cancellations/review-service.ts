import { execute, queryOne, queryRows, type Db } from "../../db/query.ts";
import { afterCommit, withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { changeBookingStatus, type BookingStatus } from "../../lib/booking-status.ts";
import { toCentavos } from "../../lib/money.ts";
import { notifyUser } from "../../lib/notify.ts";
import { changeTransactionStatus, type TransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { insertClaimHistory } from "../jobs/repo.ts";
import { lockInvoiceForPayment, type InvoiceForPayment } from "../payments/apply-payment.ts";
import { expireSessions } from "../payments/online-service.ts";
import { findCancellation, type CancellationRow } from "./repo.ts";

// DECIDING A CANCELLATION
// Approval ends the deal: the transaction and booking become CANCELLED, the employee is taken off the job, open
// cash tickets and online checkouts are cancelled, and the invoice becomes VOID only when nothing was paid.
// Money already paid stays on the invoice, and the customer asks for it back through refund tickets. Locks follow
// the payment order: invoice, transaction, then the request.

export async function approveCancellation(
  auth: AuthContext,
  requestId: number,
  reviewReason: string | null,
): Promise<void> {
  await withTransaction(async (connection) => {
    const invoice = await lockInvoiceForPayment(
      connection,
      await findInvoiceIdOfRequest(connection, requestId),
    );
    const request = await lockPendingRequest(connection, requestId);
    if (request.TransactionStatus === "COMPLETED" || request.TransactionStatus === "CANCELLED") {
      throw new AppError(409, "INVALID_STATE", "The transaction is already finished or cancelled");
    }
    await decide(connection, auth, request, "APPROVED", reviewReason);
    const reason = `Cancellation approved${reviewReason ? `: ${reviewReason}` : ""}`;
    await unassignEmployee(connection, auth, request.TransactionID, reason);
    await cancelDeal(connection, auth, request, reason);
    await closeOpenPayments(connection, invoice.InvoiceID);
    await voidIfUnpaid(connection, invoice);
    await notifyUser(connection, request.CustomerUserID, {
      title: `Booking #${request.BookingID} cancelled`,
      message: `Your cancellation request was approved.${toCentavos(invoice.AmountPaid) > 0 ? " You can ask for a refund of your payments from the invoice page." : ""}`,
      type: "CANCELLATION",
    });
  });
}

export async function rejectCancellation(
  auth: AuthContext,
  requestId: number,
  reviewReason: string,
): Promise<void> {
  await withTransaction(async (connection) => {
    const request = await lockPendingRequest(connection, requestId);
    await decide(connection, auth, request, "REJECTED", reviewReason);
    await notifyUser(connection, request.CustomerUserID, {
      title: `Cancellation of booking #${request.BookingID} declined`,
      message: `Your cancellation request was declined. Reason: ${reviewReason}`,
      type: "CANCELLATION",
    });
  });
}

async function findInvoiceIdOfRequest(db: Db, requestId: number): Promise<number> {
  const row = await queryOne<{ InvoiceID: number }>(
    db,
    `SELECT i.InvoiceID FROM CANCELLATION_REQUESTS cr JOIN INVOICES i ON i.TransactionID = cr.TransactionID
     WHERE cr.CancellationRequestID = ?`,
    [requestId],
  );
  if (!row) throw new AppError(404, "NOT_FOUND", "Request not found");
  return row.InvoiceID;
}

// Locks the transaction before the request, as every other writer of the transaction does after the invoice.
async function lockPendingRequest(db: Db, requestId: number): Promise<CancellationRow> {
  const unlocked = await findCancellation(db, requestId);
  if (!unlocked) throw new AppError(404, "NOT_FOUND", "Request not found");
  await queryOne(db, "SELECT TransactionID FROM SERVICE_TRANSACTIONS WHERE TransactionID = ? FOR UPDATE", [
    unlocked.TransactionID,
  ]);
  const request = (await findCancellation(db, requestId, true))!;
  if (request.RequestStatus !== "PENDING")
    throw new AppError(409, "INVALID_STATE", "This request was already decided");
  return request;
}

async function decide(
  db: Db,
  auth: AuthContext,
  request: CancellationRow,
  status: "APPROVED" | "REJECTED",
  reviewReason: string | null,
): Promise<void> {
  await execute(
    db,
    `UPDATE CANCELLATION_REQUESTS SET RequestStatus = ?, ReviewedByUserID = ?, ReviewReason = ?, ReviewedAt = NOW()
     WHERE CancellationRequestID = ?`,
    [status, auth.userId, reviewReason, request.CancellationRequestID],
  );
  await writeAudit(db, {
    userId: auth.userId,
    entityName: "CANCELLATION_REQUESTS",
    recordId: request.CancellationRequestID,
    actionType: status === "APPROVED" ? "APPROVE" : "REJECT",
    newValues: { transactionId: request.TransactionID, amountPaid: request.AmountPaid },
    reason: reviewReason,
  });
}

async function unassignEmployee(
  db: Db,
  auth: AuthContext,
  transactionId: number,
  reason: string,
): Promise<void> {
  const row = await queryOne<{ EmployeeID: number | null; UserID: number | null }>(
    db,
    `SELECT t.EmployeeID, e.UserID FROM SERVICE_TRANSACTIONS t LEFT JOIN EMPLOYEES e ON e.EmployeeID = t.EmployeeID
     WHERE t.TransactionID = ?`,
    [transactionId],
  );
  if (!row?.EmployeeID) return;
  await insertClaimHistory(db, {
    transactionId,
    employeeId: row.EmployeeID,
    userId: auth.userId,
    action: "MANAGER_REMOVE",
    reason,
  });
  await execute(db, "UPDATE SERVICE_TRANSACTIONS SET EmployeeID = NULL WHERE TransactionID = ?", [
    transactionId,
  ]);
  await notifyUser(db, row.UserID!, {
    title: `Job #${transactionId} was cancelled`,
    message: `The customer's cancellation was approved, so the job is no longer yours.`,
    type: "JOB_UPDATE",
  });
}

async function cancelDeal(
  db: Db,
  auth: AuthContext,
  request: CancellationRow,
  reason: string,
): Promise<void> {
  await changeTransactionStatus(db, {
    transactionId: request.TransactionID,
    from: request.TransactionStatus as TransactionStatus,
    to: "CANCELLED",
    userId: auth.userId,
    reason,
  });
  const booking = await queryOne<{ BookingStatus: BookingStatus }>(
    db,
    "SELECT BookingStatus FROM BOOKINGS WHERE BookingID = ? FOR UPDATE",
    [request.BookingID],
  );
  await changeBookingStatus(db, {
    bookingId: request.BookingID,
    from: booking!.BookingStatus,
    to: "CANCELLED",
    userId: auth.userId,
    reason,
  });
}

// Open cash tickets and unpaid checkouts can no longer be paid; their PayMongo sessions are expired after commit.
async function closeOpenPayments(db: Db, invoiceId: number): Promise<void> {
  await execute(
    db,
    "UPDATE PAYMENT_TICKETS SET TicketStatus = 'CANCELLED' WHERE InvoiceID = ? AND TicketStatus IN ('OPEN', 'ACCEPTED')",
    [invoiceId],
  );
  const pending = await queryRows<{ PaymentID: number; ProviderCheckoutID: string | null }>(
    db,
    "SELECT PaymentID, ProviderCheckoutID FROM PAYMENTS WHERE InvoiceID = ? AND PaymentStatus = 'PENDING' FOR UPDATE",
    [invoiceId],
  );
  await execute(
    db,
    "UPDATE PAYMENTS SET PaymentStatus = 'CANCELLED' WHERE InvoiceID = ? AND PaymentStatus = 'PENDING'",
    [invoiceId],
  );
  const sessions = pending.flatMap((row) => (row.ProviderCheckoutID ? [row.ProviderCheckoutID] : []));
  if (sessions.length > 0) await afterCommit(db, () => expireSessions(sessions));
}

async function voidIfUnpaid(db: Db, invoice: InvoiceForPayment): Promise<void> {
  if (toCentavos(invoice.AmountPaid) > 0) return;
  await execute(db, "UPDATE INVOICES SET InvoiceStatus = 'VOID' WHERE InvoiceID = ?", [invoice.InvoiceID]);
}
