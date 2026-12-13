import type { Db } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { findTransaction, findTransactionByInvoice, type TransactionRow } from "./repo.ts";

// TRANSACTION ACCESS
// The customer of the booking, staff who manage transactions or invoices, and the employee assigned to the job
// may see a transaction and its invoice. Everyone else gets "not found".

export const TRANSACTION_STAFF_PERMISSIONS = ["transaction.manage", "invoice.manage"];

export async function loadVisibleTransaction(
  db: Db,
  auth: AuthContext,
  transactionId: number,
): Promise<TransactionRow> {
  const transaction = await findTransaction(db, transactionId);
  if (!transaction || !canSee(auth, transaction))
    throw new AppError(404, "NOT_FOUND", "Transaction not found");
  return transaction;
}

export async function loadVisibleInvoiceTransaction(
  db: Db,
  auth: AuthContext,
  invoiceId: number,
): Promise<TransactionRow> {
  const transaction = await findTransactionByInvoice(db, invoiceId);
  if (!transaction || !canSee(auth, transaction)) throw new AppError(404, "NOT_FOUND", "Invoice not found");
  return transaction;
}

export function isTransactionStaff(auth: AuthContext): boolean {
  return TRANSACTION_STAFF_PERMISSIONS.some((code) => auth.permissions.has(code));
}

function canSee(auth: AuthContext, transaction: TransactionRow): boolean {
  if (transaction.CustomerID === auth.customerId) return true;
  if (isTransactionStaff(auth)) return true;
  return auth.employeeId !== null && transaction.EmployeeID === auth.employeeId;
}
