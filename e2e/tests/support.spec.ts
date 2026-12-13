import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { expect, row, test } from "../support/fixtures.ts";
import { card } from "../support/pages.ts";
import { completedDeal, confirmedDeal, createService, nextEventDate } from "../support/studio.ts";

// Support tickets from both sides, the notification bell, and feedback.
test.describe("Support, feedback, notifications", () => {
  test("a support ticket goes from open to assigned, resolved, reopened and closed", async ({ open }) => {
    const manager = await createManager();
    const paolo = await createEmployee(manager, "Paolo Reyes");
    const ana = await createEmployee(manager, "Ana Cruz");
    const customer = await createCustomer(`Carlo Mendoza ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Wedding Full Day ${Date.now()}`,
      price: "45000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const subject = `Second photographer ${Date.now()}`;

    const page = await open(customer);
    await page.goto("/");
    await page.getByRole("link", { name: "Help" }).click();
    await page.getByLabel("Subject").fill(subject);
    await page.getByLabel("About a booking (optional)").selectOption({ index: 1 });
    await page
      .getByLabel("Message")
      .fill("Our guest list grew to 200. How much would a second photographer cost?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("heading", { name: subject })).toBeVisible();
    await expect(page.getByText("Our guest list grew to 200.", { exact: false })).toBeVisible();
    await expect(page.getByText(`About booking #${deal.bookingId}`)).toBeVisible();
    const ticketUrl = page.url();

    const staff = await open(manager);
    await staff.goto("/staff/support");
    await expect(row(staff, subject)).toContainText("OPEN");
    await row(staff, subject).getByRole("link", { name: subject }).click();
    await staff.getByLabel("Assign to").selectOption({ label: `${paolo.email} (employee)` });
    await staff.getByRole("button", { name: "Assign" }).click();
    await expect(ticketStatus(staff)).toContainText("IN PROGRESS");

    const assignee = await open(paolo);
    await assignee.goto("/staff/support");
    await expect(bell(assignee)).toHaveAccessibleName(/Notifications, [1-9]\d* unread/);

    const stranger = await open(ana);
    await stranger.goto(ticketUrl);
    await expect(stranger.getByText("Support ticket not found")).toBeVisible();

    await assignee.goto(ticketUrl);
    await reply(assignee, "A second photographer is PHP 8,000.00 for the day.");
    await assignee.getByRole("button", { name: "Mark resolved" }).click();
    await expect(ticketStatus(assignee)).toContainText("RESOLVED");

    await page.reload();
    await expect(page.getByText("A second photographer is PHP 8,000.00 for the day.")).toBeVisible();
    await expect(ticketStatus(page)).toContainText("RESOLVED");
    await reply(page, "Great, please add one.");
    await expect(ticketStatus(page)).toContainText("IN PROGRESS");
    await page.getByRole("button", { name: "Close ticket" }).click();
    await expect(ticketStatus(page)).toContainText("CLOSED");
    await expect(page.getByRole("button", { name: "Send reply" })).toHaveCount(0);
  });

  test("the bell counts unread notifications, marks one read, then all", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "6500.00",
    });
    await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(customer);
    await page.goto("/account");
    await expect(bell(page)).toHaveAccessibleName(/Notifications, ([2-9]|\d{2,}) unread/);
    const before = unreadCount(await bell(page).getAttribute("aria-label"));
    await bell(page).click();
    await page.getByRole("listitem").filter({ hasText: "Payment received" }).first().click();
    await expect(bell(page)).toHaveAccessibleName(`Notifications, ${before - 1} unread`);
    await page.getByRole("button", { name: "Mark all read" }).click();
    await expect(bell(page)).toHaveAccessibleName("Notifications, 0 unread");
  });

  test("a customer rates a completed booking once", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Prenup Session ${Date.now()}`,
      price: "15000.00",
    });
    const deal = await completedDeal(manager, employee, customer, { serviceId, date: nextEventDate() });

    const page = await open(customer);
    await page.goto(`/bookings/${deal.bookingId}`);
    const feedback = card(page, "How did we do?");
    await feedback.getByLabel("Rating").selectOption("5");
    await feedback.getByLabel("Comment (optional)").fill("Beautiful photos, worth every peso.");
    await feedback.getByRole("button", { name: "Send feedback" }).click();
    const sent = card(page, "Your feedback");
    await expect(sent).toContainText("★★★★★");
    await expect(sent).toContainText("Beautiful photos, worth every peso.");
    await expect(page.getByRole("heading", { name: "How did we do?" })).toHaveCount(0);
  });
});

function bell(page: Page) {
  return page.getByRole("button", { name: /^Notifications, \d+ unread$/ });
}

function unreadCount(label: string | null): number {
  return Number(label?.match(/(\d+) unread/)?.[1] ?? 0);
}

function ticketStatus(page: Page) {
  return page.getByText("Status", { exact: true }).locator("xpath=..");
}

async function reply(page: Page, message: string): Promise<void> {
  await page.getByRole("textbox").last().fill(message);
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText(message)).toBeVisible();
}
