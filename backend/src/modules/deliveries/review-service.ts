import { execute, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { changeBookingStatus } from "../../lib/booking-status.ts";
import { notifyUser } from "../../lib/notify.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { lockJob } from "../jobs/claim-service.ts";
import { lockInvoiceForPayment, type InvoiceForPayment } from "../payments/apply-payment.ts";
import { findDelivery, type DeliveryRow } from "./repo.ts";

// REVIEWING AND RELEASING DELIVERIES
// A manager asks for a revision or releases the latest submission. Release needs the invoice PAID, or an audited
// payment override with a reason. Releasing completes the job and the booking in the same transaction; after an
// override the unpaid balance stays on the invoice. Locks follow the payment order: invoice, job, then delivery.

export interface ReleaseRequest {
  override: boolean;
  reason: string | null;
}

export async function requestRevision(auth: AuthContext, deliveryId: number, reason: string): Promise<void> {
  await withTransaction(async (connection) => {
    const delivery = await lockDeliveryWithJob(connection, deliveryId);
    requireSubmitted(delivery);
    await execute(
      connection,
      "UPDATE DELIVERIES SET DeliveryStatus = 'REVISION_REQUESTED', ManagedByUserID = ? WHERE DeliveryID = ?",
      [auth.userId, deliveryId],
    );
    await writeAudit(connection, {
      userId: auth.userId,
      entityName: "DELIVERIES",
      recordId: deliveryId,
      actionType: "REVISION_REQUESTED",
      reason,
    });
    await notifyUser(connection, delivery.SubmittedByUserID, {
      title: `Revision requested for job #${delivery.TransactionID}`,
      message: `A manager asked for changes to your delivery: ${reason}`,
      type: "DELIVERY",
    });
  });
}

export async function releaseDelivery(
  auth: AuthContext,
  deliveryId: number,
  request: ReleaseRequest,
): Promise<void> {
  await withTransaction(async (connection) => {
    const invoice = await lockInvoiceForPayment(
      connection,
      await findInvoiceIdOfDelivery(connection, deliveryId),
    );
    const delivery = await lockDeliveryWithJob(connection, deliveryId);
    requireSubmitted(delivery);
    const override = decideOverride(auth, invoice, request);
    await markReleased(connection, auth, delivery, override);
    await completeJob(connection, auth, delivery);
    await auditRelease(connection, auth, delivery, invoice, override);
    await notifyUser(connection, invoice.CustomerUserID, {
      title: `Your photos for booking #${delivery.BookingID} are ready`,
      message: `The delivery for your ${delivery.EventType} on ${delivery.EventDate} is available on your booking page.`,
      type: "DELIVERY",
    });
  });
}

async function findInvoiceIdOfDelivery(db: Db, deliveryId: number): Promise<number> {
  const row = await queryOne<{ InvoiceID: number }>(
    db,
    "SELECT i.InvoiceID FROM DELIVERIES d JOIN INVOICES i ON i.TransactionID = d.TransactionID WHERE d.DeliveryID = ?",
    [deliveryId],
  );
  if (!row) throw new AppError(404, "NOT_FOUND", "Delivery not found");
  return row.InvoiceID;
}

async function lockDeliveryWithJob(db: Db, deliveryId: number): Promise<DeliveryRow> {
  const unlocked = await findDelivery(db, deliveryId);
  if (!unlocked) throw new AppError(404, "NOT_FOUND", "Delivery not found");
  await lockJob(db, unlocked.TransactionID);
  return (await findDelivery(db, deliveryId, true))!;
}

function requireSubmitted(delivery: DeliveryRow): void {
  if (delivery.DeliveryStatus !== "SUBMITTED") {
    throw new AppError(
      409,
      "INVALID_STATE",
      `This delivery is ${delivery.DeliveryStatus.replace("_", " ").toLowerCase()}`,
    );
  }
}

// Gives the override reason, or null when the invoice is paid and no override is needed.
function decideOverride(
  auth: AuthContext,
  invoice: InvoiceForPayment,
  request: ReleaseRequest,
): string | null {
  if (invoice.InvoiceStatus === "PAID") return null;
  if (!request.override) {
    throw new AppError(
      409,
      "PAYMENT_REQUIRED",
      "The invoice is not fully paid. Release needs a payment override.",
    );
  }
  if (!auth.permissions.has("delivery.override")) {
    throw new AppError(403, "FORBIDDEN", "You may not release a delivery before full payment");
  }
  if (!request.reason) throw new AppError(400, "REASON_REQUIRED", "A payment override needs a reason");
  return request.reason;
}

async function markReleased(
  db: Db,
  auth: AuthContext,
  delivery: DeliveryRow,
  override: string | null,
): Promise<void> {
  await execute(
    db,
    `UPDATE DELIVERIES SET DeliveryStatus = 'RELEASED', ManagedByUserID = ?, ReleasedAt = NOW(), IsPaymentOverride = ?,
       OverrideReason = ?
     WHERE DeliveryID = ?`,
    [auth.userId, override !== null, override, delivery.DeliveryID],
  );
}

async function completeJob(db: Db, auth: AuthContext, delivery: DeliveryRow): Promise<void> {
  const reason = "Delivery released";
  await changeTransactionStatus(db, {
    transactionId: delivery.TransactionID,
    from: "READY_FOR_DELIVERY",
    to: "COMPLETED",
    userId: auth.userId,
    reason,
  });
  await execute(db, "UPDATE SERVICE_TRANSACTIONS SET CompletedAt = NOW() WHERE TransactionID = ?", [
    delivery.TransactionID,
  ]);
  await changeBookingStatus(db, {
    bookingId: delivery.BookingID,
    from: "CONFIRMED",
    to: "COMPLETED",
    userId: auth.userId,
    reason,
  });
}

async function auditRelease(
  db: Db,
  auth: AuthContext,
  delivery: DeliveryRow,
  invoice: InvoiceForPayment,
  override: string | null,
): Promise<void> {
  await writeAudit(db, {
    userId: auth.userId,
    entityName: "DELIVERIES",
    recordId: delivery.DeliveryID,
    actionType: override === null ? "RELEASE" : "DELIVERY_OVERRIDE",
    newValues: {
      invoiceStatus: invoice.InvoiceStatus,
      amountPaid: invoice.AmountPaid,
      totalAmount: invoice.TotalAmount,
    },
    reason: override,
  });
}
