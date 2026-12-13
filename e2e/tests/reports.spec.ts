import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { Api } from "../support/api.ts";
import { ADMIN } from "../support/env.ts";
import { expect, row, test } from "../support/fixtures.ts";
import { shownDate } from "../support/pages.ts";
import {
  approvedDeal,
  completedDeal,
  confirmedDeal,
  createService,
  futureDate,
  latestDeliveryId,
  nextEventDate,
  submitZip,
  workJob,
} from "../support/studio.ts";

// The manager's dashboard, the CSV exports, the audit log and the feedback list.
// Other specs share the database, so revenue is checked as the change a known payment and refund make.
test.describe("Dashboard, reports, audit", () => {
  test("a manager starts on the dashboard with tiles, monthly bars and the same figures in a table", async ({
    open,
  }) => {
    const manager = await createManager();
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "6500.00",
    });
    await confirmedDeal(manager, await createCustomer(), { serviceId, date: nextEventDate() });
    const page = await open();
    await page.goto("/login");
    await page.getByLabel("Email").fill(manager.email);
    await page.getByLabel("Password").fill(manager.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    for (const label of ["Net revenue", "Unpaid balances", "Jobs in the pool", "Average rating"]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    const bars = page.getByRole("list", { name: "Net revenue by month" }).getByRole("listitem");
    await expect(bars.first()).toHaveAttribute("title", /payments ₱.+, refunds ₱.+, net ₱/);
    const month = (await bars.first().getAttribute("title"))!.split(":")[0]!;
    await expect(row(page, month).first()).toBeVisible();
  });

  test("net revenue moves by the payment and the refund, and unpaid balances follow the rules", async ({
    open,
  }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Peña Override ${Date.now()}`);
    const cancelledCustomer = await createCustomer(`Cancelled Deal ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Resort Wedding ${Date.now()}`,
      price: "900000.00",
    });

    const page = await open(manager);
    await page.goto("/staff/dashboard");
    const before = await tileAmount(page, "Net revenue");

    const override = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await workJob(employee, override.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
    await submitZip(employee, override.transactionId);
    const deliveryId = await latestDeliveryId(manager, override.transactionId);
    await (
      await Api.as(manager)
    ).post(`/deliveries/${deliveryId}/release`, {
      override: true,
      reason: "Balance due at the album pick-up",
    });

    const cancelled = await confirmedDeal(manager, cancelledCustomer, { serviceId, date: nextEventDate() });
    const { requestId } = await (
      await Api.as(cancelledCustomer)
    ).post<{ requestId: number }>(`/transactions/${cancelled.transactionId}/cancellations`, {
      reason: "Plans changed",
    });
    await (await Api.as(manager)).post(`/cancellations/${requestId}/approve`, {});
    const invoice = await (
      await Api.as(cancelledCustomer)
    ).get<{ payments: { PaymentID: number }[] }>(`/invoices/${cancelled.invoiceId}`);
    const { ticketId } = await (
      await Api.as(cancelledCustomer)
    ).post<{ ticketId: number }>("/refund-tickets", {
      transactionId: cancelled.transactionId,
      paymentId: invoice.payments[0]!.PaymentID,
      amount: "100000.00",
      reason: "Cancelled early",
    });
    await (
      await Api.as(manager)
    ).post(`/refund-tickets/${ticketId}/approve`, { reviewReason: "Within policy" });
    await (await Api.as(manager)).post(`/refund-tickets/${ticketId}/process`, {});

    await page.reload();
    expect(await tileAmount(page, "Net revenue")).toBe(before + 270_000_00 + 270_000_00 - 100_000_00);
    const unpaid = page.getByRole("heading", { name: "Largest unpaid balances" }).locator("xpath=..");
    await expect(row(unpaid, customer.name)).toContainText("₱630,000.00");
    await expect(row(unpaid, cancelledCustomer.name)).toHaveCount(0);
  });

  test("a date range changes the range figures but not the pool and balances", async ({ open }) => {
    const manager = await createManager();
    const page = await open(manager);
    await page.goto("/staff/dashboard");
    const pool = await tileText(page, "Jobs in the pool");
    const unpaid = await tileText(page, "Unpaid balances");
    const from = futureDate(-400);
    const to = futureDate(-395);
    await page.getByLabel("From").fill(from);
    await page.getByLabel("To").fill(to);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`Showing ${shownDate(from)} to ${shownDate(to)}.`)).toBeVisible();
    expect(await tileText(page, "Net revenue")).toBe("₱0.00");
    expect(await tileText(page, "Jobs in the pool")).toBe(pool);
    expect(await tileText(page, "Unpaid balances")).toBe(unpaid);
  });

  test("the CSV exports download as UTF-8 with names intact", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer(`Niño Peña ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "6500.00",
    });
    await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(manager);
    await page.goto("/staff/dashboard");
    const revenue = await download(page, "Revenue CSV");
    expect(revenue.startsWith("﻿Month,Payments (PHP),Refunds (PHP),Net (PHP)")).toBe(true);
    const bookings = await download(page, "Bookings CSV");
    expect(bookings.startsWith("﻿Booking,Created (Manila),Customer")).toBe(true);
    expect(bookings).toContain(customer.name);
  });

  test("managers see business records in the audit log, and the admin also sees logins", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Product Shoot ${Date.now()}`,
      price: "12000.00",
    });
    await approvedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(manager);
    await page.goto("/staff/audit");
    await filterAudit(page, { table: "USER_ACCOUNTS" });
    await expect(page.getByText("0 records")).toBeVisible();
    await filterAudit(page, {
      table: "BOOKINGS",
      action: "APPROVE",
      from: futureDate(-1),
      to: futureDate(1),
    });
    const approval = row(page, manager.email).first();
    await expect(approval).toContainText("APPROVE");
    await approval.getByText("Values").click();
    await expect(approval.locator("pre")).toContainText('"after"');

    const admin = await open(ADMIN);
    await admin.goto("/staff/audit");
    await filterAudit(admin, { table: "USER_ACCOUNTS", action: "LOGIN" });
    await expect(row(admin, "LOGIN").first()).toBeVisible();
  });

  test("the feedback page lists the ratings customers gave", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Ella Garcia ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Prenup Session ${Date.now()}`,
      price: "15000.00",
    });
    const deal = await completedDeal(manager, employee, customer, { serviceId, date: nextEventDate() });
    const comment = `Fast and friendly ${Date.now()}`;
    await (
      await Api.as(customer)
    ).post(`/transactions/${deal.transactionId}/feedback`, { rating: 4, comment });

    const page = await open(manager);
    await page.goto("/staff/feedback");
    await expect(row(page, comment)).toContainText("★★★★☆");
    await expect(row(page, comment)).toContainText(customer.name);
  });

  test("the staff menu fits at full width and wraps on a narrow window", async ({ open }) => {
    const page = await open(await createManager());
    for (const width of [1280, 420]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/staff/dashboard");
      await expect(page.getByRole("link", { name: "Audit log" })).toBeVisible();
      expect(await widerThanWindow(page), `elements past the right edge at ${width}px`).toEqual([]);
    }
  });
});

