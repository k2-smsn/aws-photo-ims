import { getPool } from "../db/pool.ts";
import { execute, queryRows } from "../db/query.ts";
import { getNumberSetting } from "../lib/settings.ts";
import { expireSessions } from "../modules/payments/online-service.ts";

// UNUSED ONLINE CHECKOUTS
// A PENDING online payment older than CHECKOUT_EXPIRY_MINUTES becomes EXPIRED and its PayMongo session is expired,
// so it can no longer be paid. If PayMongo still reports it paid, the webhook records the money anyway.

export async function expireUnusedCheckouts(): Promise<number> {
  const minutes = await getNumberSetting(getPool(), "CHECKOUT_EXPIRY_MINUTES");
  const stale = await findStaleCheckouts(minutes);
  await markExpired(stale.map((row) => row.PaymentID));
  await expireSessions(stale.flatMap((row) => (row.ProviderCheckoutID ? [row.ProviderCheckoutID] : [])));
  return stale.length;
}

interface StaleCheckout {
  PaymentID: number;
  ProviderCheckoutID: string | null;
}

async function findStaleCheckouts(minutes: number): Promise<StaleCheckout[]> {
  return queryRows<StaleCheckout>(
    getPool(),
    `SELECT PaymentID, ProviderCheckoutID FROM PAYMENTS
     WHERE PaymentMethod = 'PAYMONGO' AND PaymentStatus = 'PENDING' AND CreatedAt <= NOW() - INTERVAL ? MINUTE LIMIT 500`,
    [minutes],
  );
}

// The status guard leaves alone any payment the webhook marked PAID in the meantime.
async function markExpired(paymentIds: number[]): Promise<void> {
  for (const paymentId of paymentIds) {
    await execute(
      getPool(),
      "UPDATE PAYMENTS SET PaymentStatus = 'EXPIRED' WHERE PaymentID = ? AND PaymentStatus = 'PENDING'",
      [paymentId],
    );
  }
}
