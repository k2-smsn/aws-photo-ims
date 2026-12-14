import type { Db } from "../db/query.ts";
import { queryOne, queryRows } from "../db/query.ts";
import { passwordStamp, type Session } from "../lib/session.ts";

// Everything a request needs to know about the logged-in account. `employeeId` is set only while the employee
// profile is active, because only an active profile may claim jobs or handle cash.
export interface AuthContext {
  userId: number;
  email: string;
  roleName: string;
  permissions: Set<string>;
  customerId: number | null;
  employeeId: number | null;
  fullName: string | null;
}

// Returns null when the account does not exist, is inactive, or has changed its password since the session began.
export async function loadAuthContext(db: Db, session: Session): Promise<AuthContext | null> {
  const account = await findActiveAccount(db, session.userId);
  if (!account || !sessionMatchesPassword(session, account)) return null;
  const permissions = await findPermissions(db, account.RoleID);
  return toContext(account, permissions);
}

interface AccountRow {
  UserID: number;
  Email: string;
  PasswordHash: string;
  RoleID: number;
  RoleName: string;
  CustomerID: number | null;
  CustomerName: string | null;
  EmployeeID: number | null;
  EmployeeName: string | null;
  EmployeeActive: number | null;
}

async function findActiveAccount(db: Db, userId: number): Promise<AccountRow | undefined> {
  return queryOne<AccountRow>(
    db,
    `SELECT u.UserID, u.Email, u.PasswordHash, u.RoleID, r.RoleName,
            c.CustomerID, c.FullName AS CustomerName,
            e.EmployeeID, e.FullName AS EmployeeName, e.IsActive AS EmployeeActive
     FROM USER_ACCOUNTS u
     JOIN ROLES r ON r.RoleID = u.RoleID
     LEFT JOIN CUSTOMERS c ON c.UserID = u.UserID
     LEFT JOIN EMPLOYEES e ON e.UserID = u.UserID
     WHERE u.UserID = ? AND u.IsActive = TRUE`,
    [userId],
  );
}

function sessionMatchesPassword(session: Session, account: AccountRow): boolean {
  return session.passwordStamp === passwordStamp(account.PasswordHash);
}

async function findPermissions(db: Db, roleId: number): Promise<Set<string>> {
  const rows = await queryRows<{ PermissionCode: string }>(
    db,
    "SELECT PermissionCode FROM ROLE_PERMISSIONS WHERE RoleID = ?",
    [roleId],
  );
  return new Set(rows.map((row) => row.PermissionCode));
}

function toContext(account: AccountRow, permissions: Set<string>): AuthContext {
  return {
    userId: account.UserID,
    email: account.Email,
    roleName: account.RoleName,
    permissions,
    customerId: account.CustomerID,
    employeeId: account.EmployeeActive ? account.EmployeeID : null,
    fullName: account.CustomerName ?? account.EmployeeName,
  };
}
