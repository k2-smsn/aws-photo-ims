import type { Response } from "superagent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { queryOne } from "../src/db/query.ts";
import { localDriver } from "../src/lib/storage/local-driver.ts";
import {
  api,
  auditRows,
  createAndLogin,
  createJobInPostProcessing,
  expectCompleteBookingHistory,
  payOnline,
  setSetting,
  type WorkingJob,
} from "./helpers.ts";

afterEach(async () => {
  vi.restoreAllMocks();
  await setSetting("MAX_UPLOAD_SIZE_MB", "2048");
});

const ZIP_BYTES = Buffer.from("PK\u0003\u0004 fake zip content for tests");

// Collects a binary response body, which supertest leaves unparsed for `application/zip`.
function readBinary(response: Response, done: (error: Error | null, body: unknown) => void): void {
  const stream = response as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  stream.on("end", () => done(null, Buffer.concat(chunks)));
}

async function uploadZip(job: WorkingJob, bytes = ZIP_BYTES): Promise<string> {
  const ticket = await job.employee.agent
    .post(`/api/jobs/${job.jobId}/delivery-upload`)
    .send({ fileName: "Santos wedding.zip", size: bytes.length });
  expect(ticket.status).toBe(200);
  const put = await api().put(ticket.body.uploadUrl).set("Content-Type", "application/zip").send(bytes);
  expect(put.status).toBe(200);
  return ticket.body.storageKey as string;
}

async function submitZip(job: WorkingJob): Promise<number> {
  const storageKey = await uploadZip(job);
  const submitted = await job.employee.agent.post(`/api/jobs/${job.jobId}/deliveries`).send({ storageKey });
  expect(submitted.status).toBe(201);
  return submitted.body.deliveryId as number;
}

async function deliveryStatus(deliveryId: number): Promise<string> {
  const row = await queryOne<{ DeliveryStatus: string }>(
    getPool(),
    "SELECT DeliveryStatus FROM DELIVERIES WHERE DeliveryID = ?",
    [deliveryId],
  );
  return row!.DeliveryStatus;
}

async function transactionOf(jobId: number) {
  return (await queryOne<{ TransactionStatus: string; CompletedAt: Date | null }>(
    getPool(),
    "SELECT TransactionStatus, CompletedAt FROM SERVICE_TRANSACTIONS WHERE TransactionID = ?",
    [jobId],
  ))!;
}

async function invoiceOf(invoiceId: number) {
  return (await queryOne<{ AmountPaid: string; BalanceDue: string; InvoiceStatus: string }>(
    getPool(),
    "SELECT AmountPaid, BalanceDue, InvoiceStatus FROM INVOICES WHERE InvoiceID = ?",
    [invoiceId],
  ))!;
}

