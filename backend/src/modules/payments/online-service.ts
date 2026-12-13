import { getConfig } from "../../config/env.ts";
import { getPool } from "../../db/pool.ts";
import { execute, queryOne, queryRows, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { fromCentavos, toCentavos } from "../../lib/money.ts";
import { notifyPermissionHolders } from "../../lib/notify.ts";
import { createCheckoutSession, expireCheckoutSession } from "../../lib/paymongo.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { applyPayment, canTake, lockInvoiceForPayment, type InvoiceForPayment } from "./apply-payment.ts";

// ONLINE PAYMENTS
// Checkout creates a PENDING payment and a PayMongo checkout session. Only the signed webhook marks the payment
// PAID; the success page just polls the payment status. Every writer locks the invoice before its payments,
// tickets, transaction and booking, so the webhook, checkout, cash and expiry jobs cannot deadlock each other.

export type CheckoutType = "deposit" | "balance";

export interface CheckoutStart {
  paymentId: number;
  checkoutUrl: string;
  amount: string;
}

export async function startCheckout(
  auth: AuthContext,
  invoiceId: number,
  type: CheckoutType,
): Promise<CheckoutStart> {
  const prepared = await withTransaction((connection) => preparePayment(connection, auth, invoiceId, type));
  await expireSessions(prepared.replacedSessions);
  const session = await createSessionOrFail(prepared, invoiceId);
  await execute(getPool(), "UPDATE PAYMENTS SET ProviderCheckoutID = ? WHERE PaymentID = ?", [
    session.id,
    prepared.paymentId,
  ]);
  return { paymentId: prepared.paymentId, checkoutUrl: session.checkoutUrl, amount: prepared.amount };
}

export interface PaymentStatus {
  PaymentID: number;
  InvoiceID: number;
  PaymentStatus: string;
  PaymentAmount: string;
  PaymentMethod: string;
}

export async function getOwnPaymentStatus(auth: AuthContext, paymentId: number): Promise<PaymentStatus> {
  const row = await queryOne<PaymentStatus & { CustomerID: number }>(
    getPool(),
    `SELECT p.PaymentID, p.InvoiceID, p.PaymentStatus, p.PaymentAmount, p.PaymentMethod, b.CustomerID
     FROM PAYMENTS p JOIN INVOICES i ON i.InvoiceID = p.InvoiceID
     JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = i.TransactionID JOIN BOOKINGS b ON b.BookingID = t.BookingID
     WHERE p.PaymentID = ?`,
    [paymentId],
  );
  if (!row || row.CustomerID !== auth.customerId) throw new AppError(404, "NOT_FOUND", "Payment not found");
  const { CustomerID: _owner, ...status } = row;
  return status;
}

export interface PaidEvent {
  checkoutSessionId: string;
  metadataPaymentId: number | null;
  providerPaymentId: string;
  amountCentavos: number;
}

export type WebhookOutcome = "applied" | "already_paid" | "not_applied" | "unknown_payment";

// Idempotent: the invoice and then the payment are locked, and a payment that is already PAID is left as it is.
export async function recordPaidCheckout(event: PaidEvent): Promise<WebhookOutcome> {
  return withTransaction(async (connection) => {
    const found = await findPaymentForEvent(connection, event);
    if (!found) return "unknown_payment";
    const invoice = await lockInvoiceForPayment(connection, found.InvoiceID);
    const payment = await lockPayment(connection, found.PaymentID);
    if (payment.PaymentStatus === "PAID") return "already_paid";
    if (toCentavos(payment.PaymentAmount) !== event.amountCentavos)
      return flagMismatch(connection, payment, event);
    await markPaid(connection, payment.PaymentID, event.providerPaymentId);
    if (!canTake(invoice, payment.PaymentAmount)) return flagRefundNeeded(connection, payment, invoice);
    await applyPayment(connection, invoice, payment.PaymentID, payment.PaymentAmount, null);
    return "applied";
  });
}

interface PreparedPayment {
  paymentId: number;
  amount: string;
  invoiceNumber: string;
  replacedSessions: string[];
}

async function preparePayment(
  db: Db,
  auth: AuthContext,
  invoiceId: number,
  type: CheckoutType,
): Promise<PreparedPayment> {
  const invoice = await lockInvoiceForPayment(db, invoiceId);
  assertOwnPayableInvoice(auth, invoice);
  const amount = checkoutAmount(invoice, type);
  const replacedSessions = await cancelPendingCheckouts(db, invoiceId);
  const result = await execute(
    db,
    "INSERT INTO PAYMENTS (InvoiceID, PaymentMethod, PaymentAmount, PaymentStatus) VALUES (?, 'PAYMONGO', ?, 'PENDING')",
    [invoiceId, amount],
  );
  return { paymentId: result.insertId, amount, invoiceNumber: invoice.InvoiceNumber, replacedSessions };
}

function assertOwnPayableInvoice(auth: AuthContext, invoice: InvoiceForPayment): void {
  if (invoice.CustomerUserID !== auth.userId) throw new AppError(404, "NOT_FOUND", "Invoice not found");
  const open = invoice.InvoiceStatus === "UNPAID" || invoice.InvoiceStatus === "PARTIALLY_PAID";
  if (!open || invoice.TransactionStatus === "CANCELLED") {
    throw new AppError(409, "INVALID_STATE", "This invoice cannot be paid");
  }
}

// `deposit` is what is still owed of the deposit; `balance` is the whole remaining balance.
function checkoutAmount(invoice: InvoiceForPayment, type: CheckoutType): string {
  const paid = toCentavos(invoice.AmountPaid);
  const owed =
    type === "deposit"
      ? toCentavos(invoice.RequiredDepositAmount) - paid
      : toCentavos(invoice.TotalAmount) - paid;
  if (owed <= 0) {
    throw new AppError(
      409,
      "NOTHING_DUE",
      type === "deposit" ? "The deposit is already paid" : "Nothing is due",
    );
  }
  return fromCentavos(owed);
}

// Only one online checkout stays open per invoice, so an old session cannot be paid on top of a new one.
async function cancelPendingCheckouts(db: Db, invoiceId: number): Promise<string[]> {
  const rows = await queryRows<{ PaymentID: number; ProviderCheckoutID: string | null }>(
    db,
    `SELECT PaymentID, ProviderCheckoutID FROM PAYMENTS
     WHERE InvoiceID = ? AND PaymentMethod = 'PAYMONGO' AND PaymentStatus = 'PENDING' FOR UPDATE`,
    [invoiceId],
  );
  for (const row of rows) {
    await execute(db, "UPDATE PAYMENTS SET PaymentStatus = 'CANCELLED' WHERE PaymentID = ?", [row.PaymentID]);
  }
  return rows.flatMap((row) => (row.ProviderCheckoutID ? [row.ProviderCheckoutID] : []));
}

export async function expireSessions(sessionIds: string[]): Promise<void> {
  for (const sessionId of sessionIds) {
    await expireCheckoutSession(sessionId).catch((error: unknown) =>
      console.error("Could not expire", sessionId, error),
    );
  }
}

async function createSessionOrFail(prepared: PreparedPayment, invoiceId: number) {
  const appUrl = getConfig().APP_URL;
  try {
    return await createCheckoutSession({
      paymentId: prepared.paymentId,
      invoiceId,
      amountCentavos: toCentavos(prepared.amount),
      itemName: `Invoice ${prepared.invoiceNumber}`,
      description: `Payment for invoice ${prepared.invoiceNumber}`,
      successUrl: `${appUrl}/payments/result?payment=${prepared.paymentId}`,
      cancelUrl: `${appUrl}/invoices/${invoiceId}?cancelled=1`,
    });
  } catch (error) {
    await execute(getPool(), "UPDATE PAYMENTS SET PaymentStatus = 'FAILED' WHERE PaymentID = ?", [
      prepared.paymentId,
    ]);
    throw error;
  }
}

interface PaymentRow {
  PaymentID: number;
  InvoiceID: number;
  PaymentAmount: string;
  PaymentStatus: string;
  ProviderCheckoutID: string | null;
}

// Found by the stored session ID; the metadata ID is the fallback when saving the session ID failed. Read without
// a lock, because the invoice is locked before the payment.
async function findPaymentForEvent(db: Db, event: PaidEvent): Promise<PaymentRow | undefined> {
  const bySession = await queryOne<PaymentRow>(
    db,
    "SELECT * FROM PAYMENTS WHERE ProviderCheckoutID = ? AND PaymentMethod = 'PAYMONGO'",
    [event.checkoutSessionId],
  );
  if (bySession || event.metadataPaymentId === null) return bySession;
  return queryOne<PaymentRow>(
    db,
    "SELECT * FROM PAYMENTS WHERE PaymentID = ? AND PaymentMethod = 'PAYMONGO' AND ProviderCheckoutID IS NULL",
    [event.metadataPaymentId],
  );
}

async function lockPayment(db: Db, paymentId: number): Promise<PaymentRow> {
  return (await queryOne<PaymentRow>(db, "SELECT * FROM PAYMENTS WHERE PaymentID = ? FOR UPDATE", [
    paymentId,
  ]))!;
}

async function markPaid(db: Db, paymentId: number, providerPaymentId: string): Promise<void> {
  await execute(
    db,
    "UPDATE PAYMENTS SET PaymentStatus = 'PAID', PaymentReference = ?, PaidAt = NOW(), VerifiedAt = NOW() WHERE PaymentID = ?",
    [providerPaymentId, paymentId],
  );
}

async function flagMismatch(db: Db, payment: PaymentRow, event: PaidEvent): Promise<WebhookOutcome> {
  await writeAudit(db, {
    userId: null,
    entityName: "PAYMENTS",
    recordId: payment.PaymentID,
    actionType: "PAYMENT_AMOUNT_MISMATCH",
    newValues: { expected: payment.PaymentAmount, received: fromCentavos(event.amountCentavos), event },
  });
  await notifyPermissionHolders(db, "invoice.manage", {
    title: `Payment ${payment.PaymentID} needs checking`,
    message: `PayMongo reported PHP ${fromCentavos(event.amountCentavos)} for payment ${payment.PaymentID}, which expected PHP ${payment.PaymentAmount}. It was not applied.`,
    type: "PAYMENT_PROBLEM",
  });
  return "not_applied";
}

// The money was taken but the invoice cannot hold it, such as after the deposit deadline voided the invoice.
async function flagRefundNeeded(
  db: Db,
  payment: PaymentRow,
  invoice: InvoiceForPayment,
): Promise<WebhookOutcome> {
  await writeAudit(db, {
    userId: null,
    entityName: "PAYMENTS",
    recordId: payment.PaymentID,
    actionType: "PAYMENT_NOT_APPLIED",
    newValues: {
      amount: payment.PaymentAmount,
      invoiceStatus: invoice.InvoiceStatus,
      amountPaid: invoice.AmountPaid,
    },
    reason: "The invoice is closed or the amount exceeds the balance; a refund is needed",
  });
  await notifyPermissionHolders(db, "refund.review", {
    title: `Refund needed for payment ${payment.PaymentID}`,
    message: `PHP ${payment.PaymentAmount} arrived for invoice ${invoice.InvoiceNumber}, which is ${invoice.InvoiceStatus.toLowerCase()} or has a smaller balance. The customer should get it back.`,
    type: "PAYMENT_PROBLEM",
  });
  return "not_applied";
}
