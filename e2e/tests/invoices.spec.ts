import { createCustomer, createManager } from "../support/accounts.ts";
import { Api } from "../support/api.ts";
import { ADMIN } from "../support/env.ts";
import { answerDialogs, expect, idText, row, test } from "../support/fixtures.ts";
import { bookingStatus, invoiceCard, invoiceFigure, shownDate, timelineEntries } from "../support/pages.ts";
import { approvedDeal, book, createService, dealOf, nextEventDate } from "../support/studio.ts";

// The invoice made on approval, quotation items on the invoice, the deposit
// percent setting, the staff transaction list and voiding an unpaid invoice.
test.describe("Transactions and invoices", () => {
  test("an approved booking gets an invoice with the deposit and its deadline", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer("Ella Garcia");
    const serviceId = await createService(manager, {
      name: `Wedding Half Day ${Date.now()}`,
      price: "10000.00",
    });
    const date = nextEventDate();
    const deal = await approvedDeal(manager, customer, { serviceId, date });

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    const year = new Date().getFullYear();
    await expect(page.getByText(new RegExp(`^Invoice INV-${year}-\\d+$`))).toBeVisible();
    await expect(page.getByText("balance ₱10,000.00")).toBeVisible();
    await expect(
      page.getByText(/Pay the deposit of ₱3,000\.00 by .+ to confirm the booking\./),
    ).toBeVisible();

    await page.getByRole("link", { name: "View invoice" }).click();
    const invoice = invoiceCard(page);
    await expect(invoice.getByRole("row")).toHaveCount(2);
    await expect(invoice).toContainText("Someone Photography");
    await expect(invoice.getByRole("link", { name: "support@example.com" })).toHaveAttribute(
      "href",
      "mailto:support@example.com",
    );
    await expect(invoice).toContainText(`due ${shownDate(date)}`);
    await expect(invoiceFigure(page, "Total")).toHaveText("₱10,000.00");
    await expect(invoiceFigure(page, "Deposit required")).toHaveText("₱3,000.00");
    await expect(invoiceFigure(page, "Paid")).toHaveText("₱0.00");
    await expect(invoiceFigure(page, "Balance due")).toHaveText("₱10,000.00");
    await expect(invoice.getByText("No payments yet.")).toBeVisible();

    await page.goto("/account");
    await expect(row(page, `#${deal.bookingId}`).filter({ hasText: "INV-" })).toContainText("₱10,000.00");
  });

  test("an accepted quotation puts its items on the invoice", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer("Jose Ramos");
    const serviceId = await createService(manager, {
      name: `Debut Coverage ${Date.now()}`,
      price: "20000.00",
      pricingType: "STARTING_AT",
    });
    const bookingId = await book(customer, { serviceId, date: nextEventDate() });
    const staffApi = await Api.as(manager);
    await staffApi.post(`/bookings/${bookingId}/approve`);
    const { quotationId } = await staffApi.post<{ quotationId: number }>(
      `/bookings/${bookingId}/quotations`,
      {
        items: [
          { description: "Six hours of coverage", quantity: 1, unitPrice: "24000.00" },
          { description: "Printed photo album", quantity: 1, unitPrice: "4500.00" },
        ],
      },
    );
    await staffApi.post(`/bookings/quotations/${quotationId}/send`);
    await (
      await Api.as(customer)
    ).post(`/bookings/${bookingId}/quotations/${quotationId}/respond`, { accept: true });
    const deal = await dealOf(customer, bookingId);

    const page = await open(customer);
    await page.goto(`/invoices/${deal.invoiceId}`);
    const invoice = invoiceCard(page);
    await expect(invoice.getByRole("row", { name: /Six hours of coverage/ })).toContainText("₱24,000.00");
    await expect(invoice.getByRole("row", { name: /Printed photo album/ })).toContainText("₱4,500.00");
    await expect(invoiceFigure(page, "Balance due")).toHaveText("₱28,500.00");
  });

  test("the deposit follows DEPOSIT_PERCENTAGE when the booking is approved", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer("Bea Villanueva");
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "10000.00",
    });
    const admin = await Api.as(ADMIN);
    await admin.put("/admin/settings/DEPOSIT_PERCENTAGE", { value: "50" });
    try {
      const deal = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
      const page = await open(customer);
      await page.goto(`/invoices/${deal.invoiceId}`);
      await expect(invoiceFigure(page, "Deposit required")).toHaveText("₱5,000.00");
    } finally {
      await admin.put("/admin/settings/DEPOSIT_PERCENTAGE", { value: "30" });
    }
  });

  test("the manager filters transactions and voids an unpaid invoice, which cancels the booking", async ({
    open,
  }) => {
    const manager = await createManager();
    const customerName = `Carlo Mendoza ${Date.now()}`;
    const customer = await createCustomer(customerName);
    const serviceName = `Graduation Portrait ${Date.now()}`;
    const serviceId = await createService(manager, { name: serviceName, price: "3500.00" });
    const first = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const second = await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const staff = await open(manager);
    await staff.goto("/staff/transactions");
    await staff.getByPlaceholder("Customer, invoice or service").fill(customerName);
    await staff.getByRole("combobox").selectOption("AWAITING_DEPOSIT");
    await staff.getByRole("button", { name: "Filter" }).click();
    await expect(row(staff, idText(first.transactionId))).toContainText("AWAITING DEPOSIT");
    await expect(row(staff, idText(second.transactionId))).toContainText("AWAITING DEPOSIT");
    await staff.getByRole("combobox").selectOption("COMPLETED");
    await staff.getByRole("button", { name: "Filter" }).click();
    await expect(row(staff, customerName)).toHaveCount(0);

    await staff.goto(`/staff/transactions/${first.transactionId}`);
    answerDialogs(staff, "Customer asked by phone to drop the booking");
    await staff.getByRole("button", { name: "Void unpaid invoice" }).click();
    await expect(staff.getByText("Invoice voided and booking cancelled.")).toBeVisible();
    await expect(invoiceCard(staff)).toContainText("VOID");
    await expect(
      staff.getByRole("heading", { level: 2, name: serviceName }).locator("xpath=../.."),
    ).toContainText("CANCELLED");

    const page = await open(customer);
    await page.goto(`/bookings/${first.bookingId}`);
    await expect(bookingStatus(page, first.bookingId)).toContainText("CANCELLED");
    await expect(timelineEntries(page).last()).toContainText("Customer asked by phone to drop the booking");

    const stranger = await open(await createCustomer("Mark Lim"));
    await stranger.goto(`/invoices/${second.invoiceId}`);
    await expect(stranger.getByText("Invoice not found")).toBeVisible();
  });
});
