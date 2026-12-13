import type { Db } from "../../db/query.ts";
import { execute, queryOne } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { fromCentavos, toCentavos } from "../../lib/money.ts";
import { notifyPermissionHolders, notifyUser } from "../../lib/notify.ts";
import { confirmDeposit } from "../transactions/confirm-deposit.ts";

// APPLYING A PAID AMOUNT TO AN INVOICE
// Used by the PayMongo webhook and by resolved cash tickets, always inside their database transaction. The
// invoice row is locked first, which is the lock order every payment and expiry job follows. AmountPaid only ever
// holds money applied here, so it equals the sum of the applied PAID payments and never exceeds the total.

export interface InvoiceForPayment {
  InvoiceID: number;
  InvoiceNumber: string;
  TransactionID: number;
  TotalAmount: string;
  RequiredDepositAmount: string;
  AmountPaid: string;
  InvoiceStatus: string;
  TransactionStatus: string;
  BookingID: number;
  CustomerUserID: number;
}

export async function lockInvoiceForPayment(db: Db, invoiceId: number): Promise<InvoiceForPayment> {
  const invoice = await queryOne<InvoiceForPayment>(
    db,
    `SELECT i.InvoiceID, i.InvoiceNumber, i.TransactionID, i.TotalAmount, i.RequiredDepositAmount, i.AmountPaid,
            i.InvoiceStatus, t.TransactionStatus, t.BookingID, c.UserID AS CustomerUserID
     FROM INVOICES i
     JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = i.TransactionID
     JOIN BOOKINGS b ON b.BookingID = t.BookingID
     JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
     WHERE i.InvoiceID = ? FOR UPDATE`,
    [invoiceId],
  );
  if (!invoice) throw new AppError(404, "NOT_FOUND", "Invoice not found");
  return invoice;
}

// True when the invoice can take this amount: it is open and the amount fits in the balance.
export function canTake(invoice: InvoiceForPayment, amount: string): boolean {
  const open = invoice.InvoiceStatus === "UNPAID" || invoice.InvoiceStatus === "PARTIALLY_PAID";
  return open && toCentavos(amount) > 0 && toCentavos(amount) <= balanceOf(invoice);
}

export function assertCanTake(invoice: InvoiceForPayment, amount: string): void {
  if (!canTake(invoice, amount)) {
    throw new AppError(
      409,
      "OVERPAYMENT",
      `The amount must be above zero and at most the balance of PHP ${fromCentavos(balanceOf(invoice))}`,
    );
  }
}

export async function applyPayment(
  db: Db,
  invoice: InvoiceForPayment,
  paymentId: number,
  amount: string,
  userId: number | null,
): Promise<void> {
  assertCanTake(invoice, amount);
  const amountPaid = fromCentavos(toCentavos(invoice.AmountPaid) + toCentavos(amount));
  const status = amountPaid === invoice.TotalAmount ? "PAID" : "PARTIALLY_PAID";
  await execute(db, "UPDATE INVOICES SET AmountPaid = ?, InvoiceStatus = ? WHERE InvoiceID = ?", [
    amountPaid,
    status,
    invoice.InvoiceID,
  ]);
  await confirmIfDepositCovered(db, invoice, amountPaid, userId);
  await writeAudit(db, {
    userId,
    entityName: "PAYMENTS",
    recordId: paymentId,
    actionType: "PAYMENT_VERIFIED",
    oldValues: { amountPaid: invoice.AmountPaid, invoiceStatus: invoice.InvoiceStatus },
    newValues: { amount, amountPaid, invoiceStatus: status },
  });
  await notifyPaymentReceived(db, invoice, amount, status);
}

function balanceOf(invoice: InvoiceForPayment): number {
  return toCentavos(invoice.TotalAmount) - toCentavos(invoice.AmountPaid);
}

async function confirmIfDepositCovered(
  db: Db,
  invoice: InvoiceForPayment,
  amountPaid: string,
  userId: number | null,
): Promise<void> {
  if (invoice.TransactionStatus !== "AWAITING_DEPOSIT") return;
  if (toCentavos(amountPaid) < toCentavos(invoice.RequiredDepositAmount)) return;
  await confirmDeposit(db, invoice.TransactionID, invoice.BookingID, userId, "Deposit paid");
}

async function notifyPaymentReceived(
  db: Db,
  invoice: InvoiceForPayment,
  amount: string,
  status: string,
): Promise<void> {
  const message = `PHP ${amount} was received for invoice ${invoice.InvoiceNumber}. The invoice is now ${status.replace("_", " ").toLowerCase()}.`;
  await notifyUser(db, invoice.CustomerUserID, {
    title: "Payment received",
    message,
    type: "PAYMENT_RECEIVED",
  });
  await notifyPermissionHolders(db, "invoice.manage", {
    title: `Payment for ${invoice.InvoiceNumber}`,
    message,
    type: "PAYMENT_RECEIVED",
  });
}
