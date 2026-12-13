import { queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { notifyUser } from "../../lib/notify.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { lockJob, notifyCustomerAssigned } from "./claim-service.ts";
import { HELD_STATUSES, insertClaimHistory, setJobEmployee, type JobRow } from "./repo.ts";
import { assertNoOverlap, lockActiveEmployee, requireJobStatus } from "./rules.ts";

// MANAGER INTERVENTION
// A manager assigns an employee to a job in the pool, reassigns a held job (its status stays), or removes the
// employee so the job returns to the pool. Every action needs a reason and is audited.

const REMOVABLE_STATUSES = ["CLAIMED", "IN_PROGRESS", "POST_PROCESSING"];

export async function assignJob(
  auth: AuthContext,
  transactionId: number,
  employeeId: number,
  reason: string,
): Promise<void> {
  await withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    requireJobStatus(job, "AVAILABLE", ...HELD_STATUSES);
    if (job.EmployeeID === employeeId)
      throw new AppError(409, "ALREADY_ASSIGNED", "This employee already holds the job");
    const employee = await lockActiveEmployee(connection, employeeId);
    await assertNoOverlap(connection, employeeId, job);
    if (job.EmployeeID !== null) await takeFromCurrent(connection, auth, job, reason);
    await setJobEmployee(connection, transactionId, employeeId);
    if (job.TransactionStatus === "AVAILABLE") {
      await changeTransactionStatus(connection, {
        transactionId,
        from: "AVAILABLE",
        to: "CLAIMED",
        userId: auth.userId,
        reason,
      });
    }
    await insertClaimHistory(connection, {
      transactionId,
      employeeId,
      userId: auth.userId,
      action: "MANAGER_ASSIGN",
      reason,
    });
    await auditIntervention(connection, auth, job, "MANAGER_ASSIGN", employeeId, reason);
    await notifyUser(connection, employee.UserID, {
      title: `You were assigned job #${transactionId}`,
      message: `A manager assigned you ${job.EventType} on ${job.EventDate} at ${job.EventLocation}. Reason: ${reason}`,
      type: "JOB_UPDATE",
    });
    await notifyCustomerAssigned(connection, job, employee.FullName);
  });
}

export async function removeFromJob(auth: AuthContext, transactionId: number, reason: string): Promise<void> {
  await withTransaction(async (connection) => {
    const job = await lockJob(connection, transactionId);
    requireJobStatus(job, ...REMOVABLE_STATUSES);
    await takeFromCurrent(connection, auth, job, reason);
    await setJobEmployee(connection, transactionId, null);
    await changeTransactionStatus(connection, {
      transactionId,
      from: job.TransactionStatus as "CLAIMED",
      to: "AVAILABLE",
      userId: auth.userId,
      reason,
    });
  });
}

// Writes MANAGER_REMOVE for the employee who holds the job, audits it and tells them.
async function takeFromCurrent(db: Db, auth: AuthContext, job: JobRow, reason: string): Promise<void> {
  const employeeId = job.EmployeeID!;
  await insertClaimHistory(db, {
    transactionId: job.TransactionID,
    employeeId,
    userId: auth.userId,
    action: "MANAGER_REMOVE",
    reason,
  });
  await auditIntervention(db, auth, job, "MANAGER_REMOVE", employeeId, reason);
  const current = await queryOne<{ UserID: number }>(
    db,
    "SELECT UserID FROM EMPLOYEES WHERE EmployeeID = ?",
    [employeeId],
  );
  if (current) {
    await notifyUser(db, current.UserID, {
      title: `You were removed from job #${job.TransactionID}`,
      message: `A manager removed you from ${job.EventType} on ${job.EventDate}. Reason: ${reason}`,
      type: "JOB_UPDATE",
    });
  }
}

async function auditIntervention(
  db: Db,
  auth: AuthContext,
  job: JobRow,
  action: string,
  employeeId: number,
  reason: string,
): Promise<void> {
  await writeAudit(db, {
    userId: auth.userId,
    entityName: "SERVICE_TRANSACTIONS",
    recordId: job.TransactionID,
    actionType: action,
    oldValues: { employeeId: job.EmployeeID, status: job.TransactionStatus },
    newValues: { employeeId: action === "MANAGER_ASSIGN" ? employeeId : null },
    reason,
  });
}
