import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne } from "../src/db/query.ts";
import { toCentavos } from "../src/lib/money.ts";
import {
  createAndLogin,
  createApprovedBooking,
  createJobInPostProcessing,
  payOnline,
  type WorkingJob,
} from "./helpers.ts";

async function releaseWithLink(job: WorkingJob, override: boolean) {
  await job.employee.agent
    .post(`/api/jobs/${job.jobId}/deliveries`)
    .send({ deliveryUrl: "https://drive.example.com/r" });
  const delivery = await queryOne<{ DeliveryID: number }>(
    getPool(),
    "SELECT DeliveryID FROM DELIVERIES WHERE TransactionID = ?",
    [job.jobId],
  );
  const body = override ? { override: true, reason: "Report test" } : {};
  const released = await job.manager.agent.post(`/api/deliveries/${delivery!.DeliveryID}/release`).send(body);
  expect(released.status).toBe(200);
}

async function movePayment(paymentId: number, utc: string) {
  await execute(getPool(), "UPDATE PAYMENTS SET PaidAt = ? WHERE PaymentID = ?", [utc, paymentId]);
}

async function moveBookingAndFeedback(bookingId: number, transactionId: number) {
  await execute(getPool(), "UPDATE BOOKINGS SET CreatedAt = '2001-01-10 02:00:00' WHERE BookingID = ?", [
    bookingId,
  ]);
  await execute(
    getPool(),
    "UPDATE CUSTOMER_FEEDBACK SET SubmittedAt = '2001-01-20 02:00:00' WHERE TransactionID = ?",
    [transactionId],
  );
}

// Three deals placed in early 2001, so no other test data falls in the range and every total is known.
async function buildKnownHistory() {
  const a = await createJobInPostProcessing("10000.00");
  const aBalance = await payOnline(a.customer.agent, a.invoiceId, "balance");
  await releaseWithLink(a, false);
  await a.customer.agent.post(`/api/transactions/${a.jobId}/feedback`).send({ rating: 5 });

  const b = await createJobInPostProcessing("5000.00");
  await releaseWithLink(b, true);
  await b.customer.agent.post(`/api/transactions/${b.jobId}/feedback`).send({ rating: 2 });

  const c = await createApprovedBooking("8000.00");
  const cDeposit = await payOnline(c.customer.agent, c.invoiceId, "deposit");
  const { requestId } = (
    await c.customer.agent.post(`/api/transactions/${c.transactionId}/cancellations`).send({ reason: "x" })
  ).body;
  await c.manager.agent.post(`/api/cancellations/${requestId}/approve`).send({});
  const { ticketId } = (
    await c.customer.agent
      .post("/api/refund-tickets")
      .send({ transactionId: c.transactionId, paymentId: cDeposit, amount: "2400.00", reason: "Cancelled" })
  ).body;
  await c.manager.agent.post(`/api/refund-tickets/${ticketId}/approve`).send({ reviewReason: "OK" });
  const { refundId } = (await c.manager.agent.post(`/api/refund-tickets/${ticketId}/process`).send({})).body;

  const deposit = async (transactionId: number) =>
    (await queryOne<{ PaymentID: number }>(
      getPool(),
      `SELECT p.PaymentID FROM PAYMENTS p JOIN INVOICES i ON i.InvoiceID = p.InvoiceID
       WHERE i.TransactionID = ? AND p.PaymentStatus = 'PAID' ORDER BY p.PaymentID LIMIT 1`,
      [transactionId],
    ))!.PaymentID;
  await movePayment(await deposit(a.jobId), "2001-01-15 04:00:00");
  await movePayment(aBalance, "2001-01-31 17:00:00");
  await movePayment(await deposit(b.jobId), "2001-01-20 04:00:00");
  await movePayment(cDeposit, "2001-02-05 04:00:00");
  await execute(getPool(), "UPDATE REFUNDS SET ProcessedAt = '2001-02-10 03:00:00' WHERE RefundID = ?", [
    refundId,
  ]);
  await moveBookingAndFeedback(a.bookingId, a.jobId);
  await moveBookingAndFeedback(b.bookingId, b.jobId);
  await moveBookingAndFeedback(c.bookingId, c.transactionId);
  return { a, b, c };
}