function tile(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("xpath=following-sibling::p[1]");
}

async function tileText(page: Page, label: string): Promise<string> {
  return (await tile(page, label).textContent()) ?? "";
}

// The tile's peso amount in centavos, read without floating point.
async function tileAmount(page: Page, label: string): Promise<number> {
  await expect(tile(page, label)).toHaveText(/₱/);
  const text = (await tileText(page, label)).replace(/[₱,]/g, "");
  const [pesos = "0", centavos = "00"] = text.split(".");
  const sign = pesos.startsWith("-") ? -1 : 1;
  return sign * (Math.abs(Number(pesos)) * 100 + Number(centavos));
}

async function download(page: Page, link: string): Promise<string> {
  const started = page.waitForEvent("download");
  await page.getByRole("link", { name: link }).click();
  return readFile((await (await started).path())!, "utf8");
}

async function filterAudit(
  page: Page,
  filter: { table?: string; action?: string; from?: string; to?: string },
): Promise<void> {
  await page.getByLabel("Table").fill(filter.table ?? "");
  await page.getByLabel("Action").fill(filter.action ?? "");
  await page.getByLabel("From").fill(filter.from ?? "");
  await page.getByLabel("To").fill(filter.to ?? "");
  await page.getByRole("button", { name: "Filter" }).click();
}

// Elements that reach past the right edge of the window, outside any scrolling box, named by tag and text.
async function widerThanWindow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const scrolls = (element: Element | null): boolean =>
      element !== null &&
      element !== document.body &&
      (getComputedStyle(element).overflowX !== "visible" || scrolls(element.parentElement));
    return [...document.body.querySelectorAll("*")]
      .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
      .filter((element) => !scrolls(element.parentElement))
      .map((element) => `${element.tagName} ${(element.textContent ?? "").slice(0, 40)}`);
  });
}
