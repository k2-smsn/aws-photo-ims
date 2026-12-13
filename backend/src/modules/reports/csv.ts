import { getPool } from "../../db/pool.ts";
import { queryRows } from "../../db/query.ts";
import { revenueMonths } from "./dashboard.ts";
import { toUtcBounds, type DateRange } from "./range.ts";

// CSV EXPORTS
// Plain RFC 4180 CSV. A cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe, because spreadsheet
// programs would otherwise run it as a formula; customer names and other typed text could carry one.

export async function revenueCsv(range: DateRange): Promise<string> {
  const months = await revenueMonths(toUtcBounds(range));
  return toCsv(
    ["Month", "Payments (PHP)", "Refunds (PHP)", "Net (PHP)"],
    months.map((month) => [month.month, month.payments, month.refunds, month.net]),
  );
}

export async function bookingsCsv(range: DateRange): Promise<string> {
  const bounds = toUtcBounds(range);
  const rows = await queryRows<Record<string, string | number | null>>(
    getPool(),
    `SELECT b.BookingID, DATE_FORMAT(CONVERT_TZ(b.CreatedAt, '+00:00', '+08:00'), '%Y-%m-%d %H:%i') AS CreatedManila,
            c.FullName, b.BookingType, COALESCE(b.ServiceNameSnapshot, '') AS Service, b.EventType, b.EventDate,
            b.BookingStatus, t.TransactionStatus, t.AgreedPrice, i.InvoiceNumber, i.InvoiceStatus, i.AmountPaid, i.BalanceDue
     FROM BOOKINGS b JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
     LEFT JOIN SERVICE_TRANSACTIONS t ON t.BookingID = b.BookingID LEFT JOIN INVOICES i ON i.TransactionID = t.TransactionID
     WHERE b.CreatedAt >= ? AND b.CreatedAt < ? ORDER BY b.CreatedAt, b.BookingID`,
    [bounds.start, bounds.end],
  );
  return toCsv(
    [
      "Booking",
      "Created (Manila)",
      "Customer",
      "Type",
      "Service",
      "Event",
      "Event date",
      "Booking status",
      "Job status",
      "Agreed price",
      "Invoice",
      "Invoice status",
      "Paid",
      "Balance",
    ],
    rows.map((row) => Object.values(row)),
  );
}

export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const text = typeof value === "number" ? String(value) : /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
