import { Api } from "./api.ts";
import { ADMIN, TARGETS, type Account, type Target } from "./env.ts";
import { tokenIn, waitForEmail } from "./outbox.ts";

// ACCOUNTS
// Each test makes the people it needs with fresh addresses, so tests never depend on one another. Accounts are
// made the way the app makes them: customers register and verify, managers are created by the admin, and
// employees come from a manager's request that the admin approves. Every new person sets a password from the
// emailed link.

export const PASSWORD = "Password123";

const RUN_ID = Date.now().toString(36);
let counter = 0;

export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}.${RUN_ID}.${counter}@example.com`;
}

export async function createCustomer(name = "Ella Garcia", target: Target = TARGETS.main): Promise<Account> {
  const account = { email: uniqueEmail("customer"), password: PASSWORD, name };
  await registerCustomer(account, target);
  await verifyEmail(account.email, target);
  return account;
}

export async function registerCustomer(account: Account, target: Target = TARGETS.main): Promise<void> {
  const visitor = await Api.visitor(target);
  await visitor.post("/auth/register", {
    email: account.email,
    password: account.password,
    fullName: account.name,
    phoneNumber: "09171234567",
    address: "Quezon City",
  });
}

export async function createManager(
  options: { withProfile?: boolean; name?: string } = {},
  target: Target = TARGETS.main,
): Promise<Account> {
  const name = options.name ?? "Maria Santos";
  const account = { email: uniqueEmail("manager"), password: PASSWORD, name };
  const admin = await Api.as(ADMIN, target);
  const employeeProfile = options.withProfile ? { fullName: name, jobTitle: "Studio Manager" } : null;
  await admin.post("/admin/managers", { email: account.email, employeeProfile });
  await setPasswordFromEmail(account, target);
  return account;
}

// The manager asks for the employee account and the admin approves it.
export async function createEmployee(
  manager: Account,
  name = "Paolo Reyes",
  target: Target = TARGETS.main,
): Promise<Account> {
  const account = { email: uniqueEmail("employee"), password: PASSWORD, name };
  const { requestId } = await (
    await Api.as(manager, target)
  ).post<{ requestId: number }>("/employee-requests", {
    fullName: name,
    email: account.email,
    phoneNumber: "09181234567",
    requestNote: "New photographer",
  });
  await (
    await Api.as(ADMIN, target)
  ).post(`/employee-requests/${requestId}/approve`, { jobTitle: "Photographer" });
  await setPasswordFromEmail(account, target);
  return account;
}

async function verifyEmail(email: string, target: Target): Promise<void> {
  const token = tokenIn(await waitForEmail(email, "Verify your email", { target }));
  await (await Api.visitor(target)).post("/auth/verify-email", { token });
}

async function setPasswordFromEmail(account: Account, target: Target): Promise<void> {
  const token = tokenIn(await waitForEmail(account.email, "Your staff account is ready", { target }));
  await (await Api.visitor(target)).post("/auth/reset-password", { token, password: account.password });
}
