import type { Page } from "@playwright/test";
import {
  createCustomer,
  createManager,
  PASSWORD,
  registerCustomer,
  uniqueEmail,
} from "../support/accounts.ts";
import { ADMIN } from "../support/env.ts";
import { answerDialogs, expect, row, test } from "../support/fixtures.ts";
import { linkIn, waitForEmail } from "../support/outbox.ts";

// Registration, verification, login, profile, password reset, staff accounts,
// employee requests, deactivation, roles, settings and the login limit.
test.describe("Accounts and access", () => {
  test("a visitor registers, is refused before verifying, verifies once and lands on My account", async ({
    open,
  }) => {
    const email = uniqueEmail("register");
    const page = await open();
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Ella Garcia");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    const link = linkIn(await waitForEmail(email, "Verify your email"));

    await logInWithForm(page, email, PASSWORD);
    await expect(page.getByText("Please verify your email address before logging in")).toBeVisible();
    await expect(page.getByRole("link", { name: "Send me a new verification link" })).toBeVisible();

    await page.goto(link);
    await expect(page.getByText("Your email is verified.")).toBeVisible();
    await page.goto(link);
    await expect(page.getByText("This link is invalid, expired or already used")).toBeVisible();

    await logInWithForm(page, email, PASSWORD);
    await expect(page.getByRole("heading", { name: "Welcome, Ella Garcia" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ella Garcia" })).toBeVisible();
    await expect(menuLinks(page)).toHaveText(["Services", "My account", "Help"]);
  });

  test("a customer edits the profile, changes the password and resets a forgotten one", async ({ open }) => {
    const customer = await createCustomer("Carlo Mendoza");
    const page = await open();
    await logInWithForm(page, customer.email, customer.password);
    await expect(page.getByRole("heading", { name: "Welcome, Carlo Mendoza" })).toBeVisible();
    await page.goto("/profile");
    await page.getByLabel("Phone number").fill("09995550000");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.getByLabel("Current password").fill(customer.password);
    await page.getByLabel("New password").fill("Changed12345");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Password changed.")).toBeVisible();
    await logOut(page);
    await logInWithForm(page, customer.email, "Changed12345");
    await expect(page.getByRole("heading", { name: "Welcome, Carlo Mendoza" })).toBeVisible();

    await logOut(page);
    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await page.getByLabel("Email").fill(customer.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByText("If the email belongs to an account, a reset link is on its way."),
    ).toBeVisible();
    await page.goto(linkIn(await waitForEmail(customer.email, "Reset your password")));
    await page.getByLabel("New password").fill("Reset123456");
    await page.getByLabel("Repeat the password").fill("Reset123456");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
    await logInWithForm(page, customer.email, "Reset123456");
    await expect(page.getByRole("heading", { name: "Welcome, Carlo Mendoza" })).toBeVisible();
  });

  test("a customer cannot open the admin pages", async ({ open }) => {
    const page = await open(await createCustomer());
    await page.goto("/admin/accounts");
    await expect(page.getByText("You do not have access to this page.")).toBeVisible();
  });

  test("after logging in, each account goes back only to a page it may open", async ({ open }) => {
    const manager = await createManager();
    const customer = await createCustomer();
    const page = await open();

    await page.goto("/staff/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fstaff%2Fdashboard$/);
    await logInWithForm(page, customer.email, customer.password);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByText("You do not have access to this page.")).toHaveCount(0);

    await logOut(page);
    await page.goto("/login?next=%2Fstaff%2Fdashboard");
    await logInWithForm(page, manager.email, manager.password);
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

    await logOut(page);
    await page.goto("/login?next=%2F%2Fexample.com");
    await logInWithForm(page, customer.email, customer.password);
    await expect(page).toHaveURL(/\/account$/);
  });

  test("the admin creates a manager, who requests employees that the admin approves or rejects", async ({
    open,
  }) => {
    const admin = await open();
    await logInWithForm(admin, ADMIN.email, ADMIN.password);
    await expect(admin.getByRole("heading", { name: "Accounts" })).toBeVisible();

    const managerEmail = uniqueEmail("manager");
    await admin.getByLabel("Email", { exact: true }).fill(managerEmail);
    await admin.getByLabel("Also give an employee profile").check();
    await admin.getByLabel("Full name").fill("Maria Santos");
    await admin.getByLabel("Job title").fill("Studio Manager");
    await admin.getByRole("button", { name: "Create manager" }).click();
    await expect(
      admin.getByText(`Manager created. A set-password link was emailed to ${managerEmail}.`),
    ).toBeVisible();

    const manager = await open();
    await setPasswordFromLink(
      manager,
      linkIn(await waitForEmail(managerEmail, "Your staff account is ready")),
    );
    await logInWithForm(manager, managerEmail, PASSWORD);
    await expect(manager.getByRole("heading", { name: "Dashboard" })).toBeVisible();

    await manager.getByRole("link", { name: "Request employee" }).click();
    const kept = uniqueEmail("employee");
    const cancelled = uniqueEmail("employee");
    const rejected = uniqueEmail("employee");
    await requestEmployee(manager, "Paolo Reyes", kept);
    await requestEmployee(manager, "Ana Cruz", cancelled);
    await requestEmployee(manager, "Jun Dela Cruz", rejected);
    answerDialogs(manager, true);
    await row(manager, cancelled).getByRole("button", { name: "Cancel" }).click();
    await expect(row(manager, cancelled).getByText("CANCELLED")).toBeVisible();

    await admin.getByRole("link", { name: "Employee requests" }).click();
    answerDialogs(admin, "Photographer");
    await row(admin, kept).getByRole("button", { name: "Approve" }).click();
    await expect(row(admin, kept)).toHaveCount(0);
    answerDialogs(admin, "No budget for a third photographer");
    await row(admin, rejected).getByRole("button", { name: "Reject" }).click();
    await expect(row(admin, rejected)).toHaveCount(0);
    await manager.reload();
    await expect(row(manager, rejected).getByText("No budget for a third photographer")).toBeVisible();

    const employee = await open();
    await setPasswordFromLink(employee, linkIn(await waitForEmail(kept, "Your staff account is ready")));
    await logInWithForm(employee, kept, PASSWORD);
    await expect(employee.getByRole("heading", { name: "Job pool" })).toBeVisible();
    await expect(menuLinks(employee)).toContainText(["Job pool", "My jobs"]);
  });

  test("a deactivated customer is logged out and refused until reactivated", async ({ open }) => {
    const customer = await createCustomer("Bea Villanueva");
    const customerPage = await open(customer);
    await customerPage.goto("/account");
    await expect(customerPage.getByRole("heading", { name: "Welcome, Bea Villanueva" })).toBeVisible();

    const admin = await open(ADMIN);
    await findAccount(admin, customer.email);
    answerDialogs(admin, "Chargeback dispute");
    await row(admin, customer.email).getByRole("button", { name: "Deactivate" }).click();
    await expect(row(admin, customer.email).getByText("Inactive")).toBeVisible();

    await customerPage.reload();
    await expect(customerPage).toHaveURL(/\/login/);
    await logInWithForm(customerPage, customer.email, customer.password);
    await expect(customerPage.getByText("This account is deactivated")).toBeVisible();

    await row(admin, customer.email).getByRole("button", { name: "Activate" }).click();
    await expect(row(admin, customer.email).getByText("Active", { exact: true })).toBeVisible();
    await logInWithForm(customerPage, customer.email, customer.password);
    await expect(customerPage.getByRole("heading", { name: "Welcome, Bea Villanueva" })).toBeVisible();
  });

  test("the admin grants and removes a permission, but ADMIN keeps role.manage", async ({ open }) => {
    const admin = await open(ADMIN);
    await admin.goto("/admin/roles");
    const employeeCard = admin
      .locator("div")
      .filter({ has: admin.getByRole("heading", { name: "EMPLOYEE", exact: true }) })
      .last();
    await employeeCard.getByRole("combobox").selectOption("report.view");
    await employeeCard.getByRole("button", { name: "Add" }).click();
    const granted = employeeCard.getByRole("listitem").filter({ hasText: "report.view" });
    await expect(granted).toBeVisible();
    answerDialogs(admin, true);
    await granted.getByRole("button", { name: "Remove" }).click();
    await expect(granted).toHaveCount(0);

    const adminCard = admin
      .locator("div")
      .filter({ has: admin.getByRole("heading", { name: "ADMIN", exact: true }) })
      .last();
    answerDialogs(admin, true);
    await adminCard
      .getByRole("listitem")
      .filter({ hasText: "role.manage" })
      .getByRole("button", { name: "Remove" })
      .click();
    await expect(admin.getByText("The ADMIN role must keep this permission")).toBeVisible();
  });

  test("the deposit percent refuses 150 and saves 30", async ({ open }) => {
    const admin = await open(ADMIN);
    await admin.goto("/admin/settings");
    const deposit = row(admin, "DEPOSIT_PERCENTAGE");
    await deposit.getByRole("textbox").fill("150");
    await deposit.getByRole("button", { name: "Save" }).click();
    await expect(admin.getByText("Use a number from 0 to 100")).toBeVisible();
    await deposit.getByRole("textbox").fill("30");
    await deposit.getByRole("button", { name: "Save" }).click();
    await expect(admin.getByText("DEPOSIT_PERCENTAGE saved.")).toBeVisible();
  });

  test("the eleventh wrong password in a row is told to wait", async ({ open }) => {
    const account = { email: uniqueEmail("limited"), password: PASSWORD, name: "Liza Tan" };
    await registerCustomer(account);
    const page = await open();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await logInWithForm(page, account.email, "WrongPassword1");
      await expect(page.getByText(/not correct|verify your email/)).toBeVisible();
    }
    await logInWithForm(page, account.email, "WrongPassword1");
    await expect(page.getByText("Too many attempts. Please wait a few minutes and try again.")).toBeVisible();
  });

  test("a form with missing fields names them, focuses the first, and a password can be shown", async ({
    open,
  }) => {
    const page = await open();
    await page.goto("/register");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Please check these fields: Full name, Email, Password.",
    );
    await expect(page.getByLabel("Full name")).toBeFocused();
    await expect(page.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");

    await page.getByLabel("Full name").fill("Ella Garcia");
    await expect(page.getByLabel("Full name")).not.toHaveAttribute("aria-invalid");
    const password = page.getByLabel("Password");
    await password.fill("short");
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");

    await page.getByLabel("Email").fill(uniqueEmail("short"));
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert")).toContainText("Please check this field: Password.");
    await expect(password).toBeFocused();
  });

  test("the admin gives a manager an employee profile from the accounts list", async ({ open }) => {
    const manager = await createManager({ name: "Lea Bautista" });
    const admin = await open(ADMIN);
    await findAccount(admin, manager.email);
    await row(admin, manager.email).getByRole("button", { name: "Add employee profile" }).click();
    const save = admin.getByRole("button", { name: "Save profile" });
    await save.click();
    await expect(admin.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");
    await admin.getByLabel("Full name").fill("Lea Bautista");
    await admin.getByLabel("Job title (optional)").fill("Second Shooter");
    await save.click();
    await expect(admin.getByText(`Employee profile for ${manager.email}`)).toHaveCount(0);
    await expect(row(admin, manager.email)).toContainText("Employee profile active");
    await expect(row(admin, manager.email).getByRole("button", { name: "Add employee profile" })).toHaveCount(
      0,
    );
  });
});

async function logInWithForm(page: Page, email: string, password: string): Promise<void> {
  if (new URL(page.url()).pathname !== "/login") await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

async function logOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
}

function menuLinks(page: Page) {
  return page.locator("header nav > div").last().getByRole("link");
}

async function setPasswordFromLink(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByLabel("Repeat the password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
}

async function requestEmployee(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(row(page, email)).toBeVisible();
}

async function findAccount(page: Page, email: string): Promise<void> {
  await page.goto("/admin/accounts");
  await page.getByLabel("Search").fill(email);
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(row(page, email)).toBeVisible();
}
