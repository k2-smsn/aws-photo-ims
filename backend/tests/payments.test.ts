import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne, queryRows } from "../src/db/query.ts";
import { expireUnusedCheckouts } from "../src/jobs/expire-checkouts.ts";
import { expireUnpaidDeposits } from "../src/jobs/expire-deposits.ts";
import { expireOffers } from "../src/jobs/expire-offers.ts";
import { isValidSignature } from "../src/lib/paymongo.ts";
import {
  api,
  auditRows,
  bookingBody,
  countRows,
  createAndLogin,
  createApprovedBooking,
  expectCompleteBookingHistory,
  futureDate,
  sendPaidWebhook,
  setSetting,
} from "./helpers.ts";

afterEach(async () => {
  await setSetting("DEPOSIT_PERCENTAGE", "30");
});

interface InvoiceState {
  AmountPaid: string;
  BalanceDue: string;
  InvoiceStatus: string;
}

async function invoiceState(invoiceId: number): Promise<InvoiceState> {
  return (await queryOne<InvoiceState>(
    getPool(),
    "SELECT AmountPaid, BalanceDue, InvoiceStatus FROM INVOICES WHERE InvoiceID = ?",
    [invoiceId],
  ))!;
}

async function transactionStatus(transactionId: number): Promise<string> {
  const row = await queryOne<{ TransactionStatus: string }>(
    getPool(),
    "SELECT TransactionStatus FROM SERVICE_TRANSACTIONS WHERE TransactionID = ?",
    [transactionId],
  );
  return row!.TransactionStatus;
}

async function paymentStatus(paymentId: number): Promise<string> {
  const row = await queryOne<{ PaymentStatus: string }>(
    getPool(),
    "SELECT PaymentStatus FROM PAYMENTS WHERE PaymentID = ?",
    [paymentId],
  );
  return row!.PaymentStatus;
}

