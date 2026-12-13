import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";

// DELIVERY RECORDS
// One DELIVERIES row holds one submission: an uploaded `.zip` (StorageKey) or one external link (DeliveryURL).

export type DeliveryStatus = "SUBMITTED" | "REVISION_REQUESTED" | "RELEASED" | "ACKNOWLEDGED" | "REPLACED";

export interface DeliveryRow {
  DeliveryID: number;
  TransactionID: number;
  SubmittedByUserID: number;
  SubmittedByEmail: string;
  ManagedByUserID: number | null;
  DeliveryURL: string | null;
  StorageKey: string | null;
  DeliveryStatus: DeliveryStatus;
  IsPaymentOverride: number;
  OverrideReason: string | null;
  SubmittedAt: Date;
  ReleasedAt: Date | null;
  AcknowledgedAt: Date | null;
  BookingID: number;
  CustomerID: number;
  EmployeeID: number | null;
  TransactionStatus: string;
  EventType: string;
  EventDate: string;
  ServiceNameSnapshot: string | null;
  InvoiceStatus: string;
}

const DELIVERY_SELECT = `
  SELECT d.*, u.Email AS SubmittedByEmail, t.BookingID, b.CustomerID, t.EmployeeID, t.TransactionStatus,
         b.EventType, b.EventDate, b.ServiceNameSnapshot, i.InvoiceStatus
  FROM DELIVERIES d
  JOIN USER_ACCOUNTS u ON u.UserID = d.SubmittedByUserID
  JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = d.TransactionID
  JOIN BOOKINGS b ON b.BookingID = t.BookingID
  JOIN INVOICES i ON i.TransactionID = t.TransactionID`;

export async function findDelivery(
  db: Db,
  deliveryId: number,
  forUpdate = false,
): Promise<DeliveryRow | undefined> {
  return queryOne<DeliveryRow>(
    db,
    `${DELIVERY_SELECT} WHERE d.DeliveryID = ?${forUpdate ? " FOR UPDATE OF d" : ""}`,
    [deliveryId],
  );
}

export async function listJobDeliveries(db: Db, transactionId: number): Promise<DeliveryRow[]> {
  return queryRows<DeliveryRow>(
    db,
    `${DELIVERY_SELECT} WHERE d.TransactionID = ? ORDER BY d.DeliveryID DESC`,
    [transactionId],
  );
}

export async function listCustomerDeliveries(db: Db, customerId: number): Promise<DeliveryRow[]> {
  return queryRows<DeliveryRow>(
    db,
    `${DELIVERY_SELECT} WHERE b.CustomerID = ? AND d.DeliveryStatus IN ('RELEASED', 'ACKNOWLEDGED') ORDER BY d.ReleasedAt DESC`,
    [customerId],
  );
}

export async function listDeliveryQueue(db: Db, status: DeliveryStatus | undefined): Promise<DeliveryRow[]> {
  return queryRows<DeliveryRow>(
    db,
    `${DELIVERY_SELECT} WHERE (? IS NULL OR d.DeliveryStatus = ?) ORDER BY d.SubmittedAt DESC LIMIT 500`,
    [status ?? null, status ?? null],
  );
}

export async function insertDelivery(
  db: Db,
  delivery: { transactionId: number; userId: number; deliveryUrl: string | null; storageKey: string | null },
): Promise<number> {
  const result = await execute(
    db,
    "INSERT INTO DELIVERIES (TransactionID, SubmittedByUserID, DeliveryURL, StorageKey) VALUES (?, ?, ?, ?)",
    [delivery.transactionId, delivery.userId, delivery.deliveryUrl, delivery.storageKey],
  );
  return result.insertId;
}

// Earlier submissions still waiting for review or revision become REPLACED by the new one.
export async function replaceOpenDeliveries(db: Db, transactionId: number, exceptId: number): Promise<void> {
  await execute(
    db,
    `UPDATE DELIVERIES SET DeliveryStatus = 'REPLACED'
     WHERE TransactionID = ? AND DeliveryID <> ? AND DeliveryStatus IN ('SUBMITTED', 'REVISION_REQUESTED')`,
    [transactionId, exceptId],
  );
}

export async function isStorageKeyUsed(db: Db, storageKey: string): Promise<boolean> {
  return Boolean(await queryOne(db, "SELECT DeliveryID FROM DELIVERIES WHERE StorageKey = ?", [storageKey]));
}
