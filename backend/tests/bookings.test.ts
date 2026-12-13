import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne, queryRows } from "../src/db/query.ts";
import {
  auditRows,
  bookingBody,
  countRows,
  createAndLogin,
  createService,
  expectCompleteBookingHistory,
  futureDate,
  type Agent,
} from "./helpers.ts";

async function book(agent: Agent, serviceId: number | null, overrides: Record<string, unknown> = {}) {
  const response = await agent.post("/api/bookings").send(bookingBody(serviceId, overrides));
  if (response.status !== 201) throw new Error(JSON.stringify(response.body));
  return response.body.bookingId as number;
}

async function statusOf(bookingId: number): Promise<string> {
  const row = await queryOne<{ BookingStatus: string }>(
    getPool(),
    "SELECT BookingStatus FROM BOOKINGS WHERE BookingID = ?",
    [bookingId],
  );
  return row!.BookingStatus;
}

const items = [
  { description: "Photographer, 4 hours", quantity: 2, unitPrice: "3500.50" },
  { description: "Printed album", quantity: 1, unitPrice: "2999.99" },
];

describe("creating bookings", () => {
  it("copies the service snapshot, writes the first history row and notifies managers", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const { serviceId } = await createService({ price: "8000.00" });

    const bookingId = await book(customer.agent, serviceId);
    const row = await queryOne<{
      ServiceNameSnapshot: string;
      ServicePriceSnapshot: string;
      BookingStatus: string;
    }>(getPool(), "SELECT * FROM BOOKINGS WHERE BookingID = ?", [bookingId]);
    const history = await expectCompleteBookingHistory(bookingId);

    expect(row).toMatchObject({ ServicePriceSnapshot: "8000.00", BookingStatus: "PENDING_REVIEW" });
    expect(row?.ServiceNameSnapshot).toMatch(/^Service /);
    expect(history).toEqual([
      { PreviousStatus: null, NewStatus: "PENDING_REVIEW", ChangedByUserID: customer.userId },
    ]);
    expect(
      await countRows(
        "SELECT COUNT(*) AS total FROM NOTIFICATIONS WHERE UserID = ? AND NotificationType = 'BOOKING_CREATED'",
        [manager.userId],
      ),
    ).toBeGreaterThan(0);
  });

  it("accepts a custom request and requires its description", async () => {
    const customer = await createAndLogin("CUSTOMER");

    const ok = await customer.agent.post("/api/bookings").send(bookingBody(null));
    const missing = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(null, { customRequestDescription: "" }));

    expect(ok.status).toBe(201);
    expect(missing.status).toBe(400);
  });

  it("accepts only an occasion from the event type list", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const { serviceId } = await createService();

    const listed = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(serviceId, { eventType: "Debut" }));
    const unlisted = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(serviceId, { eventType: "Pool party" }));

    expect([listed.status, unlisted.status]).toEqual([201, 400]);
  });

  it("refuses today, past dates, reversed times and unavailable services", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const { serviceId } = await createService();
    const inactive = await createService({ active: false });

    const today = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(serviceId, { eventDate: futureDate(0) }));
    const past = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(serviceId, { eventDate: "2020-01-01" }));
    const reversed = await customer.agent
      .post("/api/bookings")
      .send(bookingBody(serviceId, { preferredStartTime: "15:00", preferredEndTime: "14:00" }));
    const unavailable = await customer.agent.post("/api/bookings").send(bookingBody(inactive.serviceId));

    expect([today.status, past.status, reversed.status, unavailable.status]).toEqual([400, 400, 400, 400]);
  });

  it("does not let staff create bookings", async () => {
    const manager = await createAndLogin("MANAGER");

    const response = await manager.agent.post("/api/bookings").send(bookingBody(null));

    expect(response.status).toBe(403);
  });
});

describe("booking visibility", () => {
  it("shows customers only their own bookings", async () => {
    const owner = await createAndLogin("CUSTOMER");
    const other = await createAndLogin("CUSTOMER");
    const bookingId = await book(owner.agent, null);

    const otherList = await other.agent.get("/api/bookings/mine");
    const otherDetail = await other.agent.get(`/api/bookings/${bookingId}`);
    const otherWithdraw = await other.agent.post(`/api/bookings/${bookingId}/withdraw`);
    const staffList = await other.agent.get("/api/bookings");
    const ownerDetail = await owner.agent.get(`/api/bookings/${bookingId}`);

    expect(otherList.body.some((row: { BookingID: number }) => row.BookingID === bookingId)).toBe(false);
    expect(otherDetail.status).toBe(404);
    expect(otherWithdraw.status).toBe(404);
    expect(staffList.status).toBe(403);
    expect(ownerDetail.status).toBe(200);
  });
});

