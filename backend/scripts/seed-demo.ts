import { resolve } from "node:path";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { createApp } from "../src/app.ts";
import { getConfig, loadEnvFile } from "../src/config/env.ts";
import { closePool, getPool } from "../src/db/pool.ts";
import { execute, queryOne } from "../src/db/query.ts";
import { runAllJobs } from "../src/jobs/scheduler.ts";
import { usesFakePaymongo } from "../src/lib/paymongo.ts";
import { hashPassword } from "../src/lib/passwords.ts";
import { insertCustomer, insertEmployee, insertUser } from "../src/modules/accounts/repo.ts";

// `npm run seed:demo` fills a development database with a small photography studio: a manager, two
// photographers, six customers, a catalog, and bookings in every status with payments, a delivery, feedback, a
// cancellation with its refund, a cash ticket and a support ticket. Accounts are written directly, and everything
// after that goes through the real API, so every history row, invoice and audit record is the one the app writes.
// The three finished deals are then moved 30, 60 and 90 days back so the dashboard shows several months.
export async function main(): Promise<void> {
  loadEnvFile(resolve(process.cwd(), ".env"));
  refuseUnsafeTarget();
  await refuseSecondRun();
  const studio = await createStaff();
  const customers = await createCustomers();
  const catalog = await createCatalog(studio.manager);
  const finished = await createFinishedDeals(studio, customers, catalog);
  await createOpenDeals(studio, customers, catalog);
  await spreadOverPastMonths(finished);
  printAccounts();
  await closePool();
}

type Agent = InstanceType<typeof TestAgent>;
const DEMO_PASSWORD = "DemoPass123";
const DOMAIN = "demo.example.com";
let app: ReturnType<typeof createApp> | undefined;

interface Studio {
  manager: Agent;
  paolo: Agent;
  ana: Agent;
}

interface Catalog {
  wedding: number;
  prenup: number;
  family: number;
  graduation: number;
  debut: number;
  product: number;
}

type Customers = Record<"ella" | "carlo" | "bea" | "jose" | "liza" | "mark", Agent>;

function refuseUnsafeTarget(): void {
  if (getConfig().NODE_ENV === "production") throw new Error("seed:demo is disabled in production");
  if (!usesFakePaymongo())
    throw new Error("seed:demo needs the fake PayMongo driver: leave PAYMONGO_SECRET_KEY empty");
}

async function refuseSecondRun(): Promise<void> {
  const existing = await queryOne(getPool(), "SELECT UserID FROM USER_ACCOUNTS WHERE Email LIKE ? LIMIT 1", [
    `%@${DOMAIN}`,
  ]);
  if (existing) throw new Error("Demo data is already loaded; run `npm run db:reset` first for a fresh copy");
}

// PEOPLE
async function createStaff(): Promise<Studio> {
  const manager = await createAccount("MANAGER", "maria.santos", "Maria Santos", "Studio Manager");
  const paolo = await createAccount("EMPLOYEE", "paolo.reyes", "Paolo Reyes", "Lead Photographer");
  const ana = await createAccount("EMPLOYEE", "ana.cruz", "Ana Cruz", "Photographer and Editor");
  return { manager, paolo, ana };
}

async function createCustomers(): Promise<Customers> {
  return {
    ella: await createAccount("CUSTOMER", "ella.garcia", "Ella Garcia", "Quezon City"),
    carlo: await createAccount("CUSTOMER", "carlo.mendoza", "Carlo Mendoza", "Makati"),
    bea: await createAccount("CUSTOMER", "bea.villanueva", "Bea Villanueva", "Pasig"),
    jose: await createAccount("CUSTOMER", "jose.ramos", "Jose Ramos", "Antipolo"),
    liza: await createAccount("CUSTOMER", "liza.tan", "Liza Tan", "Mandaluyong"),
    mark: await createAccount("CUSTOMER", "mark.lim", "Mark Lim", "Taguig"),
  };
}

// Customers get their city as the address; staff get it as their job title.
async function createAccount(role: string, handle: string, fullName: string, detail: string): Promise<Agent> {
  const email = `${handle}@${DOMAIN}`;
  const userId = await insertUser(getPool(), role, email, await hashPassword(DEMO_PASSWORD), null);
  await execute(getPool(), "UPDATE USER_ACCOUNTS SET EmailVerifiedAt = NOW() WHERE UserID = ?", [userId]);
  if (role === "CUSTOMER") await insertCustomer(getPool(), userId, fullName, "09171234567", detail);
  else
    await insertEmployee(getPool(), {
      userId,
      fullName,
      phoneNumber: "09181234567",
      jobTitle: detail,
      hiredAt: null,
    });
  return login(email);
}

async function login(email: string): Promise<Agent> {
  app ??= createApp();
  const agent = request.agent(app);
  await expectOk(agent.post("/api/auth/login").send({ email, password: DEMO_PASSWORD }));
  return agent;
}

