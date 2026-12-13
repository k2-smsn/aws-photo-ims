import type { Page } from "@playwright/test";
import { uniqueEmail } from "../support/accounts.ts";
import { ADMIN, type Account } from "../support/env.ts";
import { answerDialogs, expect, row, test } from "../support/fixtures.ts";
import { waitForEmail } from "../support/outbox.ts";
import { card, invoiceFigure, timelineEntries } from "../support/pages.ts";
import { zipBytes } from "../support/studio.ts";

// One pass through the demo studio per role, on a database loaded by
// `seed:demo`. The steps build on one another (the manager answers the ticket Ella opens), so they run in order.
test.describe.configure({ mode: "serial" });

const DEMO_PASSWORD = "DemoPass123";
const demo = (handle: string, name: string): Account => ({
  email: `${handle}@demo.example.com`,
  password: DEMO_PASSWORD,
  name,
});
const ella = demo("ella.garcia", "Ella Garcia");
const carlo = demo("carlo.mendoza", "Carlo Mendoza");
const jose = demo("jose.ramos", "Jose Ramos");
const bea = demo("bea.villanueva", "Bea Villanueva");
const mark = demo("mark.lim", "Mark Lim");
const paolo = demo("paolo.reyes", "Paolo Reyes");
const ana = demo("ana.cruz", "Ana Cruz");
const maria = demo("maria.santos", "Maria Santos");
const ellaTicket = `Album sizes ${Date.now()}`;

