import { getPool } from "../db/pool.ts";
import { execute, queryRows } from "../db/query.ts";
import { retrieveRefund, usesFakePaymongo } from "../lib/paymongo.ts";

// PENDING PAYMONGO REFUNDS
// PayMongo answers a new refund with `pending` and settles it later. Each run asks PayMongo about the refunds still
// PENDING here and records the ones that have become `succeeded` or `failed`. A refund with no reference yet is
// still being sent and is left alone.

export async function refreshPendingRefunds(): Promise<number> {
  if (usesFakePaymongo()) return 0;
  const pending = await findPendingRefunds();
  const settled = await Promise.all(pending.map((refund) => settleRefund(refund)));
  return settled.filter(Boolean).length;
}

interface PendingRefund {
  RefundID: number;
  RefundReference: string;
}

const SETTLED_STATUS: Record<string, "SUCCEEDED" | "FAILED"> = { succeeded: "SUCCEEDED", failed: "FAILED" };

async function findPendingRefunds(): Promise<PendingRefund[]> {
  return queryRows<PendingRefund>(
    getPool(),
    `SELECT RefundID, RefundReference FROM REFUNDS
     WHERE RefundMethod = 'PAYMONGO' AND RefundStatus = 'PENDING' AND RefundReference IS NOT NULL LIMIT 100`,
    [],
  );
}

async function settleRefund(refund: PendingRefund): Promise<boolean> {
  const status = SETTLED_STATUS[(await retrieveRefund(refund.RefundReference)).status];
  if (!status) return false;
  await recordStatus(refund.RefundID, status);
  return true;
}

// The status guard leaves alone a refund that a manager handled in the meantime.
async function recordStatus(refundId: number, status: "SUCCEEDED" | "FAILED"): Promise<void> {
  await execute(
    getPool(),
    `UPDATE REFUNDS SET RefundStatus = ?, ProcessedAt = IF(? = 'SUCCEEDED', NOW(), ProcessedAt)
     WHERE RefundID = ? AND RefundStatus = 'PENDING'`,
    [status, status, refundId],
  );
}