// CATALOG
// Each service is booked for the occasion it is made for, so a wedding booking reads "Wedding" and a product shoot
// "Product shoot". `bookingBody` looks the occasion up here.
const eventTypeByService = new Map<number, string>();

async function createCatalog(manager: Agent): Promise<Catalog> {
  const categories = await categoryIds();
  const add = async (
    eventType: string,
    categoryId: number,
    serviceName: string,
    basePrice: string,
    pricingType: string,
    description: string,
  ) => {
    const { serviceId } = await expectOk(
      manager.post("/api/services").send({ categoryId, serviceName, basePrice, pricingType, description }),
    );
    eventTypeByService.set(serviceId as number, eventType);
    return serviceId as number;
  };
  return {
    wedding: await add(
      "Wedding",
      category(categories, "Events"),
      "Wedding Full Day",
      "45000.00",
      "FIXED",
      "Preparation, ceremony and reception, two photographers",
    ),
    prenup: await add(
      "Prenup",
      category(categories, "Events"),
      "Prenup Session",
      "15000.00",
      "FIXED",
      "Three hours at one location, 60 edited photos",
    ),
    debut: await add(
      "Debut",
      category(categories, "Events"),
      "Debut Coverage",
      "20000.00",
      "STARTING_AT",
      "Price depends on hours and add-ons",
    ),
    family: await add(
      "Family event",
      category(categories, "Portraits"),
      "Family Portrait",
      "6500.00",
      "FIXED",
      "One hour in studio or at home, 25 edited photos",
    ),
    graduation: await add(
      "Graduation",
      category(categories, "Portraits"),
      "Graduation Portrait",
      "3500.00",
      "FIXED",
      "Thirty minutes in studio, 10 edited photos",
    ),
    product: await add(
      "Product shoot",
      category(categories, "Products"),
      "Product Catalog Shoot",
      "12000.00",
      "FIXED",
      "Up to 20 products on white background",
    ),
  };
}

function category(categories: Record<string, number>, name: string): number {
  const id = categories[name];
  if (id === undefined) throw new Error(`Category ${name} is missing from seed.sql`);
  return id;
}

async function categoryIds(): Promise<Record<string, number>> {
  const rows = await getPool().query("SELECT CategoryID, CategoryName FROM SERVICE_CATEGORIES");
  const list = rows[0] as { CategoryID: number; CategoryName: string }[];
  return Object.fromEntries(list.map((row) => [row.CategoryName, row.CategoryID]));
}

// DEALS
interface Deal {
  bookingId: number;
  transactionId: number;
  invoiceId: number;
}

async function createFinishedDeals(
  studio: Studio,
  customers: Customers,
  catalog: Catalog,
): Promise<[Deal, number][]> {
  const wedding = await finishDeal(
    studio,
    customers.ella,
    catalog.wedding,
    studio.paolo,
    9,
    5,
    "Beautiful photos, worth every peso.",
  );
  const family = await finishDeal(
    studio,
    customers.carlo,
    catalog.family,
    studio.ana,
    7,
    4,
    "Fast and friendly; one photo was a bit dark.",
  );
  const prenup = await finishDeal(studio, customers.bea, catalog.prenup, studio.paolo, 11, 5, null);
  return [
    [wedding, 90],
    [family, 60],
    [prenup, 30],
  ];
}

