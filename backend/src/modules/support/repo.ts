import type { Db } from "../../db/query.ts";
import { queryOne, queryRows } from "../../db/query.ts";

// SUPPORT TICKETS AND THEIR MESSAGES

export type SupportStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

export interface SupportTicketRow {
  SupportTicketID: number;
  TransactionID: number | null;
  CustomerID: number;
  CustomerName: string;
  CustomerUserID: number;
  AssignedToUserID: number | null;
  AssignedToEmail: string | null;
  Subject: string;
  Description: string;
  TicketStatus: SupportStatus;
  CreatedAt: Date;
  ResolvedAt: Date | null;
  BookingID: number | null;
}

export interface SupportMessageRow {
  MessageID: number;
  SenderUserID: number;
  SenderEmail: string;
  SenderRole: string;
  MessageContent: string;
  SentAt: Date;
}

export interface SupportFilter {
  customerId?: number;
  assignedTo?: number;
  status?: SupportStatus;
}

const TICKET_SELECT = `
  SELECT st.*, c.FullName AS CustomerName, c.UserID AS CustomerUserID, a.Email AS AssignedToEmail, t.BookingID
  FROM SUPPORT_TICKETS st
  JOIN CUSTOMERS c ON c.CustomerID = st.CustomerID
  LEFT JOIN USER_ACCOUNTS a ON a.UserID = st.AssignedToUserID
  LEFT JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = st.TransactionID`;

export async function findSupportTicket(
  db: Db,
  ticketId: number,
  forUpdate = false,
): Promise<SupportTicketRow | undefined> {
  return queryOne<SupportTicketRow>(
    db,
    `${TICKET_SELECT} WHERE st.SupportTicketID = ?${forUpdate ? " FOR UPDATE OF st" : ""}`,
    [ticketId],
  );
}

export async function listSupportTickets(db: Db, filter: SupportFilter): Promise<SupportTicketRow[]> {
  return queryRows<SupportTicketRow>(
    db,
    `${TICKET_SELECT}
     WHERE (? IS NULL OR st.CustomerID = ?) AND (? IS NULL OR st.AssignedToUserID = ?) AND (? IS NULL OR st.TicketStatus = ?)
     ORDER BY st.TicketStatus = 'CLOSED', st.CreatedAt DESC LIMIT 500`,
    [
      filter.customerId ?? null,
      filter.customerId ?? null,
      filter.assignedTo ?? null,
      filter.assignedTo ?? null,
      filter.status ?? null,
      filter.status ?? null,
    ],
  );
}

export async function listMessages(db: Db, ticketId: number): Promise<SupportMessageRow[]> {
  return queryRows<SupportMessageRow>(
    db,
    `SELECT m.MessageID, m.SenderUserID, u.Email AS SenderEmail, r.RoleName AS SenderRole, m.MessageContent, m.SentAt
     FROM SUPPORT_TICKET_MESSAGES m JOIN USER_ACCOUNTS u ON u.UserID = m.SenderUserID JOIN ROLES r ON r.RoleID = u.RoleID
     WHERE m.SupportTicketID = ? ORDER BY m.SentAt, m.MessageID`,
    [ticketId],
  );
}

// Active accounts whose role may handle tickets, for the assignment list.
export async function listSupportStaff(
  db: Db,
): Promise<{ UserID: number; Email: string; RoleName: string }[]> {
  return queryRows(
    db,
    `SELECT DISTINCT u.UserID, u.Email, r.RoleName FROM USER_ACCOUNTS u
     JOIN ROLES r ON r.RoleID = u.RoleID JOIN ROLE_PERMISSIONS rp ON rp.RoleID = r.RoleID
     WHERE u.IsActive = TRUE AND rp.PermissionCode IN ('support.handle.assigned', 'support.manage')
     ORDER BY r.RoleName, u.Email`,
  );
}
