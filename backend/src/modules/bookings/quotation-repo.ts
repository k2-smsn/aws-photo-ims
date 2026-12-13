import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";

// QUOTATION RECORDS
// Quotation versions are never edited or deleted. A new version supersedes the previous draft, and the database
// allows only one ACCEPTED quotation per booking through the unique AcceptedBookingID column.

export type QuotationStatus = "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "SUPERSEDED";

export interface QuotationRow {
  QuotationID: number;
  BookingID: number;
  PreparedByUserID: number;
  QuotationNumber: string;
  VersionNumber: number;
  TotalAmount: string;
  QuotationStatus: QuotationStatus;
  ValidUntil: Date | null;
  CustomerResponseAt: Date | null;
  CreatedAt: Date;
}

export interface QuotationItemRow {
  QuotationItemID: number;
  QuotationID: number;
  ItemDescription: string;
  Quantity: number;
  UnitPrice: string;
  Subtotal: string;
}

export interface QuotationItemInput {
  description: string;
  quantity: number;
  unitPrice: string;
}

export async function nextVersionNumber(db: Db, bookingId: number): Promise<number> {
  const row = await queryOne<{ next: number }>(
    db,
    "SELECT COALESCE(MAX(VersionNumber), 0) + 1 AS next FROM QUOTATIONS WHERE BookingID = ?",
    [bookingId],
  );
  return Number(row?.next ?? 1);
}

export async function insertQuotation(
  db: Db,
  quotation: { bookingId: number; preparedByUserId: number; number: string; version: number; total: string },
): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO QUOTATIONS (BookingID, PreparedByUserID, QuotationNumber, VersionNumber, TotalAmount)
     VALUES (?, ?, ?, ?, ?)`,
    [quotation.bookingId, quotation.preparedByUserId, quotation.number, quotation.version, quotation.total],
  );
  return result.insertId;
}

export async function insertQuotationItems(
  db: Db,
  quotationId: number,
  items: QuotationItemInput[],
): Promise<void> {
  for (const item of items) {
    await execute(
      db,
      "INSERT INTO QUOTATION_ITEMS (QuotationID, ItemDescription, Quantity, UnitPrice) VALUES (?, ?, ?, ?)",
      [quotationId, item.description, item.quantity, item.unitPrice],
    );
  }
}

export async function findQuotation(
  db: Db,
  quotationId: number,
  lock = false,
): Promise<QuotationRow | undefined> {
  return queryOne<QuotationRow>(
    db,
    `SELECT * FROM QUOTATIONS WHERE QuotationID = ? ${lock ? "FOR UPDATE" : ""}`,
    [quotationId],
  );
}

export async function listQuotations(db: Db, bookingId: number): Promise<QuotationRow[]> {
  return queryRows<QuotationRow>(db, "SELECT * FROM QUOTATIONS WHERE BookingID = ? ORDER BY VersionNumber", [
    bookingId,
  ]);
}

export async function listQuotationItems(db: Db, quotationIds: number[]): Promise<QuotationItemRow[]> {
  if (quotationIds.length === 0) return [];
  return queryRows<QuotationItemRow>(
    db,
    "SELECT * FROM QUOTATION_ITEMS WHERE QuotationID IN (?) ORDER BY QuotationItemID",
    [quotationIds],
  );
}

export async function setQuotationStatus(
  db: Db,
  quotationId: number,
  status: QuotationStatus,
): Promise<void> {
  await execute(db, "UPDATE QUOTATIONS SET QuotationStatus = ? WHERE QuotationID = ?", [status, quotationId]);
}

export async function markQuotationSent(db: Db, quotationId: number, validityDays: number): Promise<void> {
  await execute(
    db,
    "UPDATE QUOTATIONS SET QuotationStatus = 'SENT', ValidUntil = NOW() + INTERVAL ? DAY WHERE QuotationID = ?",
    [validityDays, quotationId],
  );
}

export async function recordCustomerResponse(
  db: Db,
  quotationId: number,
  status: QuotationStatus,
): Promise<void> {
  await execute(
    db,
    "UPDATE QUOTATIONS SET QuotationStatus = ?, CustomerResponseAt = NOW() WHERE QuotationID = ?",
    [status, quotationId],
  );
}

// Open drafts and sent versions other than the given one become SUPERSEDED.
export async function supersedeOpenVersions(
  db: Db,
  bookingId: number,
  exceptQuotationId: number,
): Promise<void> {
  await execute(
    db,
    `UPDATE QUOTATIONS SET QuotationStatus = 'SUPERSEDED'
     WHERE BookingID = ? AND QuotationID <> ? AND QuotationStatus IN ('DRAFT', 'SENT')`,
    [bookingId, exceptQuotationId],
  );
}

export async function isQuotationExpired(db: Db, quotationId: number): Promise<boolean> {
  const row = await queryOne<{ expired: number }>(
    db,
    "SELECT ValidUntil IS NOT NULL AND ValidUntil <= NOW() AS expired FROM QUOTATIONS WHERE QuotationID = ?",
    [quotationId],
  );
  return Boolean(row?.expired);
}
