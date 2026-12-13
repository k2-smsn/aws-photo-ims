import { getPool } from "../../db/pool.ts";
import { queryOne, queryRows } from "../../db/query.ts";
import { fromCentavos, toCentavos } from "../../lib/money.ts";
import { toUtcBounds, type DateRange, type UtcBounds } from "./range.ts";

// MANAGER DASHBOARD
// Every figure is calculated from the operational tables when asked; nothing is stored. Range figures follow the
// chosen dates; the pool, unpaid balances, upcoming shoots and workload show the current state.

export interface Dashboard {
  range: DateRange;
  bookingsByStatus: { BookingStatus: string; total: number }[];
  revenueByMonth: RevenueMonth[];
  revenueTotal: string;
  topServices: { ServiceName: string; jobs: number; agreedTotal: string }[];
  rating: { average: string | null; count: number };
  jobsInPool: number;
  unpaid: { total: string; invoices: UnpaidInvoice[] };
  upcomingShoots: UpcomingShoot[];
  workload: { EmployeeID: number; FullName: string; heldJobs: number; completedLast30Days: number }[];
}

export interface RevenueMonth {
  month: string;
  payments: string;
  refunds: string;
  net: string;
}

interface UnpaidInvoice {
  InvoiceID: number;
  InvoiceNumber: string;
  CustomerName: string;
  InvoiceStatus: string;
  BalanceDue: string;
  TransactionStatus: string;
}

interface UpcomingShoot {
  TransactionID: number;
  EventDate: string;
  PreferredStartTime: string;
  EventLocation: string;
  ServiceName: string;
  TransactionStatus: string;
  EmployeeName: string | null;
}

export async function getDashboard(range: DateRange): Promise<Dashboard> {
  const bounds = toUtcBounds(range);
  const revenueByMonth = await revenueMonths(bounds);
  return {
    range,
    bookingsByStatus: await bookingsByStatus(bounds),
    revenueByMonth,
    revenueTotal: sumNet(revenueByMonth),
    topServices: await topServices(bounds),
    rating: await averageRating(bounds),
    jobsInPool: await jobsInPool(),
    unpaid: await unpaidBalances(),
    upcomingShoots: await upcomingShoots(),
    workload: await employeeWorkload(),
  };
}

// Payments count in the month they were paid and refunds in the month they went out, both in Manila time.
export async function revenueMonths(bounds: UtcBounds): Promise<RevenueMonth[]> {
  const rows = await queryRows<{ month: string; payments: string; refunds: string }>(
    getPool(),
    `SELECT month, SUM(payments) AS payments, SUM(refunds) AS refunds FROM (
       SELECT DATE_FORMAT(CONVERT_TZ(PaidAt, '+00:00', '+08:00'), '%Y-%m') AS month, PaymentAmount AS payments, 0 AS refunds
       FROM PAYMENTS WHERE PaymentStatus = 'PAID' AND PaidAt >= ? AND PaidAt < ?
       UNION ALL
       SELECT DATE_FORMAT(CONVERT_TZ(ProcessedAt, '+00:00', '+08:00'), '%Y-%m'), 0, RefundAmount
       FROM REFUNDS WHERE RefundStatus = 'SUCCEEDED' AND ProcessedAt >= ? AND ProcessedAt < ?
     ) money GROUP BY month ORDER BY month`,
    [bounds.start, bounds.end, bounds.start, bounds.end],
  );
  return rows.map((row) => {
    const payments = toCentavos(String(row.payments));
    const refunds = toCentavos(String(row.refunds));
    return {
      month: row.month,
      payments: fromCentavos(payments),
      refunds: fromCentavos(refunds),
      net: fromCentavos(payments - refunds),
    };
  });
}

function sumNet(months: RevenueMonth[]): string {
  return fromCentavos(months.reduce((sum, month) => sum + toCentavos(month.net), 0));
}

async function bookingsByStatus(bounds: UtcBounds) {
  const rows = await queryRows<{ BookingStatus: string; total: number }>(
    getPool(),
    `SELECT BookingStatus, COUNT(*) AS total FROM BOOKINGS WHERE CreatedAt >= ? AND CreatedAt < ?
     GROUP BY BookingStatus ORDER BY total DESC`,
    [bounds.start, bounds.end],
  );
  return rows.map((row) => ({ ...row, total: Number(row.total) }));
}

