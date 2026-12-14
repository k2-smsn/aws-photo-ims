import { getPool } from "../../db/pool.ts";
import { execute, isDuplicateKeyError, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { hashPassword, verifyPassword } from "../../lib/passwords.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { hashToken, issueToken } from "../../lib/tokens.ts";
import { sendPasswordResetEmail, sendVerificationEmail } from "../accounts/emails.ts";
import {
  findUserByEmail,
  findUserById,
  insertCustomer,
  insertEmailVerificationToken,
  insertPasswordResetToken,
  insertUser,
  type UserRow,
} from "../accounts/repo.ts";

// CUSTOMER REGISTRATION, LOGIN AND PASSWORDS

export interface RegistrationInput {
  email: string;
  password: string;
  fullName: string;
  phoneNumber: string | null;
  address: string | null;
}

export async function registerCustomer(input: RegistrationInput): Promise<void> {
  const passwordHash = await hashPassword(input.password);
  const token = await withTransaction((connection) => createCustomerAccount(connection, input, passwordHash));
  await sendVerificationEmail(input.email, token);
}

export async function verifyEmail(token: string): Promise<void> {
  await withTransaction(async (connection) => {
    const row = await lockUsableVerificationToken(connection, hashToken(token));
    await markEmailVerified(connection, row.VerificationID, row.UserID);
  });
}

export async function resendVerification(email: string): Promise<void> {
  const user = await findUserByEmail(getPool(), email);
  if (!user || user.EmailVerifiedAt || !user.IsActive || user.RoleName !== "CUSTOMER") return;
  const token = await createVerificationToken(getPool(), user.UserID);
  await sendVerificationEmail(email, token);
}

export interface LoggedInUser {
  userId: number;
  passwordHash: string;
}

export async function logIn(email: string, password: string): Promise<LoggedInUser> {
  const found = await findUserByEmail(getPool(), email);
  const user = await checkPassword(found, email, password);
  await checkAccountCanLogIn(user, email);
  await recordSuccessfulLogin(user.UserID);
  return { userId: user.UserID, passwordHash: user.PasswordHash };
}

export async function requestPasswordReset(email: string): Promise<void> {
  const user = await findUserByEmail(getPool(), email);
  if (!user || !user.IsActive) return;
  const token = await createPasswordResetToken(getPool(), user.UserID);
  await sendPasswordResetEmail(email, token);
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (connection) => {
    const row = await lockUsableResetToken(connection, hashToken(token));
    await setPasswordFromReset(connection, row.UserID, passwordHash);
    await useAllResetTokens(connection, row.UserID);
    await writeAudit(connection, {
      userId: row.UserID,
      entityName: "USER_ACCOUNTS",
      recordId: row.UserID,
      actionType: "PASSWORD_RESET",
    });
  });
}

export async function changePassword(
  userId: number,
  currentPassword: string,
  newPassword: string,
): Promise<string> {
  const user = await findUserById(getPool(), userId);
  if (!(await verifyPassword(currentPassword, user?.PasswordHash))) {
    throw new AppError(400, "WRONG_PASSWORD", "The current password is not correct");
  }
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (connection) => {
    await execute(connection, "UPDATE USER_ACCOUNTS SET PasswordHash = ? WHERE UserID = ?", [
      passwordHash,
      userId,
    ]);
    await writeAudit(connection, {
      userId,
      entityName: "USER_ACCOUNTS",
      recordId: userId,
      actionType: "PASSWORD_CHANGE",
    });
  });
  return passwordHash;
}

async function createCustomerAccount(
  db: Db,
  input: RegistrationInput,
  passwordHash: string,
): Promise<string> {
  const userId = await insertUserOrRejectDuplicate(db, input.email, passwordHash);
  const customerId = await insertCustomer(db, userId, input.fullName, input.phoneNumber, input.address);
  await writeAudit(db, {
    userId,
    entityName: "USER_ACCOUNTS",
    recordId: userId,
    actionType: "CREATE",
    newValues: { email: input.email, role: "CUSTOMER", customerId },
    reason: "Customer self-registration",
  });
  return createVerificationToken(db, userId);
}

async function insertUserOrRejectDuplicate(db: Db, email: string, passwordHash: string): Promise<number> {
  try {
    return await insertUser(db, "CUSTOMER", email, passwordHash, null);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailTaken();
    throw error;
  }
}

async function createVerificationToken(db: Db, userId: number): Promise<string> {
  const lifetimeHours = await getNumberSetting(db, "EMAIL_VERIFICATION_EXPIRY_HOURS");
  const { token, tokenHash } = issueToken();
  await insertEmailVerificationToken(db, userId, tokenHash, lifetimeHours);
  return token;
}

