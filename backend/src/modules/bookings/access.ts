import type { Db } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { findBooking, type BookingRow } from "./repo.ts";

// BOOKING ACCESS
// A customer reaches only their own bookings. Staff with one of these permissions reach every booking. Anyone
// else gets "not found", so the API does not confirm that a booking exists.

export const STAFF_BOOKING_PERMISSIONS = ["booking.review", "quotation.manage", "transaction.manage"];

export function isBookingStaff(auth: AuthContext): boolean {
  return STAFF_BOOKING_PERMISSIONS.some((code) => auth.permissions.has(code));
}

export async function loadVisibleBooking(db: Db, auth: AuthContext, bookingId: number): Promise<BookingRow> {
  const booking = await findBooking(db, bookingId);
  if (!booking || !canSee(auth, booking)) throw bookingNotFound();
  return booking;
}

// Locks the booking row for the rest of the transaction and checks that it belongs to this customer.
export async function lockOwnBooking(db: Db, auth: AuthContext, bookingId: number): Promise<BookingRow> {
  const booking = await findBooking(db, bookingId, true);
  if (!booking || booking.CustomerID !== auth.customerId) throw bookingNotFound();
  return booking;
}

export async function lockBooking(db: Db, bookingId: number): Promise<BookingRow> {
  const booking = await findBooking(db, bookingId, true);
  if (!booking) throw bookingNotFound();
  return booking;
}

export function requireStatus(booking: BookingRow, ...allowed: BookingRow["BookingStatus"][]): void {
  if (!allowed.includes(booking.BookingStatus)) {
    throw new AppError(
      409,
      "INVALID_STATE",
      `This action is not possible while the booking is ${booking.BookingStatus.replaceAll("_", " ").toLowerCase()}`,
    );
  }
}

function canSee(auth: AuthContext, booking: BookingRow): boolean {
  return booking.CustomerID === auth.customerId || isBookingStaff(auth);
}

function bookingNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Booking not found");
}
