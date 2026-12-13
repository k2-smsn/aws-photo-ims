import { getPool } from "../../db/pool.ts";
import { execute, isDuplicateKeyError, queryOne, queryRows, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { notifyPermissionHolders, notifyUser } from "../../lib/notify.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { applyPayment, assertCanTake, lockInvoiceForPayment } from "./apply-payment.ts";

// CASH PAYMENT TICKETS
// Cash always goes through a ticket: the customer opens it, a staff member accepts it, then resolves it once the
// cash is in hand, which creates the CASH payment. PAYMENT_TICKETS points to EMPLOYEES for who accepted and
// resolved, so handling a ticket needs an active employee profile, even for a manager.

export interface TicketRow {
  PaymentTicketID: number;
  InvoiceID: number;
  InvoiceNumber: string;
  CustomerID: number;
  CustomerName: string;
  AcceptedByEmployeeID: number | null;
  AcceptedByName: string | null;
  ResolvedByEmployeeID: number | null;
  Amount: string;
  TicketStatus: string;
  CustomerNote: string | null;
  CreatedAt: Date;
  AcceptedAt: Date | null;
  ResolvedAt: Date | null;
  BalanceDue: string;
}

export interface TicketFilter {
  customerId?: number;
  invoiceId?: number;
  status?: string;
}

export async function openTicket(
  auth: AuthContext,
  invoiceId: number,
  amount: string,
  note: string | null,
): Promise<number> {
  return withTransaction(async (connection) => {
    const invoice = await lockInvoiceForPayment(connection, invoiceId);
    if (invoice.CustomerUserID !== auth.userId) throw new AppError(404, "NOT_FOUND", "Invoice not found");
    if (invoice.TransactionStatus === "CANCELLED")
      throw new AppError(409, "INVALID_STATE", "This invoice cannot be paid");
    assertCanTake(invoice, amount);
    const result = await execute(
      connection,
      "INSERT INTO PAYMENT_TICKETS (InvoiceID, CustomerID, Amount, CustomerNote) VALUES (?, ?, ?, ?)",
      [invoiceId, auth.customerId, amount, note],
    );
    await notifyPermissionHolders(connection, "payticket.handle", {
      title: `Cash payment ticket for ${invoice.InvoiceNumber}`,
      message: `A customer wants to pay PHP ${amount} in cash for invoice ${invoice.InvoiceNumber}.`,
      type: "PAYMENT_TICKET",
    });
    return result.insertId;
  });
}

export async function listTickets(filter: TicketFilter): Promise<TicketRow[]> {
  return queryRows<TicketRow>(
    getPool(),
    `${TICKET_SELECT}
     WHERE (? IS NULL OR pt.CustomerID = ?) AND (? IS NULL OR pt.InvoiceID = ?) AND (? IS NULL OR pt.TicketStatus = ?)
     ORDER BY pt.CreatedAt DESC, pt.PaymentTicketID DESC LIMIT 500`,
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

export async function cancelTicket(auth: AuthContext, ticketId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const ticket = await lockTicket(connection, ticketId);
    if (ticket.CustomerID !== auth.customerId) throw ticketNotFound();
    requireTicketStatus(ticket, "OPEN");
    await setTicketStatus(connection, ticketId, "CANCELLED");
  });
}

export async function acceptTicket(auth: AuthContext, ticketId: number): Promise<void> {
  const employeeId = requireActiveEmployee(auth);
  await withTransaction(async (connection) => {
    const ticket = await lockTicket(connection, ticketId);
    requireTicketStatus(ticket, "OPEN");
    await execute(
      connection,
      "UPDATE PAYMENT_TICKETS SET TicketStatus = 'ACCEPTED', AcceptedByEmployeeID = ?, AcceptedAt = NOW() WHERE PaymentTicketID = ?",
      [employeeId, ticketId],
    );
    await notifyUser(connection, ticket.CustomerUserID, {
      title: "Cash payment ticket accepted",
      message: `Your cash payment of PHP ${ticket.Amount} for invoice ${ticket.InvoiceNumber} was accepted. Please hand over the cash; you will get a receipt.`,
      type: "PAYMENT_TICKET",
    });
  });
}

// Creates the CASH payment with the receipt number and applies it to the invoice, all in one transaction.
export async function resolveTicket(
  auth: AuthContext,
  ticketId: number,
  receiptNumber: string,
): Promise<number> {
  const employeeId = requireActiveEmployee(auth);
  return withTransaction(async (connection) => {
    const invoice = await lockInvoiceForPayment(connection, await findTicketInvoiceId(connection, ticketId));
    const ticket = await lockTicket(connection, ticketId);
    requireTicketStatus(ticket, "ACCEPTED");
    assertCanTake(invoice, ticket.Amount);
    const paymentId = await insertCashPayment(connection, ticket, receiptNumber);
    await execute(
      connection,
      "UPDATE PAYMENT_TICKETS SET TicketStatus = 'RESOLVED', ResolvedByEmployeeID = ?, ResolvedAt = NOW() WHERE PaymentTicketID = ?",
      [employeeId, ticketId],
    );
    await applyPayment(connection, invoice, paymentId, ticket.Amount, auth.userId);
    return paymentId;
  });
}

export async function rejectTicket(auth: AuthContext, ticketId: number, reason: string): Promise<void> {
  requireActiveEmployee(auth);
  await withTransaction(async (connection) => {
    const ticket = await lockTicket(connection, ticketId);
    requireTicketStatus(ticket, "OPEN", "ACCEPTED");
    await setTicketStatus(connection, ticketId, "REJECTED");
    await writeAudit(connection, {
      userId: auth.userId,
      entityName: "PAYMENT_TICKETS",
      recordId: ticketId,
      actionType: "REJECT",
      reason,
    });
    await notifyUser(connection, ticket.CustomerUserID, {
      title: "Cash payment ticket rejected",
      message: `Your cash payment ticket for invoice ${ticket.InvoiceNumber} was rejected. Reason: ${reason}`,
      type: "PAYMENT_TICKET",
    });
  });
}

const TICKET_SELECT = `
  SELECT pt.*, i.InvoiceNumber, i.BalanceDue, c.FullName AS CustomerName, e.FullName AS AcceptedByName
  FROM PAYMENT_TICKETS pt
  JOIN INVOICES i ON i.InvoiceID = pt.InvoiceID
  JOIN CUSTOMERS c ON c.CustomerID = pt.CustomerID
  LEFT JOIN EMPLOYEES e ON e.EmployeeID = pt.AcceptedByEmployeeID`;

interface LockedTicket {
  PaymentTicketID: number;
  InvoiceID: number;
  InvoiceNumber: string;
  CustomerID: number;
  CustomerUserID: number;
  Amount: string;
  TicketStatus: string;
}

async function lockTicket(db: Db, ticketId: number): Promise<LockedTicket> {
  const ticket = await queryOne<LockedTicket>(
    db,
    `SELECT pt.PaymentTicketID, pt.InvoiceID, i.InvoiceNumber, pt.CustomerID, c.UserID AS CustomerUserID, pt.Amount,
            pt.TicketStatus
     FROM PAYMENT_TICKETS pt JOIN INVOICES i ON i.InvoiceID = pt.InvoiceID JOIN CUSTOMERS c ON c.CustomerID = pt.CustomerID
     WHERE pt.PaymentTicketID = ? FOR UPDATE`,
    [ticketId],
  );
  if (!ticket) throw ticketNotFound();
  return ticket;
}

async function findTicketInvoiceId(db: Db, ticketId: number): Promise<number> {
  const row = await queryOne<{ InvoiceID: number }>(
    db,
    "SELECT InvoiceID FROM PAYMENT_TICKETS WHERE PaymentTicketID = ?",
    [ticketId],
  );
  if (!row) throw ticketNotFound();
  return row.InvoiceID;
}

function requireActiveEmployee(auth: AuthContext): number {
  if (auth.employeeId === null) {
    throw new AppError(403, "NO_EMPLOYEE_PROFILE", "Handling cash needs an active employee profile");
  }
  return auth.employeeId;
}

function requireTicketStatus(ticket: LockedTicket, ...allowed: string[]): void {
  if (!allowed.includes(ticket.TicketStatus)) {
    throw new AppError(409, "INVALID_STATE", `This ticket is ${ticket.TicketStatus.toLowerCase()}`);
  }
}

async function setTicketStatus(db: Db, ticketId: number, status: string): Promise<void> {
  await execute(db, "UPDATE PAYMENT_TICKETS SET TicketStatus = ? WHERE PaymentTicketID = ?", [
    status,
    ticketId,
  ]);
}

async function insertCashPayment(db: Db, ticket: LockedTicket, receiptNumber: string): Promise<number> {
  try {
    const result = await execute(
      db,
      `INSERT INTO PAYMENTS (InvoiceID, PaymentTicketID, PaymentReference, PaymentMethod, PaymentAmount, PaymentStatus,
         PaidAt, VerifiedAt)
       VALUES (?, ?, ?, 'CASH', ?, 'PAID', NOW(), NOW())`,
      [ticket.InvoiceID, ticket.PaymentTicketID, receiptNumber, ticket.Amount],
    );
    return result.insertId;
  } catch (error) {
    if (isDuplicateKeyError(error))
      throw new AppError(409, "RECEIPT_USED", "This receipt number is already recorded");
    throw error;
  }
}

function ticketNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Payment ticket not found");
}
