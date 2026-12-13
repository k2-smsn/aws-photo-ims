import type { Db } from "../../db/query.ts";
import { queryOne } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { HELD_STATUSES, type JobRow } from "./repo.ts";

// JOB RULES
// Checks shared by claims, releases, status updates and manager actions. Asia/Manila has no daylight saving, so a
// shoot's start in UTC is its event date and start time minus 8 hours.

export function requireOwnEmployeeProfile(auth: AuthContext): number {
  if (auth.employeeId === null) {
    throw new AppError(403, "NO_EMPLOYEE_PROFILE", "Working on jobs needs an active employee profile");
  }
  return auth.employeeId;
}

export function requireJobStatus(job: JobRow, ...allowed: string[]): void {
  if (!allowed.includes(job.TransactionStatus)) {
    throw new AppError(
      409,
      "INVALID_STATE",
      `This job is ${job.TransactionStatus.replaceAll("_", " ").toLowerCase()}`,
    );
  }
}

// Locks the employee row, so two claims or assignments for the same person run one after the other and the
// overlap check sees the first one's result.
export async function lockActiveEmployee(
  db: Db,
  employeeId: number,
): Promise<{ EmployeeID: number; UserID: number; FullName: string }> {
  const employee = await queryOne<{ EmployeeID: number; UserID: number; FullName: string }>(
    db,
    `SELECT e.EmployeeID, e.UserID, e.FullName FROM EMPLOYEES e JOIN USER_ACCOUNTS u ON u.UserID = e.UserID
     WHERE e.EmployeeID = ? AND e.IsActive = TRUE AND u.IsActive = TRUE FOR UPDATE OF e`,
    [employeeId],
  );
  if (!employee) throw new AppError(404, "EMPLOYEE_NOT_FOUND", "No active employee with this ID");
  return employee;
}

// Refuses a job whose time overlaps another job the employee holds on the same date.
export async function assertNoOverlap(db: Db, employeeId: number, job: JobRow): Promise<void> {
  const clash = await queryOne<{ TransactionID: number }>(
    db,
    `SELECT t.TransactionID FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID
     WHERE t.EmployeeID = ? AND t.TransactionID <> ? AND t.TransactionStatus IN (?, ?, ?, ?)
       AND b.EventDate = ? AND b.PreferredStartTime < ? AND ? < b.PreferredEndTime
     LIMIT 1`,
    [
      employeeId,
      job.TransactionID,
      ...HELD_STATUSES,
      job.EventDate,
      job.PreferredEndTime,
      job.PreferredStartTime,
    ],
  );
  if (clash) {
    throw new AppError(
      409,
      "SCHEDULE_OVERLAP",
      `This overlaps job #${clash.TransactionID}, which is already held at that time`,
    );
  }
}

export async function assertBeforeReleaseCutoff(db: Db, job: JobRow): Promise<void> {
  const hours = await getNumberSetting(db, "JOB_RELEASE_CUTOFF_HOURS");
  const row = await queryOne<{ open: number }>(
    db,
    "SELECT TIMESTAMP(?, ?) - INTERVAL 8 HOUR - INTERVAL ? HOUR > NOW() AS open",
    [job.EventDate, job.PreferredStartTime, hours],
  );
  if (!row?.open) {
    throw new AppError(
      409,
      "RELEASE_CUTOFF",
      `Jobs can only be released up to ${hours} hours before the shoot. Ask a manager.`,
    );
  }
}
