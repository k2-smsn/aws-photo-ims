import type { Db } from "../../db/query.ts";
import { execute, isDuplicateKeyError, queryOne, queryRows } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { changeBookingStatus, type BookingStatus } from "../../lib/booking-status.ts";
import { fromCentavos, percentOf, toCentavos } from "../../lib/money.ts";
import { assignInvoiceNumber, placeholderNumber } from "../../lib/numbering.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { recordTransactionStatus } from "../../lib/transaction-status.ts";
import { confirmDeposit } from "./confirm-deposit.ts";

// TRANSACTION AND INVOICE CREATION
// Runs inside the caller's database transaction once a price is agreed. It creates the service transaction, its
// invoice and the invoice items, and moves the booking to AWAITING_DEPOSIT with a payment deadline. The deposit
// is DEPOSIT_PERCENTAGE of the agreed price, rounded half up to the centavo.

export interface CreatedTransaction {
  transactionId: number;
  invoiceId: number;
  invoiceNumber: string;
}

export async function createTransactionWithInvoice(
  db: Db,
  bookingId: number,
  from: BookingStatus,
  agreedPrice: string,
  userId: number,
): Promise<CreatedTransaction> {
  const depositRequired = await depositFor(db, agreedPrice);
  const deadlineHours = await getNumberSetting(db, "PAYMENT_DEADLINE_HOURS");
  const transactionId = await insertTransaction(db, bookingId, agreedPrice, depositRequired, deadlineHours);
  await recordTransactionStatus(db, transactionId, null, "AWAITING_DEPOSIT", userId, "Price agreed");
  const invoiceId = await insertInvoice(db, transactionId, bookingId, agreedPrice, depositRequired);
  const invoiceNumber = await assignInvoiceNumber(db, invoiceId);
  await insertInvoiceItems(db, invoiceId, await invoiceLinesFor(db, bookingId, agreedPrice));
  await setPaymentDeadline(db, bookingId, transactionId);
  await changeBookingStatus(db, { bookingId, from, to: "AWAITING_DEPOSIT", userId, reason: "Price agreed" });
  await confirmIfNoDeposit(db, transactionId, bookingId, depositRequired, userId);
  return { transactionId, invoiceId, invoiceNumber };
}

interface InvoiceLine {
  description: string;
  quantity: number;
  unitPrice: string;
}

async function depositFor(db: Db, agreedPrice: string): Promise<string> {
  const percent = await getNumberSetting(db, "DEPOSIT_PERCENTAGE");
  return fromCentavos(percentOf(toCentavos(agreedPrice), percent));
}

async function insertTransaction(
  db: Db,
  bookingId: number,
  agreedPrice: string,
  depositRequired: string,
  deadlineHours: number,
): Promise<number> {
  try {
    const result = await execute(
      db,
      `INSERT INTO SERVICE_TRANSACTIONS (BookingID, AgreedPrice, DepositRequired, DepositDeadline)
       VALUES (?, ?, ?, NOW() + INTERVAL ? HOUR)`,
      [bookingId, agreedPrice, depositRequired, deadlineHours],
    );
    return result.insertId;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(409, "TRANSACTION_EXISTS", "This booking already has a transaction");
    }
    throw error;
  }
}

// The whole invoice is due when the event day starts in Manila, which is 8 hours before midnight UTC.
async function insertInvoice(
  db: Db,
  transactionId: number,
  bookingId: number,
  total: string,
  deposit: string,
): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO INVOICES (TransactionID, InvoiceNumber, TotalAmount, RequiredDepositAmount, DueAt)
     SELECT ?, ?, ?, ?, TIMESTAMP(EventDate) - INTERVAL 8 HOUR FROM BOOKINGS WHERE BookingID = ?`,
    [transactionId, placeholderNumber(), total, deposit, bookingId],
  );
  return result.insertId;
}

// Items come from the accepted quotation when there is one, otherwise one line for the catalog service.
async function invoiceLinesFor(db: Db, bookingId: number, agreedPrice: string): Promise<InvoiceLine[]> {
  const quoted = await queryRows<InvoiceLine>(
    db,
    `SELECT i.ItemDescription AS description, i.Quantity AS quantity, i.UnitPrice AS unitPrice
     FROM QUOTATION_ITEMS i JOIN QUOTATIONS q ON q.QuotationID = i.QuotationID
     WHERE q.BookingID = ? AND q.QuotationStatus = 'ACCEPTED' ORDER BY i.QuotationItemID`,
    [bookingId],
  );
  if (quoted.length > 0) return quoted;
  const booking = await queryOne<{ ServiceNameSnapshot: string | null }>(
    db,
    "SELECT ServiceNameSnapshot FROM BOOKINGS WHERE BookingID = ?",
    [bookingId],
  );
  return [
    {
      description: booking?.ServiceNameSnapshot ?? "Photography service",
      quantity: 1,
      unitPrice: agreedPrice,
    },
  ];
}

async function insertInvoiceItems(db: Db, invoiceId: number, lines: InvoiceLine[]): Promise<void> {
  for (const line of lines) {
    await execute(
      db,
      "INSERT INTO INVOICE_ITEMS (InvoiceID, ItemDescription, Quantity, UnitPrice) VALUES (?, ?, ?, ?)",
      [invoiceId, line.description, line.quantity, line.unitPrice],
    );
  }
}

async function setPaymentDeadline(db: Db, bookingId: number, transactionId: number): Promise<void> {
  await execute(
    db,
    `UPDATE BOOKINGS b JOIN SERVICE_TRANSACTIONS t ON t.BookingID = b.BookingID
     SET b.PaymentDeadline = t.DepositDeadline WHERE b.BookingID = ? AND t.TransactionID = ?`,
    [bookingId, transactionId],
  );
}

// With a 0 percent deposit setting there is nothing to wait for, so the job enters the pool at once.
async function confirmIfNoDeposit(
  db: Db,
  transactionId: number,
  bookingId: number,
  depositRequired: string,
  userId: number,
): Promise<void> {
  if (toCentavos(depositRequired) > 0) return;
  await confirmDeposit(db, transactionId, bookingId, userId, "No deposit required");
}
