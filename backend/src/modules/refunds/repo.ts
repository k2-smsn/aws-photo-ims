import type { Db } from "../../db/query.ts";
import { queryOne, queryRows } from "../../db/query.ts";

// REFUND TICKETS AND REFUNDS
// A refund ticket asks for money back from one PAID payment; an approved ticket gets at most one REFUNDS row.

export interface RefundTicketRow {
  RefundTicketID: number;
  TransactionID: number;
  PaymentID: number;
  CustomerID: number;
  CustomerName: string;
  CustomerUserID: number;
  ReviewedByUserID: number | null;
  RequestReason: string;
  ReviewReason: string | null;
  RequestedAmount: string;
  TicketStatus: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  RequestedAt: Date;
  ReviewedAt: Date | null;
  PaymentMethod: "PAYMONGO" | "CASH";
  PaymentAmount: string;
  PaymentReference: string | null;
  InvoiceID: number;
  InvoiceNumber: string;
  BookingID: number;
  RefundID: number | null;
  RefundMethod: string | null;
  RefundAmount: string | null;
  RefundReference: string | null;
  RefundStatus: string | null;
  ProcessedAt: Date | null;
}

const TICKET_SELECT = `
  SELECT rt.*, c.FullName AS CustomerName, c.UserID AS CustomerUserID, p.PaymentMethod, p.PaymentAmount,
         p.PaymentReference, p.InvoiceID, i.InvoiceNumber, t.BookingID, r.RefundID, r.RefundMethod, r.RefundAmount,
         r.RefundReference, r.RefundStatus, r.ProcessedAt
  FROM REFUND_TICKETS rt
  JOIN CUSTOMERS c ON c.CustomerID = rt.CustomerID
  JOIN PAYMENTS p ON p.PaymentID = rt.PaymentID
  JOIN INVOICES i ON i.InvoiceID = p.InvoiceID
  JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = rt.TransactionID
  LEFT JOIN REFUNDS r ON r.RefundTicketID = rt.RefundTicketID`;

export interface TicketFilter {
  customerId?: number;
  invoiceId?: number;
  status?: string;
}

export async function findRefundTicket(
  db: Db,
  ticketId: number,
  forUpdate = false,
): Promise<RefundTicketRow | undefined> {
  return queryOne<RefundTicketRow>(
    db,
    `${TICKET_SELECT} WHERE rt.RefundTicketID = ?${forUpdate ? " FOR UPDATE OF rt" : ""}`,
    [ticketId],
  );
}

export async function listRefundTickets(db: Db, filter: TicketFilter): Promise<RefundTicketRow[]> {
  return queryRows<RefundTicketRow>(
    db,
    `${TICKET_SELECT}
     WHERE (? IS NULL OR rt.CustomerID = ?) AND (? IS NULL OR p.InvoiceID = ?) AND (? IS NULL OR rt.TicketStatus = ?)
     ORDER BY rt.RequestedAt DESC, rt.RefundTicketID DESC LIMIT 500`,
    [
      filter.customerId ?? null,
      filter.customerId ?? null,
      filter.invoiceId ?? null,
      filter.invoiceId ?? null,
      filter.status ?? null,
      filter.status ?? null,
    ],
  );
}

// Money already promised from a payment: refunds that succeeded or are under way, plus tickets still open or
// approved without a refund yet. `exceptTicketId` leaves out the ticket being checked.
export async function committedRefundCentavos(
  db: Db,
  paymentId: number,
  exceptTicketId: number | null,
): Promise<number> {
  const row = await queryOne<{ total: string | null }>(
    db,
    `SELECT COALESCE(SUM(CASE WHEN r.RefundID IS NOT NULL THEN r.RefundAmount ELSE rt.RequestedAmount END), 0) AS total
     FROM REFUND_TICKETS rt LEFT JOIN REFUNDS r ON r.RefundTicketID = rt.RefundTicketID
     WHERE rt.PaymentID = ? AND rt.RefundTicketID <> COALESCE(?, 0)
       AND ((r.RefundID IS NOT NULL AND r.RefundStatus IN ('PENDING', 'SUCCEEDED'))
         OR (r.RefundID IS NULL AND rt.TicketStatus IN ('PENDING', 'APPROVED')))`,
    [paymentId, exceptTicketId],
  );
  return Math.round(Number(row?.total ?? 0) * 100);
}
