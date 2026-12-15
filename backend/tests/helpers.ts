import { toCentavos } from "../src/lib/money.ts";
import { buildSignedPaidEvent } from "../src/modules/payments/webhook-event.ts";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { createApp } from "../src/app.ts";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne, queryRows } from "../src/db/query.ts";
import { testOutbox } from "../src/lib/email/console-driver.ts";
import type { EmailMessage } from "../src/lib/email/types.ts";
import { hashPassword } from "../src/lib/passwords.ts";
import { insertCustomer, insertEmployee, insertUser } from "../src/modules/accounts/repo.ts";

// TEST HELPERS
// Fixtures are written straight to the test database, so each test sets up only what it needs.

export type Agent = InstanceType<typeof TestAgent>;
export const TEST_PASSWORD = "Password123";

const app = createApp();

export function newAgent(): Agent {
  return request.agent(app);
}

export function api() {
  return request(app);
}

let emailCounter = 0;

export function uniqueEmail(prefix: string): string {
  emailCounter += 1;
  return `${prefix}-${Date.now()}-${emailCounter}@example.com`;
}

export interface CreatedUser {
  userId: number;
  email: string;
  customerId: number | null;
  employeeId: number | null;
}

export interface UserOptions {
  email?: string;
  verified?: boolean;
  active?: boolean;
  withEmployeeProfile?: boolean;
}

export async function createUser(role: string, options: UserOptions = {}): Promise<CreatedUser> {
  const email = options.email ?? uniqueEmail(role.toLowerCase());
  const userId = await insertUser(getPool(), role, email, await hashPassword(TEST_PASSWORD), null);
  await execute(
    getPool(),
    "UPDATE USER_ACCOUNTS SET EmailVerifiedAt = IF(?, NOW(), NULL), IsActive = ? WHERE UserID = ?",
    [options.verified ?? true, options.active ?? true, userId],
  );
  const customerId =
    role === "CUSTOMER" ? await insertCustomer(getPool(), userId, "Test Customer", null, null) : null;
  const wantsEmployee = role === "EMPLOYEE" || options.withEmployeeProfile === true;
  const employeeId = wantsEmployee
    ? await insertEmployee(getPool(), {
        userId,
        fullName: `Test ${role}`,
        phoneNumber: null,
        jobTitle: null,
        hiredAt: null,
      })
    : null;
  return { userId, email, customerId, employeeId };
}

export async function loginAs(user: { email: string }, password = TEST_PASSWORD): Promise<Agent> {
  const agent = newAgent();
  const response = await agent.post("/api/auth/login").send({ email: user.email, password });
  if (response.status !== 200)
    throw new Error(`Login failed: ${response.status} ${JSON.stringify(response.body)}`);
  return agent;
}

export async function createAndLogin(
  role: string,
  options: UserOptions = {},
): Promise<CreatedUser & { agent: Agent }> {
  const user = await createUser(role, options);
  return { ...user, agent: await loginAs(user) };
}

export function lastTokenSentTo(email: string): string {
  const message = [...testOutbox].reverse().find((item) => item.to === email);
  const token = message?.text.match(/token=([A-Za-z0-9_\-%]+)/)?.[1];
  if (!token) throw new Error(`No emailed token for ${email}`);
  return decodeURIComponent(token);
}

export function lastEmailSentTo(email: string): EmailMessage {
  const message = [...testOutbox].reverse().find((item) => item.to === email);
  if (!message) throw new Error(`No email sent to ${email}`);
  return message;
}

export function emailsSentTo(email: string): number {
  return testOutbox.filter((item) => item.to === email).length;
}

export interface AuditRow {
  LogID: number;
  UserID: number | null;
  EntityName: string;
  RecordID: number | null;
  ActionType: string;
  Reason: string | null;
  NewValues: unknown;
}

export async function auditRows(
  entityName: string,
  actionType: string,
  recordId?: number,
): Promise<AuditRow[]> {
  return queryRows<AuditRow>(
    getPool(),
    `SELECT * FROM AUDIT_LOGS WHERE EntityName = ? AND ActionType = ? AND (? IS NULL OR RecordID = ?) ORDER BY LogID`,
    [entityName, actionType, recordId ?? null, recordId ?? null],
  );
}

export async function countRows(sql: string, params: (string | number | null)[] = []): Promise<number> {
  const row = await queryOne<{ total: number }>(getPool(), sql, params);
  return Number(row?.total ?? 0);
}

export interface CreatedService {
  categoryId: number;
  serviceId: number;
}

let catalogCounter = 0;

export async function createService(
  options: {
    price?: string;
    pricingType?: "FIXED" | "STARTING_AT";
    active?: boolean;
    categoryActive?: boolean;
  } = {},
): Promise<CreatedService> {
  catalogCounter += 1;
  const category = await execute(
    getPool(),
    "INSERT INTO SERVICE_CATEGORIES (CategoryName, IsActive) VALUES (?, ?)",
    [`Category ${Date.now()}-${catalogCounter}`, options.categoryActive ?? true],
  );
  const service = await execute(
    getPool(),
    `INSERT INTO SERVICES (CategoryID, ServiceName, Description, BasePrice, PricingType, IsActive)
     VALUES (?, ?, 'Two hours of coverage', ?, ?, ?)`,
    [
      category.insertId,
      `Service ${catalogCounter}`,
      options.price ?? "5000.00",
      options.pricingType ?? "FIXED",
      options.active ?? true,
    ],
  );
  return { categoryId: category.insertId, serviceId: service.insertId };
}