async function finishDeal(
  studio: Studio,
  customer: Agent,
  serviceId: number,
  photographer: Agent,
  eventInDays: number,
  rating: number,
  comment: string | null,
): Promise<Deal> {
  const deal = await confirmedDeal(studio.manager, customer, serviceId, eventInDays);
  await workJob(photographer, deal.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
  await expectOk(
    photographer
      .post(`/api/jobs/${deal.transactionId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/demo-gallery" }),
  );
  await payOnline(customer, deal.invoiceId, "balance");
  const delivery = await queryOne<{ DeliveryID: number }>(
    getPool(),
    "SELECT DeliveryID FROM DELIVERIES WHERE TransactionID = ?",
    [deal.transactionId],
  );
  await expectOk(studio.manager.post(`/api/deliveries/${delivery!.DeliveryID}/release`).send({}));
  await expectOk(customer.post(`/api/deliveries/${delivery!.DeliveryID}/acknowledge`));
  await expectOk(customer.post(`/api/transactions/${deal.transactionId}/feedback`).send({ rating, comment }));
  return deal;
}

async function createOpenDeals(studio: Studio, customers: Customers, catalog: Catalog): Promise<void> {
  const { manager, paolo, ana } = studio;
  await book(
    customers.liza,
    bookingBody(null, 40, {
      eventType: "Store opening",
      customRequestDescription: "Drone and ground photos of a cafe opening",
    }),
  );
  await book(customers.jose, bookingBody(catalog.graduation, 12));

  const proposed = await book(customers.carlo, bookingBody(catalog.family, 18));
  await expectOk(
    manager
      .post(`/api/bookings/${proposed}/propose-schedule`)
      .send({ eventDate: futureDate(19), startTime: "14:00", endTime: "16:00" }),
  );

  const debut = await book(
    customers.jose,
    bookingBody(catalog.debut, 50, { eventType: "Debut", participantCount: 150 }),
  );
  await expectOk(manager.post(`/api/bookings/${debut}/approve`));
  const quotation = await expectOk(
    manager.post(`/api/bookings/${debut}/quotations`).send({
      items: [
        { description: "Six hours of coverage", quantity: 1, unitPrice: "24000.00" },
        { description: "Printed photo album", quantity: 1, unitPrice: "4500.00" },
      ],
    }),
  );
  await expectOk(manager.post(`/api/bookings/quotations/${quotation.quotationId}/send`));

  const rejected = await book(customers.ella, bookingBody(catalog.product, 3));
  await expectOk(
    manager
      .post(`/api/bookings/${rejected}/reject`)
      .send({ reason: "Both photographers are booked that day" }),
  );

  const awaiting = await approvedDeal(manager, customers.bea, catalog.graduation, 25);
  await expectOk(
    customers.bea
      .post(`/api/invoices/${awaiting.invoiceId}/payment-tickets`)
      .send({ amount: "1050.00", note: "Will pay cash at the studio" }),
  );

  const expired = await approvedDeal(manager, customers.mark, catalog.family, 22);
  await execute(
    getPool(),
    "UPDATE BOOKINGS SET PaymentDeadline = NOW() - INTERVAL 1 HOUR WHERE BookingID = ?",
    [expired.bookingId],
  );
  await runAllJobs();

  await confirmedDeal(manager, customers.liza, catalog.product, 14);
  const claimed = await confirmedDeal(manager, customers.carlo, catalog.wedding, 35);
  await workJob(ana, claimed.transactionId, []);
  const working = await confirmedDeal(manager, customers.jose, catalog.family, 2);
  await workJob(paolo, working.transactionId, ["IN_PROGRESS"]);
  const editing = await confirmedDeal(manager, customers.ella, catalog.prenup, 6);
  await workJob(ana, editing.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
  const ready = await confirmedDeal(manager, customers.bea, catalog.product, 8);
  await workJob(paolo, ready.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
  await expectOk(
    paolo
      .post(`/api/jobs/${ready.transactionId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/catalog-shoot" }),
  );

  await cancelWithRefund(manager, customers.mark, catalog.prenup);
  await openSupportTicket(customers.carlo, claimed.transactionId);
}

async function cancelWithRefund(manager: Agent, customer: Agent, serviceId: number): Promise<void> {
  const deal = await approvedDeal(manager, customer, serviceId, 45);
  const paymentId = await payOnline(customer, deal.invoiceId, "deposit");
  const request = await expectOk(
    customer
      .post(`/api/transactions/${deal.transactionId}/cancellations`)
      .send({ reason: "The wedding was moved abroad" }),
  );
  await expectOk(manager.post(`/api/cancellations/${request.requestId}/approve`).send({}));
  const ticket = await expectOk(
    customer.post("/api/refund-tickets").send({
      transactionId: deal.transactionId,
      paymentId,
      amount: "4500.00",
      reason: "Booking cancelled a month ahead",
    }),
  );
  await expectOk(
    manager
      .post(`/api/refund-tickets/${ticket.ticketId}/approve`)
      .send({ reviewReason: "Cancelled within policy" }),
  );
  await expectOk(manager.post(`/api/refund-tickets/${ticket.ticketId}/process`).send({}));
}

async function openSupportTicket(customer: Agent, transactionId: number): Promise<void> {
  await expectOk(
    customer.post("/api/support-tickets").send({
      subject: "Can we add a second photographer?",
      description: "Our guest list grew to 200. How much would a second photographer cost?",
      transactionId,
    }),
  );
}

// BUILDING BLOCKS
async function book(customer: Agent, body: Record<string, unknown>): Promise<number> {
  return (await expectOk(customer.post("/api/bookings").send(body))).bookingId as number;
}

async function approvedDeal(
  manager: Agent,
  customer: Agent,
  serviceId: number,
  eventInDays: number,
): Promise<Deal> {
  const bookingId = await book(customer, bookingBody(serviceId, eventInDays));
  await expectOk(manager.post(`/api/bookings/${bookingId}/approve`));
  const row = await queryOne<{ TransactionID: number; InvoiceID: number }>(
    getPool(),
    "SELECT t.TransactionID, i.InvoiceID FROM SERVICE_TRANSACTIONS t JOIN INVOICES i ON i.TransactionID = t.TransactionID WHERE t.BookingID = ?",
    [bookingId],
  );
  return { bookingId, transactionId: row!.TransactionID, invoiceId: row!.InvoiceID };
}

async function confirmedDeal(
  manager: Agent,
  customer: Agent,
  serviceId: number,
  eventInDays: number,
): Promise<Deal> {
  const deal = await approvedDeal(manager, customer, serviceId, eventInDays);
  await payOnline(customer, deal.invoiceId, "deposit");
  return deal;
}

async function workJob(photographer: Agent, transactionId: number, statuses: string[]): Promise<void> {
  await expectOk(photographer.post(`/api/jobs/${transactionId}/claim`));
  for (const status of statuses) {
    await expectOk(photographer.post(`/api/jobs/${transactionId}/status`).send({ status }));
  }
}

// Goes through the fake checkout and its simulated webhook, the same path as the fake checkout page.
async function payOnline(customer: Agent, invoiceId: number, type: "deposit" | "balance"): Promise<number> {
  const { paymentId } = await expectOk(customer.post(`/api/invoices/${invoiceId}/checkout`).send({ type }));
  await expectOk(customer.post(`/api/payments/${paymentId}/simulate-paid`));
  return paymentId as number;
}

function bookingBody(serviceId: number | null, eventInDays: number, overrides: Record<string, unknown> = {}) {
  return {
    bookingType: serviceId === null ? "CUSTOM" : "CATALOG",
    serviceId,
    customRequestDescription: null,
    eventType: serviceId === null ? "Other" : eventTypeOf(serviceId),
    eventDate: futureDate(eventInDays),
    preferredStartTime: "09:00",
    preferredEndTime: "12:00",
    eventLocation: "Quezon City",
    participantCount: 20,
    ...overrides,
  };
}

function eventTypeOf(serviceId: number): string {
  const eventType = eventTypeByService.get(serviceId);
  if (eventType === undefined) throw new Error(`Service ${serviceId} has no event type in the demo catalog`);
  return eventType;
}

function futureDate(days: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
    new Date(Date.now() + days * 86400000),
  );
}

async function expectOk(call: PromiseLike<request.Response>): Promise<Record<string, number>> {
  const response = await call;
  if (response.status >= 300) throw new Error(`${response.status} ${JSON.stringify(response.body)}`);
  return response.body as Record<string, number>;
}

// PAST MONTHS
// Every timestamp of a finished deal moves back by the same number of days, so its history still reads in order.
const SHIFTS: [string, string[], string][] = [
  ["BOOKINGS", ["CreatedAt", "EventDate", "PaymentDeadline"], "BookingID = ?"],
  ["BOOKING_STATUS_HISTORY", ["ChangedAt"], "BookingID = ?"],
  [
    "SERVICE_TRANSACTIONS",
    ["CreatedAt", "DepositDeadline", "WorkStartedAt", "CompletedAt"],
    "TransactionID = ?",
  ],
  ["TRANSACTION_CLAIM_HISTORY", ["ActionAt"], "TransactionID = ?"],
  ["SERVICE_STATUS_HISTORY", ["UpdatedAt"], "TransactionID = ?"],
  ["INVOICES", ["IssuedAt", "DueAt"], "TransactionID = ?"],
  [
    "PAYMENTS",
    ["CreatedAt", "PaidAt", "VerifiedAt"],
    "InvoiceID IN (SELECT InvoiceID FROM INVOICES WHERE TransactionID = ?)",
  ],
  ["DELIVERIES", ["SubmittedAt", "ReleasedAt", "AcknowledgedAt"], "TransactionID = ?"],
  ["CUSTOMER_FEEDBACK", ["SubmittedAt"], "TransactionID = ?"],
];

async function spreadOverPastMonths(finished: [Deal, number][]): Promise<void> {
  for (const [deal, days] of finished) {
    for (const [table, columns, where] of SHIFTS) {
      const sets = columns.map((column) => `${column} = ${column} - INTERVAL ? DAY`).join(", ");
      const key = table.startsWith("BOOKING") ? deal.bookingId : deal.transactionId;
      await execute(getPool(), `UPDATE ${table} SET ${sets} WHERE ${where}`, [
        ...columns.map(() => days),
        key,
      ]);
    }
  }
}

function printAccounts(): void {
  console.log(`Demo data loaded. Every account below uses the password ${DEMO_PASSWORD}.`);
  for (const handle of ["maria.santos (manager)", "paolo.reyes (photographer)", "ana.cruz (photographer)"]) {
    console.log(`  ${handle.replace(" ", `@${DOMAIN} `)}`);
  }
  console.log(
    `  Customers: ella.garcia, carlo.mendoza, bea.villanueva, jose.ramos, liza.tan, mark.lim @${DOMAIN}`,
  );
  console.log("  Create the admin with `npm run seed:admin`.");
}

await main();
