import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";
import { idParamSchema } from "../../lib/schemas.ts";
import { getAuth, requireAuth } from "../../middleware/auth.ts";
import { parseParams, parseQuery } from "../../middleware/validate.ts";

// NOTIFICATION ROUTES
// Every signed-in user reads and marks only their own notifications.
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const listSchema = z.object({ unreadOnly: z.stringbool().default(false) });

interface NotificationRow {
  NotificationID: number;
  Title: string;
  Message: string;
  NotificationType: string;
  IsRead: number;
  CreatedAt: Date;
  ReadAt: Date | null;
}

notificationsRouter.get("/", async (req, res) => {
  const userId = getAuth(req).userId;
  const { unreadOnly } = parseQuery(req, listSchema);
  const items = await queryRows<NotificationRow>(
    getPool(),
    `SELECT NotificationID, Title, Message, NotificationType, IsRead, CreatedAt, ReadAt FROM NOTIFICATIONS
     WHERE UserID = ? AND (? = FALSE OR IsRead = FALSE) ORDER BY CreatedAt DESC, NotificationID DESC LIMIT 50`,
    [userId, unreadOnly],
  );
  res.json({
    unreadCount: await countUnread(userId),
    items: items.map((item) => ({ ...item, IsRead: Boolean(item.IsRead) })),
  });
});

notificationsRouter.get("/unread-count", async (req, res) => {
  res.json({ unreadCount: await countUnread(getAuth(req).userId) });
});

notificationsRouter.post("/read-all", async (req, res) => {
  await execute(
    getPool(),
    "UPDATE NOTIFICATIONS SET IsRead = TRUE, ReadAt = NOW() WHERE UserID = ? AND IsRead = FALSE",
    [getAuth(req).userId],
  );
  res.json({ unreadCount: 0 });
});

notificationsRouter.post("/:id/read", async (req, res) => {
  const userId = getAuth(req).userId;
  await execute(
    getPool(),
    "UPDATE NOTIFICATIONS SET IsRead = TRUE, ReadAt = COALESCE(ReadAt, NOW()) WHERE NotificationID = ? AND UserID = ?",
    [parseParams(req, idParamSchema).id, userId],
  );
  res.json({ unreadCount: await countUnread(userId) });
});

async function countUnread(userId: number): Promise<number> {
  const row = await queryOne<{ total: number }>(
    getPool(),
    "SELECT COUNT(*) AS total FROM NOTIFICATIONS WHERE UserID = ? AND IsRead = FALSE",
    [userId],
  );
  return Number(row?.total ?? 0);
}
