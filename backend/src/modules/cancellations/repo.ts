import type { Db } from "../../db/query.ts";
import { queryOne, queryRows } from "../../db/query.ts";

// CANCELLATION REQUESTS

export interface CancellationRow {
  CancellationRequestID: number;
  TransactionID: number;
  CustomerID: number;
  CustomerName: string;
  CustomerUserID: number;
  ReviewedByUserID: number | null;
  RequestReason: string;
  ReviewReason: string | null;
  RequestStatus: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  RequestedAt: Date;
  ReviewedAt: Date | null;
  BookingID: number;
  TransactionStatus: string;
  EventType: string;
  EventDate: string;
  ServiceNameSnapshot: string | null;
  AmountPaid: string;
}

const CANCELLATION_SELECT = `
  SELECT cr.*, c.FullName AS CustomerName, c.UserID AS CustomerUserID, t.BookingID, t.TransactionStatus,
         b.EventType, b.EventDate, b.ServiceNameSnapshot, i.AmountPaid
  FROM CANCELLATION_REQUESTS cr
  JOIN CUSTOMERS c ON c.CustomerID = cr.CustomerID
  JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = cr.TransactionID
  JOIN BOOKINGS b ON b.BookingID = t.BookingID
  JOIN INVOICES i ON i.TransactionID = t.TransactionID`;

export async function findCancellation(
  db: Db,
  requestId: number,
  forUpdate = false,
): Promise<CancellationRow | undefined> {
  return queryOne<CancellationRow>(
    db,
    `${CANCELLATION_SELECT} WHERE cr.CancellationRequestID = ?${forUpdate ? " FOR UPDATE OF cr" : ""}`,
    [requestId],
  );
}

export async function listCancellations(
  db: Db,
  filter: { customerId?: number; status?: string },
): Promise<CancellationRow[]> {
  return queryRows<CancellationRow>(
    db,
    `${CANCELLATION_SELECT} WHERE (? IS NULL OR cr.CustomerID = ?) AND (? IS NULL OR cr.RequestStatus = ?)
     ORDER BY cr.RequestedAt DESC, cr.CancellationRequestID DESC LIMIT 500`,
    [filter.customerId ?? null, filter.customerId ?? null, filter.status ?? null, filter.status ?? null],
  );
}

export async function hasPendingRequest(db: Db, transactionId: number): Promise<boolean> {
  return Boolean(
    await queryOne(
      db,
      "SELECT 1 FROM CANCELLATION_REQUESTS WHERE TransactionID = ? AND RequestStatus = 'PENDING'",
      [transactionId],
    ),
  );
}