async function createPasswordResetToken(db: Db, userId: number): Promise<string> {
  const lifetimeHours = await getNumberSetting(db, "PASSWORD_RESET_EXPIRY_HOURS");
  const { token, tokenHash } = issueToken();
  await insertPasswordResetToken(db, userId, tokenHash, lifetimeHours);
  return token;
}

interface VerificationRow {
  VerificationID: number;
  UserID: number;
}

async function lockUsableVerificationToken(db: Db, tokenHash: string): Promise<VerificationRow> {
  const row = await queryOne<VerificationRow>(
    db,
    `SELECT VerificationID, UserID FROM EMAIL_VERIFICATION_TOKENS
     WHERE TokenHash = ? AND VerifiedAt IS NULL AND ExpiresAt > NOW() FOR UPDATE`,
    [tokenHash],
  );
  if (!row) throw invalidLink();
  return row;
}

async function markEmailVerified(db: Db, verificationId: number, userId: number): Promise<void> {
  await execute(db, "UPDATE EMAIL_VERIFICATION_TOKENS SET VerifiedAt = NOW() WHERE VerificationID = ?", [
    verificationId,
  ]);
  await execute(
    db,
    "UPDATE USER_ACCOUNTS SET EmailVerifiedAt = NOW() WHERE UserID = ? AND EmailVerifiedAt IS NULL",
    [userId],
  );
}

interface ResetRow {
  TokenID: number;
  UserID: number;
}

async function lockUsableResetToken(db: Db, tokenHash: string): Promise<ResetRow> {
  const row = await queryOne<ResetRow>(
    db,
    `SELECT t.TokenID, t.UserID FROM PASSWORD_RESET_TOKENS t
     JOIN USER_ACCOUNTS u ON u.UserID = t.UserID
     WHERE t.TokenHash = ? AND t.UsedAt IS NULL AND t.ExpiresAt > NOW() AND u.IsActive = TRUE FOR UPDATE`,
    [tokenHash],
  );
  if (!row) throw invalidLink();
  return row;
}

// Opening the emailed link proves the address belongs to the user, so it also verifies the email.
async function setPasswordFromReset(db: Db, userId: number, passwordHash: string): Promise<void> {
  await execute(
    db,
    "UPDATE USER_ACCOUNTS SET PasswordHash = ?, EmailVerifiedAt = COALESCE(EmailVerifiedAt, NOW()) WHERE UserID = ?",
    [passwordHash, userId],
  );
}

// Every open reset link of the account stops working once one of them is used.
async function useAllResetTokens(db: Db, userId: number): Promise<void> {
  await execute(db, "UPDATE PASSWORD_RESET_TOKENS SET UsedAt = NOW() WHERE UserID = ? AND UsedAt IS NULL", [
    userId,
  ]);
}

async function checkPassword(user: UserRow | undefined, email: string, password: string): Promise<UserRow> {
  if (user && (await verifyPassword(password, user.PasswordHash))) return user;
  if (!user) await verifyPassword(password, undefined);
  await recordFailedLogin(email, "INVALID_CREDENTIALS");
  throw new AppError(401, "INVALID_CREDENTIALS", "The email or password is not correct");
}

async function checkAccountCanLogIn(user: UserRow, email: string): Promise<void> {
  if (!user.IsActive) {
    await recordFailedLogin(email, "ACCOUNT_INACTIVE");
    throw new AppError(403, "ACCOUNT_INACTIVE", "This account is deactivated");
  }
  if (!user.EmailVerifiedAt) {
    await recordFailedLogin(email, "EMAIL_NOT_VERIFIED");
    throw new AppError(403, "EMAIL_NOT_VERIFIED", "Please verify your email address before logging in");
  }
}

// Failed logins are stored without a UserID, so the audit trail does not reveal which emails have accounts.
async function recordFailedLogin(email: string, reason: string): Promise<void> {
  await writeAudit(getPool(), {
    userId: null,
    entityName: "USER_ACCOUNTS",
    recordId: null,
    actionType: "LOGIN_FAILED",
    newValues: { email },
    reason,
  });
}

async function recordSuccessfulLogin(userId: number): Promise<void> {
  await withTransaction(async (connection) => {
    await execute(connection, "UPDATE USER_ACCOUNTS SET LastLoginAt = NOW() WHERE UserID = ?", [userId]);
    await writeAudit(connection, {
      userId,
      entityName: "USER_ACCOUNTS",
      recordId: userId,
      actionType: "LOGIN",
    });
  });
}

function emailTaken(): AppError {
  return new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
}

function invalidLink(): AppError {
  return new AppError(400, "INVALID_LINK", "This link is invalid, expired or already used");
}
