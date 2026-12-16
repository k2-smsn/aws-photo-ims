import { withTransaction } from "../../db/transaction.ts";
import type { Db } from "../../db/query.ts";
import { getPool } from "../../db/pool.ts";
import { AppError } from "../../lib/app-error.ts";
import { notifyPermissionHolders } from "../../lib/notify.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { deliveryKeyPrefix, getStorage, newDeliveryKey } from "../../lib/storage/storage.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { jobNotFound, lockJob } from "../jobs/claim-service.ts";
import { findJob, type JobRow } from "../jobs/repo.ts";
import { requireOwnEmployeeProfile } from "../jobs/rules.ts";
import { insertDelivery, isStorageKeyUsed, replaceOpenDeliveries } from "./repo.ts";

// SUBMITTING A DELIVERY
// The assigned employee uploads one `.zip` through a signed URL, or gives one link, once editing is under way. The
// first submission moves the job to READY_FOR_DELIVERY; a later one replaces any submission still under review.

const SUBMITTABLE_STATUSES = ["POST_PROCESSING", "READY_FOR_DELIVERY"];
const UPLOAD_LINK_SECONDS = 3600;

export interface UploadTicket {
  uploadUrl: string;
  storageKey: string;
  maxBytes: number;
}

export type DeliveryTarget =
  { storageKey: string; deliveryUrl?: undefined } | { deliveryUrl: string; storageKey?: undefined };

export async function createUploadTicket(
  auth: AuthContext,
  transactionId: number,
  fileName: string,
  size: number,
): Promise<UploadTicket> {
  const job = await findJob(getPool(), transactionId);
  assertOwnSubmittableJob(auth, job);
  if (!fileName.toLowerCase().endsWith(".zip"))
    throw new AppError(400, "ZIP_ONLY", "Deliveries must be one .zip file");
  const maxBytes = await maxUploadBytes(getPool());
  if (size > maxBytes) throw tooLarge(maxBytes);
  const storageKey = newDeliveryKey(transactionId, fileName);
  return {
    uploadUrl: await getStorage().uploadUrl(storageKey, size, UPLOAD_LINK_SECONDS),
    storageKey,
    maxBytes,
  };
}

export async function submitDelivery(
  auth: AuthContext,
  transactionId: number,
  target: DeliveryTarget,
): Promise<number> {
  if (target.storageKey !== undefined) await acceptUploadedFile(transactionId, target.storageKey);
  return withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    assertOwnSubmittableJob(auth, job);
    if (target.storageKey !== undefined && (await isStorageKeyUsed(connection, target.storageKey))) {
      throw new AppError(409, "ALREADY_SUBMITTED", "This upload was already submitted");
    }
    const deliveryId = await insertDelivery(connection, {
      transactionId,
      userId: auth.userId,
      deliveryUrl: target.deliveryUrl ?? null,
      storageKey: target.storageKey ?? null,
    });
    await replaceOpenDeliveries(connection, transactionId, deliveryId);
    await markReady(connection, auth, job);
    await notifyPermissionHolders(connection, "delivery.review", {
      title: `Delivery for job #${transactionId} is ready for review`,
      message: `${job.EmployeeName ?? "The employee"} submitted the delivery for ${job.EventType} on ${job.EventDate}.`,
      type: "DELIVERY",
    });
    return deliveryId;
  });
}

function assertOwnSubmittableJob(auth: AuthContext, job: JobRow | undefined): asserts job is JobRow {
  const employeeId = requireOwnEmployeeProfile(auth);
  if (!job || job.EmployeeID !== employeeId) throw jobNotFound();
  if (!SUBMITTABLE_STATUSES.includes(job.TransactionStatus)) {
    throw new AppError(
      409,
      "INVALID_STATE",
      "Deliveries can be submitted once the job is in post-processing",
    );
  }
}

async function maxUploadBytes(db: Db): Promise<number> {
  return (await getNumberSetting(db, "MAX_UPLOAD_SIZE_MB")) * 1024 * 1024;
}

// The key must belong to this job and the file must really be in storage, within the size limit. The file is then
// marked accepted before the delivery row is written, so a saved delivery never points at a file the bucket would
// remove; if the write fails after that, the file is only kept longer than needed.
async function acceptUploadedFile(transactionId: number, storageKey: string): Promise<void> {
  if (!storageKey.startsWith(deliveryKeyPrefix(transactionId)) || storageKey.includes("..")) {
    throw new AppError(400, "BAD_KEY", "This upload does not belong to the job");
  }
  const size = await getStorage().objectSize(storageKey);
  if (size === null) throw new AppError(409, "NOT_UPLOADED", "The file has not finished uploading");
  const maxBytes = await maxUploadBytes(getPool());
  if (size > maxBytes) throw tooLarge(maxBytes);
  await getStorage().markAccepted(storageKey);
}

async function markReady(db: Db, auth: AuthContext, job: JobRow): Promise<void> {
  if (job.TransactionStatus !== "POST_PROCESSING") return;
  await changeTransactionStatus(db, {
    transactionId: job.TransactionID,
    from: "POST_PROCESSING",
    to: "READY_FOR_DELIVERY",
    userId: auth.userId,
    reason: "Delivery submitted",
  });
}

function tooLarge(maxBytes: number): AppError {
  return new AppError(
    413,
    "FILE_TOO_LARGE",
    `The file must be at most ${Math.floor(maxBytes / 1024 / 1024)} MB`,
  );
}