test.describe("Full run with demo data, by role", () => {
  test("Ella sees her completed, rejected and editing bookings and asks a question", async ({ open }) => {
    const page = await open(ella);
    await page.goto("/account");
    await expect(row(page, "Wedding Full Day")).toContainText("COMPLETED");
    await expect(row(page, "Product Catalog Shoot")).toContainText("REJECTED");
    await expect(row(page, "Prenup Session")).toContainText("CONFIRMED");

    await openBooking(page, "Wedding Full Day");
    await expect(card(page, "Your feedback")).toContainText("★★★★★");
    await expect(card(page, "Your photos").getByRole("button", { name: "Open link" })).toBeVisible();
    await openBooking(page, "Prenup Session");
    await expect(page.getByRole("heading", { name: "Your photos" })).toHaveCount(0);
    await openBooking(page, "Product Catalog Shoot");
    await expect(timelineEntries(page).last()).toContainText("Both photographers are booked that day");

    await page.getByRole("link", { name: "Help" }).click();
    await page.getByLabel("Subject").fill(ellaTicket);
    await page.getByLabel("Message").fill("Which album sizes come with the wedding package?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("heading", { name: ellaTicket })).toBeVisible();
  });

  test("Carlo answers the proposed schedule, finds his support ticket and reads the bell", async ({
    open,
  }) => {
    const page = await open(carlo);
    await page.goto("/account");
    await openBooking(page, "Family Portrait", "SCHEDULE PROPOSED");
    await card(page, "New schedule proposed").getByRole("button", { name: "Accept" }).click();
    await expect(page.getByText("Schedule accepted.")).toBeVisible();

    await page.getByRole("link", { name: "Help" }).click();
    await expect(row(page, "Can we add a second photographer?")).toBeVisible();
    await page.getByRole("button", { name: /^Notifications, \d+ unread$/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Payment received" }).first()).toBeVisible();
  });

  test("Jose accepts the debut quotation and pays the invoice it creates", async ({ open }) => {
    const page = await open(jose);
    await page.goto("/account");
    await openBooking(page, "Debut Coverage");
    await card(page, "Your quotation").getByRole("button", { name: "Accept quotation" }).click();
    await expect(page.getByText("Quotation accepted.")).toBeVisible();
    await page.getByRole("link", { name: "View invoice" }).click();
    await expect(invoiceFigure(page, "Total")).toHaveText("₱28,500.00");
    await payThroughCheckout(page, /^Pay deposit/);
    await expect(invoiceFigure(page, "Paid")).toHaveText("₱8,550.00");
  });

  test("Bea cancels her cash ticket and pays online instead", async ({ open }) => {
    const page = await open(bea);
    await page.goto("/account");
    await openBooking(page, "Graduation Portrait");
    await page.getByRole("link", { name: "View invoice" }).click();
    const tickets = card(page, "Cash payment tickets");
    await tickets.getByRole("button", { name: "Cancel" }).click();
    await expect(tickets.getByRole("listitem")).toContainText("CANCELLED");
    await payThroughCheckout(page, /^Pay deposit/);
    await expect(invoiceFigure(page, "Paid")).toHaveText("₱1,050.00");
  });

  test("Mark has an expired booking and a cancelled one with a PHP 4,500.00 refund", async ({ open }) => {
    const page = await open(mark);
    await page.goto("/account");
    await expect(row(page, "Family Portrait")).toContainText("EXPIRED");
    await expect(row(page, "Prenup Session")).toContainText("CANCELLED");
    await openBooking(page, "Prenup Session");
    await page.getByRole("link", { name: "View invoice" }).click();
    await expect(invoiceFigure(page, "Refunded")).toHaveText("₱4,500.00");
  });

  test("Paolo sees his jobs, claims Liza's product shoot and releases it again", async ({ open }) => {
    const page = await open(paolo);
    await page.goto("/staff/jobs/mine");
    await expect(row(page, "Family Portrait").filter({ hasText: "IN PROGRESS" })).toBeVisible();
    await expect(row(page, "Product Catalog Shoot").filter({ hasText: "READY FOR DELIVERY" })).toBeVisible();

    await page.getByRole("link", { name: "Job pool" }).click();
    const pooled = row(page, "Product Catalog Shoot");
    await pooled.getByRole("button", { name: "Claim" }).click();
    await expect(page.getByText(/You claimed job #\d+\./)).toBeVisible();
    await page.getByRole("link", { name: "My jobs" }).click();
    await row(page, "Product Catalog Shoot").filter({ hasText: "CLAIMED" }).getByRole("link").click();
    answerDialogs(page, "Double-booked with a family session");
    await page.getByRole("button", { name: "Release job" }).click();
    await expect(page.getByText("Job released to the pool.")).toBeVisible();
  });

  test("Ana submits a zip for the prenup in post-processing", async ({ open }) => {
    const page = await open(ana);
    await page.goto("/staff/jobs/mine");
    await row(page, "Prenup Session").filter({ hasText: "POST PROCESSING" }).getByRole("link").click();
    await page
      .getByLabel(".zip file")
      .setInputFiles({ name: "garcia-prenup.zip", mimeType: "application/zip", buffer: zipBytes() });
    await page.getByRole("button", { name: "Submit delivery" }).click();
    await expect(page.getByText("Delivery submitted for review.")).toBeVisible();
  });

  test("Maria checks the dashboard, releases with an override and reviews the queues", async ({ open }) => {
    const page = await open(maria);
    await page.goto("/staff/dashboard");
    const bars = page.getByRole("list", { name: "Net revenue by month" }).getByRole("listitem");
    await expect(bars.nth(3)).toBeVisible();

    await page.getByRole("link", { name: "Deliveries" }).click();
    await row(page, "Product Catalog Shoot").getByRole("link", { name: "Review" }).click();
    const delivery = card(page, "Delivery").getByRole("listitem").first();
    answerDialogs(page, "Customer pays the balance at the album pick-up");
    await delivery.getByRole("button", { name: "Release with override" }).click();
    await expect(delivery).toContainText("RELEASED");

    await page.getByRole("link", { name: "Support" }).click();
    await expect(row(page, ellaTicket)).toContainText("OPEN");
    await page.getByRole("link", { name: "Cash tickets" }).click();
    await page.getByRole("combobox").selectOption("CANCELLED");
    await expect(row(page, "Bea Villanueva")).toContainText("CANCELLED");
    await page.getByRole("link", { name: "Feedback" }).click();
    await expect(page.getByRole("row")).toHaveCount(4);

    await page.getByRole("link", { name: "Audit log" }).click();
    await filterAudit(page, "REFUNDS", "REFUND");
    await expect(row(page, "REFUND").first()).toBeVisible();
    await filterAudit(page, "DELIVERIES", "DELIVERY_OVERRIDE");
    await expect(row(page, "Customer pays the balance at the album pick-up")).toBeVisible();
  });

  test("the admin creates a staff account, changes the deposit percent and sees logins", async ({
    open,
    site,
  }) => {
    const page = await open(ADMIN);
    await page.goto("/admin/accounts");
    const email = uniqueEmail("staff");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByRole("button", { name: "Create manager" }).click();
    await expect(
      page.getByText(`Manager created. A set-password link was emailed to ${email}.`),
    ).toBeVisible();
    await waitForEmail(email, "Your staff account is ready", { target: site });

    await page.getByRole("link", { name: "Settings" }).click();
    const deposit = row(page, "DEPOSIT_PERCENTAGE");
    for (const value of ["40", "30"]) {
      await deposit.getByRole("textbox").fill(value);
      await deposit.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("DEPOSIT_PERCENTAGE saved.")).toBeVisible();
    }

    await page.getByRole("link", { name: "Audit log" }).click();
    await filterAudit(page, "USER_ACCOUNTS", "LOGIN");
    await expect(row(page, "maria.santos@demo.example.com").first()).toBeVisible();
  });

  test("every role logs out, and a customer cannot open the staff dashboard", async ({ open }) => {
    for (const account of [ella, paolo, maria, ADMIN]) {
      const page = await open(account);
      await page.goto("/");
      await page.getByRole("button", { name: "Log out" }).click();
      await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
    }
    const page = await open(carlo);
    await page.goto("/staff/dashboard");
    await expect(page.getByText("You do not have access to this page.")).toBeVisible();
  });
});

// Opens a booking from My account by its service name, and by status when the customer has several.
async function openBooking(page: Page, service: string, status?: string): Promise<void> {
  await page.goto("/account");
  const found = status ? row(page, service).filter({ hasText: status }) : row(page, service);
  await found.first().getByRole("link", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: /Booking #\d+/ })).toBeVisible();
}

async function payThroughCheckout(page: Page, button: RegExp): Promise<void> {
  await page.getByRole("button", { name: button }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByText(/Payment of ₱.+ received\. Thank you!/)).toBeVisible();
  await page.getByRole("link", { name: "Back to the invoice" }).click();
}

async function filterAudit(page: Page, table: string, action: string): Promise<void> {
  await page.getByLabel("Table").fill(table);
  await page.getByLabel("Action").fill(action);
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText(/\d+ records/)).toBeVisible();
}
