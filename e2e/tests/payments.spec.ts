import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { Api } from "../support/api.ts";
import { execute } from "../support/db.ts";
import { answerDialogs, expect, idText, row, test } from "../support/fixtures.ts";
import { waitForEmail } from "../support/outbox.ts";
import { bookingStatus, invoiceCard, invoiceFigure } from "../support/pages.ts";
import { approvedDeal, createService, nextEventDate } from "../support/studio.ts";

// Online payment through the local test checkout, cash payment tickets, and the
// deposit deadline.
test.describe("Payments", () => {
  test("a customer cancels a checkout, then pays the deposit online and the booking is confirmed", async ({
    open,
  }) => {
    const manager = await createManager();
    const customer = await createCustomer(`Ella Garcia ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Wedding Half Day ${Date.now()}`,
      price: "10000.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(customer);
    await page.goto(`/invoices/${deal.invoiceId}`);
    await expect(page.getByRole("button", { name: "Pay deposit (₱3,000.00)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pay full balance (₱10,000.00)" })).toBeVisible();

    await page.getByRole("button", { name: "Pay deposit (₱3,000.00)" }).click();
    await expect(page.getByRole("heading", { name: "Test checkout" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("The online payment was cancelled. Nothing was charged.")).toBeVisible();

    await page.getByRole("button", { name: "Pay deposit (₱3,000.00)" }).click();
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await expect(page.getByText("Payment of ₱3,000.00 received. Thank you!")).toBeVisible();
    await page.getByRole("link", { name: "Back to the invoice" }).click();
    await expect(invoiceFigure(page, "Paid")).toHaveText("₱3,000.00");
    await expect(invoiceCard(page)).toContainText("PARTIALLY PAID");
    await expect(
      invoiceCard(page).getByRole("listitem").filter({ hasText: "Online" }).filter({ hasText: "PAID" }),
    ).toContainText("₱3,000.00");
    await expect(page.getByRole("button", { name: /Pay deposit/ })).toHaveCount(0);
    await waitForEmail(customer.email, "Payment received");

    await page.goto(`/bookings/${deal.bookingId}`);
    await expect(bookingStatus(page, deal.bookingId)).toContainText("CONFIRMED");

    const staff = await open(manager);
    await staff.goto("/staff/transactions");
    await staff.getByPlaceholder("Customer, invoice or service").fill(customer.name);
    await staff.getByRole("button", { name: "Filter" }).click();
    await expect(row(staff, idText(deal.transactionId))).toContainText("AVAILABLE");
  });

  test("cash tickets: the balance limit, cancelling, the employee profile rule, receipts and rejection", async ({
    open,
  }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Bea Villanueva ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "10000.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const receipt = `OR-${Date.now()}`;

    const page = await open(customer);
    await page.goto(`/invoices/${deal.invoiceId}`);
    await submitCashTicket(page, "20000");
    await expect(page.getByText(/at most the balance of PHP 10000\.00/)).toBeVisible();
    await openCashTicket(page, "1000", "₱1,000.00");
    await expect(page.getByText("Cash payment ticket opened.")).toBeVisible();
    const tickets = ticketCard(page);
    await expect(tickets.getByRole("listitem")).toHaveCount(1);
    await expect(tickets.getByRole("listitem").first()).toContainText("OPEN");
    await openCashTicket(page, "500", "₱500.00");
    await tickets
      .getByRole("listitem")
      .filter({ hasText: "₱500.00" })
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(tickets.getByRole("listitem").filter({ hasText: "₱500.00" })).toContainText("CANCELLED");

    const staff = await open(manager);
    await staff.goto("/staff/payment-tickets");
    await row(staff, customer.name).getByRole("button", { name: "Accept" }).click();
    await expect(staff.getByText("Handling cash needs an active employee profile")).toBeVisible();

    const cashier = await open(employee);
    await cashier.goto("/staff/payment-tickets");
    await row(cashier, customer.name).getByRole("button", { name: "Accept" }).click();
    await expect(cashier.getByText(/Ticket #\d+ accepted\./)).toBeVisible();
    await cashier.getByRole("combobox").selectOption("ACCEPTED");
    answerDialogs(cashier, receipt);
    await row(cashier, customer.name).getByRole("button", { name: "Cash received" }).click();
    await expect(cashier.getByText(/resolved, payment recorded/)).toBeVisible();

    await page.reload();
    await expect(invoiceFigure(page, "Paid")).toHaveText("₱1,000.00");
    await expect(
      invoiceCard(page)
        .getByRole("listitem")
        .filter({ hasText: `Cash (${receipt})` }),
    ).toBeVisible();

    await openCashTicket(page, "700", "₱700.00");
    await openCashTicket(page, "300", "₱300.00");
    await cashier.getByRole("combobox").selectOption("OPEN");
    await row(cashier, "₱700.00")
      .filter({ hasText: customer.name })
      .getByRole("button", { name: "Accept" })
      .click();
    await cashier.getByRole("combobox").selectOption("ACCEPTED");
    answerDialogs(cashier, receipt);
    await row(cashier, "₱700.00")
      .filter({ hasText: customer.name })
      .getByRole("button", { name: "Cash received" })
      .click();
    await expect(cashier.getByText("This receipt number is already recorded")).toBeVisible();

    await cashier.getByRole("combobox").selectOption("OPEN");
    answerDialogs(cashier, "The customer did not come to the studio");
    await row(cashier, "₱300.00")
      .filter({ hasText: customer.name })
      .getByRole("button", { name: "Reject" })
      .click();
    await expect(cashier.getByText(/Ticket #\d+ rejected\./)).toBeVisible();
    const notice = await waitForEmail(customer.email, "Cash payment ticket rejected");
    expect(notice.text).toContain("The customer did not come to the studio");
  });

  test("an unpaid deposit past its deadline expires the booking and voids the invoice", async ({ open }) => {
    test.setTimeout(150_000);
    const manager = await createManager();
    const customer = await createCustomer("Mark Lim");
    const serviceId = await createService(manager, {
      name: `Product Shoot ${Date.now()}`,
      price: "12000.00",
    });
    const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await execute("UPDATE BOOKINGS SET PaymentDeadline = NOW() WHERE BookingID = ?", [deal.bookingId]);

    const api = await Api.as(customer);
    await expect
      .poll(
        async () =>
          (await api.get<{ booking: { BookingStatus: string } }>(`/bookings/${deal.bookingId}`)).booking
            .BookingStatus,
        {
          timeout: 90_000,
          intervals: [5_000],
        },
      )
      .toBe("EXPIRED");

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    await expect(bookingStatus(page, deal.bookingId)).toContainText("EXPIRED");
    await page.goto(`/invoices/${deal.invoiceId}`);
    await expect(invoiceCard(page)).toContainText("VOID");
  });
});

async function submitCashTicket(page: Page, amount: string): Promise<void> {
  await page.getByLabel("Amount (PHP)").fill(amount);
  await page.getByRole("button", { name: "Open cash payment ticket" }).click();
}

// Opens a ticket and waits until it shows in the list, so the next one starts from an empty form.
async function openCashTicket(page: Page, amount: string, shown: string): Promise<void> {
  await submitCashTicket(page, amount);
  await expect(ticketCard(page).getByRole("listitem").filter({ hasText: shown }).first()).toBeVisible();
}

function ticketCard(page: Page) {
  return page.getByRole("heading", { name: "Cash payment tickets" }).locator("xpath=..");
}
