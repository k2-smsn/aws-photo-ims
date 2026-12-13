import { getPool } from "../../db/pool.ts";
import { execute, queryOne, queryRows, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { unusablePasswordHash } from "../../lib/passwords.ts";
import { sendSetPasswordEmail } from "../accounts/emails.ts";
import { emailExists, findUserById, insertEmployee, insertUser, type NewEmployee } from "../accounts/repo.ts";
import { issueSetPasswordToken } from "../accounts/staff-invite.ts";

// ACCOUNT ADMINISTRATION
// Accounts and employee profiles are never deleted. Deactivation blocks login at once, because every request
// checks IsActive, and keeps the history the account is linked to.

export interface AccountFilter {
  role?: string;
  search?: string;
}

export interface EmployeeProfileInput {
  fullName: string;
  phoneNumber: string | null;
  jobTitle: string | null;
  hiredAt: string | null;
}

export interface AccountListRow {
  UserID: number;
  Email: string;
  RoleName: string;
  IsActive: boolean;
  EmailVerifiedAt: Date | null;
  LastLoginAt: Date | null;
  CreatedAt: Date;
  CustomerName: string | null;
  EmployeeID: number | null;
  EmployeeName: string | null;
  EmployeeActive: boolean | null;
}

export async function listAccounts(filter: AccountFilter): Promise<AccountListRow[]> {
  const rows = await queryRows<AccountListRow>(
    getPool(),
    `SELECT u.UserID, u.Email, r.RoleName, u.IsActive, u.EmailVerifiedAt, u.LastLoginAt, u.CreatedAt,
            c.FullName AS CustomerName, e.EmployeeID, e.FullName AS EmployeeName, e.IsActive AS EmployeeActive
     FROM USER_ACCOUNTS u
     JOIN ROLES r ON r.RoleID = u.RoleID
     LEFT JOIN CUSTOMERS c ON c.UserID = u.UserID
     LEFT JOIN EMPLOYEES e ON e.UserID = u.UserID
     WHERE (? IS NULL OR r.RoleName = ?)
       AND (? IS NULL OR u.Email LIKE ? OR c.FullName LIKE ? OR e.FullName LIKE ?)
     ORDER BY u.CreatedAt DESC, u.UserID DESC
     LIMIT 500`,
    [
      filter.role ?? null,
      filter.role ?? null,
      filter.search ?? null,
      ...Array(3).fill(likePattern(filter.search)),
    ],
  );
  return rows.map(toAccountListRow);
}

export async function createManager(
  adminUserId: number,
  email: string,
  employeeProfile: EmployeeProfileInput | null,
): Promise<number> {
  const passwordHash = await unusablePasswordHash();
  const created = await withTransaction((connection) =>
    insertManager(connection, adminUserId, email, passwordHash, employeeProfile),
  );
  await sendSetPasswordEmail(email, created.token, "MANAGER");
  return created.userId;
}

export async function setAccountActive(
  adminUserId: number,
  userId: number,
  isActive: boolean,
  reason: string | null,
): Promise<void> {
  assertNotSelf(adminUserId, userId);
  await withTransaction(async (connection) => {
    const user = await findUserById(connection, userId, true);
    if (!user) throw new AppError(404, "NOT_FOUND", "Account not found");
    await updateAccountActive(connection, userId, isActive);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "USER_ACCOUNTS",
      recordId: userId,
      actionType: isActive ? "ACTIVATE" : "DEACTIVATE",
      oldValues: { isActive: Boolean(user.IsActive) },
      newValues: { isActive },
      reason,
    });
  });
}

export async function setEmployeeActive(
  adminUserId: number,
  employeeId: number,
  isActive: boolean,
  reason: string | null,
): Promise<void> {
  await withTransaction(async (connection) => {
    const employee = await lockEmployee(connection, employeeId);
    await updateEmployeeActive(connection, employeeId, isActive);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "EMPLOYEES",
      recordId: employeeId,
      actionType: isActive ? "ACTIVATE" : "DEACTIVATE",
      oldValues: { isActive: Boolean(employee.IsActive) },
      newValues: { isActive },
      reason,
    });
  });
}