describe("manager review", () => {
  it("sends a FIXED catalog booking straight to the deposit stage, audited", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const { serviceId } = await createService({ pricingType: "FIXED" });
    const bookingId = await book(customer.agent, serviceId);

    const response = await manager.agent.post(`/api/bookings/${bookingId}/approve`);

    expect(response.status).toBe(200);
    expect(await statusOf(bookingId)).toBe("AWAITING_DEPOSIT");
    await expectCompleteBookingHistory(bookingId);
    expect((await auditRows("BOOKINGS", "APPROVE", bookingId)).length).toBe(1);
  });

  it("sends a STARTING_AT booking and a custom request to quotation", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const { serviceId } = await createService({ pricingType: "STARTING_AT" });
    const startingAt = await book(customer.agent, serviceId);
    const custom = await book(customer.agent, null);

    await manager.agent.post(`/api/bookings/${startingAt}/approve`);
    await manager.agent.post(`/api/bookings/${custom}/approve`);

    expect(await statusOf(startingAt)).toBe("AWAITING_QUOTATION");
    expect(await statusOf(custom)).toBe("AWAITING_QUOTATION");
  });

  it("rejects with a required reason, audited, and notifies the customer", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);

    const noReason = await manager.agent.post(`/api/bookings/${bookingId}/reject`).send({});
    const rejected = await manager.agent
      .post(`/api/bookings/${bookingId}/reject`)
      .send({ reason: "Fully booked" });

    expect(noReason.status).toBe(400);
    expect(rejected.status).toBe(200);
    expect(await statusOf(bookingId)).toBe("REJECTED");
    expect((await auditRows("BOOKINGS", "REJECT", bookingId))[0]?.Reason).toBe("Fully booked");
    expect(
      await countRows(
        "SELECT COUNT(*) AS total FROM NOTIFICATIONS WHERE UserID = ? AND NotificationType = 'BOOKING_REJECTED'",
        [customer.userId],
      ),
    ).toBe(1);
    await expectCompleteBookingHistory(bookingId);
  });

  it("lets only one of two managers approve the same booking", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const first = await createAndLogin("MANAGER");
    const second = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);

    const results = await Promise.all([
      first.agent.post(`/api/bookings/${bookingId}/approve`),
      second.agent.post(`/api/bookings/${bookingId}/approve`),
    ]);

    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    await expectCompleteBookingHistory(bookingId);
  });

  it("does not let employees or customers review", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const employee = await createAndLogin("EMPLOYEE");
    const bookingId = await book(customer.agent, null);

    expect((await employee.agent.post(`/api/bookings/${bookingId}/approve`)).status).toBe(403);
    expect((await customer.agent.post(`/api/bookings/${bookingId}/approve`)).status).toBe(403);
  });
});

