import { randomUUID } from "node:crypto";
import { getConfig } from "../../config/env.ts";
import { localDriver } from "./local-driver.ts";
import { s3Driver } from "./s3-driver.ts";
import type { StorageDriver } from "./types.ts";

// STORAGE
// `STORAGE_DRIVER` picks the store. Delivery keys look like `deliveries/12/<uuid>-photos.zip`, so the database
// holds only the key and a key always shows which job it belongs to.

export function getStorage(): StorageDriver {
  return getConfig().STORAGE_DRIVER === "s3" ? s3Driver : localDriver;
}

export function deliveryKeyPrefix(transactionId: number): string {
  return `deliveries/${transactionId}/`;
}

export function newDeliveryKey(transactionId: number, fileName: string): string {
  return `${deliveryKeyPrefix(transactionId)}${randomUUID()}-${safeFileName(fileName)}`;
}

// The original name without the UUID, for the downloaded file.
export function fileNameOf(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1).replace(/^[0-9a-f-]{36}-/, "");
}

function safeFileName(fileName: string): string {
  const cleaned = fileName.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(-100) || "delivery.zip";
}
