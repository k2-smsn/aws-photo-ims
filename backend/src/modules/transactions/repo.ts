import type { Db } from "../../db/query.ts";
import { queryOne, queryRows } from "../../db/query.ts";

// TRANSACTION AND INVOICE RECORDS

export interface TransactionRow {
  TransactionID: number;
  BookingID: number;
  EmployeeID: number | null;
  EmployeeName: string | null;
  TransactionStatus: string;
  AgreedPrice: string;
  DepositRequired: string;
  DepositDeadline: Date | null;
  WorkStartedAt: Date | null;
  CompletedAt: Date | null;
  CreatedAt: Date;
  CustomerID: number;
  CustomerName: string;
  CustomerUserID: number;
  ServiceNameSnapshot: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  BookingStatus: string;
  InvoiceID: number;
  InvoiceNumber: string;
  InvoiceStatus: string;
  TotalAmount: string;
  AmountPaid: string;
  BalanceDue: string;
}

export interface TransactionFilter {
  customerId?: number;
  employeeId?: number;
  status?: string;
  search?: string;
}

const TRANSACTION_SELECT = `
  SELECT t.TransactionID, t.BookingID, t.EmployeeID, e.FullName AS EmployeeName, t.TransactionStatus, t.AgreedPrice,
         t.DepositRequired, t.DepositDeadline, t.WorkStartedAt, t.CompletedAt, t.CreatedAt,
         b.CustomerID, c.FullName AS CustomerName, c.UserID AS CustomerUserID, b.ServiceNameSnapshot, b.EventType,
         b.EventDate, b.PreferredStartTime, b.PreferredEndTime, b.EventLocation, b.BookingStatus,
         i.InvoiceID, i.InvoiceNumber, i.InvoiceStatus, i.TotalAmount, i.AmountPaid, i.BalanceDue
  FROM SERVICE_TRANSACTIONS t
  JOIN BOOKINGS b ON b.BookingID = t.BookingID
  JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
  JOIN INVOICES i ON i.TransactionID = t.TransactionID
  LEFT JOIN EMPLOYEES e ON e.EmployeeID = t.EmployeeID`;

export async function listTransactions(db: Db, filter: TransactionFilter): Promise<TransactionRow[]> {
  const like = filter.search ? `%${filter.search.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
  return queryRows<TransactionRow>(
    db,
    `${TRANSACTION_SELECT}
     WHERE (? IS NULL OR b.CustomerID = ?) AND (? IS NULL OR t.EmployeeID = ?)
       AND (? IS NULL OR t.TransactionStatus = ?)
       AND (? IS NULL OR c.FullName LIKE ? OR i.InvoiceNumber LIKE ? OR b.ServiceNameSnapshot LIKE ?)
     ORDER BY t.CreatedAt DESC, t.TransactionID DESC
     LIMIT 500`,
    [
      filter.customerId ?? null,
      filter.customerId ?? null,
      filter.employeeId ?? null,
      filter.employeeId ?? null,
      filter.status ?? null,
      filter.status ?? null,
      like,
      like,
      like,
      like,
    ],
  );
}

export async function findTransaction(db: Db, transactionId: number): Promise<TransactionRow | undefined> {
  return queryOne<TransactionRow>(db, `${TRANSACTION_SELECT} WHERE t.TransactionID = ?`, [transactionId]);
}

export async function findTransactionByBooking(
  db: Db,
  bookingId: number,
): Promise<TransactionRow | undefined> {
  return queryOne<TransactionRow>(db, `${TRANSACTION_SELECT} WHERE t.BookingID = ?`, [bookingId]);
}

export async function findTransactionByInvoice(
  db: Db,
  invoiceId: number,
): Promise<TransactionRow | undefined> {
  return queryOne<TransactionRow>(db, `${TRANSACTION_SELECT} WHERE i.InvoiceID = ?`, [invoiceId]);
}

export interface ServiceHistoryRow {
  StatusHistoryID: number;
  UpdatedByEmail: string | null;
  PreviousStatus: string | null;
  NewStatus: string;
  Reason: string | null;
  UpdatedAt: Date;
}

export async function listServiceHistory(db: Db, transactionId: number): Promise<ServiceHistoryRow[]> {
  return queryRows<ServiceHistoryRow>(
    db,
    `SELECT h.StatusHistoryID, u.Email AS UpdatedByEmail, h.PreviousStatus, h.NewStatus, h.Reason, h.UpdatedAt
     FROM SERVICE_STATUS_HISTORY h LEFT JOIN USER_ACCOUNTS u ON u.UserID = h.UpdatedByUserID
     WHERE h.TransactionID = ? ORDER BY h.StatusHistoryID`,
    [transactionId],
  );
}

export interface InvoiceRow {
  InvoiceID: number;
  TransactionID: number;
  InvoiceNumber: string;
  TotalAmount: string;
  RequiredDepositAmount: string;
  AmountPaid: string;
  BalanceDue: string;
  InvoiceStatus: string;
  IssuedAt: Date;
  DueAt: Date | null;
}

export async function findInvoice(db: Db, invoiceId: number, lock = false): Promise<InvoiceRow | undefined> {
  return queryOne<InvoiceRow>(db, `SELECT * FROM INVOICES WHERE InvoiceID = ? ${lock ? "FOR UPDATE" : ""}`, [
    invoiceId,
  ]);
}

export interface InvoiceItemRow {
  InvoiceItemID: number;
  ItemDescription: string;
  Quantity: number;
  UnitPrice: string;
  Subtotal: string;
}

export async function listInvoiceItems(db: Db, invoiceId: number): Promise<InvoiceItemRow[]> {
  return queryRows<InvoiceItemRow>(
    db,
    "SELECT * FROM INVOICE_ITEMS WHERE InvoiceID = ? ORDER BY InvoiceItemID",
    [invoiceId],
  );
}

export interface PaymentRow {
  PaymentID: number;
  PaymentTicketID: number | null;
  PaymentReference: string | null;
  PaymentMethod: string;
  PaymentAmount: string;
  PaymentStatus: string;
  CreatedAt: Date;
  PaidAt: Date | null;
}

export async function listPayments(db: Db, invoiceId: number): Promise<PaymentRow[]> {
  return queryRows<PaymentRow>(
    db,
    `SELECT PaymentID, PaymentTicketID, PaymentReference, PaymentMethod, PaymentAmount, PaymentStatus, CreatedAt, PaidAt
     FROM PAYMENTS WHERE InvoiceID = ? ORDER BY PaymentID`,
    [invoiceId],
  );
}
