import { createHmac } from "node:crypto";
import type { PaidEvent } from "./online-service.ts";

// PAYMONGO WEBHOOK EVENTS
// Only `checkout_session.payment.paid` matters. The checkout session sits at `data.attributes.data`, and its
// payments list holds at most one entry with status `paid`.

export const PAID_EVENT_TYPE = "checkout_session.payment.paid";

export function readPaidEvent(payload: unknown): PaidEvent | null {
  const attributes = (payload as EventPayload | null)?.data?.attributes;
  if (attributes?.type !== PAID_EVENT_TYPE) return null;
  const session = attributes.data;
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

interface EventPayload {
  data?: {
    attributes?: {
      type?: string;
      data?: {
        id?: string;
        attributes?: {
          metadata?: Record<string, string>;
          payments?: { id?: string; attributes?: { status?: string; amount?: number } }[];
        };
      };
    };
  };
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
