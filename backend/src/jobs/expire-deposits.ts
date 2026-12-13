import { getPool } from "../db/pool.ts";
import { execute, queryOne, queryRows, type Db } from "../db/query.ts";
import { withTransaction } from "../db/transaction.ts";
import { changeBookingStatus } from "../lib/booking-status.ts";
import { toCentavos } from "../lib/money.ts";
import { notifyPermissionHolders, notifyUser } from "../lib/notify.ts";
import { changeTransactionStatus } from "../lib/transaction-status.ts";
import { lockInvoiceForPayment, type InvoiceForPayment } from "../modules/payments/apply-payment.ts";

// UNPAID DEPOSITS
// After PaymentDeadline a booking whose deposit is still not covered becomes EXPIRED and its transaction
// CANCELLED. The invoice becomes VOID when nothing was paid; when part of the deposit was paid it stays as it is
// and managers are told to refund it. Open cash tickets for the invoice are cancelled.

export async function expireUnpaidDeposits(): Promise<number> {
  let expired = 0;
  for (const invoiceId of await findOverdueInvoices()) {
    if (await withTransaction((connection) => expireOne(connection, invoiceId))) expired += 1;
  }
  return expired;
}

async function findOverdueInvoices(): Promise<number[]> {
  const rows = await queryRows<{ InvoiceID: number }>(
    getPool(),
    `SELECT i.InvoiceID FROM BOOKINGS b
     JOIN SERVICE_TRANSACTIONS t ON t.BookingID = b.BookingID JOIN INVOICES i ON i.TransactionID = t.TransactionID
     WHERE b.BookingStatus = 'AWAITING_DEPOSIT' AND b.PaymentDeadline <= NOW() LIMIT 200`,
  );
  return rows.map((row) => row.InvoiceID);
}

// Checked again under the invoice lock, because a payment may have landed since the search.
async function expireOne(db: Db, invoiceId: number): Promise<boolean> {
  const invoice = await lockInvoiceForPayment(db, invoiceId);
  if (!(await isStillOverdue(db, invoice))) return false;
  await cancelOpenTickets(db, invoiceId);
  await changeTransactionStatus(db, {
    transactionId: invoice.TransactionID,
    from: "AWAITING_DEPOSIT",
    to: "CANCELLED",
    userId: null,
    reason: REASON,
  });
  await changeBookingStatus(db, {
    bookingId: invoice.BookingID,
    from: "AWAITING_DEPOSIT",
    to: "EXPIRED",
    userId: null,
    reason: REASON,
  });
  await closeInvoice(db, invoice);
  await notifyExpired(db, invoice);
  return true;
}

const REASON = "The deposit was not paid before the deadline";

async function isStillOverdue(db: Db, invoice: InvoiceForPayment): Promise<boolean> {
  if (invoice.TransactionStatus !== "AWAITING_DEPOSIT") return false;
  if (toCentavos(invoice.AmountPaid) >= toCentavos(invoice.RequiredDepositAmount)) return false;
  const row = await queryOne<{ overdue: number }>(
    db,
    "SELECT BookingStatus = 'AWAITING_DEPOSIT' AND PaymentDeadline <= NOW() AS overdue FROM BOOKINGS WHERE BookingID = ? FOR UPDATE",
    [invoice.BookingID],
  );
  return Boolean(row?.overdue);
}

async function cancelOpenTickets(db: Db, invoiceId: number): Promise<void> {
  await execute(
    db,
    "UPDATE PAYMENT_TICKETS SET TicketStatus = 'CANCELLED' WHERE InvoiceID = ? AND TicketStatus IN ('OPEN', 'ACCEPTED')",
    [invoiceId],
  );
}

async function closeInvoice(db: Db, invoice: InvoiceForPayment): Promise<void> {
  if (toCentavos(invoice.AmountPaid) > 0) {
    await notifyPermissionHolders(db, "refund.review", {
      title: `Refund the partial deposit on ${invoice.InvoiceNumber}`,
      message: `Booking #${invoice.BookingID} expired with PHP ${invoice.AmountPaid} paid of its deposit. The customer should get it back.`,
      type: "PAYMENT_PROBLEM",
    });
    return;
  }
  await execute(db, "UPDATE INVOICES SET InvoiceStatus = 'VOID' WHERE InvoiceID = ?", [invoice.InvoiceID]);
}

async function notifyExpired(db: Db, invoice: InvoiceForPayment): Promise<void> {
  await notifyUser(db, invoice.CustomerUserID, {
    title: `Booking #${invoice.BookingID} expired`,
    message: `The deposit for booking #${invoice.BookingID} was not paid in time, so the booking expired. You can book again from the catalog.`,
    type: "BOOKING_STATUS",
  });
}
