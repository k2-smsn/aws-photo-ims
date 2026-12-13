import { getPool } from "../../db/pool.ts";
import { execute, queryOne, queryRows, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { unusablePasswordHash } from "../../lib/passwords.ts";
import { sendSetPasswordEmail } from "../accounts/emails.ts";
import { emailExists, insertEmployee, insertUser } from "../accounts/repo.ts";
import { issueSetPasswordToken } from "../accounts/staff-invite.ts";

// EMPLOYEE ACCOUNT REQUESTS
// A manager asks for an employee account; an administrator approves or rejects it. Approval creates exactly one
// USER_ACCOUNTS row and one EMPLOYEES row and emails the new employee a link to set a password.

export interface NewRequestInput {
  fullName: string;
  email: string;
  phoneNumber: string | null;
  requestNote: string | null;
}

export interface ApprovalInput {
  jobTitle: string | null;
  hiredAt: string | null;
  adminNote: string | null;
}

export interface RequestRow {
  EmployeeAccountRequestID: number;
  RequestedByUserID: number;
  RequestedByEmail: string;
  ProcessedByUserID: number | null;
  CreatedEmployeeID: number | null;
  FullName: string;
  Email: string;
  PhoneNumber: string | null;
  RequestStatus: string;
  RequestNote: string | null;
  AdminNote: string | null;
  RequestedAt: Date;
  ProcessedAt: Date | null;
}

export async function submitRequest(managerUserId: number, input: NewRequestInput): Promise<number> {
  return withTransaction(async (connection) => {
    await assertEmailFree(connection, input.email);
    await assertNoPendingRequest(connection, input.email);
    const requestId = await insertRequest(connection, managerUserId, input);
    await writeAudit(connection, {
      userId: managerUserId,
      entityName: "EMPLOYEE_ACCOUNT_REQUESTS",
      recordId: requestId,
      actionType: "CREATE",
      newValues: input,
    });
    return requestId;
  });
}

export async function listRequests(filter: { status?: string; requestedBy?: number }): Promise<RequestRow[]> {
  return queryRows<RequestRow>(
    getPool(),
    `${REQUEST_SELECT}
     WHERE (? IS NULL OR r.RequestStatus = ?) AND (? IS NULL OR r.RequestedByUserID = ?)
     ORDER BY r.RequestedAt DESC, r.EmployeeAccountRequestID DESC`,
    [filter.status ?? null, filter.status ?? null, filter.requestedBy ?? null, filter.requestedBy ?? null],
  );
}

export async function cancelRequest(managerUserId: number, requestId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const request = await lockPendingRequest(connection, requestId);
    assertOwnRequest(request, managerUserId);
    await setRequestStatus(connection, requestId, "CANCELLED", null, null);
    await writeAudit(connection, {
      userId: managerUserId,
      entityName: "EMPLOYEE_ACCOUNT_REQUESTS",
      recordId: requestId,
      actionType: "CANCEL",
    });
  });
}

export async function approveRequest(
  adminUserId: number,
  requestId: number,
  input: ApprovalInput,
): Promise<number> {
  const passwordHash = await unusablePasswordHash();
  const created = await withTransaction((connection) =>
    createEmployeeFromRequest(connection, adminUserId, requestId, input, passwordHash),
  );
  await sendSetPasswordEmail(created.email, created.token, "EMPLOYEE");
  return created.employeeId;
}

export async function rejectRequest(
  adminUserId: number,
  requestId: number,
  adminNote: string,
): Promise<void> {
  await withTransaction(async (connection) => {
    await lockPendingRequest(connection, requestId);
    await setRequestStatus(connection, requestId, "REJECTED", adminUserId, adminNote);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "EMPLOYEE_ACCOUNT_REQUESTS",
      recordId: requestId,
      actionType: "REJECT",
      reason: adminNote,
    });
  });
}

const REQUEST_SELECT = `
  SELECT r.*, m.Email AS RequestedByEmail
  FROM EMPLOYEE_ACCOUNT_REQUESTS r
  JOIN USER_ACCOUNTS m ON m.UserID = r.RequestedByUserID`;

interface CreatedEmployee {
  employeeId: number;
  email: string;
  token: string;
}

