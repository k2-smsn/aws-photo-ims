import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";
import type { BookingStatus } from "../../lib/booking-status.ts";

// BOOKING RECORDS

export interface BookingRow {
  BookingID: number;
  CustomerID: number;
  CustomerUserID: number;
  CustomerName: string;
  ServiceID: number | null;
  BookingType: "CATALOG" | "CUSTOM";
  CustomRequestDescription: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  ParticipantCount: number | null;
  CustomerInstructions: string | null;
  ServiceNameSnapshot: string | null;
  ServiceDescriptionSnapshot: string | null;
  ServicePriceSnapshot: string | null;
  QuotedPrice: string | null;
  BookingStatus: BookingStatus;
  PaymentDeadline: Date | null;
  CreatedAt: Date;
  UpdatedAt: Date;
}

export interface NewBooking {
  customerId: number;
  serviceId: number | null;
  bookingType: "CATALOG" | "CUSTOM";
  customRequestDescription: string | null;
  eventType: string;
  eventDate: string;
  preferredStartTime: string;
  preferredEndTime: string;
  eventLocation: string;
  participantCount: number | null;
  customerInstructions: string | null;
  serviceNameSnapshot: string | null;
  serviceDescriptionSnapshot: string | null;
  servicePriceSnapshot: string | null;
}

export interface BookingFilter {
  customerId?: number;
  status?: string;
  search?: string;
}

const BOOKING_SELECT = `
  SELECT b.*, c.UserID AS CustomerUserID, c.FullName AS CustomerName
  FROM BOOKINGS b JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID`;

export async function insertBooking(db: Db, booking: NewBooking): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO BOOKINGS (CustomerID, ServiceID, BookingType, CustomRequestDescription, EventType, EventDate,
       PreferredStartTime, PreferredEndTime, EventLocation, ParticipantCount, CustomerInstructions,
       ServiceNameSnapshot, ServiceDescriptionSnapshot, ServicePriceSnapshot)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      booking.customerId,
      booking.serviceId,
      booking.bookingType,
      booking.customRequestDescription,
      booking.eventType,
      booking.eventDate,
      booking.preferredStartTime,
      booking.preferredEndTime,
      booking.eventLocation,
      booking.participantCount,
      booking.customerInstructions,
      booking.serviceNameSnapshot,
      booking.serviceDescriptionSnapshot,
      booking.servicePriceSnapshot,
    ],
  );
  return result.insertId;
}

export async function findBooking(db: Db, bookingId: number, lock = false): Promise<BookingRow | undefined> {
  return queryOne<BookingRow>(db, `${BOOKING_SELECT} WHERE b.BookingID = ? ${lock ? "FOR UPDATE" : ""}`, [
    bookingId,
  ]);
}

export async function listBookings(db: Db, filter: BookingFilter): Promise<BookingRow[]> {
  const like = filter.search ? `%${filter.search.replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
  return queryRows<BookingRow>(
    db,
    `${BOOKING_SELECT}
     WHERE (? IS NULL OR b.CustomerID = ?) AND (? IS NULL OR b.BookingStatus = ?)
       AND (? IS NULL OR c.FullName LIKE ? OR b.EventType LIKE ? OR b.ServiceNameSnapshot LIKE ?)
     ORDER BY b.CreatedAt DESC, b.BookingID DESC
     LIMIT 500`,
    [
      filter.customerId ?? null,
      filter.customerId ?? null,
      filter.status ?? null,
      filter.status ?? null,
      like,
      like,
      like,
      like,
    ],
  );
}

export async function bookingHasTransaction(db: Db, bookingId: number): Promise<boolean> {
  const row = await queryOne(db, "SELECT TransactionID FROM SERVICE_TRANSACTIONS WHERE BookingID = ?", [
    bookingId,
  ]);
  return row !== undefined;
}

export async function updateSchedule(
  db: Db,
  bookingId: number,
  schedule: { eventDate: string; startTime: string; endTime: string },
): Promise<void> {
  await execute(
    db,
    "UPDATE BOOKINGS SET EventDate = ?, PreferredStartTime = ?, PreferredEndTime = ? WHERE BookingID = ?",
    [schedule.eventDate, schedule.startTime, schedule.endTime, bookingId],
  );
}

export async function setQuotedPrice(db: Db, bookingId: number, price: string): Promise<void> {
  await execute(db, "UPDATE BOOKINGS SET QuotedPrice = ? WHERE BookingID = ?", [price, bookingId]);
}

export interface StatusHistoryRow {
  BookingStatusHistoryID: number;
  ChangedByUserID: number | null;
  ChangedByEmail: string | null;
  PreviousStatus: string | null;
  NewStatus: string;
  Reason: string | null;
  ChangedAt: Date;
}

export async function listStatusHistory(db: Db, bookingId: number): Promise<StatusHistoryRow[]> {
  return queryRows<StatusHistoryRow>(
    db,
    `SELECT h.BookingStatusHistoryID, h.ChangedByUserID, u.Email AS ChangedByEmail, h.PreviousStatus, h.NewStatus,
            h.Reason, h.ChangedAt
     FROM BOOKING_STATUS_HISTORY h LEFT JOIN USER_ACCOUNTS u ON u.UserID = h.ChangedByUserID
     WHERE h.BookingID = ? ORDER BY h.ChangedAt, h.BookingStatusHistoryID`,
    [bookingId],
  );
}
