import { withTransaction } from "../../db/transaction.ts";
import type { Db } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { notifyPermissionHolders, notifyUser } from "../../lib/notify.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { findJob, insertClaimHistory, setJobEmployee, type JobRow } from "./repo.ts";
import {
  assertBeforeReleaseCutoff,
  assertNoOverlap,
  lockActiveEmployee,
  requireJobStatus,
  requireOwnEmployeeProfile,
} from "./rules.ts";

// CLAIMING AND RELEASING JOBS
// The job row is locked before anything is checked, so when two employees claim the same job at once the second
// waits, then finds it already CLAIMED.

export async function claimJob(auth: AuthContext, transactionId: number): Promise<void> {
  const employeeId = requireOwnEmployeeProfile(auth);
  await withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    requireJobStatus(job, "AVAILABLE");
    if (job.EmployeeID !== null) throw new AppError(409, "INVALID_STATE", "This job already has an employee");
    const employee = await lockActiveEmployee(connection, employeeId);
    await assertNoOverlap(connection, employeeId, job);
    await setJobEmployee(connection, transactionId, employeeId);
    await changeTransactionStatus(connection, {
      transactionId,
      from: "AVAILABLE",
      to: "CLAIMED",
      userId: auth.userId,
    });
    await insertClaimHistory(connection, {
      transactionId,
      employeeId,
      userId: auth.userId,
      action: "CLAIM",
      reason: null,
    });
    await notifyCustomerAssigned(connection, job, employee.FullName);
  });
}

export async function releaseJob(auth: AuthContext, transactionId: number, reason: string): Promise<void> {
  const employeeId = requireOwnEmployeeProfile(auth);
  await withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    if (job.EmployeeID !== employeeId) throw jobNotFound();
    requireJobStatus(job, "CLAIMED");
    await assertBeforeReleaseCutoff(connection, job);
    await setJobEmployee(connection, transactionId, null);
    await changeTransactionStatus(connection, {
      transactionId,
      from: "CLAIMED",
      to: "AVAILABLE",
      userId: auth.userId,
      reason,
    });
    await insertClaimHistory(connection, {
      transactionId,
      employeeId,
      userId: auth.userId,
      action: "RELEASE",
      reason,
    });
    await notifyPermissionHolders(connection, "job.intervene", {
      title: `Job #${transactionId} is back in the pool`,
      message: `${job.EmployeeName ?? "An employee"} released job #${transactionId} (${job.EventType}, ${job.EventDate}). Reason: ${reason}`,
      type: "JOB_UPDATE",
    });
  });
}

export async function lockJob(db: Db, transactionId: number): Promise<JobRow> {
  const job = await findJob(db, transactionId, true);
  if (!job) throw jobNotFound();
  return job;
}

export async function notifyCustomerAssigned(db: Db, job: JobRow, employeeName: string): Promise<void> {
  await notifyUser(db, job.CustomerUserID, {
    title: `Photographer assigned to booking #${job.BookingID}`,
    message: `${employeeName} will cover your ${job.EventType} on ${job.EventDate}.`,
    type: "JOB_UPDATE",
  });
}

export function jobNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Job not found");
}