describe("submitting deliveries", () => {
  it("uploads a zip through a signed URL, submits it and marks the job ready", async () => {
    const job = await createJobInPostProcessing();

    const deliveryId = await submitZip(job);
    const queue = await job.manager.agent.get("/api/deliveries").query({ status: "SUBMITTED" });
    const storageKey = (await queryOne<{ StorageKey: string }>(
      getPool(),
      "SELECT StorageKey FROM DELIVERIES WHERE DeliveryID = ?",
      [deliveryId],
    ))!.StorageKey;

    expect(storageKey).toMatch(new RegExp(`^deliveries/${job.jobId}/[0-9a-f-]{36}-Santos-wedding\\.zip$`));
    expect((await transactionOf(job.jobId)).TransactionStatus).toBe("READY_FOR_DELIVERY");
    expect(queue.body.some((row: { DeliveryID: number }) => row.DeliveryID === deliveryId)).toBe(true);
  });

  it("refuses non-zip files, oversized files, other jobs' keys and missing uploads", async () => {
    const job = await createJobInPostProcessing();
    const other = await createJobInPostProcessing();
    await setSetting("MAX_UPLOAD_SIZE_MB", "1");
    const ticket = (body: object) =>
      job.employee.agent.post(`/api/jobs/${job.jobId}/delivery-upload`).send(body);
    const submit = (body: object) => job.employee.agent.post(`/api/jobs/${job.jobId}/deliveries`).send(body);

    const notZip = await ticket({ fileName: "photos.rar", size: 10 });
    const tooBig = await ticket({ fileName: "photos.zip", size: 2 * 1024 * 1024 });
    const otherKey = await submit({ storageKey: await uploadZip(other) });
    const missing = await submit({
      storageKey: `deliveries/${job.jobId}/00000000-0000-0000-0000-000000000000-x.zip`,
    });
    const both = await submit({ storageKey: "a", deliveryUrl: "https://example.com" });

    expect(notZip.body.error.code).toBe("ZIP_ONLY");
    expect(tooBig.status).toBe(413);
    expect(otherKey.body.error.code).toBe("BAD_KEY");
    expect(missing.body.error.code).toBe("NOT_UPLOADED");
    expect(both.status).toBe(400);
  });

  it("takes only the declared size through an upload link, as S3 does with its signed Content-Length", async () => {
    const job = await createJobInPostProcessing();
    await setSetting("MAX_UPLOAD_SIZE_MB", "1");
    const ticket = await job.employee.agent
      .post(`/api/jobs/${job.jobId}/delivery-upload`)
      .send({ fileName: "a.zip", size: 10 });
    const put = (bytes: number) =>
      api().put(ticket.body.uploadUrl).set("Content-Type", "application/zip").send(Buffer.alloc(bytes, 1));
    const submit = () =>
      job.employee.agent
        .post(`/api/jobs/${job.jobId}/deliveries`)
        .send({ storageKey: ticket.body.storageKey });

    const larger = await put(11);
    const muchLarger = await put(1024 * 1024 + 1);
    const smaller = await put(9);
    const beforeUpload = await submit();
    const exact = await put(10);
    const afterUpload = await submit();

    expect(larger.status).toBe(413);
    expect(muchLarger.status).toBe(413);
    expect(smaller.body.error.code).toBe("SIZE_MISMATCH");
    expect(beforeUpload.body.error.code).toBe("NOT_UPLOADED");
    expect(exact.status).toBe(200);
    expect(afterUpload.status).toBe(201);
  });

  it("marks only an accepted upload, so the bucket's cleanup rule removes refused and abandoned ones", async () => {
    const markAccepted = vi.spyOn(localDriver, "markAccepted");
    const job = await createJobInPostProcessing();
    const tooBigKey = await uploadZip(job, Buffer.alloc(2 * 1024 * 1024, 1));
    await uploadZip(job);
    const acceptedKey = await uploadZip(job);
    await setSetting("MAX_UPLOAD_SIZE_MB", "1");
    const submit = (storageKey: string) =>
      job.employee.agent.post(`/api/jobs/${job.jobId}/deliveries`).send({ storageKey });

    const refused = await submit(tooBigKey);
    const accepted = await submit(acceptedKey);

    expect(refused.status).toBe(413);
    expect(accepted.status).toBe(201);
    expect(markAccepted.mock.calls).toEqual([[acceptedKey]]);
  });

  it("accepts a link, replaces the earlier submission, and refuses other employees", async () => {
    const job = await createJobInPostProcessing();
    const outsider = await createAndLogin("EMPLOYEE");
    const first = await submitZip(job);

    const link = await job.employee.agent
      .post(`/api/jobs/${job.jobId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/folder/abc" });
    const badLink = await job.employee.agent
      .post(`/api/jobs/${job.jobId}/deliveries`)
      .send({ deliveryUrl: "ftp://x.example.com" });
    const foreign = await outsider.agent
      .post(`/api/jobs/${job.jobId}/deliveries`)
      .send({ deliveryUrl: "https://drive.example.com/other" });

    expect(link.status).toBe(201);
    expect(await deliveryStatus(first)).toBe("REPLACED");
    expect(await deliveryStatus(link.body.deliveryId)).toBe("SUBMITTED");
    expect(badLink.status).toBe(400);
    expect(foreign.status).toBe(404);
  });

  it("returns a revision to the employee, who submits again", async () => {
    const job = await createJobInPostProcessing();
    const first = await submitZip(job);

    const noReason = await job.manager.agent.post(`/api/deliveries/${first}/revision`).send({});
    const revision = await job.manager.agent
      .post(`/api/deliveries/${first}/revision`)
      .send({ reason: "Add the group photos" });
    const second = await submitZip(job);

    expect(noReason.status).toBe(400);
    expect(revision.status).toBe(200);
    expect(await deliveryStatus(first)).toBe("REPLACED");
    expect(await deliveryStatus(second)).toBe("SUBMITTED");
    expect((await auditRows("DELIVERIES", "REVISION_REQUESTED", first)).length).toBe(1);
  });
});

describe("releasing deliveries", () => {
  it("blocks release while unpaid, and needs a reason for an override", async () => {
    const job = await createJobInPostProcessing();
    const deliveryId = await submitZip(job);

    const unpaid = await job.manager.agent.post(`/api/deliveries/${deliveryId}/release`).send({});
    const noReason = await job.manager.agent
      .post(`/api/deliveries/${deliveryId}/release`)
      .send({ override: true });

    expect(unpaid.status).toBe(409);
    expect(unpaid.body.error.code).toBe("PAYMENT_REQUIRED");
    expect(noReason.status).toBe(400);
    expect(await deliveryStatus(deliveryId)).toBe("SUBMITTED");
  });

  it("completes the job and booking on an override, leaving the balance on the invoice", async () => {
    const job = await createJobInPostProcessing("10000.00");
    const deliveryId = await submitZip(job);
    const before = await invoiceOf(job.invoiceId);

    const released = await job.manager.agent
      .post(`/api/deliveries/${deliveryId}/release`)
      .send({ override: true, reason: "Customer pays the balance in cash on pickup" });

    expect(released.status).toBe(200);
    expect(await deliveryStatus(deliveryId)).toBe("RELEASED");
    const transaction = await transactionOf(job.jobId);
    expect(transaction.TransactionStatus).toBe("COMPLETED");
    expect(transaction.CompletedAt).not.toBeNull();
    expect((await expectCompleteBookingHistory(job.bookingId)).at(-1)?.NewStatus).toBe("COMPLETED");
    expect(await invoiceOf(job.invoiceId)).toEqual(before);
    expect(before).toEqual({ AmountPaid: "3000.00", BalanceDue: "7000.00", InvoiceStatus: "PARTIALLY_PAID" });
    expect((await auditRows("DELIVERIES", "DELIVERY_OVERRIDE", deliveryId)).length).toBe(1);
  });

  it("releases without an override once the invoice is paid", async () => {
    const job = await createJobInPostProcessing();
    const deliveryId = await submitZip(job);
    await payOnline(job.customer.agent, job.invoiceId, "balance");

    const released = await job.manager.agent.post(`/api/deliveries/${deliveryId}/release`).send({});

    expect(released.status).toBe(200);
    expect((await transactionOf(job.jobId)).TransactionStatus).toBe("COMPLETED");
    expect((await auditRows("DELIVERIES", "RELEASE", deliveryId)).length).toBe(1);
  });
});

describe("downloading deliveries", () => {
  it("gives the customer a working link only after release, and never another customer", async () => {
    const job = await createJobInPostProcessing();
    const deliveryId = await submitZip(job);
    const other = await createAndLogin("CUSTOMER");

    const early = await job.customer.agent.get(`/api/deliveries/${deliveryId}/download`);
    const employeeLink = await job.employee.agent.get(`/api/deliveries/${deliveryId}/download`);
    await payOnline(job.customer.agent, job.invoiceId, "balance");
    await job.manager.agent.post(`/api/deliveries/${deliveryId}/release`).send({});
    const link = await job.customer.agent.get(`/api/deliveries/${deliveryId}/download`);
    const foreign = await other.agent.get(`/api/deliveries/${deliveryId}/download`);
    const file = await api().get(link.body.url).buffer(true).parse(readBinary);
    const forged = await api().get(`${link.body.url}x`);

    expect(early.status).toBe(404);
    expect(employeeLink.status).toBe(200);
    expect(link.status).toBe(200);
    expect(foreign.status).toBe(404);
    expect(file.status).toBe(200);
    expect(file.headers["content-disposition"]).toContain("Santos-wedding.zip");
    expect((file.body as Buffer).equals(ZIP_BYTES)).toBe(true);
    expect(forged.status).toBe(403);
  });

  it("lists released deliveries for the customer and lets them acknowledge", async () => {
    const job = await createJobInPostProcessing();
    const deliveryId = await submitZip(job);
    await job.manager.agent
      .post(`/api/deliveries/${deliveryId}/release`)
      .send({ override: true, reason: "Trusted client" });

    const mine = await job.customer.agent.get("/api/deliveries/mine");
    const acknowledged = await job.customer.agent.post(`/api/deliveries/${deliveryId}/acknowledge`);
    const twice = await job.customer.agent.post(`/api/deliveries/${deliveryId}/acknowledge`);

    expect(mine.body.map((row: { DeliveryID: number }) => row.DeliveryID)).toContain(deliveryId);
    expect(acknowledged.status).toBe(200);
    expect(twice.status).toBe(409);
    expect(await deliveryStatus(deliveryId)).toBe("ACKNOWLEDGED");
    expect((await transactionOf(job.jobId)).TransactionStatus).toBe("COMPLETED");
  });
});
