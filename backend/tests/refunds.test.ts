import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../src/config/env.ts";
import { getPool } from "../src/db/pool.ts";
import { refreshPendingRefunds } from "../src/jobs/refresh-refunds.ts";
import {
  countRows,
  auditRows,
  createAndLogin,
  createApprovedBooking,
  createJobInPostProcessing,
  expectCompleteBookingHistory,
  payOnline,
} from "./helpers.ts";
import { queryOne, queryRows } from "../src/db/query.ts";

async function stateOf(transactionId: number) {
  return (await queryOne<{
    TransactionStatus: string;
    EmployeeID: number | null;
    InvoiceStatus: string;
    AmountPaid: string;
  }>(
    getPool(),
    `SELECT t.TransactionStatus, t.EmployeeID, i.InvoiceStatus, i.AmountPaid
     FROM SERVICE_TRANSACTIONS t JOIN INVOICES i ON i.TransactionID = t.TransactionID WHERE t.TransactionID = ?`,
    [transactionId],
  ))!;
}

describe("cancellation requests", () => {
  it("cancels an unpaid deal and voids its invoice on approval", async () => {
    const { customer, manager, bookingId, transactionId } = await createApprovedBooking();

    const requested = await customer.agent
      .post(`/api/transactions/${transactionId}/cancellations`)
      .send({ reason: "Event moved abroad" });
    const second = await customer.agent
      .post(`/api/transactions/${transactionId}/cancellations`)
      .send({ reason: "Again" });
    const approved = await manager.agent
      .post(`/api/cancellations/${requested.body.requestId}/approve`)
      .send({});

    expect(requested.status).toBe(201);
    expect(second.body.error.code).toBe("REQUEST_PENDING");
    expect(approved.status).toBe(200);
    expect(await stateOf(transactionId)).toMatchObject({
      TransactionStatus: "CANCELLED",
      InvoiceStatus: "VOID",
    });
    expect((await expectCompleteBookingHistory(bookingId)).at(-1)?.NewStatus).toBe("CANCELLED");
    expect((await auditRows("CANCELLATION_REQUESTS", "APPROVE", requested.body.requestId)).length).toBe(1);
  });

  it("keeps a paid invoice, unassigns the employee and records it in the claim history", async () => {
    const job = await createJobInPostProcessing("10000.00");

    const { requestId } = (
      await job.customer.agent
        .post(`/api/transactions/${job.jobId}/cancellations`)
        .send({ reason: "Changed plans" })
    ).body;
    await job.manager.agent
      .post(`/api/cancellations/${requestId}/approve`)
      .send({ reviewReason: "Agreed by phone" });

    expect(await stateOf(job.jobId)).toEqual({
      TransactionStatus: "CANCELLED",
      EmployeeID: null,
      InvoiceStatus: "PARTIALLY_PAID",
      AmountPaid: "3000.00",
    });
    const claims = await queryRows<{ ActionType: string; EmployeeID: number }>(
      getPool(),
      "SELECT ActionType, EmployeeID FROM TRANSACTION_CLAIM_HISTORY WHERE TransactionID = ? ORDER BY ClaimID",
      [job.jobId],
    );
    expect(claims.at(-1)).toEqual({ ActionType: "MANAGER_REMOVE", EmployeeID: job.employee.employeeId });
  });

  it("lets the customer withdraw, needs a reason to reject, and hides other customers' deals", async () => {
    const { customer, manager, transactionId } = await createApprovedBooking();
    const other = await createAndLogin("CUSTOMER");

    const foreign = await other.agent
      .post(`/api/transactions/${transactionId}/cancellations`)
      .send({ reason: "Not mine" });
    const first = (
      await customer.agent.post(`/api/transactions/${transactionId}/cancellations`).send({ reason: "Maybe" })
    ).body;
    const withdrawn = await customer.agent.post(`/api/cancellations/${first.requestId}/withdraw`);
    const second = (
      await customer.agent
        .post(`/api/transactions/${transactionId}/cancellations`)
        .send({ reason: "Sure now" })
    ).body;
    const noReason = await manager.agent.post(`/api/cancellations/${second.requestId}/reject`).send({});
    const rejected = await manager.agent
      .post(`/api/cancellations/${second.requestId}/reject`)
      .send({ reviewReason: "Too close to the date" });

    expect(foreign.status).toBe(404);
    expect(withdrawn.status).toBe(200);
    expect(noReason.status).toBe(400);
    expect(rejected.status).toBe(200);
    expect((await stateOf(transactionId)).TransactionStatus).toBe("AWAITING_DEPOSIT");
  });

  it("refuses to cancel a completed job", async () => {
    const job = await createJobInPostProcessing();
    await job.employee.agent
      .post(`/api/jobs/${job.jobId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/x" });
    const delivery = await queryOne<{ DeliveryID: number }>(
      getPool(),
      "SELECT DeliveryID FROM DELIVERIES WHERE TransactionID = ?",
      [job.jobId],
    );
    await job.manager.agent
      .post(`/api/deliveries/${delivery!.DeliveryID}/release`)
      .send({ override: true, reason: "Trusted" });

    const response = await job.customer.agent
      .post(`/api/transactions/${job.jobId}/cancellations`)
      .send({ reason: "Too late" });

    expect(response.status).toBe(409);
  });
});

describe("refunds", () => {
  async function cancelledPaidDeal() {
    const booking = await createApprovedBooking("10000.00");
    const paymentId = await payOnline(booking.customer.agent, booking.invoiceId, "deposit");
    const { requestId } = (
      await booking.customer.agent
        .post(`/api/transactions/${booking.transactionId}/cancellations`)
        .send({ reason: "x" })
    ).body;
    await booking.manager.agent.post(`/api/cancellations/${requestId}/approve`).send({});
    return { ...booking, paymentId };
  }

  it("refunds a payment through an approved ticket without touching the payment or invoice", async () => {
    const deal = await cancelledPaidDeal();

    const ticket = await deal.customer.agent.post("/api/refund-tickets").send({
      transactionId: deal.transactionId,
      paymentId: deal.paymentId,
      amount: "3000.00",
      reason: "Booking cancelled",
    });
    const early = await deal.manager.agent
      .post(`/api/refund-tickets/${ticket.body.ticketId}/process`)
      .send({});
    await deal.manager.agent
      .post(`/api/refund-tickets/${ticket.body.ticketId}/approve`)
      .send({ reviewReason: "Full refund" });
    const processed = await deal.manager.agent
      .post(`/api/refund-tickets/${ticket.body.ticketId}/process`)
      .send({});
    const again = await deal.manager.agent
      .post(`/api/refund-tickets/${ticket.body.ticketId}/process`)
      .send({});

    expect(ticket.status).toBe(201);
    expect(early.status).toBe(409);
    expect(processed.status).toBe(200);
    expect(again.status).toBe(409);
    const refund = await queryOne<{ RefundStatus: string; RefundReference: string; RefundMethod: string }>(
      getPool(),
      "SELECT RefundStatus, RefundReference, RefundMethod FROM REFUNDS WHERE RefundID = ?",
      [processed.body.refundId],
    );
    expect(refund).toEqual({
      RefundStatus: "SUCCEEDED",
      RefundReference: `TEST-REFUND-${processed.body.refundId}`,
      RefundMethod: "PAYMONGO",
    });
    const payment = await queryOne<{ PaymentStatus: string; PaymentAmount: string }>(
      getPool(),
      "SELECT PaymentStatus, PaymentAmount FROM PAYMENTS WHERE PaymentID = ?",
      [deal.paymentId],
    );
    expect(payment).toEqual({ PaymentStatus: "PAID", PaymentAmount: "3000.00" });
    expect((await stateOf(deal.transactionId)).AmountPaid).toBe("3000.00");
    expect(
      await countRows("SELECT COUNT(*) AS total FROM REFUNDS WHERE RefundTicketID = ?", [
        ticket.body.ticketId,
      ]),
    ).toBe(1);
    expect((await auditRows("REFUNDS", "REFUND", processed.body.refundId)).length).toBe(1);
    const invoice = await deal.customer.agent.get(`/api/invoices/${deal.invoiceId}`);
    expect(invoice.body.refundTickets[0].RefundStatus).toBe("SUCCEEDED");
  });

  it("refuses refunds above what was paid, counting open tickets", async () => {
    const deal = await cancelledPaidDeal();
    const ask = (amount: string) =>
      deal.customer.agent
        .post("/api/refund-tickets")
        .send({ transactionId: deal.transactionId, paymentId: deal.paymentId, amount, reason: "x" });

    const tooMuch = await ask("3000.01");
    const first = await ask("2000.00");
    const overlapping = await ask("1000.01");
    const rest = await ask("1000.00");

    expect(tooMuch.body.error.code).toBe("REFUND_TOO_LARGE");
    expect(first.status).toBe(201);
    expect(overlapping.body.error.code).toBe("REFUND_TOO_LARGE");
    expect(rest.status).toBe(201);
  });

  it("frees the amount again when a ticket is rejected or withdrawn", async () => {
    const deal = await cancelledPaidDeal();
    const ask = (amount: string) =>
      deal.customer.agent
        .post("/api/refund-tickets")
        .send({ transactionId: deal.transactionId, paymentId: deal.paymentId, amount, reason: "x" });

    const first = (await ask("3000.00")).body.ticketId;
    await deal.manager.agent
      .post(`/api/refund-tickets/${first}/reject`)
      .send({ reviewReason: "Ask for less" });
    const second = (await ask("3000.00")).body.ticketId;
    await deal.customer.agent.post(`/api/refund-tickets/${second}/withdraw`);
    const third = await ask("3000.00");

    expect(third.status).toBe(201);
  });

  it("rejects a payment from another transaction and another customer's payment", async () => {
    const deal = await cancelledPaidDeal();
    const otherDeal = await createApprovedBooking();
    const stranger = await createAndLogin("CUSTOMER");

    const mismatch = await deal.customer.agent.post("/api/refund-tickets").send({
      transactionId: otherDeal.transactionId,
      paymentId: deal.paymentId,
      amount: "100.00",
      reason: "x",
    });
    const foreign = await stranger.agent
      .post("/api/refund-tickets")
      .send({ transactionId: deal.transactionId, paymentId: deal.paymentId, amount: "100.00", reason: "x" });

    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe("PAYMENT_MISMATCH");
    expect(foreign.status).toBe(404);
  });

  it("needs a receipt number to refund cash", async () => {
    const booking = await createApprovedBooking("10000.00");
    const cashier = await createAndLogin("EMPLOYEE");
    const ticketId = (
      await booking.customer.agent
        .post(`/api/invoices/${booking.invoiceId}/payment-tickets`)
        .send({ amount: "500.00" })
    ).body.ticketId;
    await cashier.agent.post(`/api/payment-tickets/${ticketId}/accept`);
    const paymentId = (
      await cashier.agent
        .post(`/api/payment-tickets/${ticketId}/resolve`)
        .send({ receiptNumber: `C-${ticketId}` })
    ).body.paymentId;
    const refundTicket = (
      await booking.customer.agent
        .post("/api/refund-tickets")
        .send({ transactionId: booking.transactionId, paymentId, amount: "500.00", reason: "Paid twice" })
    ).body.ticketId;
    await booking.manager.agent
      .post(`/api/refund-tickets/${refundTicket}/approve`)
      .send({ reviewReason: "Confirmed" });

    const noReceipt = await booking.manager.agent
      .post(`/api/refund-tickets/${refundTicket}/process`)
      .send({});
    const processed = await booking.manager.agent
      .post(`/api/refund-tickets/${refundTicket}/process`)
      .send({ receiptNumber: `RF-${refundTicket}` });

    expect(noReceipt.body.error.code).toBe("RECEIPT_REQUIRED");
    expect(processed.status).toBe(200);
    const refund = await queryOne<{ RefundMethod: string; RefundReference: string }>(
      getPool(),
      "SELECT RefundMethod, RefundReference FROM REFUNDS WHERE RefundID = ?",
      [processed.body.refundId],
    );
    expect(refund).toEqual({ RefundMethod: "CASH", RefundReference: `RF-${refundTicket}` });
  });
});

describe("online refunds through PayMongo", () => {
  const original = { ...getConfig() };

  afterEach(() => {
    vi.unstubAllGlobals();
    getConfig().PAYMONGO_REFUNDS_ENABLED = original.PAYMONGO_REFUNDS_ENABLED;
    getConfig().PAYMONGO_SECRET_KEY = original.PAYMONGO_SECRET_KEY;
  });

  // Answers every PayMongo call with the given status and body, as fetch would.
  function paymongoAnswers(status: number, body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  }

  async function approvedOnlineTicket() {
    const booking = await createApprovedBooking("10000.00");
    const paymentId = await payOnline(booking.customer.agent, booking.invoiceId, "deposit");
    const ticketId = (
      await booking.customer.agent
        .post("/api/refund-tickets")
        .send({ transactionId: booking.transactionId, paymentId, amount: "3000.00", reason: "Paid twice" })
    ).body.ticketId;
    await booking.manager.agent.post(`/api/refund-tickets/${ticketId}/approve`).send({ reviewReason: "Yes" });
    getConfig().PAYMONGO_REFUNDS_ENABLED = true;
    return { manager: booking.manager.agent, ticketId };
  }

  async function refundOf(ticketId: number) {
    return queryOne<{ RefundMethod: string; RefundStatus: string; RefundReference: string | null }>(
      getPool(),
      "SELECT RefundMethod, RefundStatus, RefundReference FROM REFUNDS WHERE RefundTicketID = ?",
      [ticketId],
    );
  }

  it("marks a refused refund FAILED with PayMongo's reason, then retries and settles it", async () => {
    const { manager, ticketId } = await approvedOnlineTicket();
    const process = () => manager.post(`/api/refund-tickets/${ticketId}/process`).send({});

    paymongoAnswers(400, { errors: [{ code: "resource_not_found", detail: "No such payment." }] });
    const refused = await process();
    const afterRefusal = await refundOf(ticketId);
    paymongoAnswers(200, { data: { id: `ref_test_${ticketId}`, attributes: { status: "pending" } } });
    const retried = await process();
    const afterRetry = await refundOf(ticketId);
    getConfig().PAYMONGO_SECRET_KEY = "sk_test_stub";
    paymongoAnswers(200, { data: { id: `ref_test_${ticketId}`, attributes: { status: "succeeded" } } });
    await refreshPendingRefunds();

    expect(refused.status).toBe(502);
    expect(refused.body.error).toMatchObject({
      code: "PAYMENT_PROVIDER_REFUSED",
      message: "PayMongo refused the request: No such payment.",
    });
    expect(afterRefusal?.RefundStatus).toBe("FAILED");
    expect(retried.status).toBe(200);
    expect(afterRetry).toMatchObject({ RefundStatus: "PENDING", RefundReference: `ref_test_${ticketId}` });
    expect(await refundOf(ticketId)).toMatchObject({ RefundStatus: "SUCCEEDED" });
  });

  it("pays a failed online refund out in cash with a receipt, and only a failed one", async () => {
    const { manager, ticketId } = await approvedOnlineTicket();
    const inCash = (receiptNumber?: string) =>
      manager.post(`/api/refund-tickets/${ticketId}/process`).send({ inCash: true, receiptNumber });

    const beforeFailure = await inCash(`RC-${ticketId}`);
    paymongoAnswers(400, { errors: [{ detail: "No such payment." }] });
    await manager.post(`/api/refund-tickets/${ticketId}/process`).send({});
    const noReceipt = await inCash();
    const paid = await inCash(`RC-${ticketId}`);

    expect(beforeFailure.body.error.code).toBe("REFUND_NOT_FAILED");
    expect(noReceipt.body.error.code).toBe("RECEIPT_REQUIRED");
    expect(paid.status).toBe(200);
    expect(await refundOf(ticketId)).toEqual({
      RefundMethod: "CASH",
      RefundStatus: "SUCCEEDED",
      RefundReference: `RC-${ticketId}`,
    });
    expect((await auditRows("REFUNDS", "REFUND", paid.body.refundId)).length).toBe(1);
  });
});