describe("webhook signatures", () => {
  const body = Buffer.from('{"data":{}}');
  const secret = "whsk_test_secret";

  it("accepts the HMAC of the raw body and the timestamped form, and nothing else", () => {
    const plain = createHmac("sha256", secret).update(body).digest("hex");
    const timed = createHmac("sha256", secret)
      .update(Buffer.concat([Buffer.from("1700000000."), body]))
      .digest("hex");

    expect(isValidSignature(body, plain, secret)).toBe(true);
    expect(isValidSignature(body, `t=1700000000,te=${timed},li=`, secret)).toBe(true);
    expect(isValidSignature(body, `t=1700000000,te=,li=${timed}`, secret)).toBe(true);
    expect(isValidSignature(body, plain, "other_secret")).toBe(false);
    expect(isValidSignature(Buffer.from('{"data":{"x":1}}'), plain, secret)).toBe(false);
    expect(isValidSignature(body, undefined, secret)).toBe(false);
  });

  it("rejects a webhook with a bad or missing signature", async () => {
    const { customer, invoiceId } = await createApprovedBooking();
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;

    const forged = await sendPaidWebhook(paymentId, { signature: "0".repeat(64) });
    const missing = await api()
      .post("/api/webhooks/paymongo")
      .set("Content-Type", "application/json")
      .send("{}");

    expect(forged.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(await paymentStatus(paymentId)).toBe("PENDING");
  });
});

describe("online checkout", () => {
  it("charges the deposit still owed, or the whole balance", async () => {
    const { customer, invoiceId } = await createApprovedBooking("10000.00");

    const deposit = await customer.agent
      .post(`/api/invoices/${invoiceId}/checkout`)
      .send({ type: "deposit" });
    const balance = await customer.agent
      .post(`/api/invoices/${invoiceId}/checkout`)
      .send({ type: "balance" });

    expect(deposit.status).toBe(201);
    expect(deposit.body.amount).toBe("3000.00");
    expect(deposit.body.checkoutUrl).toContain("/payments/fake-checkout");
    expect(balance.body.amount).toBe("10000.00");
    expect(await paymentStatus(deposit.body.paymentId)).toBe("CANCELLED");
    expect(await paymentStatus(balance.body.paymentId)).toBe("PENDING");
  });

  it("refuses another customer's invoice and an invoice whose deposit is paid", async () => {
    const { customer, invoiceId } = await createApprovedBooking();
    const other = await createAndLogin("CUSTOMER");

    const foreign = await other.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" });
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;
    await sendPaidWebhook(paymentId);
    const again = await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" });

    expect(foreign.status).toBe(404);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("NOTHING_DUE");
  });

  it("records a paid webhook once, confirms the booking and moves the job into the pool", async () => {
    const { customer, bookingId, transactionId, invoiceId } = await createApprovedBooking("10000.00");
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;

    const first = await sendPaidWebhook(paymentId);
    const second = await sendPaidWebhook(paymentId);
    const status = await customer.agent.get(`/api/payments/${paymentId}`);

    expect(first.body.outcome).toBe("applied");
    expect(second.status).toBe(200);
    expect(second.body.outcome).toBe("already_paid");
    expect(status.body.PaymentStatus).toBe("PAID");
    expect(await invoiceState(invoiceId)).toEqual({
      AmountPaid: "3000.00",
      BalanceDue: "7000.00",
      InvoiceStatus: "PARTIALLY_PAID",
    });
    expect(await transactionStatus(transactionId)).toBe("AVAILABLE");
    const history = await expectCompleteBookingHistory(bookingId);
    expect(history.at(-1)?.NewStatus).toBe("CONFIRMED");
    expect((await auditRows("PAYMENTS", "PAYMENT_VERIFIED", paymentId)).length).toBe(1);
  });

  it("marks the invoice PAID when the full balance arrives", async () => {
    const { customer, invoiceId } = await createApprovedBooking("10000.00");
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "balance" })
    ).body;

    await sendPaidWebhook(paymentId);

    expect(await invoiceState(invoiceId)).toEqual({
      AmountPaid: "10000.00",
      BalanceDue: "0.00",
      InvoiceStatus: "PAID",
    });
  });

  it("does not apply a paid event whose amount differs from the payment", async () => {
    const { customer, invoiceId } = await createApprovedBooking("10000.00");
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;

    const response = await sendPaidWebhook(paymentId, { amountCentavos: 100 });

    expect(response.body.outcome).toBe("not_applied");
    expect(await paymentStatus(paymentId)).toBe("PENDING");
    expect((await invoiceState(invoiceId)).AmountPaid).toBe("0.00");
  });

  it("records a late payment for a voided invoice without applying it, and asks for a refund", async () => {
    const { customer, manager, invoiceId } = await createApprovedBooking();
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;
    await manager.agent.post(`/api/invoices/${invoiceId}/void`).send({ reason: "Testing a late payment" });

    const response = await sendPaidWebhook(paymentId);

    expect(response.body.outcome).toBe("not_applied");
    expect(await paymentStatus(paymentId)).toBe("PAID");
    expect(await invoiceState(invoiceId)).toMatchObject({ AmountPaid: "0.00", InvoiceStatus: "VOID" });
    expect((await auditRows("PAYMENTS", "PAYMENT_NOT_APPLIED", paymentId)).length).toBe(1);
  });

  it("lets the fake checkout page play the webhook in development", async () => {
    const { customer, invoiceId, transactionId } = await createApprovedBooking();
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;

    const response = await customer.agent.post(`/api/payments/${paymentId}/simulate-paid`);

    expect(response.body.outcome).toBe("applied");
    expect(await transactionStatus(transactionId)).toBe("AVAILABLE");
  });
});

