import type { Page } from "@playwright/test";
import { createEmployee, createManager, PASSWORD, uniqueEmail } from "../support/accounts.ts";
import { expect, test } from "../support/fixtures.ts";
import { linkIn, waitForEmail } from "../support/outbox.ts";
import { bookingStatus, card, invoiceFigure } from "../support/pages.ts";
import { createService, nextEventDate, zipBytes } from "../support/studio.ts";

// The whole customer journey, every step in the browser: register, book, approve, pay the deposit, claim and
// work the job, upload the photos, pay the balance, release, download, acknowledge, leave feedback, and see the
// revenue on the dashboard. The read-only check of the deployed site is `tests-aws/smoke.spec.ts`.
test("The full journey from registration to feedback, in the browser", async ({ open }) => {
  test.setTimeout(180_000);
  const manager = await createManager();
  const employee = await createEmployee(manager);
  const serviceName = `Garden Wedding ${Date.now()}`;
  await createService(manager, { name: serviceName, price: "20000.00" });
  const email = uniqueEmail("journey");

  const customer = await open();
  await customer.goto("/register");
  await customer.getByLabel("Full name").fill("Rosa Aquino");
  await customer.getByLabel("Email").fill(email);
  await customer.getByLabel("Password").fill(PASSWORD);
  await customer.getByRole("button", { name: "Create account" }).click();
  await customer.goto(linkIn(await waitForEmail(email, "Verify your email")));
  await expect(customer.getByText("Your email is verified.")).toBeVisible();
  await customer.getByRole("link", { name: "Log in" }).last().click();
  await customer.getByLabel("Email").fill(email);
  await customer.getByLabel("Password").fill(PASSWORD);
  await customer.getByRole("button", { name: "Log in" }).click();
  await expect(customer.getByRole("heading", { name: "Welcome, Rosa Aquino" })).toBeVisible();

  await customer.getByRole("link", { name: "Services", exact: true }).click();
  await customer
    .getByRole("link")
    .filter({ has: customer.getByRole("heading", { name: serviceName }) })
    .click();
  await customer.getByRole("link", { name: "Book this service" }).click();
  // The service list loads after the form, and the browser refuses to send it while the choice is still empty.
  await expect(customer.getByRole("combobox", { name: "Service" })).not.toHaveValue("");
  await customer.getByLabel("Type of event").selectOption("Wedding");
  await customer.getByLabel("Event date").fill(nextEventDate());
  await customer.getByLabel("Start time").fill("14:00");
  await customer.getByLabel("End time").fill("20:00");
  await customer.getByLabel("Location").fill("Tagaytay");
  await customer.getByRole("button", { name: "Send booking request" }).click();
  await expect(customer.getByRole("heading", { name: /Booking #\d+/ })).toBeVisible();
  const bookingId = Number(customer.url().split("/").pop());

  const staff = await open(manager);
  await staff.goto(`/staff/bookings/${bookingId}`);
  await staff.getByRole("button", { name: "Approve" }).click();
  await expect(bookingStatus(staff, bookingId)).toContainText("AWAITING DEPOSIT");

  await customer.reload();
  await customer.getByRole("link", { name: "View invoice" }).click();
  await payThroughCheckout(customer, "Pay deposit (₱6,000.00)", "₱6,000.00");
  await expect(invoiceFigure(customer, "Paid")).toHaveText("₱6,000.00");

  const photographer = await open(employee);
  await photographer.goto("/staff/jobs");
  const pooled = photographer.getByRole("row").filter({ hasText: serviceName });
  await pooled.getByRole("button", { name: "Claim" }).click();
  await expect(pooled).toHaveCount(0);
  await photographer.getByRole("link", { name: "My jobs" }).click();
  await photographer.getByRole("link", { name: serviceName }).click();
  await photographer.getByRole("button", { name: "Start the shoot" }).click();
  await photographer.getByRole("button", { name: "Shoot done, start editing" }).click();
  await photographer
    .getByLabel(".zip file")
    .setInputFiles({ name: "aquino-wedding.zip", mimeType: "application/zip", buffer: zipBytes() });
  await photographer.getByRole("button", { name: "Submit delivery" }).click();
  await expect(photographer.getByText("Delivery submitted for review.")).toBeVisible();

  await customer.reload();
  await payThroughCheckout(customer, "Pay full balance (₱14,000.00)", "₱14,000.00");
  await expect(invoiceFigure(customer, "Balance due")).toHaveText("₱0.00");

  await staff.goto("/staff/deliveries");
  await staff.getByRole("row").filter({ hasText: serviceName }).getByRole("link", { name: "Review" }).click();
  await staff.getByRole("button", { name: "Release to customer" }).click();
  await expect(card(staff, "Delivery").getByRole("listitem").first()).toContainText("RELEASED");

  await customer.goto(`/bookings/${bookingId}`);
  await expect(bookingStatus(customer, bookingId)).toContainText("COMPLETED");
  const photos = card(customer, "Your photos");
  const download = customer.waitForEvent("download");
  await photos.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("aquino-wedding.zip");
  await photos.getByRole("button", { name: "I received them" }).click();
  await expect(photos).toContainText("ACKNOWLEDGED");
  await card(customer, "How did we do?").getByRole("button", { name: "Send feedback" }).click();
  await expect(card(customer, "Your feedback")).toContainText("★★★★★");

  await staff.goto("/staff/feedback");
  await expect(staff.getByRole("row").filter({ hasText: "Rosa Aquino" })).toContainText(serviceName);
  await staff.goto("/staff/dashboard");
  await expect(staff.getByText("Net revenue", { exact: true })).toBeVisible();
});

async function payThroughCheckout(page: Page, button: string, amount: string): Promise<void> {
  await page.getByRole("button", { name: button }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByText(`Payment of ${amount} received. Thank you!`)).toBeVisible();
  await page.getByRole("link", { name: "Back to the invoice" }).click();
}
