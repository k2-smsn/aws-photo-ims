import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { Api } from "../support/api.ts";
import type { Account } from "../support/env.ts";
import { answerDialogs, expect, row, test } from "../support/fixtures.ts";
import { waitForEmail } from "../support/outbox.ts";
import { bookingStatus, card, invoiceCard, invoiceFigure } from "../support/pages.ts";
import {
  approvedDeal,
  confirmedDeal,
  createService,
  nextEventDate,
  workJob,
  type Deal,
} from "../support/studio.ts";

// Cancellation requests and their review, then refund tickets for online and
// cash payments.
test.describe("Cancellations and refunds", () => {
  test("a cancellation with nothing paid voids the invoice once approved", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer(`Ella Garcia ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Prenup Session ${Date.now()}`,
      price: "15000.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    await requestCancellation(page, "We moved the wedding abroad");
    const cancellation = card(page, "Cancellation");
    await expect(cancellation.getByRole("listitem")).toContainText("PENDING");
    await expect(cancellation.getByRole("button", { name: "Withdraw" })).toBeVisible();
    await expect(cancellation.getByRole("button", { name: "Request cancellation" })).toHaveCount(0);
    await waitForEmail(manager.email, `Cancellation requested for booking #${deal.bookingId}`);

    const staff = await open(manager);
    await staff.goto("/staff/cancellations");
    const request = row(staff, customer.name);
    await expect(request).toContainText("₱0.00");
    answerDialogs(staff, "");
    await request.getByRole("button", { name: "Approve" }).click();
    await expect(staff.getByText(/approved; the booking is cancelled/)).toBeVisible();

    await page.reload();
    await expect(bookingStatus(page, deal.bookingId)).toContainText("CANCELLED");
    await page.goto(`/invoices/${deal.invoiceId}`);
    await expect(invoiceCard(page)).toContainText("VOID");
    await staff.goto(`/staff/transactions/${deal.transactionId}`);
    await expect(staff.getByRole("heading", { level: 2 }).first().locator("xpath=../..")).toContainText(
      "CANCELLED",
    );
  });

  test("a paid cancellation keeps the payment and removes the assigned employee", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Carlo Mendoza ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "10000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await workJob(employee, deal.transactionId, []);

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    await requestCancellation(page, "Our family cannot travel that week");
    const staff = await open(manager);
    await staff.goto("/staff/cancellations");
    await expect(row(staff, customer.name)).toContainText("₱3,000.00");
    answerDialogs(staff, "Refund the deposit per policy");
    await row(staff, customer.name).getByRole("button", { name: "Approve" }).click();
    await expect(staff.getByText(/approved; the booking is cancelled/)).toBeVisible();

    await page.goto(`/invoices/${deal.invoiceId}`);
    await expect(invoiceCard(page)).toContainText("PARTIALLY PAID");
    await waitForEmail(employee.email, `Job #${deal.transactionId} was cancelled`);
    await staff.goto(`/staff/jobs/${deal.transactionId}`);
    await expect(card(staff, "Assignment history")).toContainText(`manager remove: ${employee.name}`);
  });

  test("a decline needs a reason, which the customer then sees", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer(`Bea Villanueva ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Graduation Portrait ${Date.now()}`,
      price: "3500.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const { requestId } = await (
      await Api.as(customer)
    ).post<{ requestId: number }>(`/transactions/${deal.transactionId}/cancellations`, {
      reason: "Changed my mind",
    });

    const staff = await open(manager);
    await staff.goto("/staff/cancellations");
    const request = row(staff, customer.name);
    await request.getByRole("button", { name: "Decline" }).click();
    const dialog = staff.getByRole("dialog");
    await dialog.getByRole("button", { name: "Decline request" }).click();
    await expect(dialog.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    await expect(request).toContainText("PENDING");
    await dialog.getByRole("textbox").fill("The shoot is in three days; the deposit terms apply");
    await dialog.getByRole("button", { name: "Decline request" }).click();
    await expect(staff.getByText(`Request #${requestId} declined.`)).toBeVisible();

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    await expect(card(page, "Cancellation")).toContainText(
      "Studio: The shoot is in three days; the deposit terms apply",
    );
  });

  test("an online deposit is refunded in test mode after the cancellation", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer(`Mark Lim ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Wedding Half Day ${Date.now()}`,
      price: "15000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await cancelDeal(manager, customer, deal);

    const page = await open(customer);
    await page.goto(`/invoices/${deal.invoiceId}`);
    const refunds = card(page, "Refunds");
    answerDialogs(page, "9999", "Cancelled a month ahead");
    await refunds.getByRole("button", { name: "Request refund" }).click();
    await expect(page.getByText("At most PHP 4500.00 of this payment can still be refunded")).toBeVisible();
    answerDialogs(page, "4500", "Cancelled a month ahead");
    await refunds.getByRole("button", { name: "Request refund" }).click();
    await expect(refunds.getByRole("listitem").filter({ hasText: "from payment" })).toContainText("PENDING");

    const staff = await open(manager);
    await staff.goto("/staff/refunds");
    answerDialogs(staff, "Cancelled within policy");
    await row(staff, customer.name).getByRole("button", { name: "Approve" }).click();
    await expect(staff.getByText(/Ticket #\d+ approved\./)).toBeVisible();
    await staff.getByRole("combobox").selectOption("APPROVED");
    await row(staff, customer.name).getByRole("button", { name: "Process refund" }).click();
    await expect(row(staff, customer.name)).toContainText("REFUND SUCCEEDED");
    await expect(row(staff, customer.name)).toContainText(/TEST-REFUND-\S+ \(test mode\)/);

    await page.reload();
    await expect(invoiceFigure(page, "Refunded")).toHaveText("₱4,500.00");
    await expect(invoiceCard(page).getByRole("listitem").filter({ hasText: "Online" })).toContainText("PAID");
  });

  test("a cash payment refund records the hand-over receipt as its reference", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Jose Ramos ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Debut Coverage ${Date.now()}`,
      price: "20000.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const paymentId = await payInCash(customer, employee, deal, "6000.00", `OR-${Date.now()}`);
    await cancelDeal(manager, customer, deal);
    const { ticketId } = await (
      await Api.as(customer)
    ).post<{ ticketId: number }>("/refund-tickets", {
      transactionId: deal.transactionId,
      paymentId,
      amount: "6000.00",
      reason: "Cancelled the debut",
    });
    await (await Api.as(manager)).post(`/refund-tickets/${ticketId}/approve`, { reviewReason: "Approved" });

    const receipt = `RF-${Date.now()}`;
    const staff = await open(manager);
    await staff.goto("/staff/refunds");
    await staff.getByRole("combobox").selectOption("APPROVED");
    answerDialogs(staff, receipt);
    await row(staff, customer.name).getByRole("button", { name: "Process refund" }).click();
    await expect(staff.getByText(`Cash refund for ticket #${ticketId} recorded.`)).toBeVisible();
    await expect(row(staff, customer.name)).toContainText(receipt);
  });
});