describe("cash payment tickets", () => {
  it("records cash through an accepted and resolved ticket", async () => {
    const { customer, invoiceId, transactionId } = await createApprovedBooking("10000.00");
    const cashier = await createAndLogin("EMPLOYEE");

    const ticketId = (
      await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount: "3000.00" })
    ).body.ticketId;
    const early = await cashier.agent
      .post(`/api/payment-tickets/${ticketId}/resolve`)
      .send({ receiptNumber: "OR-1001" });
    const accepted = await cashier.agent.post(`/api/payment-tickets/${ticketId}/accept`);
    const resolved = await cashier.agent
      .post(`/api/payment-tickets/${ticketId}/resolve`)
      .send({ receiptNumber: `OR-${ticketId}` });

    expect(early.status).toBe(409);
    expect(accepted.status).toBe(200);
    expect(resolved.status).toBe(200);
    const payment = await queryOne<{
      PaymentMethod: string;
      PaymentStatus: string;
      PaymentTicketID: number;
      PaymentReference: string;
    }>(
      getPool(),
      "SELECT PaymentMethod, PaymentStatus, PaymentTicketID, PaymentReference FROM PAYMENTS WHERE PaymentID = ?",
      [resolved.body.paymentId],
    );
    expect(payment).toEqual({
      PaymentMethod: "CASH",
      PaymentStatus: "PAID",
      PaymentTicketID: ticketId,
      PaymentReference: `OR-${ticketId}`,
    });
    expect((await invoiceState(invoiceId)).AmountPaid).toBe("3000.00");
    expect(await transactionStatus(transactionId)).toBe("AVAILABLE");
  });

  it("refuses a ticket above the balance or for another customer's invoice", async () => {
    const { customer, invoiceId } = await createApprovedBooking("10000.00");
    const other = await createAndLogin("CUSTOMER");

    const tooMuch = await customer.agent
      .post(`/api/invoices/${invoiceId}/payment-tickets`)
      .send({ amount: "10000.01" });
    const zero = await customer.agent
      .post(`/api/invoices/${invoiceId}/payment-tickets`)
      .send({ amount: "0.00" });
    const foreign = await other.agent
      .post(`/api/invoices/${invoiceId}/payment-tickets`)
      .send({ amount: "100.00" });

    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe("OVERPAYMENT");
    expect(zero.status).toBe(400);
    expect(foreign.status).toBe(404);
  });

  it("needs an active employee profile to handle a ticket", async () => {
    const { customer, invoiceId } = await createApprovedBooking();
    const managerWithoutProfile = await createAndLogin("MANAGER");
    const ticketId = (
      await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount: "100.00" })
    ).body.ticketId;

    const response = await managerWithoutProfile.agent.post(`/api/payment-tickets/${ticketId}/accept`);
    const asCustomer = await customer.agent.post(`/api/payment-tickets/${ticketId}/accept`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("NO_EMPLOYEE_PROFILE");
    expect(asCustomer.status).toBe(403);
  });

  it("cannot store a cash payment without a ticket", async () => {
    const { invoiceId } = await createApprovedBooking();

    const insert = execute(
      getPool(),
      "INSERT INTO PAYMENTS (InvoiceID, PaymentMethod, PaymentAmount, PaymentStatus) VALUES (?, 'CASH', '100.00', 'PAID')",
      [invoiceId],
    );

    await expect(insert).rejects.toMatchObject({ code: "ER_CHECK_CONSTRAINT_VIOLATED" });
  });

  it("refuses a resolved ticket that would overpay, and a receipt number used twice", async () => {
    const { customer, invoiceId } = await createApprovedBooking("1000.00");
    const cashier = await createAndLogin("EMPLOYEE");
    const open = async (amount: string) =>
      (await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount })).body
        .ticketId as number;
    const first = await open("600.00");
    const second = await open("600.00");
    const third = await open("100.00");
    for (const id of [first, second, third]) await cashier.agent.post(`/api/payment-tickets/${id}/accept`);

    await cashier.agent.post(`/api/payment-tickets/${first}/resolve`).send({ receiptNumber: `R-${first}` });
    const overpay = await cashier.agent
      .post(`/api/payment-tickets/${second}/resolve`)
      .send({ receiptNumber: `R-${second}` });
    const reused = await cashier.agent
      .post(`/api/payment-tickets/${third}/resolve`)
      .send({ receiptNumber: `R-${first}` });

    expect(overpay.status).toBe(409);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe("RECEIPT_USED");
    expect((await invoiceState(invoiceId)).AmountPaid).toBe("600.00");
  });

  it("lets the customer cancel an open ticket and staff reject one with a reason", async () => {
    const { customer, invoiceId } = await createApprovedBooking();
    const cashier = await createAndLogin("EMPLOYEE");
    const open = async () =>
      (await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount: "100.00" }))
        .body.ticketId as number;
    const toCancel = await open();
    const toReject = await open();

    const cancelled = await customer.agent.post(`/api/payment-tickets/${toCancel}/cancel`);
    const rejected = await cashier.agent
      .post(`/api/payment-tickets/${toReject}/reject`)
      .send({ reason: "No cash received" });
    const mine = await customer.agent.get("/api/payment-tickets/mine");

    expect(cancelled.status).toBe(200);
    expect(rejected.status).toBe(200);
    const statuses = Object.fromEntries(
      mine.body.map((row: { PaymentTicketID: number; TicketStatus: string }) => [
        row.PaymentTicketID,
        row.TicketStatus,
      ]),
    );
    expect(statuses[toCancel]).toBe("CANCELLED");
    expect(statuses[toReject]).toBe("REJECTED");
  });
});

