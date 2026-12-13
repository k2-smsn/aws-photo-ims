import { execute, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { fromCentavos, toCentavos } from "../../lib/money.ts";
import { notifyPermissionHolders, notifyUser } from "../../lib/notify.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { committedRefundCentavos, findRefundTicket, type RefundTicketRow } from "./repo.ts";

// REFUND TICKETS
// The customer names the transaction and the exact PAID payment; the payment row is locked so two tickets on the
// same payment are checked one after the other, and their total never exceeds what was paid.

export interface RefundRequest {
  transactionId: number;
  paymentId: number;
  amount: string;
  reason: string;
}

export async function requestRefund(auth: AuthContext, request: RefundRequest): Promise<number> {
  return withTransaction(async (connection) => {
    const payment = await lockOwnPayment(connection, auth, request);
    await assertWithinPaid(connection, payment.PaymentID, payment.PaymentAmount, request.amount, null);
    const result = await execute(
      connection,
      `INSERT INTO REFUND_TICKETS (TransactionID, PaymentID, CustomerID, RequestReason, RequestedAmount)
       VALUES (?, ?, ?, ?, ?)`,
      [request.transactionId, request.paymentId, auth.customerId, request.reason, request.amount],
    );
    await notifyPermissionHolders(connection, "refund.review", {
      title: `Refund requested on payment ${request.paymentId}`,
      message: `A customer asked for PHP ${request.amount} back. Reason: ${request.reason}`,
      type: "REFUND",
    });
    return result.insertId;
  });
}

export async function withdrawRefund(auth: AuthContext, ticketId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await findRefundTicket(connection, ticketId, true);
    if (!ticket || ticket.CustomerID !== auth.customerId) throw ticketNotFound();
    requireTicketStatus(ticket, "PENDING");
    await execute(
      connection,
      "UPDATE REFUND_TICKETS SET TicketStatus = 'WITHDRAWN' WHERE RefundTicketID = ?",
      [ticketId],
    );
  });
}

export async function reviewRefund(
  auth: AuthContext,
  ticketId: number,
  decision: "APPROVED" | "REJECTED",
  reviewReason: string,
): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await lockTicketWithPayment(connection, ticketId);
    requireTicketStatus(ticket, "PENDING");
    if (decision === "APPROVED") {
      await assertWithinPaid(
        connection,
        ticket.PaymentID,
        ticket.PaymentAmount,
        ticket.RequestedAmount,
        ticketId,
      );
    }
    await execute(
      connection,
      "UPDATE REFUND_TICKETS SET TicketStatus = ?, ReviewedByUserID = ?, ReviewReason = ?, ReviewedAt = NOW() WHERE RefundTicketID = ?",
      [decision, auth.userId, reviewReason, ticketId],
    );
    await writeAudit(connection, {
      userId: auth.userId,
      entityName: "REFUND_TICKETS",
      recordId: ticketId,
      actionType: decision === "APPROVED" ? "APPROVE" : "REJECT",
      newValues: { amount: ticket.RequestedAmount, paymentId: ticket.PaymentID },
      reason: reviewReason,
    });
    await notifyUser(connection, ticket.CustomerUserID, {
      title: `Refund request ${decision === "APPROVED" ? "approved" : "declined"}`,
      message: `Your refund request of PHP ${ticket.RequestedAmount} was ${decision === "APPROVED" ? "approved and will be processed soon" : "declined"}. ${reviewReason}`,
      type: "REFUND",
    });
  });
}

// The payment row is locked before the ticket, the same order as when the ticket was opened.
export async function lockTicketWithPayment(db: Db, ticketId: number): Promise<RefundTicketRow> {
  const unlocked = await findRefundTicket(db, ticketId);
  if (!unlocked) throw ticketNotFound();
  await queryOne(db, "SELECT PaymentID FROM PAYMENTS WHERE PaymentID = ? FOR UPDATE", [unlocked.PaymentID]);
  return (await findRefundTicket(db, ticketId, true))!;
}

export function requireTicketStatus(ticket: RefundTicketRow, status: RefundTicketRow["TicketStatus"]): void {
  if (ticket.TicketStatus !== status) {
    throw new AppError(409, "INVALID_STATE", `This refund ticket is ${ticket.TicketStatus.toLowerCase()}`);
  }
}

export async function assertWithinPaid(
  db: Db,
  paymentId: number,
  paymentAmount: string,
  amount: string,
  exceptTicketId: number | null,
): Promise<void> {
  const available =
    toCentavos(paymentAmount) - (await committedRefundCentavos(db, paymentId, exceptTicketId));
  if (toCentavos(amount) > available) {
    throw new AppError(
      409,
      "REFUND_TOO_LARGE",
      `At most PHP ${fromCentavos(Math.max(available, 0))} of this payment can still be refunded`,
    );
  }
}

// The payment must be PAID, belong to the named transaction, and that transaction to this customer.
async function lockOwnPayment(db: Db, auth: AuthContext, request: RefundRequest) {
  const payment = await queryOne<{
    PaymentID: number;
    PaymentAmount: string;
    PaymentStatus: string;
    TransactionID: number;
    CustomerID: number;
  }>(
    db,
    `SELECT p.PaymentID, p.PaymentAmount, p.PaymentStatus, i.TransactionID, b.CustomerID
     FROM PAYMENTS p JOIN INVOICES i ON i.InvoiceID = p.InvoiceID
     JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = i.TransactionID JOIN BOOKINGS b ON b.BookingID = t.BookingID
     WHERE p.PaymentID = ? FOR UPDATE OF p`,
    [request.paymentId],
  );
  if (!payment || payment.CustomerID !== auth.customerId)
    throw new AppError(404, "NOT_FOUND", "Payment not found");
  if (payment.TransactionID !== request.transactionId) {
    throw new AppError(400, "PAYMENT_MISMATCH", "This payment does not belong to that transaction");
  }
  if (payment.PaymentStatus !== "PAID")
    throw new AppError(409, "NOT_PAID", "Only a paid payment can be refunded");
  return payment;
}

function ticketNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Refund ticket not found");
}
