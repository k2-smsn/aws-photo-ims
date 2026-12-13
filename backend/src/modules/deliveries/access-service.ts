import { getPool } from "../../db/pool.ts";
import { execute } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { fileNameOf, getStorage } from "../../lib/storage/storage.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { isManager } from "../jobs/detail.ts";
import { findDelivery, listJobDeliveries, type DeliveryRow } from "./repo.ts";

// GETTING TO A DELIVERY
// The customer sees a delivery once it is released; the assigned employee and delivery reviewers see every
// submission. Each download asks again and gets a fresh short-lived link.

const CUSTOMER_STATUSES = ["RELEASED", "ACKNOWLEDGED"];

export async function getDownloadLink(
  auth: AuthContext,
  deliveryId: number,
): Promise<{ url: string; external: boolean }> {
  const delivery = await loadVisibleDelivery(auth, deliveryId);
  if (delivery.DeliveryURL !== null) return { url: delivery.DeliveryURL, external: true };
  const minutes = await getNumberSetting(getPool(), "DOWNLOAD_LINK_EXPIRY_MINUTES");
  const url = await getStorage().downloadUrl(
    delivery.StorageKey!,
    fileNameOf(delivery.StorageKey!),
    minutes * 60,
  );
  return { url, external: false };
}

export async function acknowledgeDelivery(auth: AuthContext, deliveryId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const delivery = await findDelivery(connection, deliveryId, true);
    if (!delivery || delivery.CustomerID !== auth.customerId) throw deliveryNotFound();
    if (delivery.DeliveryStatus !== "RELEASED")
      throw new AppError(409, "INVALID_STATE", "Only a released delivery can be acknowledged");
    await execute(
      connection,
      "UPDATE DELIVERIES SET DeliveryStatus = 'ACKNOWLEDGED', AcknowledgedAt = NOW() WHERE DeliveryID = ?",
      [deliveryId],
    );
  });
}

export async function listVisibleJobDeliveries(
  auth: AuthContext,
  transactionId: number,
): Promise<DeliveryRow[]> {
  const deliveries = await listJobDeliveries(getPool(), transactionId);
  return deliveries.filter((delivery) => canSee(auth, delivery));
}

async function loadVisibleDelivery(auth: AuthContext, deliveryId: number): Promise<DeliveryRow> {
  const delivery = await findDelivery(getPool(), deliveryId);
  if (!delivery || !canSee(auth, delivery)) throw deliveryNotFound();
  return delivery;
}

function canSee(auth: AuthContext, delivery: DeliveryRow): boolean {
  if (delivery.CustomerID === auth.customerId) return CUSTOMER_STATUSES.includes(delivery.DeliveryStatus);
  if (auth.permissions.has("delivery.review") || isManager(auth)) return true;
  return auth.employeeId !== null && delivery.EmployeeID === auth.employeeId;
}

function deliveryNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Delivery not found");
}
