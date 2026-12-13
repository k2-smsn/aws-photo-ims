import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";

// JOB RECORDS
// A job is a SERVICE_TRANSACTIONS row seen from the employee side: the booking's when and where, without money.

export interface JobRow {
  TransactionID: number;
  BookingID: number;
  EmployeeID: number | null;
  EmployeeName: string | null;
  TransactionStatus: string;
  WorkStartedAt: Date | null;
  CompletedAt: Date | null;
  ServiceNameSnapshot: string | null;
  BookingType: string;
  CustomRequestDescription: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  ParticipantCount: number | null;
  CustomerInstructions: string | null;
  CustomerID: number;
  CustomerUserID: number;
}

export interface ClaimHistoryRow {
  ClaimID: number;
  EmployeeID: number;
  EmployeeName: string;
  ActionByEmail: string;
  ActionType: string;
  Reason: string | null;
  ActionAt: Date;
}

export interface EmployeeOption {
  EmployeeID: number;
  FullName: string;
  JobTitle: string | null;
  Email: string;
}

export const HELD_STATUSES = ["CLAIMED", "IN_PROGRESS", "POST_PROCESSING", "READY_FOR_DELIVERY"];

const JOB_SELECT = `
  SELECT t.TransactionID, t.BookingID, t.EmployeeID, e.FullName AS EmployeeName, t.TransactionStatus,
         t.WorkStartedAt, t.CompletedAt, b.ServiceNameSnapshot, b.BookingType, b.CustomRequestDescription,
         b.EventType, b.EventDate, b.PreferredStartTime, b.PreferredEndTime, b.EventLocation, b.ParticipantCount,
         b.CustomerInstructions, b.CustomerID, c.UserID AS CustomerUserID
  FROM SERVICE_TRANSACTIONS t
  JOIN BOOKINGS b ON b.BookingID = t.BookingID
  JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
  LEFT JOIN EMPLOYEES e ON e.EmployeeID = t.EmployeeID`;

export async function listPool(db: Db): Promise<JobRow[]> {
  return queryRows<JobRow>(
    db,
    `${JOB_SELECT} WHERE t.TransactionStatus = 'AVAILABLE' ORDER BY b.EventDate, b.PreferredStartTime LIMIT 500`,
  );
}

export async function listEmployeeJobs(db: Db, employeeId: number): Promise<JobRow[]> {
  return queryRows<JobRow>(
    db,
    `${JOB_SELECT} WHERE t.EmployeeID = ? AND t.TransactionStatus <> 'CANCELLED'
     ORDER BY t.TransactionStatus = 'COMPLETED', b.EventDate, b.PreferredStartTime LIMIT 500`,
    [employeeId],
  );
}

export async function findJob(db: Db, transactionId: number, forUpdate = false): Promise<JobRow | undefined> {
  return queryOne<JobRow>(
    db,
    `${JOB_SELECT} WHERE t.TransactionID = ?${forUpdate ? " FOR UPDATE OF t" : ""}`,
    [transactionId],
  );
}

export async function listClaimHistory(db: Db, transactionId: number): Promise<ClaimHistoryRow[]> {
  return queryRows<ClaimHistoryRow>(
    db,
    `SELECT h.ClaimID, h.EmployeeID, e.FullName AS EmployeeName, u.Email AS ActionByEmail, h.ActionType, h.Reason,
            h.ActionAt
     FROM TRANSACTION_CLAIM_HISTORY h
     JOIN EMPLOYEES e ON e.EmployeeID = h.EmployeeID
     JOIN USER_ACCOUNTS u ON u.UserID = h.ActionByUserID
     WHERE h.TransactionID = ? ORDER BY h.ActionAt, h.ClaimID`,
    [transactionId],
  );
}

export async function listActiveEmployees(db: Db): Promise<EmployeeOption[]> {
  return queryRows<EmployeeOption>(
    db,
    `SELECT e.EmployeeID, e.FullName, e.JobTitle, u.Email FROM EMPLOYEES e JOIN USER_ACCOUNTS u ON u.UserID = e.UserID
     WHERE e.IsActive = TRUE AND u.IsActive = TRUE ORDER BY e.FullName`,
  );
}

export async function insertClaimHistory(
  db: Db,
  entry: { transactionId: number; employeeId: number; userId: number; action: string; reason: string | null },
): Promise<void> {
  await execute(
    db,
    `INSERT INTO TRANSACTION_CLAIM_HISTORY (TransactionID, EmployeeID, ActionByUserID, ActionType, Reason)
     VALUES (?, ?, ?, ?, ?)`,
    [entry.transactionId, entry.employeeId, entry.userId, entry.action, entry.reason],
  );
}

export async function setJobEmployee(
  db: Db,
  transactionId: number,
  employeeId: number | null,
): Promise<void> {
  await execute(db, "UPDATE SERVICE_TRANSACTIONS SET EmployeeID = ? WHERE TransactionID = ?", [
    employeeId,
    transactionId,
  ]);
}
