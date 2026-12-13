import type { Db } from "../db/query.ts";
import { execute, queryOne, queryRows } from "../db/query.ts";
import { afterCommit } from "../db/transaction.ts";
import { sendEmail } from "./email/email.ts";

// NOTIFICATIONS
// A notification is a NOTIFICATIONS row written in the caller's transaction plus the same text by email, sent
// after the commit. If the transaction rolls back, neither exists.

export interface Notice {
  title: string;
  message: string;
  type: string;
}

export async function notifyUser(db: Db, userId: number, notice: Notice): Promise<void> {
  await insertNotification(db, userId, notice);
  const email = await findActiveEmail(db, userId);
  if (email)
    await afterCommit(db, () => sendEmail({ to: email, subject: notice.title, text: notice.message }));
}

// Reaches every active account whose role holds the permission, such as all managers through `booking.review`.
export async function notifyPermissionHolders(db: Db, permissionCode: string, notice: Notice): Promise<void> {
  for (const userId of await findPermissionHolders(db, permissionCode)) {
    await notifyUser(db, userId, notice);
  }
}

async function insertNotification(db: Db, userId: number, notice: Notice): Promise<void> {
  await execute(
    db,
    "INSERT INTO NOTIFICATIONS (UserID, Title, Message, NotificationType) VALUES (?, ?, ?, ?)",
    [userId, notice.title.slice(0, 200), notice.message.slice(0, 1000), notice.type],
  );
}

async function findActiveEmail(db: Db, userId: number): Promise<string | undefined> {
  const row = await queryOne<{ Email: string }>(
    db,
    "SELECT Email FROM USER_ACCOUNTS WHERE UserID = ? AND IsActive = TRUE",
    [userId],
  );
  return row?.Email;
}

async function findPermissionHolders(db: Db, permissionCode: string): Promise<number[]> {
  const rows = await queryRows<{ UserID: number }>(
    db,
    `SELECT u.UserID FROM USER_ACCOUNTS u
     JOIN ROLE_PERMISSIONS p ON p.RoleID = u.RoleID AND p.PermissionCode = ?
     WHERE u.IsActive = TRUE ORDER BY u.UserID`,
    [permissionCode],
  );
  return rows.map((row) => row.UserID);
}
