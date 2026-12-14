import type { Page } from "@playwright/test";
import { createCustomer, createEmployee, createManager } from "../support/accounts.ts";
import { Api } from "../support/api.ts";
import { ADMIN } from "../support/env.ts";
import { answerDialogs, expect, idText, row, test } from "../support/fixtures.ts";
import { waitForEmail } from "../support/outbox.ts";
import { bookingStatus, card, invoiceFigure } from "../support/pages.ts";
import {
  completedDeal,
  confirmedDeal,
  createService,
  latestDeliveryId,
  nextEventDate,
  payOnline,
  submitZip,
  workJob,
  zipBytes,
} from "../support/studio.ts";

// Submitting a delivery, review, revision, release with and without the payment
// override, the customer's progress tracker, download and acknowledgement, and the download link lifetime.
test.describe("Deliveries", () => {
  test("an employee submits a zip, a rar is refused, and a link replaces the zip", async ({ open }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Prenup Session ${Date.now()}`,
      price: "15000.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await workJob(employee, deal.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);

    const page = await open(employee);
    await page.goto(`/staff/jobs/${deal.transactionId}`);
    const delivery = card(page, "Delivery");
    await chooseFile(page, "garcia-prenup.zip");
    await delivery.getByRole("button", { name: "Submit delivery" }).click();
    await expect(delivery.getByText("Delivery submitted for review.")).toBeVisible();
    await expect(jobHeader(page)).toContainText("READY FOR DELIVERY");
    await waitForEmail(manager.email, `Delivery for job #${deal.transactionId} is ready for review`);

    await chooseFile(page, "garcia-prenup.rar");
    await delivery.getByRole("button", { name: "Submit delivery" }).click();
    await expect(delivery.getByText("Deliveries must be one .zip file")).toBeVisible();

    await page.reload();
    await page.getByLabel("Or a link").fill("https://drive.example.com/garcia-prenup");
    await card(page, "Delivery").getByRole("button", { name: "Submit delivery" }).click();
    await expect(page.getByText("Delivery submitted for review.")).toBeVisible();
    const items = card(page, "Delivery").getByRole("listitem");
    await expect(items.filter({ hasText: "garcia-prenup.zip" })).toContainText("REPLACED");
    await expect(items.filter({ hasText: "drive.example.com" })).toContainText("SUBMITTED");
  });

  test("a manager downloads, asks for a revision, cancels and then gives an override reason", async ({
    open,
  }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer(`Carlo Mendoza ${Date.now()}`);
    const serviceId = await createService(manager, {
      name: `Family Portrait ${Date.now()}`,
      price: "6500.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    await workJob(employee, deal.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
    await submitZip(employee, deal.transactionId, "mendoza-family.zip");

    const page = await open(manager);
    await page.goto("/staff/deliveries");
    await row(page, idText(deal.transactionId)).getByRole("link", { name: "Review" }).click();
    await expect(page).toHaveURL(new RegExp(`/staff/jobs/${deal.transactionId}$`));
    const item = card(page, "Delivery").getByRole("listitem").first();
    const download = page.waitForEvent("download");
    await item.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe("mendoza-family.zip");

    answerDialogs(page, "Please brighten the indoor photos");
    await item.getByRole("button", { name: "Ask for revision" }).click();
    await expect(item).toContainText("REVISION REQUESTED");
    const revision = await waitForEmail(employee.email, `Revision requested for job #${deal.transactionId}`);
    expect(revision.text).toContain("Please brighten the indoor photos");

    await submitZip(employee, deal.transactionId, "mendoza-family-v2.zip");
    await page.reload();
    const latest = card(page, "Delivery").getByRole("listitem").filter({ hasText: "mendoza-family-v2.zip" });
    answerDialogs(page, null);
    await latest.getByRole("button", { name: "Release with override" }).click();
    await expect(latest).toContainText("SUBMITTED");
    answerDialogs(page, "Customer pays the balance on the day of the album pick-up");
    await latest.getByRole("button", { name: "Release with override" }).click();
    await expect(latest).toContainText("RELEASED");
    await expect(jobHeader(page)).toContainText("COMPLETED");

    const customerPage = await open(customer);
    await customerPage.goto(`/bookings/${deal.bookingId}`);
    await expect(bookingStatus(customerPage, deal.bookingId)).toContainText("COMPLETED");
    await customerPage.goto(`/invoices/${deal.invoiceId}`);
    await expect(invoiceFigure(customerPage, "Balance due")).toHaveText("₱4,550.00");
  });

  test("a paid job releases without a reason, and the customer downloads and acknowledges", async ({
    open,
  }) => {
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Graduation Portrait ${Date.now()}`,
      price: "3500.00",
    });
    const deal = await confirmedDeal(manager, customer, { serviceId, date: nextEventDate() });
    const customerPage = await open(customer);
    await customerPage.goto(`/bookings/${deal.bookingId}`);
    await expect(currentStep(customerPage)).toContainText("Booked");
    await workJob(employee, deal.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
    await submitZip(employee, deal.transactionId, "graduation.zip");
    await payOnline(customer, deal.invoiceId, "balance");
    await customerPage.reload();
    await expect(currentStep(customerPage)).toContainText("Final quality check");

    const page = await open(manager);
    await page.goto(`/staff/jobs/${deal.transactionId}`);
    const item = card(page, "Delivery").getByRole("listitem").first();
    await item.getByRole("button", { name: "Release to customer" }).click();
    await expect(item).toContainText("RELEASED");
    await waitForEmail(customer.email, `Your photos for booking #${deal.bookingId} are ready`);

    await customerPage.reload();
    await expect(currentStep(customerPage)).toHaveCount(0);
    await expect(card(customerPage, "Progress")).toContainText("Delivered (done)");
    const photos = card(customerPage, "Your photos");
    const download = customerPage.waitForEvent("download");
    await photos.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe("graduation.zip");
    await photos.getByRole("button", { name: "I received them" }).click();
    await expect(photos).toContainText("ACKNOWLEDGED");
    await expect(photos.getByRole("button", { name: "I received them" })).toHaveCount(0);
  });

  test("a download link stops working after DOWNLOAD_LINK_EXPIRY_MINUTES", async ({ open }) => {
    test.setTimeout(150_000);
    const manager = await createManager();
    const employee = await createEmployee(manager);
    const customer = await createCustomer();
    const serviceId = await createService(manager, {
      name: `Product Shoot ${Date.now()}`,
      price: "12000.00",
    });
    const deal = await completedDeal(manager, employee, customer, { serviceId, date: nextEventDate() });
    const deliveryId = await latestDeliveryId(manager, deal.transactionId);
    const admin = await Api.as(ADMIN);
    await admin.put("/admin/settings/DOWNLOAD_LINK_EXPIRY_MINUTES", { value: "1" });
    let url: string;
    try {
      ({ url } = await (await Api.as(customer)).get<{ url: string }>(`/deliveries/${deliveryId}/download`));
    } finally {
      await admin.put("/admin/settings/DOWNLOAD_LINK_EXPIRY_MINUTES", { value: "60" });
    }

    const page = await open(customer);
    const fresh = await page.request.get(url);
    expect(fresh.status()).toBe(200);
    await page.waitForTimeout(65_000);
    await page.goto(url);
    await expect(page.getByText("This link is not valid or has expired")).toBeVisible();
  });
});

async function chooseFile(page: Page, name: string): Promise<void> {
  await page.getByLabel(".zip file").setInputFiles({ name, mimeType: "application/zip", buffer: zipBytes() });
}

// The job card header: the job title beside its status badge.
function jobHeader(page: Page) {
  return page.getByRole("heading", { level: 2 }).first().locator("xpath=..");
}

// The step of the customer's progress tracker that the job is on now.
function currentStep(page: Page) {
  return card(page, "Progress").locator('[aria-current="step"]');
}
