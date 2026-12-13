import type { Db } from "../db/query.ts";
import { execute } from "../db/query.ts";
import { AppError } from "./app-error.ts";

// BOOKING STATUS CHANGES
// Every change of BookingStatus goes through `changeBookingStatus`, which writes BOOKING_STATUS_HISTORY in the
// same transaction. The UPDATE only matches the expected current status, so two people acting at once cannot
// both move the same booking.

export type BookingStatus =
  | "PENDING_REVIEW"
  | "SCHEDULE_PROPOSED"
  | "AWAITING_QUOTATION"
  | "QUOTATION_SENT"
  | "AWAITING_DEPOSIT"
  | "CONFIRMED"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export interface BookingStatusChange {
  bookingId: number;
  from: BookingStatus;
  to: BookingStatus;
  userId: number | null;
  reason?: string | null;
}

export async function changeBookingStatus(db: Db, change: BookingStatusChange): Promise<void> {
  await updateStatusIfCurrent(db, change);
  await recordBookingStatus(
    db,
    change.bookingId,
    change.from,
    change.to,
    change.userId,
    change.reason ?? null,
  );
}

// The first history row of a booking has no previous status.
export async function recordBookingStatus(
  db: Db,
  bookingId: number,
  from: BookingStatus | null,
  to: BookingStatus,
  userId: number | null,
  reason: string | null,
): Promise<void> {
  await execute(
    db,
    `INSERT INTO BOOKING_STATUS_HISTORY (BookingID, ChangedByUserID, PreviousStatus, NewStatus, Reason)
     VALUES (?, ?, ?, ?, ?)`,
    [bookingId, userId, from, to, reason],
  );
}

async function updateStatusIfCurrent(db: Db, change: BookingStatusChange): Promise<void> {
  const result = await execute(
    db,
    "UPDATE BOOKINGS SET BookingStatus = ? WHERE BookingID = ? AND BookingStatus = ?",
    [change.to, change.bookingId, change.from],
  );
  if (result.affectedRows !== 1) {
    throw new AppError(409, "INVALID_STATE", "The booking changed in the meantime. Reload and try again.");
  }
}
