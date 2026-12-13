import { describe, expect, it } from "vitest";
import {
  confirmPaidEvent,
  describeShape,
  readCheckoutSessionId,
} from "../src/modules/payments/webhook-event.ts";

// A checkout session as PayMongo's API returns it, with one paid payment.
function paidSession(id: string) {
  return {
    id,
    type: "checkout_session",
    attributes: {
      metadata: { paymentId: "14" },
      payments: [{ id: "pay_abc", type: "payment", attributes: { status: "paid", amount: 350000 } }],
    },
  };
}

function event(type: string, data: unknown) {
  return { data: { id: "evt_1", type: "event", attributes: { type, data } } };
}

describe("PayMongo webhook events", () => {
  it("reads the paid payment from the session PayMongo returns, not from the delivered copy", async () => {
    const asked: string[] = [];
    const result = await confirmPaidEvent(
      event("checkout_session.payment.paid", { id: "cs_123", attributes: {} }),
      async (sessionId) => {
        asked.push(sessionId);
        return paidSession(sessionId);
      },
    );

    expect(asked).toEqual(["cs_123"]);
    expect(result).toEqual({
      checkoutSessionId: "cs_123",
      metadataPaymentId: 14,
      providerPaymentId: "pay_abc",
      amountCentavos: 350000,
    });
  });

  it("finds the session id wherever the signed event carries it", () => {
    const wrapped = event("checkout_session.payment.paid", {
      data: { id: "cs_456", type: "checkout_session" },
    });
    expect(readCheckoutSessionId(wrapped)).toBe("cs_456");
  });

  it("ignores other events and sessions that are not paid, without asking PayMongo for other events", async () => {
    let asked = 0;
    const fetchSession = async (sessionId: string) => {
      asked += 1;
      return { id: sessionId, attributes: { payments: [] } };
    };

    const other = await confirmPaidEvent(event("payment.failed", { id: "cs_123" }), fetchSession);
    const unpaid = await confirmPaidEvent(
      event("checkout_session.payment.paid", { id: "cs_123" }),
      fetchSession,
    );

    expect([other, unpaid, asked]).toEqual([null, null, 1]);
  });

  it("describes an event by its field names only", () => {
    expect(describeShape(event("x", { id: "cs_1", attributes: { payments: [{ amount: 5 }] } }))).toEqual({
      data: {
        id: "string",
        type: "string",
        attributes: {
          type: "string",
          data: { id: "string", attributes: { payments: [{ amount: "number" }] } },
        },
      },
    });
  });
});
