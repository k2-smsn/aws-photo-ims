import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { getConfig, loadEnvFile } from "../src/config/env.ts";
import { closePool, getPool } from "../src/db/pool.ts";
import { queryOne } from "../src/db/query.ts";
import { toCentavos } from "../src/lib/money.ts";
import { buildSignedPaidEvent } from "../src/modules/payments/webhook-event.ts";

// `npm run simulate:webhook -- --payment 12` sends the running API a correctly signed
// `checkout_session.payment.paid` event for online payment 12, as PayMongo would after the customer pays. Add
// `--url` to target another API. It is for local development, where PayMongo cannot reach the machine.
export async function main(): Promise<void> {
  loadEnvFile(resolve(process.cwd(), ".env"));
  const config = getConfig();
  const { paymentId, url } = readInput(config.PORT);
  const payment = await findPayment(paymentId);
  const event = buildSignedPaidEvent(
    {
      checkoutSessionId: payment.ProviderCheckoutID ?? "",
      paymentId,
      amountCentavos: toCentavos(payment.PaymentAmount),
    },
    config.PAYMONGO_WEBHOOK_SECRET,
  );
  console.log(await postEvent(url, event));
}

function readInput(port: number): { paymentId: number; url: string } {
  const { values } = parseArgs({ options: { payment: { type: "string" }, url: { type: "string" } } });
  const paymentId = Number(values.payment);
  if (!Number.isInteger(paymentId) || paymentId < 1)
    throw new Error("Give the payment ID with --payment <id>");
  return { paymentId, url: values.url ?? `http://localhost:${port}/api/webhooks/paymongo` };
}

async function findPayment(paymentId: number) {
  const payment = await queryOne<{
    ProviderCheckoutID: string | null;
    PaymentAmount: string;
    PaymentMethod: string;
  }>(getPool(), "SELECT ProviderCheckoutID, PaymentAmount, PaymentMethod FROM PAYMENTS WHERE PaymentID = ?", [
    paymentId,
  ]);
  if (!payment || payment.PaymentMethod !== "PAYMONGO")
    throw new Error(`Online payment ${paymentId} does not exist`);
  return payment;
}

async function postEvent(url: string, event: { body: string; signature: string }): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Paymongo-Signature": event.signature },
    body: event.body,
  });
  return `${response.status} ${await response.text()}`;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