export async function addEmployeeProfile(
  adminUserId: number,
  userId: number,
  profile: EmployeeProfileInput,
): Promise<number> {
  return withTransaction(async (connection) => {
    await assertManagerWithoutProfile(connection, userId);
    const employeeId = await insertEmployee(connection, { userId, ...profile });
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "EMPLOYEES",
      recordId: employeeId,
      actionType: "CREATE",
      newValues: { userId, ...profile },
      reason: "Employee profile added to a manager account",
    });
    return employeeId;
  });
}

interface CreatedManager {
  userId: number;
  token: string;
}

async function insertManager(
  db: Db,
  adminUserId: number,
  email: string,
  passwordHash: string,
  employeeProfile: EmployeeProfileInput | null,
): Promise<CreatedManager> {
  await assertEmailFree(db, email);
  const userId = await insertUser(db, "MANAGER", email, passwordHash, adminUserId);
  const employeeId = await insertOptionalEmployee(db, userId, employeeProfile);
  await writeAudit(db, {
    userId: adminUserId,
    entityName: "USER_ACCOUNTS",
    recordId: userId,
    actionType: "CREATE",
    newValues: { email, role: "MANAGER", employeeId },
  });
  const token = await issueSetPasswordToken(db, userId);
  return { userId, token };
}

async function insertOptionalEmployee(
  db: Db,
  userId: number,
  profile: EmployeeProfileInput | null,
): Promise<number | null> {
  if (!profile) return null;
  const employee: NewEmployee = { userId, ...profile };
  return insertEmployee(db, employee);
}

async function assertEmailFree(db: Db, email: string): Promise<void> {
  if (await emailExists(db, email)) {
    throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
  }
}

// An administrator who deactivates their own account would lock everyone out of the admin pages.
function assertNotSelf(adminUserId: number, userId: number): void {
  if (adminUserId === userId) {
    throw new AppError(400, "CANNOT_CHANGE_SELF", "You cannot change the status of your own account");
  }
}

async function updateAccountActive(db: Db, userId: number, isActive: boolean): Promise<void> {
  await execute(
    db,
    `UPDATE USER_ACCOUNTS SET IsActive = ?, DeactivatedAt = IF(?, NULL, NOW()) WHERE UserID = ?`,
    [isActive, isActive, userId],
  );
}

interface EmployeeRow {
  EmployeeID: number;
  IsActive: number;
}

async function lockEmployee(db: Db, employeeId: number): Promise<EmployeeRow> {
  const employee = await queryOne<EmployeeRow>(
    db,
    "SELECT EmployeeID, IsActive FROM EMPLOYEES WHERE EmployeeID = ? FOR UPDATE",
    [employeeId],
  );
  if (!employee) throw new AppError(404, "NOT_FOUND", "Employee profile not found");
  return employee;
}

async function updateEmployeeActive(db: Db, employeeId: number, isActive: boolean): Promise<void> {
  await execute(
    db,
    "UPDATE EMPLOYEES SET IsActive = ?, DeactivatedAt = IF(?, NULL, NOW()) WHERE EmployeeID = ?",
    [isActive, isActive, employeeId],
  );
}

// Customers never get an employee profile, and an employee account already has one.
async function assertManagerWithoutProfile(db: Db, userId: number): Promise<void> {
  const user = await findUserById(db, userId, true);
  if (!user) throw new AppError(404, "NOT_FOUND", "Account not found");
  if (user.RoleName !== "MANAGER") {
    throw new AppError(400, "NOT_A_MANAGER", "Only manager accounts can get an extra employee profile");
  }
  const existing = await queryOne(db, "SELECT EmployeeID FROM EMPLOYEES WHERE UserID = ?", [userId]);
  if (existing) throw new AppError(409, "PROFILE_EXISTS", "This account already has an employee profile");
}

function likePattern(search: string | undefined): string | null {
  return search ? `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
}

function toAccountListRow(row: AccountListRow): AccountListRow {
  return {
    ...row,
    IsActive: Boolean(row.IsActive),
    EmployeeActive: row.EmployeeActive === null ? null : Boolean(row.EmployeeActive),
  };
}
