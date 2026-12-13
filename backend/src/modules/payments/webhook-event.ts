import { createHmac } from "node:crypto";
import type { PaidEvent } from "./online-service.ts";

// PAYMONGO WEBHOOK EVENTS
// Only `checkout_session.payment.paid` matters. The checkout session sits at `data.attributes.data`, and its
// payments list holds at most one entry with status `paid`. With a real PayMongo account the event only names the
// session: the session itself is fetched from PayMongo, so the paid amount is PayMongo's own answer whatever
// shape the delivered copy has. The fake driver's simulated events are read as they are.

export const PAID_EVENT_TYPE = "checkout_session.payment.paid";

export function readPaidEvent(payload: unknown): PaidEvent | null {
  const attributes = (payload as EventPayload | null)?.data?.attributes;
  if (attributes?.type !== PAID_EVENT_TYPE) return null;
  return readPaidSession(attributes.data);
}

// The checkout session named by a paid event, or null for any other event. The session normally sits at
// `data.attributes.data`; any other `cs_` id in the signed event is accepted as well.
export function readCheckoutSessionId(payload: unknown): string | null {
  const attributes = (payload as EventPayload | null)?.data?.attributes;
  if (attributes?.type !== PAID_EVENT_TYPE) return null;
  const id = attributes.data?.id;
  return typeof id === "string" && id.startsWith("cs_") ? id : findSessionId(attributes);
}

function findSessionId(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null;
  const id = (value as { id?: unknown }).id;
  if (typeof id === "string" && id.startsWith("cs_")) return id;
  for (const inner of Object.values(value)) {
    const found = findSessionId(inner);
    if (found) return found;
  }
  return null;
}

// Reads the paid event from the session PayMongo returns for the session the event names.
export async function confirmPaidEvent(
  payload: unknown,
  fetchSession: (sessionId: string) => Promise<unknown>,
): Promise<PaidEvent | null> {
  const sessionId = readCheckoutSessionId(payload);
  return sessionId ? readPaidSession(await fetchSession(sessionId)) : null;
}

// The field names of an event, without values, for the log when an event is not recognised.
export function describeShape(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.length > 0 ? [describeShape(value[0], depth + 1)] : [];
  if (value === null || typeof value !== "object" || depth > 8) return typeof value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, describeShape(inner, depth + 1)]),
  );
}

function readPaidSession(value: unknown): PaidEvent | null {
  const session = value as CheckoutSessionPayload | null | undefined;
  const paid = session?.attributes?.payments?.find((payment) => payment.attributes?.status === "paid");
  if (!session?.id || !paid?.id || typeof paid.attributes?.amount !== "number") return null;
  return {
    checkoutSessionId: session.id,
    metadataPaymentId: toId(session.attributes?.metadata?.paymentId),
    providerPaymentId: paid.id,
    amountCentavos: paid.attributes.amount,
  };
}

// Builds a signed test event the same way PayMongo would, for `scripts/simulate-webhook.ts` and local testing.
export function buildSignedPaidEvent(
  input: { checkoutSessionId: string; paymentId: number; amountCentavos: number },
  secret: string,
): { body: string; signature: string } {
  const body = JSON.stringify(samplePaidEvent(input));
  return { body, signature: createHmac("sha256", secret).update(body).digest("hex") };
}

interface CheckoutSessionPayload {
  id?: string;
  attributes?: {
    metadata?: Record<string, string>;
    payments?: { id?: string; attributes?: { status?: string; amount?: number } }[];
  };
}

interface EventPayload {
  data?: { attributes?: { type?: string; data?: CheckoutSessionPayload } };
}

function toId(value: string | undefined): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function samplePaidEvent(input: { checkoutSessionId: string; paymentId: number; amountCentavos: number }) {
  const suffix = Date.now().toString(36);
  return {
    data: {
      id: `evt_sim_${suffix}`,
      type: "event",
      attributes: {
        type: PAID_EVENT_TYPE,
        livemode: false,
        created_at: Math.floor(Date.now() / 1000),
        data: {
          id: input.checkoutSessionId,
          type: "checkout_session",
          attributes: {
            reference_number: `PAY-${input.paymentId}`,
            status: "active",
            metadata: { paymentId: String(input.paymentId) },
            payments: [
              {
                id: `pay_sim_${input.paymentId}_${suffix}`,
                type: "payment",
                attributes: { amount: input.amountCentavos, currency: "PHP", status: "paid" },
              },
            ],
          },
        },
      },
    },
  };
}
