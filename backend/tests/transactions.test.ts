import { afterEach, describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne, queryRows } from "../src/db/query.ts";
import { withTransaction } from "../src/db/transaction.ts";
import { getSetting } from "../src/lib/settings.ts";
import { createTransactionWithInvoice } from "../src/modules/transactions/create-transaction.ts";
import {
  auditRows,
  bookingBody,
  createAndLogin,
  createApprovedBooking,
  expectCompleteBookingHistory,
  futureDate,
  setSetting,
} from "./helpers.ts";

afterEach(async () => {
  await setSetting("DEPOSIT_PERCENTAGE", "30");
});

interface TransactionCheck {
  TransactionStatus: string;
  AgreedPrice: string;
  DepositRequired: string;
  DepositDeadline: Date;
}

interface InvoiceCheck {
  InvoiceNumber: string;
  TotalAmount: string;
  RequiredDepositAmount: string;
  AmountPaid: string;
  BalanceDue: string;
  InvoiceStatus: string;
  DueAt: Date;
}

async function transactionOf(transactionId: number) {
  return (await queryOne<TransactionCheck>(
    getPool(),
    "SELECT * FROM SERVICE_TRANSACTIONS WHERE TransactionID = ?",
    [transactionId],
  ))!;
}

async function invoiceOf(invoiceId: number) {
  return (await queryOne<InvoiceCheck>(getPool(), "SELECT * FROM INVOICES WHERE InvoiceID = ?", [
    invoiceId,
  ]))!;
}

