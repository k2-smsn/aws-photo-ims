import { getPool } from "../../db/pool.ts";
import { execute, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { notifyPermissionHolders, notifyUser } from "../../lib/notify.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import {
  findSupportTicket,
  listMessages,
  type SupportMessageRow,
  type SupportStatus,
  type SupportTicketRow,
} from "./repo.ts";

// SUPPORT TICKETS
// Only the customer who opened a ticket, the user it is assigned to, and managers with `support.manage` may read
// or write it; anyone else gets "not found". A ticket is OPEN until assigned, IN_PROGRESS while handled, RESOLVED
// by staff and CLOSED by the customer. A customer reply reopens a RESOLVED ticket; a CLOSED one is final.

export interface NewTicket {
  subject: string;
  description: string;
  transactionId: number | null;
}

export interface TicketDetail {
  ticket: SupportTicketRow;
  messages: SupportMessageRow[];
}

export async function openTicket(auth: AuthContext, input: NewTicket): Promise<number> {
  return withTransaction(async (connection) => {
    if (input.transactionId !== null) await assertOwnTransaction(connection, auth, input.transactionId);
    const result = await execute(
      connection,
      "INSERT INTO SUPPORT_TICKETS (TransactionID, CustomerID, Subject, Description) VALUES (?, ?, ?, ?)",
      [input.transactionId, auth.customerId, input.subject, input.description],
    );
    await notifyPermissionHolders(connection, "support.manage", {
      title: `New support ticket #${result.insertId}`,
      message: `${input.subject}: ${input.description}`,
      type: "SUPPORT",
    });
    return result.insertId;
  });
}

export async function getTicketDetail(auth: AuthContext, ticketId: number): Promise<TicketDetail> {
  const ticket = await findSupportTicket(getPool(), ticketId);
  assertCanAccess(auth, ticket);
  return { ticket, messages: await listMessages(getPool(), ticketId) };
}

export async function addMessage(auth: AuthContext, ticketId: number, content: string): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await findSupportTicket(connection, ticketId, true);
    assertCanAccess(auth, ticket);
    if (ticket.TicketStatus === "CLOSED") throw new AppError(409, "TICKET_CLOSED", "This ticket is closed");
    await execute(
      connection,
      "INSERT INTO SUPPORT_TICKET_MESSAGES (SupportTicketID, SenderUserID, MessageContent) VALUES (?, ?, ?)",
      [ticketId, auth.userId, content],
    );
    const fromCustomer = ticket.CustomerUserID === auth.userId;
    if (fromCustomer && ticket.TicketStatus === "RESOLVED") await reopen(connection, ticket);
    await notifyOtherSide(connection, ticket, fromCustomer, content);
  });
}

export async function assignTicket(
  auth: AuthContext,
  ticketId: number,
  assigneeUserId: number,
): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await findSupportTicket(connection, ticketId, true);
    if (!ticket) throw ticketNotFound();
    if (ticket.TicketStatus === "CLOSED") throw new AppError(409, "TICKET_CLOSED", "This ticket is closed");
    await assertCanHandle(connection, assigneeUserId);
    const status: SupportStatus = ticket.TicketStatus === "OPEN" ? "IN_PROGRESS" : ticket.TicketStatus;
    await execute(
      connection,
      "UPDATE SUPPORT_TICKETS SET AssignedToUserID = ?, TicketStatus = ? WHERE SupportTicketID = ?",
      [assigneeUserId, status, ticketId],
    );
    if (assigneeUserId !== auth.userId) {
      await notifyUser(connection, assigneeUserId, {
        title: `Support ticket #${ticketId} assigned to you`,
        message: ticket.Subject,
        type: "SUPPORT",
      });
    }
  });
}

