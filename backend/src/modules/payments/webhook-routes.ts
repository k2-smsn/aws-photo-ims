import express, { Router } from "express";
import { getConfig } from "../../config/env.ts";
import { AppError } from "../../lib/app-error.ts";
import { isValidSignature } from "../../lib/paymongo.ts";
import { recordPaidCheckout } from "./online-service.ts";
import { readPaidEvent } from "./webhook-event.ts";

// `POST /api/webhooks/paymongo`
// The signature is checked on the raw bytes, so this router reads the body itself before any JSON parser. Any
// event that is not a paid checkout gets 200, so PayMongo does not retry it.
export const webhooksRouter = Router();

webhooksRouter.post("/paymongo", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!isValidSignature(rawBody, req.header("Paymongo-Signature"), getConfig().PAYMONGO_WEBHOOK_SECRET)) {
    throw new AppError(401, "INVALID_SIGNATURE", "The webhook signature is not valid");
  }
  const event = readPaidEvent(parseJson(rawBody));
  if (!event) {
    res.json({ received: true, handled: false });
    return;
  }
  res.json({ received: true, outcome: await recordPaidCheckout(event) });
});

function parseJson(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new AppError(400, "INVALID_JSON", "The webhook body is not valid JSON");
  }
}