// A calendar date some days after today in Asia/Manila, as event dates are compared there.
export function futureDate(days: number): string {
  const date = new Date(Date.now() + days * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(date);
}

export function bookingBody(serviceId: number | null, overrides: Record<string, unknown> = {}) {
  return {
    bookingType: serviceId === null ? "CUSTOM" : "CATALOG",
    serviceId,
    customRequestDescription: serviceId === null ? "Drone shots of a beach wedding" : null,
    eventType: "Wedding",
    eventDate: futureDate(30),
    preferredStartTime: "09:00",
    preferredEndTime: "13:00",
    eventLocation: "Tagaytay",
    participantCount: 80,
    ...overrides,
  };
}

export interface HistoryRow {
  PreviousStatus: string | null;
  NewStatus: string;
  ChangedByUserID: number | null;
}

// Checks that the history forms one unbroken chain that ends at the booking's current status.
export async function expectCompleteBookingHistory(bookingId: number): Promise<HistoryRow[]> {
  const rows = await queryRows<HistoryRow>(
    getPool(),
    "SELECT PreviousStatus, NewStatus, ChangedByUserID FROM BOOKING_STATUS_HISTORY WHERE BookingID = ? ORDER BY BookingStatusHistoryID",
    [bookingId],
  );
  const booking = await queryOne<{ BookingStatus: string }>(
    getPool(),
    "SELECT BookingStatus FROM BOOKINGS WHERE BookingID = ?",
    [bookingId],
  );
  const brokenAt = rows.findIndex(
    (row, index) => row.PreviousStatus !== (index === 0 ? null : rows[index - 1]?.NewStatus),
  );
  if (brokenAt !== -1) throw new Error(`Booking history breaks at row ${brokenAt}: ${JSON.stringify(rows)}`);
  if (rows.at(-1)?.NewStatus !== booking?.BookingStatus) {
    throw new Error(`History ends at ${rows.at(-1)?.NewStatus} but the booking is ${booking?.BookingStatus}`);
  }
  return rows;
}

export interface ApprovedBooking {
  customer: CreatedUser & { agent: Agent };
  manager: CreatedUser & { agent: Agent };
  bookingId: number;
  transactionId: number;
  invoiceId: number;
}

// A FIXED catalog booking that a manager approved, so it has a transaction and an invoice awaiting the deposit.
export async function createApprovedBooking(price = "10000.00", eventInDays = 30): Promise<ApprovedBooking> {
  const customer = await createAndLogin("CUSTOMER");
  const manager = await createAndLogin("MANAGER");
  const { serviceId } = await createService({ price, pricingType: "FIXED" });
  const created = await customer.agent
    .post("/api/bookings")
    .send(bookingBody(serviceId, { eventDate: futureDate(eventInDays) }));
  const bookingId = created.body.bookingId as number;
  const approved = await manager.agent.post(`/api/bookings/${bookingId}/approve`);
  if (approved.status !== 200) throw new Error(JSON.stringify(approved.body));
  const row = await queryOne<{ TransactionID: number; InvoiceID: number }>(
    getPool(),
    `SELECT t.TransactionID, i.InvoiceID FROM SERVICE_TRANSACTIONS t JOIN INVOICES i ON i.TransactionID = t.TransactionID
     WHERE t.BookingID = ?`,
    [bookingId],
  );
  return { customer, manager, bookingId, transactionId: row!.TransactionID, invoiceId: row!.InvoiceID };
}

export async function setSetting(key: string, value: string): Promise<void> {
  await execute(getPool(), "UPDATE SYSTEM_CONFIGURATIONS SET ConfigValue = ? WHERE ConfigKey = ?", [
    value,
    key,
  ]);
}

// Posts a PayMongo paid event for an online payment, signed with the test webhook secret.
export async function sendPaidWebhook(
  paymentId: number,
  overrides: { amountCentavos?: number; signature?: string } = {},
) {
  const payment = await queryOne<{ ProviderCheckoutID: string | null; PaymentAmount: string }>(
    getPool(),
    "SELECT ProviderCheckoutID, PaymentAmount FROM PAYMENTS WHERE PaymentID = ?",
    [paymentId],
  );
  const event = buildSignedPaidEvent(
    {
      checkoutSessionId: payment!.ProviderCheckoutID ?? "",
      paymentId,
      amountCentavos: overrides.amountCentavos ?? toCentavos(payment!.PaymentAmount),
    },
    "whsk_test_secret",
  );
  return api()
    .post("/api/webhooks/paymongo")
    .set("Content-Type", "application/json")
    .set("Paymongo-Signature", overrides.signature ?? event.signature)
    .send(event.body);
}

export interface WorkingJob extends ApprovedBooking {
  employee: CreatedUser & { agent: Agent };
  jobId: number;
}

// A booking whose deposit was paid online, claimed by a new employee and moved on to POST_PROCESSING.
export async function createJobInPostProcessing(price = "10000.00"): Promise<WorkingJob> {
  const booking = await createApprovedBooking(price);
  await payOnline(booking.customer.agent, booking.invoiceId, "deposit");
  const employee = await createAndLogin("EMPLOYEE");
  const jobId = booking.transactionId;
  await employee.agent.post(`/api/jobs/${jobId}/claim`);
  await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "IN_PROGRESS" });
  const done = await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "POST_PROCESSING" });
  if (done.status !== 200) throw new Error(JSON.stringify(done.body));
  return { ...booking, employee, jobId };
}

// Starts an online checkout for the customer and confirms it through a signed webhook.
export async function payOnline(
  agent: Agent,
  invoiceId: number,
  type: "deposit" | "balance",
): Promise<number> {
  const started = await agent.post(`/api/invoices/${invoiceId}/checkout`).send({ type });
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  await sendPaidWebhook(started.body.paymentId);
  return started.body.paymentId as number;
}
