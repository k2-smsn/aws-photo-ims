import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { ADMIN } from "../support/env.ts";
import { expect, row, test } from "../support/fixtures.ts";
import { createService } from "../support/studio.ts";

// The public catalog and the manager's catalog page.
test.describe("Service catalog", () => {
  test("a visitor sees the seeded categories, and a new category starts empty", async ({ open }) => {
    const manager = await createManager();
    const staff = await open(manager);
    const category = `Aerial ${Date.now()}`;
    await addCategory(staff, category);

    const visitor = await open();
    await visitor.goto("/services");
    const filter = visitor.getByLabel("Category");
    for (const seeded of ["Events", "Portraits", "Products"]) {
      await expect(filter.getByRole("option", { name: seeded })).toBeAttached();
    }
    await filter.selectOption({ label: category });
    await expect(visitor.getByText("No services in this category yet.")).toBeVisible();
  });

  test("a manager adds, edits and deactivates services and categories, and the public list follows", async ({
    open,
  }) => {
    const manager = await createManager();
    const staff = await open(manager);
    const stamp = Date.now();
    const category = `Drone ${stamp}`;
    const fixed = `Rooftop Session ${stamp}`;
    const startingAt = `Festival Coverage ${stamp}`;
    await addCategory(staff, category);
    await addService(staff, { name: fixed, category, price: "5000", pricing: "Fixed price" });
    await addService(staff, {
      name: startingAt,
      category,
      price: "12000",
      pricing: "Starting price (needs a quotation)",
    });

    const visitor = await open();
    await visitor.goto("/services");
    await expect(serviceCard(visitor, fixed)).toContainText("₱5,000.00");
    await expect(serviceCard(visitor, startingAt)).toContainText("Starts at ₱12,000.00");
    await serviceCard(visitor, fixed).click();
    await expect(visitor.getByRole("link", { name: "Book this service" })).toBeVisible();
    const startingAtUrl = await serviceUrl(visitor, startingAt);

    await row(staff, fixed).getByRole("button", { name: "Edit" }).click();
    await staff.getByLabel("Price (PHP)").fill("5500");
    await staff.getByRole("button", { name: "Save" }).click();
    await expect(row(staff, fixed)).toContainText("₱5,500.00");
    await row(staff, startingAt).getByRole("button", { name: "Deactivate" }).click();
    await expect(row(staff, startingAt)).toContainText("Inactive");

    await visitor.goto("/services");
    await expect(serviceCard(visitor, fixed)).toContainText("₱5,500.00");
    await expect(serviceCard(visitor, startingAt)).toHaveCount(0);
    await visitor.goto(startingAtUrl);
    await expect(visitor.getByText("Service not found")).toBeVisible();

    const categoryRow = staff
      .getByRole("row")
      .filter({ hasText: category })
      .filter({ hasNotText: fixed })
      .last();
    await categoryRow.getByRole("button", { name: "Deactivate" }).click();
    await expect(categoryRow).toContainText("Inactive");
    await visitor.goto("/services");
    await expect(serviceCard(visitor, fixed)).toHaveCount(0);
    await expect(visitor.getByLabel("Category").getByRole("option", { name: category })).toHaveCount(0);
    await categoryRow.getByRole("button", { name: "Activate" }).click();
    await expect(categoryRow).toContainText("Active");
    await visitor.reload();
    await expect(serviceCard(visitor, fixed)).toBeVisible();
  });

  test("a customer cannot open the manager's catalog page", async ({ open }) => {
    const page = await open(await createCustomer());
    await page.goto("/staff/catalog");
    await expect(page.getByText("You do not have access to this page.")).toBeVisible();
  });

  test("staff browse without booking links, while a visitor is asked to log in to book", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const name = `Studio Headshots ${Date.now()}`;
    await createService(manager, { name, price: "3500.00", category: "Portraits" });

    for (const account of [ADMIN, manager, employee]) {
      const page = await open(account);
      await page.goto("/services");
      await expect(page.getByRole("link", { name: "Send a custom request" })).toHaveCount(0);
      await serviceCard(page, name).click();
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await expect(page.getByRole("link", { name: "Book this service" })).toHaveCount(0);
    }

    const visitor = await open();
    await visitor.goto("/services");
    await expect(visitor.getByRole("link", { name: "Send a custom request" })).toBeVisible();
    await serviceCard(visitor, name).click();
    await visitor.getByRole("link", { name: "Book this service" }).click();
    await expect(visitor).toHaveURL(/\/login\?next=/);
  });
});

async function addCategory(page: Page, name: string): Promise<void> {
  await page.goto("/staff/catalog");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add category" }) });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Description").fill("Made by the browser tests");
  await form.getByRole("button", { name: "Add category" }).click();
  await expect(row(page, name)).toBeVisible();
}

async function addService(
  page: Page,
  service: { name: string; category: string; price: string; pricing: string },
): Promise<void> {
  await page.getByRole("button", { name: "New service" }).click();
  const form = page.locator("form").filter({ has: page.getByLabel("Pricing") });
  await form.getByLabel("Name").fill(service.name);
  await form.getByLabel("Category").selectOption({ label: service.category });
  await form.getByLabel("Price (PHP)").fill(service.price);
  await form.getByLabel("Pricing").selectOption({ label: service.pricing });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(row(page, service.name)).toBeVisible();
}

function serviceCard(page: Page, name: string) {
  return page.getByRole("link").filter({ has: page.getByRole("heading", { name }) });
}

async function serviceUrl(page: Page, name: string): Promise<string> {
  await page.goto("/services");
  const href = await serviceCard(page, name).getAttribute("href");
  return href ?? "";
}
