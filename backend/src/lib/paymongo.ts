import { createHmac, timingSafeEqual } from "node:crypto";
import { getConfig } from "../config/env.ts";
import { AppError } from "./app-error.ts";

// PAYMONGO CLIENT
// Online payments use hosted Checkout Sessions. With no secret key outside production a fake driver stands in:
// it returns a local checkout page and an invented session ID, so the whole flow runs without a PayMongo account.
// Either way only the webhook marks a payment as paid.

export interface CheckoutRequest {
  paymentId: number;
  invoiceId: number;
  amountCentavos: number;
  itemName: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSession {
  id: string;
  checkoutUrl: string;
}

export function usesFakePaymongo(): boolean {
  return getConfig().PAYMONGO_SECRET_KEY === "";
}

export async function createCheckoutSession(request: CheckoutRequest): Promise<CheckoutSession> {
  if (usesFakePaymongo()) return fakeCheckoutSession(request);
  const body = await callPaymongo("POST", "/v1/checkout_sessions", checkoutBody(request));
  return readCheckoutSession(body);
}

// A session stays payable until it is expired, so replaced or timed-out sessions are expired explicitly.
export async function expireCheckoutSession(sessionId: string): Promise<void> {
  if (usesFakePaymongo()) return;
  await callPaymongo("POST", `/v1/checkout_sessions/${encodeURIComponent(sessionId)}/expire`, undefined);
}

// The checkout session as PayMongo has it now, payments included.
export async function retrieveCheckoutSession(sessionId: string): Promise<unknown> {
  const body = await callPaymongo("GET", `/v1/checkout_sessions/${encodeURIComponent(sessionId)}`, undefined);
  return (body as { data?: unknown } | null)?.data ?? null;
}

export interface ProviderRefund {
  id: string;
  status: string;
}

// The refund goes back to the original payment; PayMongo answers with a `ref_` ID and a status such as `pending`.
export async function createRefund(
  paymentReference: string,
  amountCentavos: number,
  notes: string,
): Promise<ProviderRefund> {
  const body = await callPaymongo("POST", "/v1/refunds", {
    data: {
      attributes: {
        amount: amountCentavos,
        payment_id: paymentReference,
        reason: "others",
        notes: notes.slice(0, 255),
      },
    },
  });
  return readRefund(body);
}

function readRefund(body: unknown): ProviderRefund {
  const data = (body as { data?: { id?: string; attributes?: { status?: string } } } | null)?.data;
  if (!data?.id)
    throw new AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider sent an unexpected answer");
  return { id: data.id, status: data.attributes?.status ?? "pending" };
}

// The refund as PayMongo has it now. Refunds start as `pending` and become `succeeded` or `failed` later.
export async function retrieveRefund(refundId: string): Promise<ProviderRefund> {
  const body = await callPaymongo("GET", `/v1/refunds/${encodeURIComponent(refundId)}`, undefined);
  return readRefund(body);
}

// Accepts the plain HMAC-SHA256 of the raw body, and the older `t=,te=,li=` form signed over `t.body`.
export function isValidSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  return header.includes("t=")
    ? matchesTimestampedSignature(rawBody, header, secret)
    : safeEqual(hmac(secret, rawBody), header.trim());
}

function fakeCheckoutSession(request: CheckoutRequest): CheckoutSession {
  const id = `cs_fake_${request.paymentId}_${Date.now().toString(36)}`;
  return { id, checkoutUrl: `${getConfig().APP_URL}/payments/fake-checkout?payment=${request.paymentId}` };
}

function checkoutBody(request: CheckoutRequest): unknown {
  return {
    data: {
      attributes: {
        line_items: [
          { currency: "PHP", amount: request.amountCentavos, name: request.itemName, quantity: 1 },
        ],
        payment_method_types: getConfig()
          .PAYMONGO_PAYMENT_METHODS.split(",")
          .map((method) => method.trim()),
        success_url: request.successUrl,
        cancel_url: request.cancelUrl,
        reference_number: `PAY-${request.paymentId}`,
        description: request.description,
        metadata: { paymentId: String(request.paymentId), invoiceId: String(request.invoiceId) },
        send_email_receipt: false,
        show_line_items: true,
        show_description: true,
      },
    },
  };
}

async function callPaymongo(method: string, path: string, body: unknown): Promise<unknown> {
  const response = await fetch(`${getConfig().PAYMONGO_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${getConfig().PAYMONGO_SECRET_KEY}:`).toString("base64")}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("PayMongo request failed", response.status, JSON.stringify(payload));
    throw providerError(response.status, payload);
  }
  return payload;
}

// A 4xx answer is PayMongo refusing this request, such as a refund of a payment it does not know, so trying again
// will not help and its reason is passed on. Anything else is an outage worth retrying.
function providerError(status: number, payload: unknown): AppError {
  if (status >= 400 && status < 500)
    return new AppError(
      502,
      "PAYMENT_PROVIDER_REFUSED",
      `PayMongo refused the request: ${refusalDetail(payload)}`,
    );
  return new AppError(
    502,
    "PAYMENT_PROVIDER_ERROR",
    "The payment provider is not available. Please try again.",
  );
}

function refusalDetail(payload: unknown): string {
  const errors = (payload as { errors?: { detail?: unknown }[] } | null)?.errors;
  const detail = errors?.[0]?.detail;
  return typeof detail === "string" && detail !== "" ? detail : "no reason given";
}

function readCheckoutSession(body: unknown): CheckoutSession {
  const data = (body as { data?: { id?: string; attributes?: { checkout_url?: string } } } | null)?.data;
  if (!data?.id || !data.attributes?.checkout_url) {
    throw new AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider sent an unexpected answer");
  }
  return { id: data.id, checkoutUrl: data.attributes.checkout_url };
}

function matchesTimestampedSignature(rawBody: Buffer, header: string, secret: string): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((part) => part.trim().split("=") as [string, string]),
  );
  if (!parts.t) return false;
  const expected = hmac(secret, Buffer.concat([Buffer.from(`${parts.t}.`), rawBody]));
  return [parts.te, parts.li].some(
    (candidate) => candidate !== undefined && candidate !== "" && safeEqual(expected, candidate),
  );
}

function hmac(secret: string, data: Buffer): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqual(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}
