import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import type { Account } from "../support/env.ts";
import { answerDialogs, expect, row, test } from "../support/fixtures.ts";
import { waitForEmail } from "../support/outbox.ts";
import { card, shownDate } from "../support/pages.ts";
import { confirmedDeal, createService, nextEventDate, workJob } from "../support/studio.ts";

// The job pool, claiming, working a job, schedule overlaps, releasing, and the
// manager's assign, reassign and remove.
test.describe("Job pool", () => {
  test("an employee claims a pooled job, sees the customer, and works it forward", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Ella Garcia ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Prenup Session ${Date.now()}`,
      price: "15000.00",
    });
    const date = nextEventDate();
    const deal = await confirmedDeal(manager, customer, { serviceId, date, start: "09:00", end: "12:00" });

    const page = await open(employee);
    await page.goto("/");
    await page.getByRole("link", { name: "Job pool" }).click();
    const pooled = row(page, `#${deal.transactionId},`);
    await expect(pooled).toContainText(shownDate(date));
    await expect(pooled).toContainText("9:00");
    await expect(pooled).toContainText("Quezon City");
    await expect(pooled).not.toContainText("₱");
    await expect(pooled).not.toContainText(customer.email);

    await pooled.getByRole("button", { name: "Claim" }).click();
    await expect(page.getByText(`You claimed job #${deal.transactionId}.`)).toBeVisible();
    await expect(pooled).toHaveCount(0);
    await waitForEmail(customer.email, `Photographer assigned to booking #${deal.bookingId}`);

    await page.getByRole("link", { name: "My jobs" }).click();
    await row(page, `#${deal.transactionId},`).getByRole("link").click();
    await expect(page.getByText(`Customer: ${customer.name}, ${customer.email}, 09171234567`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Release job" })).toBeVisible();
    await page.getByRole("button", { name: "Start the shoot" }).click();
    await expect(jobStatus(page)).toContainText("IN PROGRESS");
    await expect(page.getByRole("button", { name: "Release job" })).toHaveCount(0);
    await page.getByRole("button", { name: "Shoot done, start editing" }).click();
    await expect(jobStatus(page)).toContainText("POST PROCESSING");

    const other = await open(await createEmployee(manager, "Ana Cruz"));
    await other.goto(`/staff/jobs/${deal.transactionId}`);
    await expect(other.getByText("Job not found")).toBeVisible();
  });

  test("a claim that overlaps a held job is refused, one that only touches it is allowed", async ({
    open,
  }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "6500.00",
    });
    const date = nextEventDate();
    const first = await confirmedDeal(manager, customer, { serviceId, date, start: "09:00", end: "12:00" });
    const overlapping = await confirmedDeal(manager, customer, {
      serviceId,
      date,
      start: "11:00",
      end: "14:00",
    });
    const touching = await confirmedDeal(manager, customer, {
      serviceId,
      date,
      start: "12:00",
      end: "15:00",
    });

    const page = await open(employee);
    await page.goto("/staff/jobs");
    await claimFromPool(page, first.transactionId);
    await expect(page.getByText(`You claimed job #${first.transactionId}.`)).toBeVisible();
    await claimFromPool(page, overlapping.transactionId);
    await expect(page.getByText(`This overlaps job #${first.transactionId}`)).toBeVisible();
    await claimFromPool(page, touching.transactionId);
    await expect(page.getByText(`You claimed job #${touching.transactionId}.`)).toBeVisible();
  });

  test("an employee releases a claimed job with a reason and the manager is told", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Graduation Portrait ${Date.now()}`,
      price: "3500.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await workJob(employee, deal.transactionId, []);

    const page = await open(employee);
    await page.goto(`/staff/jobs/${deal.transactionId}`);
    answerDialogs(page, "Family emergency that weekend");
    await page.getByRole("button", { name: "Release job" }).click();
    await expect(page.getByText("Job released to the pool.")).toBeVisible();
    await page.goto("/staff/jobs");
    await expect(row(page, `#${deal.transactionId},`)).toBeVisible();
    const notice = await waitForEmail(manager.email, `Job #${deal.transactionId} is back in the pool`);
    expect(notice.text).toContain("Family emergency that weekend");
  });

  test("a manager without an employee profile cannot claim", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Product Shoot ${Date.now()}`,
      price: "12000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(manager);
    await page.goto("/staff/jobs");
    await claimFromPool(page, deal.transactionId);
    await expect(page.getByText("Working on jobs needs an active employee profile")).toBeVisible();
  });

  test("a manager assigns, reassigns and removes employees, and the history keeps each reason", async ({
    open,
  }) => {
    const manager = await createManager();
    const paolo = await createEmployee(manager, "Paolo Reyes");
    const ana = await createEmployee(manager, "Ana Cruz");
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Wedding Full Day ${Date.now()}`,
      price: "45000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });

    const page = await open(manager);
    await page.goto(`/staff/jobs/${deal.transactionId}`);
    await assign(page, paolo, "Paolo knows the venue");
    await expect(page.getByText("Employee assigned.")).toBeVisible();
    await assign(page, ana, "Paolo is now on another shoot");
    await expect(page.getByText("Employee assigned.")).toBeVisible();
    await page.getByLabel("Reason").fill("The customer asked for a change");
    await page.getByRole("button", { name: "Remove current employee" }).click();
    await expect(page.getByText("Employee removed; the job is back in the pool.")).toBeVisible();

    const history = card(page, "Assignment history");
    await expect(history).toContainText("Paolo knows the venue");
    await expect(history).toContainText("Paolo is now on another shoot");
    await expect(history).toContainText("The customer asked for a change");
    await waitForEmail(paolo.email, `You were assigned job #${deal.transactionId}`);
    await waitForEmail(paolo.email, `You were removed from job #${deal.transactionId}`);
    await waitForEmail(ana.email, `You were assigned job #${deal.transactionId}`);
    await waitForEmail(ana.email, `You were removed from job #${deal.transactionId}`);
  });
});

async function claimFromPool(page: Page, transactionId: number): Promise<void> {
  await row(page, `#${transactionId},`).getByRole("button", { name: "Claim" }).click();
}

async function assign(page: Page, employee: Account, reason: string): Promise<void> {
  await page.getByLabel("Employee").selectOption({ label: `${employee.name} (${employee.email})` });
  await page.getByLabel("Reason").fill(reason);
  await page.getByRole("button", { name: "Assign" }).click();
}

// The job card header: the job title beside its status badge.
function jobStatus(page: Page) {
  return page.getByRole("heading", { level: 2 }).first().locator("xpath=..");
}