async function requestCancellation(page: Page, reason: string): Promise<void> {
  answerDialogs(page, reason);
  await card(page, "Cancellation").getByRole("button", { name: "Request cancellation" }).click();
  await expect(card(page, "Cancellation").getByText(reason)).toBeVisible();
}

async function cancelDeal(manager: Account, customer: Account, deal: Deal): Promise<void> {
  const { requestId } = await (
    await Api.as(customer)
  ).post<{ requestId: number }>(`/transactions/${deal.transactionId}/cancellations`, {
    reason: "Plans changed",
  });
  await (await Api.as(manager)).post(`/cancellations/${requestId}/approve`, {});
}

// The customer opens a cash ticket, and the employee accepts it and records the receipt.
async function payInCash(
  customer: Account,
  employee: Account,
  deal: Deal,
  amount: string,
  receiptNumber: string,
): Promise<number> {
  const { ticketId } = await (
    await Api.as(customer)
  ).post<{ ticketId: number }>(`/invoices/${deal.invoiceId}/payment-tickets`, { amount, note: null });
  const cashier = await Api.as(employee);
  await cashier.post(`/payment-tickets/${ticketId}/accept`, {});
  await cashier.post(`/payment-tickets/${ticketId}/resolve`, { receiptNumber });
  const invoice = await (
    await Api.as(customer)
  ).get<{ payments: { PaymentID: number; PaymentMethod: string }[] }>(`/invoices/${deal.invoiceId}`);
  const cash = invoice.payments.find((payment) => payment.PaymentMethod === "CASH");
  if (!cash) throw new Error("The cash payment was not recorded");
  return cash.PaymentID;
}
