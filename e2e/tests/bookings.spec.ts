import type { Page, Route } from "@playwright/test";
import { createCustomer, createManager } from "../support/accounts.ts";
import { answerDialogs, expect, row, test } from "../support/fixtures.ts";
import { bookingStatus, card, shownDate, timelineEntries } from "../support/pages.ts";
import { book, createService, futureDate, nextEventDate } from "../support/studio.ts";

// Booking a service, custom requests, schedule proposals, approval, quotations
// and rejection.
test.describe("Bookings, schedules, quotations", () => {
  test("a customer books, the manager proposes a date, the customer accepts and the manager approves", async ({
    open,
  }) => {
    // Two bookings and both roles in one test, which can pass the default minute on a slow run.
    test.setTimeout(120_000);
    const manager = await createManager();
    const customer = await createCustomer("Ella Garcia");
    const name = `Prenup Session ${Date.now()}`;
    const serviceId = await createService(manager, { name, price: "15000.00" });

    const page = await open(customer);
    await page.goto(`/services/${serviceId}`);
    await page.getByRole("link", { name: "Book this service" }).click();
    // The service list loads after the form, and the browser refuses to send it while the choice is still empty.
    await expect(page.getByRole("combobox", { name: "Service" })).not.toHaveValue("");
    await expect(page.getByLabel("Event date")).toHaveAttribute("min", futureDate(1));
    const date = nextEventDate();
    await fillBooking(page, date);
    await page.getByRole("button", { name: "Send booking request" }).click();
    await expect(page.getByRole("heading", { name: /Booking #\d+/ })).toBeVisible();
    const bookingId = Number(page.url().split("/").pop());
    await expect(bookingStatus(page, bookingId)).toContainText("PENDING REVIEW");
    await expect(timelineEntries(page)).toHaveCount(1);

    await page.getByRole("link", { name: "My bookings" }).click();
    await expect(row(page, `#${bookingId}`)).toContainText("PENDING REVIEW");
    await page.getByRole("link", { name: "Services", exact: true }).click();
    await page.getByRole("link", { name: "Send a custom request" }).click();
    await page.getByLabel("What do you need?").fill("Drone photos of a cafe opening");
    await fillBooking(page, nextEventDate());
    await page.getByRole("button", { name: "Send booking request" }).click();
    await expect(page.getByRole("heading", { name: /Booking #\d+/ })).toBeVisible();
    const customId = Number(page.url().split("/").pop());
    answerDialogs(page, true);
    await page.getByRole("button", { name: "Withdraw booking" }).click();
    await expect(bookingStatus(page, customId)).toContainText("CANCELLED");

    const staff = await open(manager);
    await staff.goto("/staff/bookings");
    await row(staff, `#${bookingId},`).getByRole("link", { name: "Open" }).click();
    const proposed = nextEventDate();
    await staff.getByLabel("Propose date").fill(proposed);
    await staff.getByLabel("Start", { exact: true }).fill("13:00");
    await staff.getByLabel("End", { exact: true }).fill("16:00");
    await staff.getByRole("button", { name: "Propose schedule" }).click();
    await expect(bookingStatus(staff, bookingId)).toContainText("SCHEDULE PROPOSED");

    await page.goto(`/bookings/${bookingId}`);
    await card(page, "New schedule proposed").getByRole("button", { name: "Accept" }).click();
    await expect(page.getByText("Schedule accepted.")).toBeVisible();
    await expect(bookingStatus(page, bookingId)).toContainText("PENDING REVIEW");
    await expect(page.getByText(shownDate(proposed))).toBeVisible();

    await staff.reload();
    await staff.getByRole("button", { name: "Approve" }).click();
    await expect(bookingStatus(staff, bookingId)).toContainText("AWAITING DEPOSIT");
  });

  test("a quotation is rejected, a second version is accepted, and both stay in the history", async ({
    open,
  }) => {
    const manager = await createManager();
    const customer = await createCustomer("Jose Ramos");
    const serviceId = await createService(manager, {
      name: `Debut Coverage ${Date.now()}`,
      price: "20000.00",
      pricingType: "STARTING_AT",
    });
    const bookingId = await book(customer, { serviceId, date: nextEventDate(), eventType: "Debut" });

    const staff = await open(manager);
    await staff.goto(`/staff/bookings/${bookingId}`);
    await staff.getByRole("button", { name: "Approve" }).click();
    await expect(bookingStatus(staff, bookingId)).toContainText("AWAITING QUOTATION");
    await fillQuotation(staff, [
      ["Six hours of coverage", "1", "24000.00"],
      ["Printed photo album", "2", "2250.50"],
    ]);
    await expect(staff.getByText("Total: ₱28,501.00")).toBeVisible();
    await saveAndSend(staff);

    const page = await open(customer);
    await page.goto(`/bookings/${bookingId}`);
    const quotation = card(page, "Your quotation");
    await expect(quotation.getByRole("button", { name: "Accept quotation" })).toBeVisible();
    answerDialogs(page, "Too expensive for us");
    await quotation.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByText("Quotation rejected.")).toBeVisible();

    await staff.reload();
    await fillQuotation(staff, [["Five hours of coverage", "1", "21000.00"]]);
    await saveAndSend(staff);

    await page.reload();
    await card(page, "Your quotation").getByRole("button", { name: "Accept quotation" }).click();
    await expect(page.getByText("Quotation accepted.")).toBeVisible();
    await expect(bookingStatus(page, bookingId)).toContainText("AWAITING DEPOSIT");
    await expect(page.getByText("Agreed price")).toBeVisible();
    await expect(page.getByText("₱21,000.00").first()).toBeVisible();
    const history = card(page, "Quotation history");
    await expect(history.getByText("version 1")).toBeVisible();
    await expect(history.getByText("version 2")).toBeVisible();
  });

  test("a rejected booking shows the reason, and other customers cannot open it", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer("Liza Tan");
    const serviceId = await createService(manager, {
      name: `Product Shoot ${Date.now()}`,
      price: "12000.00",
    });
    const bookingId = await book(customer, { serviceId, date: nextEventDate() });

    const staff = await open(manager);
    await staff.goto(`/staff/bookings/${bookingId}`);
    answerDialogs(staff, "Both photographers are booked that day");
    await staff.getByRole("button", { name: "Reject" }).click();
    await expect(bookingStatus(staff, bookingId)).toContainText("REJECTED");

    const page = await open(customer);
    await page.goto(`/bookings/${bookingId}`);
    await expect(timelineEntries(page).last()).toContainText("Both photographers are booked that day");

    const stranger = await open(await createCustomer("Mark Lim"));
    await stranger.goto(`/bookings/${bookingId}`);
    await expect(stranger.getByText("Booking not found")).toBeVisible();
  });

  test("the account page says it is loading until bookings and invoices arrive, then says there are none", async ({
    open,
  }) => {
    const page = await open(await createCustomer("Bea Villanueva"));
    const release = await holdRequests(page, ["**/api/bookings/mine", "**/api/transactions/mine"]);
    await page.goto("/account");
    await expect(page.getByRole("status").filter({ hasText: "Loading..." })).toHaveCount(2);
    await expect(page.getByText("No bookings yet.")).toBeHidden();

    release();
    await expect(page.getByText("No bookings yet.")).toBeVisible();
    await expect(page.getByText("No invoices yet.")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Loading..." })).toHaveCount(0);
  });
});

// Keeps the matching API requests waiting until the returned function is called, so a test can look at the page
// while its data is still on the way.
async function holdRequests(page: Page, patterns: string[]): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const hold = async (route: Route) => {
    await released;
    await route.continue();
  };
  await Promise.all(patterns.map((pattern) => page.route(pattern, hold)));
  return release;
}

async function fillBooking(page: Page, date: string): Promise<void> {
  await page.getByLabel("Type of event").selectOption("Family event");
  await page.getByLabel("Event date").fill(date);
  await page.getByLabel("Start time").fill("09:00");
  await page.getByLabel("End time").fill("12:00");
  await page.getByLabel("Location").fill("Quezon City");
}

async function fillQuotation(page: Page, items: [string, string, string][]): Promise<void> {
  const form = page.locator("form").filter({ hasText: "New version" });
  for (const [index, [description, quantity, price]] of items.entries()) {
    if (index > 0) await form.getByRole("button", { name: "Add item" }).click();
    await form.getByPlaceholder("Description").nth(index).fill(description);
    await form.getByRole("spinbutton").nth(index).fill(quantity);
    await form.getByPlaceholder("Unit price").nth(index).fill(price);
  }
}

async function saveAndSend(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByText("Quotation sent.")).toBeVisible();
}
