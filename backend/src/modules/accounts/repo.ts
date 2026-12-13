import type { Db } from "../../db/query.ts";
import { execute, queryOne } from "../../db/query.ts";

// ACCOUNT RECORDS
// Queries shared by registration, login, staff creation and the admin pages.

export interface UserRow {
  UserID: number;
  RoleID: number;
  RoleName: string;
  Email: string;
  PasswordHash: string;
  IsActive: number;
  EmailVerifiedAt: Date | null;
  LastLoginAt: Date | null;
  CreatedAt: Date;
  DeactivatedAt: Date | null;
}

export interface NewEmployee {
  userId: number;
  fullName: string;
  phoneNumber: string | null;
  jobTitle: string | null;
  hiredAt: string | null;
}

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | undefined> {
  return queryOne<UserRow>(
    db,
    `SELECT u.*, r.RoleName FROM USER_ACCOUNTS u JOIN ROLES r ON r.RoleID = u.RoleID WHERE u.Email = ?`,
    [email],
  );
}

export async function findUserById(db: Db, userId: number, lock = false): Promise<UserRow | undefined> {
  return queryOne<UserRow>(
    db,
    `SELECT u.*, r.RoleName FROM USER_ACCOUNTS u JOIN ROLES r ON r.RoleID = u.RoleID WHERE u.UserID = ?
     ${lock ? "FOR UPDATE" : ""}`,
    [userId],
  );
}

export async function emailExists(db: Db, email: string): Promise<boolean> {
  const row = await queryOne(db, "SELECT UserID FROM USER_ACCOUNTS WHERE Email = ?", [email]);
  return row !== undefined;
}

export async function insertUser(
  db: Db,
  roleName: string,
  email: string,
  passwordHash: string,
  createdByUserId: number | null,
): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO USER_ACCOUNTS (RoleID, CreatedByUserID, Email, PasswordHash)
     SELECT RoleID, ?, ?, ? FROM ROLES WHERE RoleName = ?`,
    [createdByUserId, email, passwordHash, roleName],
  );
  return result.insertId;
}

export async function insertCustomer(
  db: Db,
  userId: number,
  fullName: string,
  phoneNumber: string | null,
  address: string | null,
): Promise<number> {
  const result = await execute(
    db,
    "INSERT INTO CUSTOMERS (UserID, FullName, PhoneNumber, Address) VALUES (?, ?, ?, ?)",
    [userId, fullName, phoneNumber, address],
  );
  return result.insertId;
}

export async function insertEmployee(db: Db, employee: NewEmployee): Promise<number> {
  const result = await execute(
    db,
    "INSERT INTO EMPLOYEES (UserID, FullName, PhoneNumber, JobTitle, HiredAt) VALUES (?, ?, ?, ?, ?)",
    [employee.userId, employee.fullName, employee.phoneNumber, employee.jobTitle, employee.hiredAt],
  );
  return result.insertId;
}

export async function insertPasswordResetToken(
  db: Db,
  userId: number,
  tokenHash: string,
  lifetimeHours: number,
): Promise<void> {
  await execute(
    db,
    "INSERT INTO PASSWORD_RESET_TOKENS (UserID, TokenHash, ExpiresAt) VALUES (?, ?, NOW() + INTERVAL ? HOUR)",
    [userId, tokenHash, lifetimeHours],
  );
}

export async function insertEmailVerificationToken(
  db: Db,
  userId: number,
  tokenHash: string,
  lifetimeHours: number,
): Promise<void> {
  await execute(
    db,
    "INSERT INTO EMAIL_VERIFICATION_TOKENS (UserID, TokenHash, ExpiresAt) VALUES (?, ?, NOW() + INTERVAL ? HOUR)",
    [userId, tokenHash, lifetimeHours],
  );
}