describe("schedule proposals", () => {
  it("updates the booking when accepted and keeps the old schedule in history", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null, { eventDate: futureDate(20) });
    const newDate = futureDate(25);

    const proposed = await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: newDate, startTime: "14:00", endTime: "18:00" });
    const accepted = await customer.agent
      .post(`/api/bookings/${bookingId}/schedule/respond`)
      .send({ accept: true });
    const booking = await queryOne<{ EventDate: string; PreferredStartTime: string; BookingStatus: string }>(
      getPool(),
      "SELECT EventDate, PreferredStartTime, BookingStatus FROM BOOKINGS WHERE BookingID = ?",
      [bookingId],
    );
    const proposals = await queryRows<{
      PreviousEventDate: string;
      PreviousStartTime: string;
      ProposalStatus: string;
    }>(
      getPool(),
      "SELECT PreviousEventDate, PreviousStartTime, ProposalStatus FROM BOOKING_SCHEDULE_HISTORY WHERE BookingID = ?",
      [bookingId],
    );

    expect(proposed.status).toBe(200);
    expect(accepted.status).toBe(200);
    expect(booking).toEqual({
      EventDate: newDate,
      PreferredStartTime: "14:00:00",
      BookingStatus: "PENDING_REVIEW",
    });
    expect(proposals).toEqual([
      { PreviousEventDate: futureDate(20), PreviousStartTime: "09:00:00", ProposalStatus: "ACCEPTED" },
    ]);
    const history = await expectCompleteBookingHistory(bookingId);
    expect(history.map((row) => row.NewStatus)).toEqual([
      "PENDING_REVIEW",
      "SCHEDULE_PROPOSED",
      "PENDING_REVIEW",
    ]);
  });

  it("keeps the schedule when rejected", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const date = futureDate(20);
    const bookingId = await book(customer.agent, null, { eventDate: date });
    await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: futureDate(21), startTime: "14:00", endTime: "18:00" });

    await customer.agent.post(`/api/bookings/${bookingId}/schedule/respond`).send({ accept: false });
    const booking = await queryOne<{ EventDate: string }>(
      getPool(),
      "SELECT EventDate FROM BOOKINGS WHERE BookingID = ?",
      [bookingId],
    );

    expect(booking?.EventDate).toBe(date);
    expect(await statusOf(bookingId)).toBe("PENDING_REVIEW");
  });

  it("allows proposals only while the booking is pending review", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);
    await manager.agent.post(`/api/bookings/${bookingId}/approve`);

    const response = await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: futureDate(40), startTime: "10:00", endTime: "11:00" });

    expect(response.status).toBe(409);
  });

  it("refuses an answer to an expired proposal", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);
    await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: futureDate(40), startTime: "10:00", endTime: "11:00" });
    await execute(
      getPool(),
      "UPDATE BOOKING_SCHEDULE_HISTORY SET CreatedAt = NOW() - INTERVAL 49 HOUR WHERE BookingID = ?",
      [bookingId],
    );

    const response = await customer.agent
      .post(`/api/bookings/${bookingId}/schedule/respond`)
      .send({ accept: true });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PROPOSAL_EXPIRED");
  });
});

