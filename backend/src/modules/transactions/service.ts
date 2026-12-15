import type { Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { execute } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { changeBookingStatus } from "../../lib/booking-status.ts";
import { notifyUser } from "../../lib/notify.ts";
import { getBusinessProfile, type BusinessProfile } from "../../lib/settings.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { listTickets, type TicketRow } from "../payments/cash-service.ts";
import { listRefundTickets, type RefundTicketRow } from "../refunds/repo.ts";
import { loadVisibleInvoiceTransaction, loadVisibleTransaction } from "./access.ts";
import {
  findInvoice,
  findTransaction,
  listInvoiceItems,
  listPayments,
  listServiceHistory,
  type InvoiceItemRow,
  type InvoiceRow,
  type PaymentRow,
  type ServiceHistoryRow,
  type TransactionRow,
} from "./repo.ts";

// TRANSACTION AND INVOICE VIEWS AND VOIDING

export interface TransactionDetail {
  transaction: TransactionRow;
  statusHistory: ServiceHistoryRow[];
}

export interface InvoiceDetail {
  invoice: InvoiceRow;
  transaction: TransactionRow;
  items: InvoiceItemRow[];
  payments: PaymentRow[];
  tickets: TicketRow[];
  refundTickets: RefundTicketRow[];
  business: BusinessProfile;
}

export async function getTransactionDetail(
  db: Db,
  auth: AuthContext,
  transactionId: number,
): Promise<TransactionDetail> {
  const transaction = await loadVisibleTransaction(db, auth, transactionId);
  return { transaction, statusHistory: await listServiceHistory(db, transactionId) };
}

export async function getInvoiceDetail(db: Db, auth: AuthContext, invoiceId: number): Promise<InvoiceDetail> {
  const transaction = await loadVisibleInvoiceTransaction(db, auth, invoiceId);
  const invoice = (await findInvoice(db, invoiceId))!;
  const items = await listInvoiceItems(db, invoiceId);
  const payments = await listPayments(db, invoiceId);
  const tickets = await listTickets({ invoiceId });
  const refundTickets = await listRefundTickets(db, { invoiceId });
  const business = await getBusinessProfile(db);
  return { invoice, transaction, items, payments, tickets, refundTickets, business };
}

// Voiding ends an unpaid deal: the invoice becomes VOID, and the transaction and booking become CANCELLED.
export async function voidInvoice(userId: number, invoiceId: number, reason: string): Promise<void> {
  await withTransaction(async (connection) => {
    const invoice = await lockVoidableInvoice(connection, invoiceId);
    const transaction = (await findTransaction(connection, invoice.TransactionID))!;
    await execute(connection, "UPDATE INVOICES SET InvoiceStatus = 'VOID' WHERE InvoiceID = ?", [invoiceId]);
    await cancelUnpaidDeal(connection, transaction, userId, reason);
    await writeAudit(connection, {
      userId,
      entityName: "INVOICES",
      recordId: invoiceId,
      actionType: "VOID",
      oldValues: { invoiceStatus: invoice.InvoiceStatus },
      newValues: { invoiceStatus: "VOID" },
      reason,
    });
    await notifyUser(connection, transaction.CustomerUserID, {
      title: `Invoice ${invoice.InvoiceNumber} was voided`,
      message: `Invoice ${invoice.InvoiceNumber} for booking #${transaction.BookingID} was voided and the booking cancelled. Reason: ${reason}`,
      type: "INVOICE_VOIDED",
    });
  });
}

async function lockVoidableInvoice(db: Db, invoiceId: number): Promise<InvoiceRow> {
  const invoice = await findInvoice(db, invoiceId, true);
  if (!invoice) throw new AppError(404, "NOT_FOUND", "Invoice not found");
  if (invoice.InvoiceStatus !== "UNPAID" || invoice.AmountPaid !== "0.00") {
    throw new AppError(409, "INVALID_STATE", "Only an invoice with nothing paid can be voided");
  }
  return invoice;
}

async function cancelUnpaidDeal(
  db: Db,
  transaction: TransactionRow,
  userId: number,
  reason: string,
): Promise<void> {
  if (transaction.TransactionStatus !== "AWAITING_DEPOSIT") {
    throw new AppError(409, "INVALID_STATE", "Only a transaction still awaiting its deposit can be voided");
  }
  await changeTransactionStatus(db, {
    transactionId: transaction.TransactionID,
    from: "AWAITING_DEPOSIT",
    to: "CANCELLED",
    userId,
    reason: `Invoice voided: ${reason}`,
  });
  await changeBookingStatus(db, {
    bookingId: transaction.BookingID,
    from: "AWAITING_DEPOSIT",
    to: "CANCELLED",
    userId,
    reason: `Invoice voided: ${reason}`,
  });
}
