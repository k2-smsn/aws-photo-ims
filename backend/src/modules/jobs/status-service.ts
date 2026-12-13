import { execute } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { changeTransactionStatus, type TransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { jobNotFound, lockJob } from "./claim-service.ts";
import { requireOwnEmployeeProfile } from "./rules.ts";

// JOB PROGRESS
// The assigned employee moves a job one step forward at a time. READY_FOR_DELIVERY is reached by submitting a
// delivery and COMPLETED by its release, so those are not set here.

export const EMPLOYEE_NEXT_STATUS: Partial<Record<TransactionStatus, TransactionStatus>> = {
  CLAIMED: "IN_PROGRESS",
  IN_PROGRESS: "POST_PROCESSING",
};

export async function advanceJob(
  auth: AuthContext,
  transactionId: number,
  to: TransactionStatus,
  note: string | null,
): Promise<void> {
  const employeeId = requireOwnEmployeeProfile(auth);
  await withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    if (job.EmployeeID !== employeeId) throw jobNotFound();
    const from = job.TransactionStatus as TransactionStatus;
    assertNextStep(from, to);
    await changeTransactionStatus(connection, { transactionId, from, to, userId: auth.userId, reason: note });
    if (to === "IN_PROGRESS") {
      await execute(
        connection,
        "UPDATE SERVICE_TRANSACTIONS SET WorkStartedAt = COALESCE(WorkStartedAt, NOW()) WHERE TransactionID = ?",
        [transactionId],
      );
    }
  });
}

function assertNextStep(from: TransactionStatus, to: TransactionStatus): void {
  if (EMPLOYEE_NEXT_STATUS[from] === to) return;
  const next = EMPLOYEE_NEXT_STATUS[from];
  throw new AppError(
    409,
    "INVALID_TRANSITION",
    next ? `From ${from} the job can only move to ${next}` : `A job in ${from} cannot be moved from here`,
  );
}