describe("scheduled expiry", () => {
  async function passDeadline(bookingId: number) {
    await execute(
      getPool(),
      "UPDATE BOOKINGS SET PaymentDeadline = NOW() - INTERVAL 1 MINUTE WHERE BookingID = ?",
      [bookingId],
    );
  }

  it("expires an unpaid booking, cancels its job and voids its invoice", async () => {
    const { customer, bookingId, transactionId, invoiceId } = await createApprovedBooking();
    const ticketId = (
      await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount: "100.00" })
    ).body.ticketId;
    await passDeadline(bookingId);

    await expireUnpaidDeposits();

    expect(await transactionStatus(transactionId)).toBe("CANCELLED");
    expect((await invoiceState(invoiceId)).InvoiceStatus).toBe("VOID");
    const history = await expectCompleteBookingHistory(bookingId);
    expect(history.at(-1)?.NewStatus).toBe("EXPIRED");
    const ticket = await queryOne<{ TicketStatus: string }>(
      getPool(),
      "SELECT TicketStatus FROM PAYMENT_TICKETS WHERE PaymentTicketID = ?",
      [ticketId],
    );
    expect(ticket?.TicketStatus).toBe("CANCELLED");
  });

  it("keeps a partly paid invoice open when the booking expires", async () => {
    const { customer, bookingId, invoiceId } = await createApprovedBooking("10000.00");
    const cashier = await createAndLogin("EMPLOYEE");
    const ticketId = (
      await customer.agent.post(`/api/invoices/${invoiceId}/payment-tickets`).send({ amount: "500.00" })
    ).body.ticketId;
    await cashier.agent.post(`/api/payment-tickets/${ticketId}/accept`);
    await cashier.agent
      .post(`/api/payment-tickets/${ticketId}/resolve`)
      .send({ receiptNumber: `P-${ticketId}` });
    await passDeadline(bookingId);

    await expireUnpaidDeposits();

    expect(await invoiceState(invoiceId)).toMatchObject({
      AmountPaid: "500.00",
      InvoiceStatus: "PARTIALLY_PAID",
    });
    expect((await expectCompleteBookingHistory(bookingId)).at(-1)?.NewStatus).toBe("EXPIRED");
  });

  it("leaves a booking whose deposit is paid alone", async () => {
    const { customer, bookingId, invoiceId } = await createApprovedBooking();
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;
    await sendPaidWebhook(paymentId);
    await passDeadline(bookingId);

    await expireUnpaidDeposits();

    expect((await expectCompleteBookingHistory(bookingId)).at(-1)?.NewStatus).toBe("CONFIRMED");
  });

  it("expires unused online checkouts after the configured minutes", async () => {
    const { customer, invoiceId } = await createApprovedBooking();
    const { paymentId } = (
      await customer.agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type: "deposit" })
    ).body;
    await execute(
      getPool(),
      "UPDATE PAYMENTS SET CreatedAt = NOW() - INTERVAL 61 MINUTE WHERE PaymentID = ?",
      [paymentId],
    );

    await expireUnusedCheckouts();

    expect(await paymentStatus(paymentId)).toBe("EXPIRED");
  });

  it("expires an unanswered quotation and returns the booking for a new version", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = (await customer.agent.post("/api/bookings").send(bookingBody(null))).body.bookingId;
    await manager.agent.post(`/api/bookings/${bookingId}/approve`);
    const items = [{ description: "Coverage", quantity: 1, unitPrice: "5000.00" }];
    const quotationId = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items }))
      .body.quotationId;
    await manager.agent.post(`/api/bookings/quotations/${quotationId}/send`);
    await execute(
      getPool(),
      "UPDATE QUOTATIONS SET ValidUntil = NOW() - INTERVAL 1 MINUTE WHERE QuotationID = ?",
      [quotationId],
    );

    await expireOffers();

    const quotation = await queryOne<{ QuotationStatus: string }>(
      getPool(),
      "SELECT QuotationStatus FROM QUOTATIONS WHERE QuotationID = ?",
      [quotationId],
    );
    expect(quotation?.QuotationStatus).toBe("EXPIRED");
    expect((await expectCompleteBookingHistory(bookingId)).at(-1)?.NewStatus).toBe("AWAITING_QUOTATION");
  });

  it("expires an unanswered schedule proposal and returns the booking to review", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = (await customer.agent.post("/api/bookings").send(bookingBody(null))).body.bookingId;
    await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: futureDate(40), startTime: "09:00", endTime: "12:00" });
    await execute(
      getPool(),
      "UPDATE BOOKING_SCHEDULE_HISTORY SET CreatedAt = NOW() - INTERVAL 1000 HOUR WHERE BookingID = ?",
      [bookingId],
    );

    await expireOffers();

    const proposals = await queryRows<{ ProposalStatus: string }>(
      getPool(),
      "SELECT ProposalStatus FROM BOOKING_SCHEDULE_HISTORY WHERE BookingID = ?",
      [bookingId],
    );
    expect(proposals).toEqual([{ ProposalStatus: "EXPIRED" }]);
    expect((await expectCompleteBookingHistory(bookingId)).at(-1)?.NewStatus).toBe("PENDING_REVIEW");
    expect(await countRows("SELECT COUNT(*) AS total FROM BOOKINGS WHERE BookingID = ?", [bookingId])).toBe(
      1,
    );
  });
});