describe("creating a transaction with its invoice", () => {
  it("creates the transaction, invoice, items, history and payment deadline on approval", async () => {
    const { bookingId, transactionId, invoiceId } = await createApprovedBooking("3333.33", 30);

    const transaction = await transactionOf(transactionId);
    const invoice = await invoiceOf(invoiceId);
    const items = await queryRows<{ Quantity: number; UnitPrice: string; Subtotal: string }>(
      getPool(),
      "SELECT Quantity, UnitPrice, Subtotal FROM INVOICE_ITEMS WHERE InvoiceID = ?",
      [invoiceId],
    );
    const booking = await queryOne<{ PaymentDeadline: Date; BookingStatus: string }>(
      getPool(),
      "SELECT PaymentDeadline, BookingStatus FROM BOOKINGS WHERE BookingID = ?",
      [bookingId],
    );
    const history = await queryRows<{ PreviousStatus: string | null; NewStatus: string }>(
      getPool(),
      "SELECT PreviousStatus, NewStatus FROM SERVICE_STATUS_HISTORY WHERE TransactionID = ?",
      [transactionId],
    );

    expect(transaction).toMatchObject({
      TransactionStatus: "AWAITING_DEPOSIT",
      AgreedPrice: "3333.33",
      DepositRequired: "1000.00",
    });
    expect(invoice).toMatchObject({
      InvoiceNumber: `INV-${new Date().getFullYear()}-${String(invoiceId).padStart(6, "0")}`,
      TotalAmount: "3333.33",
      RequiredDepositAmount: "1000.00",
      AmountPaid: "0.00",
      BalanceDue: "3333.33",
      InvoiceStatus: "UNPAID",
    });
    expect(invoice.DueAt.toISOString()).toBe(new Date(`${futureDate(30)}T00:00:00+08:00`).toISOString());
    expect(items).toEqual([{ Quantity: 1, UnitPrice: "3333.33", Subtotal: "3333.33" }]);
    expect(booking?.BookingStatus).toBe("AWAITING_DEPOSIT");
    expect(booking?.PaymentDeadline.getTime()).toBe(transaction.DepositDeadline.getTime());
    const hoursAhead = (transaction.DepositDeadline.getTime() - Date.now()) / 3600000;
    expect(hoursAhead).toBeGreaterThan(71);
    expect(hoursAhead).toBeLessThan(73);
    expect(history).toEqual([{ PreviousStatus: null, NewStatus: "AWAITING_DEPOSIT" }]);
    await expectCompleteBookingHistory(bookingId);
  });

  it("uses the deposit percentage from the settings", async () => {
    await setSetting("DEPOSIT_PERCENTAGE", "50");

    const { transactionId, invoiceId } = await createApprovedBooking("1234.57");

    expect((await transactionOf(transactionId)).DepositRequired).toBe("617.29");
    expect((await invoiceOf(invoiceId)).RequiredDepositAmount).toBe("617.29");
  });

  it("sends the job straight to the pool when no deposit is required", async () => {
    await setSetting("DEPOSIT_PERCENTAGE", "0");

    const { bookingId, transactionId } = await createApprovedBooking("5000.00");

    expect((await transactionOf(transactionId)).TransactionStatus).toBe("AVAILABLE");
    const history = await expectCompleteBookingHistory(bookingId);
    expect(history.at(-1)?.NewStatus).toBe("CONFIRMED");
  });

  it("copies the accepted quotation items to the invoice", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = (await customer.agent.post("/api/bookings").send(bookingBody(null))).body.bookingId;
    await manager.agent.post(`/api/bookings/${bookingId}/approve`);
    const items = [
      { description: "Coverage", quantity: 3, unitPrice: "1500.00" },
      { description: "Album", quantity: 1, unitPrice: "2500.00" },
    ];
    const quotation = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items }))
      .body;
    await manager.agent.post(`/api/bookings/quotations/${quotation.quotationId}/send`);
    await customer.agent
      .post(`/api/bookings/${bookingId}/quotations/${quotation.quotationId}/respond`)
      .send({ accept: true });

    const lines = await queryRows<{ ItemDescription: string; Quantity: number; Subtotal: string }>(
      getPool(),
      `SELECT ii.ItemDescription, ii.Quantity, ii.Subtotal FROM INVOICE_ITEMS ii
       JOIN INVOICES i ON i.InvoiceID = ii.InvoiceID JOIN SERVICE_TRANSACTIONS t ON t.TransactionID = i.TransactionID
       WHERE t.BookingID = ? ORDER BY ii.InvoiceItemID`,
      [bookingId],
    );
    const transaction = await queryOne<{ AgreedPrice: string }>(
      getPool(),
      "SELECT AgreedPrice FROM SERVICE_TRANSACTIONS WHERE BookingID = ?",
      [bookingId],
    );

    expect(lines).toEqual([
      { ItemDescription: "Coverage", Quantity: 3, Subtotal: "4500.00" },
      { ItemDescription: "Album", Quantity: 1, Subtotal: "2500.00" },
    ]);
    expect(transaction?.AgreedPrice).toBe("7000.00");
  });

  it("refuses a second transaction for the same booking", async () => {
    const { bookingId, manager } = await createApprovedBooking();

    const second = withTransaction((connection) =>
      createTransactionWithInvoice(connection, bookingId, "AWAITING_DEPOSIT", "10000.00", manager.userId),
    );

    await expect(second).rejects.toMatchObject({ status: 409, code: "TRANSACTION_EXISTS" });
    const count = await queryOne<{ total: number }>(
      getPool(),
      "SELECT COUNT(*) AS total FROM SERVICE_TRANSACTIONS WHERE BookingID = ?",
      [bookingId],
    );
    expect(Number(count?.total)).toBe(1);
  });
});

describe("invoice amounts", () => {
  it("keeps BalanceDue equal to TotalAmount minus AmountPaid, and refuses overpayment", async () => {
    const { invoiceId } = await createApprovedBooking("10000.00");

    await execute(getPool(), "UPDATE INVOICES SET AmountPaid = '3000.50' WHERE InvoiceID = ?", [invoiceId]);
    const afterPartial = await invoiceOf(invoiceId);
    const overpay = execute(getPool(), "UPDATE INVOICES SET AmountPaid = '10000.01' WHERE InvoiceID = ?", [
      invoiceId,
    ]);

    expect(afterPartial.BalanceDue).toBe("6999.50");
    await expect(overpay).rejects.toMatchObject({ code: "ER_CHECK_CONSTRAINT_VIOLATED" });
    await execute(getPool(), "UPDATE INVOICES SET AmountPaid = '0.00' WHERE InvoiceID = ?", [invoiceId]);
  });
});