describe("reports", () => {
  it("matches hand-calculated totals, with month edges in Manila time", async () => {
    const viewer = await createAndLogin("MANAGER");
    const unpaidBefore = (await viewer.agent.get("/api/reports/dashboard")).body.unpaid.total as string;
    const { a } = await buildKnownHistory();
    const range = { from: "2001-01-01", to: "2001-02-28" };

    const dashboard = (await a.manager.agent.get("/api/reports/dashboard").query(range)).body;
    const revenueCsv = await a.manager.agent.get("/api/reports/revenue.csv").query(range);

    // January: deposits of 3000.00 and 1500.00. February: the 7000.00 balance paid at 01:00 on 1 February in
    // Manila (still 31 January in UTC) and a 2400.00 deposit, less its 2400.00 refund.
    expect(dashboard.revenueByMonth).toEqual([
      { month: "2001-01", payments: "4500.00", refunds: "0.00", net: "4500.00" },
      { month: "2001-02", payments: "9400.00", refunds: "2400.00", net: "7000.00" },
    ]);
    expect(dashboard.revenueTotal).toBe("11500.00");
    expect(dashboard.bookingsByStatus).toEqual([
      { BookingStatus: "COMPLETED", total: 2 },
      { BookingStatus: "CANCELLED", total: 1 },
    ]);
    expect(
      dashboard.topServices.map((row: { jobs: number; agreedTotal: string }) => [row.jobs, row.agreedTotal]),
    ).toEqual([
      [1, "10000.00"],
      [1, "5000.00"],
    ]);
    expect(dashboard.rating).toEqual({ average: "3.50", count: 2 });
    expect(revenueCsv.headers["content-type"]).toContain("text/csv");
    expect(revenueCsv.text).toBe(
      "﻿Month,Payments (PHP),Refunds (PHP),Net (PHP)\r\n2001-01,4500.00,0.00,4500.00\r\n2001-02,9400.00,2400.00,7000.00\r\n",
    );

    // Only B adds to unpaid balances: A is paid in full and C is cancelled.
    expect(toCentavos(dashboard.unpaid.total) - toCentavos(unpaidBefore)).toBe(350000);
  });

  it("exports bookings as CSV with formula-looking text defused", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const { bookingId, manager } = await createApprovedBooking();
    await execute(getPool(), "UPDATE BOOKINGS SET CreatedAt = '2002-03-03 03:00:00' WHERE BookingID = ?", [
      bookingId,
    ]);
    await execute(
      getPool(),
      "UPDATE CUSTOMERS SET FullName = '=HYPERLINK(\"x\"), Inc' WHERE CustomerID = (SELECT CustomerID FROM BOOKINGS WHERE BookingID = ?)",
      [bookingId],
    );

    const csv = await manager.agent
      .get("/api/reports/bookings.csv")
      .query({ from: "2002-03-01", to: "2002-03-31" });
    const denied = await customer.agent.get("/api/reports/bookings.csv");

    const lines = csv.text.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`"'=HYPERLINK(""x""), Inc"`);
    expect(lines[1]!.startsWith(`${bookingId},2002-03-03 11:00,`)).toBe(true);
    expect(denied.status).toBe(403);
  });
});

describe("audit log viewer", () => {
  it("shows managers business records only and admins everything", async () => {
    const manager = await createAndLogin("MANAGER");
    const admin = await createAndLogin("ADMIN");
    const customer = await createAndLogin("CUSTOMER");

    const managerLogins = await manager.agent.get("/api/audit-logs").query({ entity: "USER_ACCOUNTS" });
    const adminLogins = await admin.agent
      .get("/api/audit-logs")
      .query({ entity: "USER_ACCOUNTS", action: "LOGIN", email: manager.email });
    const managerAll = await manager.agent.get("/api/audit-logs");
    const denied = await customer.agent.get("/api/audit-logs");

    expect(managerLogins.body.total).toBe(0);
    expect(adminLogins.body.total).toBe(1);
    expect(adminLogins.body.rows[0].Email).toBe(manager.email);
    expect(
      managerAll.body.rows.every((row: { EntityName: string }) =>
        managerAll.body.entities.includes(row.EntityName),
      ),
    ).toBe(true);
    expect(denied.status).toBe(403);
  });
});