describe("quotations", () => {
  async function quotedBooking() {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);
    await manager.agent.post(`/api/bookings/${bookingId}/approve`);
    return { customer, manager, bookingId };
  }

  it("numbers versions, hides drafts from the customer and totals items in centavos", async () => {
    const { customer, manager, bookingId } = await quotedBooking();

    const created = await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items });
    const customerView = await customer.agent.get(`/api/bookings/${bookingId}`);
    const managerView = await manager.agent.get(`/api/bookings/${bookingId}`);

    expect(created.status).toBe(201);
    expect(created.body.totalAmount).toBe("10000.99");
    expect(created.body.quotationNumber).toBe(
      `Q-${new Date().getFullYear()}-${String(created.body.quotationId).padStart(6, "0")}`,
    );
    expect(customerView.body.quotations).toEqual([]);
    expect(managerView.body.quotations[0]).toMatchObject({
      VersionNumber: 1,
      QuotationStatus: "DRAFT",
      TotalAmount: "10000.99",
    });
    expect(managerView.body.quotations[0].items.map((item: { Subtotal: string }) => item.Subtotal)).toEqual([
      "7001.00",
      "2999.99",
    ]);
  });

  it("runs reject, new version, accept: sets the quoted price and supersedes the old draft", async () => {
    const { customer, manager, bookingId } = await quotedBooking();
    const v1 = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items })).body;
    await manager.agent.post(`/api/bookings/quotations/${v1.quotationId}/send`);
    expect(await statusOf(bookingId)).toBe("QUOTATION_SENT");

    const rejected = await customer.agent
      .post(`/api/bookings/${bookingId}/quotations/${v1.quotationId}/respond`)
      .send({ accept: false, reason: "Too expensive" });
    expect(rejected.status).toBe(200);
    expect(await statusOf(bookingId)).toBe("AWAITING_QUOTATION");

    const draft = (
      await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items: [items[0]] })
    ).body;
    const v2 = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items: [items[1]] }))
      .body;
    await manager.agent.post(`/api/bookings/quotations/${v2.quotationId}/send`);
    const accepted = await customer.agent
      .post(`/api/bookings/${bookingId}/quotations/${v2.quotationId}/respond`)
      .send({ accept: true });

    const statuses = await queryRows<{ VersionNumber: number; QuotationStatus: string }>(
      getPool(),
      "SELECT VersionNumber, QuotationStatus FROM QUOTATIONS WHERE BookingID = ? ORDER BY VersionNumber",
      [bookingId],
    );
    const booking = await queryOne<{ QuotedPrice: string; BookingStatus: string }>(
      getPool(),
      "SELECT QuotedPrice, BookingStatus FROM BOOKINGS WHERE BookingID = ?",
      [bookingId],
    );

    expect(accepted.status).toBe(200);
    expect(draft.quotationId).toBeLessThan(v2.quotationId);
    expect(statuses).toEqual([
      { VersionNumber: 1, QuotationStatus: "REJECTED" },
      { VersionNumber: 2, QuotationStatus: "SUPERSEDED" },
      { VersionNumber: 3, QuotationStatus: "ACCEPTED" },
    ]);
    expect(booking).toEqual({ QuotedPrice: "2999.99", BookingStatus: "AWAITING_DEPOSIT" });
    await expectCompleteBookingHistory(bookingId);
  });

  it("lets the database refuse a second ACCEPTED quotation for one booking", async () => {
    const { customer, manager, bookingId } = await quotedBooking();
    const v1 = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items })).body;
    await manager.agent.post(`/api/bookings/quotations/${v1.quotationId}/send`);
    await customer.agent
      .post(`/api/bookings/${bookingId}/quotations/${v1.quotationId}/respond`)
      .send({ accept: true });
    const other = await execute(
      getPool(),
      `INSERT INTO QUOTATIONS (BookingID, PreparedByUserID, QuotationNumber, VersionNumber, TotalAmount)
       VALUES (?, ?, ?, 99, '1.00')`,
      [bookingId, manager.userId, `TEST-${Date.now()}`],
    );

    const second = execute(
      getPool(),
      "UPDATE QUOTATIONS SET QuotationStatus = 'ACCEPTED' WHERE QuotationID = ?",
      [other.insertId],
    );

    await expect(second).rejects.toMatchObject({ code: "ER_DUP_ENTRY" });
  });

  it("refuses an answer to an expired quotation and one from another customer", async () => {
    const { customer, manager, bookingId } = await quotedBooking();
    const other = await createAndLogin("CUSTOMER");
    const v1 = (await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items })).body;
    await manager.agent.post(`/api/bookings/quotations/${v1.quotationId}/send`);

    const stranger = await other.agent
      .post(`/api/bookings/${bookingId}/quotations/${v1.quotationId}/respond`)
      .send({ accept: true });
    await execute(
      getPool(),
      "UPDATE QUOTATIONS SET ValidUntil = NOW() - INTERVAL 1 MINUTE WHERE QuotationID = ?",
      [v1.quotationId],
    );
    const expired = await customer.agent
      .post(`/api/bookings/${bookingId}/quotations/${v1.quotationId}/respond`)
      .send({ accept: true });

    expect(stranger.status).toBe(404);
    expect(expired.status).toBe(409);
    expect(expired.body.error.code).toBe("QUOTATION_EXPIRED");
  });

  it("rejects quotations without items or with bad prices", async () => {
    const { manager, bookingId } = await quotedBooking();

    const empty = await manager.agent.post(`/api/bookings/${bookingId}/quotations`).send({ items: [] });
    const bad = await manager.agent
      .post(`/api/bookings/${bookingId}/quotations`)
      .send({ items: [{ description: "x", quantity: 1, unitPrice: "-3" }] });

    expect(empty.status).toBe(400);
    expect(bad.status).toBe(400);
  });
});

describe("withdrawing", () => {
  it("cancels a booking before it has a transaction", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const bookingId = await book(customer.agent, null);

    const response = await customer.agent.post(`/api/bookings/${bookingId}/withdraw`);

    expect(response.status).toBe(200);
    expect(await statusOf(bookingId)).toBe("CANCELLED");
    await expectCompleteBookingHistory(bookingId);
  });

  it("withdraws a pending schedule proposal with the booking", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const bookingId = await book(customer.agent, null);
    await manager.agent
      .post(`/api/bookings/${bookingId}/propose-schedule`)
      .send({ eventDate: futureDate(40), startTime: "10:00", endTime: "11:00" });

    await customer.agent.post(`/api/bookings/${bookingId}/withdraw`);
    const proposal = await queryOne<{ ProposalStatus: string }>(
      getPool(),
      "SELECT ProposalStatus FROM BOOKING_SCHEDULE_HISTORY WHERE BookingID = ?",
      [bookingId],
    );

    expect(proposal?.ProposalStatus).toBe("WITHDRAWN");
  });

  it("refuses after the price is agreed", async () => {
    const customer = await createAndLogin("CUSTOMER");
    const manager = await createAndLogin("MANAGER");
    const { serviceId } = await createService({ pricingType: "FIXED" });
    const bookingId = await book(customer.agent, serviceId);
    await manager.agent.post(`/api/bookings/${bookingId}/approve`);

    const response = await customer.agent.post(`/api/bookings/${bookingId}/withdraw`);

    expect(response.status).toBe(409);
  });
});