describe("viewing transactions and invoices", () => {
  it("shows a customer their own transactions and invoice, and hides others", async () => {
    const { customer, invoiceId, transactionId } = await createApprovedBooking("8000.00");
    const other = await createAndLogin("CUSTOMER");

    const mine = await customer.agent.get("/api/transactions/mine");
    const invoice = await customer.agent.get(`/api/invoices/${invoiceId}`);
    const othersInvoice = await other.agent.get(`/api/invoices/${invoiceId}`);
    const othersTransaction = await other.agent.get(`/api/transactions/${transactionId}`);
    const othersList = await other.agent.get("/api/transactions/mine");

    expect(mine.body.map((row: { TransactionID: number }) => row.TransactionID)).toContain(transactionId);
    expect(invoice.status).toBe(200);
    expect(invoice.body.invoice.BalanceDue).toBe("8000.00");
    expect(invoice.body.items.length).toBe(1);
    expect(invoice.body.payments).toEqual([]);
    expect(invoice.body.business).toEqual({
      name: await getSetting(getPool(), "BUSINESS_NAME"),
      supportEmail: await getSetting(getPool(), "SUPPORT_EMAIL"),
    });
    expect(othersInvoice.status).toBe(404);
    expect(othersTransaction.status).toBe(404);
    expect(
      othersList.body.some((row: { TransactionID: number }) => row.TransactionID === transactionId),
    ).toBe(false);
  });

  it("lists transactions for managers with a status filter, but not for customers", async () => {
    const { manager, customer, transactionId } = await createApprovedBooking();

    const filtered = await manager.agent.get("/api/transactions").query({ status: "AWAITING_DEPOSIT" });
    const detail = await manager.agent.get(`/api/transactions/${transactionId}`);
    const denied = await customer.agent.get("/api/transactions");

    expect(
      filtered.body.every(
        (row: { TransactionStatus: string }) => row.TransactionStatus === "AWAITING_DEPOSIT",
      ),
    ).toBe(true);
    expect(filtered.body.some((row: { TransactionID: number }) => row.TransactionID === transactionId)).toBe(
      true,
    );
    expect(detail.body.statusHistory.length).toBe(1);
    expect(denied.status).toBe(403);
  });

  it("includes the transaction in the booking detail", async () => {
    const { customer, bookingId, invoiceId } = await createApprovedBooking();

    const detail = await customer.agent.get(`/api/bookings/${bookingId}`);

    expect(detail.body.transaction.InvoiceID).toBe(invoiceId);
  });
});

describe("voiding an invoice", () => {
  it("voids an unpaid invoice and cancels the transaction and booking, audited", async () => {
    const { manager, bookingId, transactionId, invoiceId } = await createApprovedBooking();

    const noReason = await manager.agent.post(`/api/invoices/${invoiceId}/void`).send({});
    const voided = await manager.agent
      .post(`/api/invoices/${invoiceId}/void`)
      .send({ reason: "Customer stopped replying" });

    expect(noReason.status).toBe(400);
    expect(voided.status).toBe(200);
    expect((await invoiceOf(invoiceId)).InvoiceStatus).toBe("VOID");
    expect((await transactionOf(transactionId)).TransactionStatus).toBe("CANCELLED");
    const history = await expectCompleteBookingHistory(bookingId);
    expect(history.at(-1)?.NewStatus).toBe("CANCELLED");
    expect((await auditRows("INVOICES", "VOID", invoiceId)).length).toBe(1);
  });

  it("refuses to void an invoice with money paid, or for a customer", async () => {
    const { manager, customer, invoiceId } = await createApprovedBooking();
    const denied = await customer.agent.post(`/api/invoices/${invoiceId}/void`).send({ reason: "x" });
    await execute(
      getPool(),
      "UPDATE INVOICES SET AmountPaid = '100.00', InvoiceStatus = 'PARTIALLY_PAID' WHERE InvoiceID = ?",
      [invoiceId],
    );

    const paid = await manager.agent.post(`/api/invoices/${invoiceId}/void`).send({ reason: "x" });

    expect(denied.status).toBe(403);
    expect(paid.status).toBe(409);
  });
});
