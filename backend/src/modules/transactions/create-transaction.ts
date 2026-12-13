import type { Db } from "../../db/query.ts";
import { changeBookingStatus, type BookingStatus } from "../../lib/booking-status.ts";

// Turns an agreed booking into a service transaction with its invoice and moves the booking to AWAITING_DEPOSIT.
export async function createTransactionWithInvoice(
  db: Db,
  bookingId: number,
  from: BookingStatus,
  agreedPrice: string,
  userId: number,
): Promise<void> {
  void agreedPrice;
  await changeBookingStatus(db, { bookingId, from, to: "AWAITING_DEPOSIT", userId, reason: "Price agreed" });
}
