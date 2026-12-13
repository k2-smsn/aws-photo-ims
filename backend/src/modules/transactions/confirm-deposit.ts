import type { Db } from "../../db/query.ts";
import { changeBookingStatus } from "../../lib/booking-status.ts";
import { changeTransactionStatus } from "../../lib/transaction-status.ts";

// Once the deposit is covered the job enters the pool (AVAILABLE) and the booking is CONFIRMED, both with
// history rows. A NULL user means the system did it, such as the payment webhook.
export async function confirmDeposit(
  db: Db,
  transactionId: number,
  bookingId: number,
  userId: number | null,
  reason: string,
): Promise<void> {
  await changeTransactionStatus(db, {
    transactionId,
    from: "AWAITING_DEPOSIT",
    to: "AVAILABLE",
    userId,
    reason,
  });
  await changeBookingStatus(db, { bookingId, from: "AWAITING_DEPOSIT", to: "CONFIRMED", userId, reason });
}
