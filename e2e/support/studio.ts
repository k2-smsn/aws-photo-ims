import { Api } from "./api.ts";
import type { Account } from "./env.ts";

// STUDIO SET-UP
// Bookings, payments and jobs made through the API, for the steps whose subject comes later in the flow. Each
// helper takes the people acting, like the real requests would.

export interface Deal {
  bookingId: number;
  transactionId: number;
  invoiceId: number;
}

export interface BookingOptions {
  serviceId: number | null;
  date: string;
  start?: string;
  end?: string;
  eventType?: string;
  description?: string;
}

// The date `days` from today in Manila, as the booking form sends it.
export function futureDate(days: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
    new Date(Date.now() + days * 86_400_000),
  );
}

// Dates far enough apart that bookings of one test never overlap, unless a test asks for the same day.
let dayCounter = 20 + Math.floor(Math.random() * 300);
export function nextEventDate(): string {
  dayCounter += 1;
  return futureDate(dayCounter);
}

export async function categoryId(name = "Events"): Promise<number> {
  const categories = await (
    await Api.visitor()
  ).get<{ CategoryID: number; CategoryName: string }[]>("/catalog/categories");
  const found = categories.find((category) => category.CategoryName === name);
  if (!found) throw new Error(`Category ${name} is missing from seed.sql`);
  return found.CategoryID;
}

export async function createService(
  manager: Account,
  options: { name: string; price: string; pricingType?: "FIXED" | "STARTING_AT"; category?: string },
): Promise<number> {
  const { serviceId } = await (
    await Api.as(manager)
  ).post<{ serviceId: number }>("/services", {
    categoryId: await categoryId(options.category),
    serviceName: options.name,
    basePrice: options.price,
    pricingType: options.pricingType ?? "FIXED",
    description: `${options.name} for the browser tests`,
  });
  return serviceId;
}

export async function book(customer: Account, options: BookingOptions): Promise<number> {
  const { bookingId } = await (
    await Api.as(customer)
  ).post<{ bookingId: number }>("/bookings", {
    bookingType: options.serviceId === null ? "CUSTOM" : "CATALOG",
    serviceId: options.serviceId,
    customRequestDescription:
      options.serviceId === null ? (options.description ?? "Photos of a cafe opening") : null,
    eventType: options.eventType ?? "Family event",
    eventDate: options.date,
    preferredStartTime: options.start ?? "09:00",
    preferredEndTime: options.end ?? "12:00",
    eventLocation: "Quezon City",
    participantCount: 20,
  });
  return bookingId;
}

export async function dealOf(viewer: Account, bookingId: number): Promise<Deal> {
  const detail = await (
    await Api.as(viewer)
  ).get<{ transaction: { TransactionID: number; InvoiceID: number } | null }>(`/bookings/${bookingId}`);
  if (!detail.transaction) throw new Error(`Booking ${bookingId} has no transaction yet`);
  return {
    bookingId,
    transactionId: detail.transaction.TransactionID,
    invoiceId: detail.transaction.InvoiceID,
  };
}

// A booking the manager has approved, waiting for its deposit.
export async function approvedDeal(
  manager: Account,
  customer: Account,
  options: BookingOptions,
): Promise<Deal> {
  const bookingId = await book(customer, options);
  await (await Api.as(manager)).post(`/bookings/${bookingId}/approve`);
  return dealOf(manager, bookingId);
}

// An approved booking with its deposit paid, so its job waits in the pool.
export async function confirmedDeal(
  manager: Account,
  customer: Account,
  options: BookingOptions,
): Promise<Deal> {
  const deal = await approvedDeal(manager, customer, options);
  await payOnline(customer, deal.invoiceId, "deposit");
  return deal;
}

// Pays through the local test checkout, the same path as its "Pay" button.
export async function payOnline(
  customer: Account,
  invoiceId: number,
  type: "deposit" | "balance",
): Promise<number> {
  const api = await Api.as(customer);
  const { paymentId } = await api.post<{ paymentId: number }>(`/invoices/${invoiceId}/checkout`, { type });
  await api.post(`/payments/${paymentId}/simulate-paid`);
  return paymentId;
}

export async function workJob(employee: Account, transactionId: number, statuses: string[]): Promise<void> {
  const api = await Api.as(employee);
  await api.post(`/jobs/${transactionId}/claim`);
  for (const status of statuses) await api.post(`/jobs/${transactionId}/status`, { status });
}

// Uploads a small `.zip` to the signed URL and submits it as the job's delivery.
export async function submitZip(
  employee: Account,
  transactionId: number,
  fileName = "photos.zip",
): Promise<void> {
  const api = await Api.as(employee);
  const bytes = zipBytes();
  const ticket = await api.post<{ uploadUrl: string; storageKey: string }>(
    `/jobs/${transactionId}/delivery-upload`,
    {
      fileName,
      size: bytes.length,
    },
  );
  const status = await api.upload(ticket.uploadUrl, bytes);
  if (status >= 300) throw new Error(`Upload answered ${status}`);
  await api.post(`/jobs/${transactionId}/deliveries`, { storageKey: ticket.storageKey });
}

export async function latestDeliveryId(viewer: Account, transactionId: number): Promise<number> {
  const deliveries = await (
    await Api.as(viewer)
  ).get<{ DeliveryID: number }[]>(`/jobs/${transactionId}/deliveries`);
  const ids = deliveries.map((delivery) => delivery.DeliveryID);
  if (ids.length === 0) throw new Error(`Job ${transactionId} has no delivery`);
  return Math.max(...ids);
}

// A deal taken all the way to a released delivery, paid in full.
export async function completedDeal(
  manager: Account,
  employee: Account,
  customer: Account,
  options: BookingOptions,
): Promise<Deal> {
  const deal = await confirmedDeal(manager, customer, options);
  await workJob(employee, deal.transactionId, ["IN_PROGRESS", "POST_PROCESSING"]);
  await submitZip(employee, deal.transactionId);
  await payOnline(customer, deal.invoiceId, "balance");
  const deliveryId = await latestDeliveryId(manager, deal.transactionId);
  await (await Api.as(manager)).post(`/deliveries/${deliveryId}/release`, {});
  return deal;
}

// The smallest valid `.zip`: an empty archive is one end-of-central-directory record.
export function zipBytes(): Buffer {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  return end;
}