async function createEmployeeFromRequest(
  db: Db,
  adminUserId: number,
  requestId: number,
  input: ApprovalInput,
  passwordHash: string,
): Promise<CreatedEmployee> {
  const request = await lockPendingRequest(db, requestId);
  await assertEmailFree(db, request.Email);
  const userId = await insertUser(db, "EMPLOYEE", request.Email, passwordHash, adminUserId);
  const employeeId = await insertEmployee(db, {
    userId,
    fullName: request.FullName,
    phoneNumber: request.PhoneNumber,
    jobTitle: input.jobTitle,
    hiredAt: input.hiredAt,
  });
  await markApproved(db, requestId, adminUserId, employeeId, input.adminNote);
  await auditApproval(db, adminUserId, requestId, userId, employeeId, request.Email);
  const token = await issueSetPasswordToken(db, userId);
  return { employeeId, email: request.Email, token };
}

async function assertEmailFree(db: Db, email: string): Promise<void> {
  if (await emailExists(db, email)) {
    throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
  }
}

async function assertNoPendingRequest(db: Db, email: string): Promise<void> {
  const pending = await queryOne(
    db,
    "SELECT EmployeeAccountRequestID FROM EMPLOYEE_ACCOUNT_REQUESTS WHERE Email = ? AND RequestStatus = 'PENDING'",
    [email],
  );
  if (pending) throw new AppError(409, "REQUEST_PENDING", "A pending request for this email already exists");
}

async function insertRequest(db: Db, managerUserId: number, input: NewRequestInput): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO EMPLOYEE_ACCOUNT_REQUESTS (RequestedByUserID, FullName, Email, PhoneNumber, RequestNote)
     VALUES (?, ?, ?, ?, ?)`,
    [managerUserId, input.fullName, input.email, input.phoneNumber, input.requestNote],
  );
  return result.insertId;
}

async function lockPendingRequest(db: Db, requestId: number): Promise<RequestRow> {
  const request = await queryOne<RequestRow>(
    db,
    "SELECT * FROM EMPLOYEE_ACCOUNT_REQUESTS WHERE EmployeeAccountRequestID = ? FOR UPDATE",
    [requestId],
  );
  if (!request) throw new AppError(404, "NOT_FOUND", "Request not found");
  if (request.RequestStatus !== "PENDING") {
    throw new AppError(
      409,
      "INVALID_STATE",
      `This request is already ${request.RequestStatus.toLowerCase()}`,
    );
  }
  return request;
}

function assertOwnRequest(request: RequestRow, managerUserId: number): void {
  if (request.RequestedByUserID !== managerUserId) {
    throw new AppError(404, "NOT_FOUND", "Request not found");
  }
}

async function setRequestStatus(
  db: Db,
  requestId: number,
  status: string,
  adminUserId: number | null,
  adminNote: string | null,
): Promise<void> {
  await execute(
    db,
    `UPDATE EMPLOYEE_ACCOUNT_REQUESTS
     SET RequestStatus = ?, ProcessedByUserID = ?, AdminNote = ?, ProcessedAt = NOW()
     WHERE EmployeeAccountRequestID = ?`,
    [status, adminUserId, adminNote, requestId],
  );
}

async function markApproved(
  db: Db,
  requestId: number,
  adminUserId: number,
  employeeId: number,
  adminNote: string | null,
): Promise<void> {
  await execute(
    db,
    `UPDATE EMPLOYEE_ACCOUNT_REQUESTS
     SET RequestStatus = 'APPROVED', ProcessedByUserID = ?, CreatedEmployeeID = ?, AdminNote = ?, ProcessedAt = NOW()
     WHERE EmployeeAccountRequestID = ?`,
    [adminUserId, employeeId, adminNote, requestId],
  );
}

async function auditApproval(
  db: Db,
  adminUserId: number,
  requestId: number,
  userId: number,
  employeeId: number,
  email: string,
): Promise<void> {
  await writeAudit(db, {
    userId: adminUserId,
    entityName: "EMPLOYEE_ACCOUNT_REQUESTS",
    recordId: requestId,
    actionType: "APPROVE",
    newValues: { userId, employeeId },
  });
  await writeAudit(db, {
    userId: adminUserId,
    entityName: "USER_ACCOUNTS",
    recordId: userId,
    actionType: "CREATE",
    newValues: { email, role: "EMPLOYEE", employeeId },
    reason: `Approved employee account request ${requestId}`,
  });
}
