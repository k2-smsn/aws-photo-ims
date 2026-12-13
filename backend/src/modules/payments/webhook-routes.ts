import express, { Router } from "express";
import { getConfig } from "../../config/env.ts";
import { AppError } from "../../lib/app-error.ts";
import { isValidSignature, retrieveCheckoutSession, usesFakePaymongo } from "../../lib/paymongo.ts";
import { recordPaidCheckout } from "./online-service.ts";
import { confirmPaidEvent, describeShape, readPaidEvent } from "./webhook-event.ts";

// `POST /api/webhooks/paymongo`
// The signature is checked on the raw bytes, so this router reads the body itself before any JSON parser. Any
// event that is not a paid checkout gets 200, so PayMongo does not retry it; if PayMongo cannot be asked about the
// session the answer is 502, and PayMongo sends the event again later. Each delivery logs one line with the
// event id, its type and what was done, so a payment that stays unpaid can be traced.
export const webhooksRouter = Router();

webhooksRouter.post("/paymongo", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!isValidSignature(rawBody, req.header("Paymongo-Signature"), getConfig().PAYMONGO_WEBHOOK_SECRET)) {
    throw new AppError(401, "INVALID_SIGNATURE", "The webhook signature is not valid");
  }
  const payload = parseJson(rawBody);
  const event = usesFakePaymongo()
    ? readPaidEvent(payload)
    : await confirmPaidEvent(payload, retrieveCheckoutSession);
  if (!event) {
    logDelivery(payload, `ignored, fields ${JSON.stringify(describeShape(payload))}`);
    res.json({ received: true, handled: false });
    return;
  }
  const outcome = await recordPaidCheckout(event);
  logDelivery(payload, `${outcome} for payment session ${event.checkoutSessionId}`);
  res.json({ received: true, outcome });
});

function parseJson(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new AppError(400, "INVALID_JSON", "The webhook body is not valid JSON");
  }
}

function logDelivery(payload: unknown, result: string): void {
  const data = (payload as { data?: { id?: unknown; attributes?: { type?: unknown } } } | null)?.data;
  console.log(
    `PayMongo webhook ${String(data?.id ?? "without id")} (${String(data?.attributes?.type ?? "no type")}): ${result}`,
  );
}