async function topServices(bounds: UtcBounds) {
  const rows = await queryRows<{ ServiceName: string; jobs: number; agreedTotal: string }>(
    getPool(),
    `SELECT COALESCE(b.ServiceNameSnapshot, 'Custom requests') AS ServiceName, COUNT(*) AS jobs, SUM(t.AgreedPrice) AS agreedTotal
     FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID
     WHERE t.TransactionStatus <> 'CANCELLED' AND b.CreatedAt >= ? AND b.CreatedAt < ?
     GROUP BY ServiceName ORDER BY jobs DESC, agreedTotal DESC LIMIT 10`,
    [bounds.start, bounds.end],
  );
  return rows.map((row) => ({
    ...row,
    jobs: Number(row.jobs),
    agreedTotal: fromCentavos(toCentavos(String(row.agreedTotal))),
  }));
}

async function averageRating(bounds: UtcBounds) {
  const row = await queryOne<{ average: string | null; count: number }>(
    getPool(),
    "SELECT ROUND(AVG(Rating), 2) AS average, COUNT(*) AS count FROM CUSTOMER_FEEDBACK WHERE SubmittedAt >= ? AND SubmittedAt < ?",
    [bounds.start, bounds.end],
  );
  return {
    average: row?.average === null || row?.average === undefined ? null : String(row.average),
    count: Number(row?.count ?? 0),
  };
}

async function jobsInPool(): Promise<number> {
  const row = await queryOne<{ total: number }>(
    getPool(),
    "SELECT COUNT(*) AS total FROM SERVICE_TRANSACTIONS WHERE TransactionStatus = 'AVAILABLE'",
  );
  return Number(row?.total ?? 0);
}

async function unpaidBalances() {
  const invoices = await queryRows<UnpaidInvoice>(
    getPool(),
    `SELECT i.InvoiceID, i.InvoiceNumber, c.FullName AS CustomerName, i.InvoiceStatus, i.BalanceDue, t.TransactionStatus
     FROM INVOICES i JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = i.TransactionID
     JOIN BOOKINGS b ON b.BookingID = t.BookingID JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
     WHERE i.InvoiceStatus IN ('UNPAID', 'PARTIALLY_PAID') AND t.TransactionStatus <> 'CANCELLED'
     ORDER BY i.BalanceDue DESC`,
  );
  const total = invoices.reduce((sum, invoice) => sum + toCentavos(invoice.BalanceDue), 0);
  return { total: fromCentavos(total), invoices: invoices.slice(0, 20) };
}

async function upcomingShoots() {
  return queryRows<UpcomingShoot>(
    getPool(),
    `SELECT t.TransactionID, b.EventDate, b.PreferredStartTime, b.EventLocation,
            COALESCE(b.ServiceNameSnapshot, b.EventType) AS ServiceName, t.TransactionStatus, e.FullName AS EmployeeName
     FROM SERVICE_TRANSACTIONS t JOIN BOOKINGS b ON b.BookingID = t.BookingID LEFT JOIN EMPLOYEES e ON e.EmployeeID = t.EmployeeID
     WHERE t.TransactionStatus IN ('AVAILABLE', 'CLAIMED', 'IN_PROGRESS')
       AND b.EventDate BETWEEN DATE(CONVERT_TZ(NOW(), '+00:00', '+08:00')) AND DATE(CONVERT_TZ(NOW(), '+00:00', '+08:00')) + INTERVAL 14 DAY
     ORDER BY b.EventDate, b.PreferredStartTime LIMIT 50`,
  );
}

async function employeeWorkload() {
  const rows = await queryRows<{
    EmployeeID: number;
    FullName: string;
    heldJobs: number;
    completedLast30Days: number;
  }>(
    getPool(),
    `SELECT e.EmployeeID, e.FullName,
            SUM(t.TransactionStatus IN ('CLAIMED', 'IN_PROGRESS', 'POST_PROCESSING', 'READY_FOR_DELIVERY')) AS heldJobs,
            SUM(t.TransactionStatus = 'COMPLETED' AND t.CompletedAt >= NOW() - INTERVAL 30 DAY) AS completedLast30Days
     FROM EMPLOYEES e LEFT JOIN SERVICE_TRANSACTIONS t ON t.EmployeeID = e.EmployeeID
     WHERE e.IsActive = TRUE GROUP BY e.EmployeeID, e.FullName ORDER BY heldJobs DESC, e.FullName LIMIT 50`,
  );
  return rows.map((row) => ({
    ...row,
    heldJobs: Number(row.heldJobs ?? 0),
    completedLast30Days: Number(row.completedLast30Days ?? 0),
  }));
}
