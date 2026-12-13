import { randomUUID } from "node:crypto";
import type { Db } from "../db/query.ts";
import { execute } from "../db/query.ts";
import { manilaYear } from "./time.ts";

// DOCUMENT NUMBERS
// Quotation and invoice numbers are the prefix, the year and the zero-padded row ID, such as `Q-2026-000123`.
// The row is inserted with a unique placeholder and renumbered from its own ID in the same transaction, so
// numbers never collide and need no counter table.

export function placeholderNumber(): string {
  return `TMP-${randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

export function documentNumber(prefix: string, id: number, year = manilaYear()): string {
  return `${prefix}-${year}-${String(id).padStart(6, "0")}`;
}

export async function assignQuotationNumber(db: Db, quotationId: number): Promise<string> {
  const number = documentNumber("Q", quotationId);
  await execute(db, "UPDATE QUOTATIONS SET QuotationNumber = ? WHERE QuotationID = ?", [number, quotationId]);
  return number;
}

export async function assignInvoiceNumber(db: Db, invoiceId: number): Promise<string> {
  const number = documentNumber("INV", invoiceId);
  await execute(db, "UPDATE INVOICES SET InvoiceNumber = ? WHERE InvoiceID = ?", [number, invoiceId]);
  return number;
}