export async function resolveTicket(auth: AuthContext, ticketId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await findSupportTicket(connection, ticketId, true);
    assertCanAccess(auth, ticket);
    if (ticket.CustomerUserID === auth.userId)
      throw new AppError(403, "FORBIDDEN", "Customers close tickets instead");
    requireStatus(ticket, "OPEN", "IN_PROGRESS");
    await execute(
      connection,
      "UPDATE SUPPORT_TICKETS SET TicketStatus = 'RESOLVED', ResolvedAt = NOW() WHERE SupportTicketID = ?",
      [ticketId],
    );
    await notifyUser(connection, ticket.CustomerUserID, {
      title: `Support ticket #${ticketId} resolved`,
      message: `"${ticket.Subject}" was marked resolved. Reply if you still need help, or close it.`,
      type: "SUPPORT",
    });
  });
}

export async function closeTicket(auth: AuthContext, ticketId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await findSupportTicket(connection, ticketId, true);
    if (!ticket || ticket.CustomerID !== auth.customerId) throw ticketNotFound();
    requireStatus(ticket, "OPEN", "IN_PROGRESS", "RESOLVED");
    await execute(
      connection,
      "UPDATE SUPPORT_TICKETS SET TicketStatus = 'CLOSED' WHERE SupportTicketID = ?",
      [ticketId],
    );
  });
}

export function assertCanAccess(
  auth: AuthContext,
  ticket: SupportTicketRow | undefined,
): asserts ticket is SupportTicketRow {
  const allowed =
    ticket !== undefined &&
    (ticket.CustomerID === auth.customerId ||
      ticket.AssignedToUserID === auth.userId ||
      auth.permissions.has("support.manage"));
  if (!allowed) throw ticketNotFound();
}

async function assertOwnTransaction(db: Db, auth: AuthContext, transactionId: number): Promise<void> {
  const row = await queryOne<{ CustomerID: number }>(
    db,
    "SELECT b.CustomerID FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID WHERE t.TransactionID = ?",
    [transactionId],
  );
  if (!row || row.CustomerID !== auth.customerId)
    throw new AppError(404, "NOT_FOUND", "Transaction not found");
}

async function assertCanHandle(db: Db, userId: number): Promise<void> {
  const row = await queryOne(
    db,
    `SELECT 1 FROM USER_ACCOUNTS u JOIN ROLE_PERMISSIONS rp ON rp.RoleID = u.RoleID
     WHERE u.UserID = ? AND u.IsActive = TRUE AND rp.PermissionCode IN ('support.handle.assigned', 'support.manage') LIMIT 1`,
    [userId],
  );
  if (!row) throw new AppError(400, "CANNOT_HANDLE", "This account cannot handle support tickets");
}

async function reopen(db: Db, ticket: SupportTicketRow): Promise<void> {
  const status: SupportStatus = ticket.AssignedToUserID === null ? "OPEN" : "IN_PROGRESS";
  await execute(
    db,
    "UPDATE SUPPORT_TICKETS SET TicketStatus = ?, ResolvedAt = NULL WHERE SupportTicketID = ?",
    [status, ticket.SupportTicketID],
  );
}

// Customer messages go to the assignee, or to all managers while unassigned; staff messages go to the customer.
async function notifyOtherSide(
  db: Db,
  ticket: SupportTicketRow,
  fromCustomer: boolean,
  content: string,
): Promise<void> {
  const notice = {
    title: `New message on support ticket #${ticket.SupportTicketID}`,
    message: content,
    type: "SUPPORT",
  };
  if (!fromCustomer) return notifyUser(db, ticket.CustomerUserID, notice);
  if (ticket.AssignedToUserID !== null) return notifyUser(db, ticket.AssignedToUserID, notice);
  return notifyPermissionHolders(db, "support.manage", notice);
}

function requireStatus(ticket: SupportTicketRow, ...allowed: SupportStatus[]): void {
  if (!allowed.includes(ticket.TicketStatus)) {
    throw new AppError(
      409,
      "INVALID_STATE",
      `This ticket is ${ticket.TicketStatus.replace("_", " ").toLowerCase()}`,
    );
  }
}

function ticketNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Support ticket not found");
}
