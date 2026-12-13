import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { execute, queryOne, queryRows } from "../src/db/query.ts";
import { auditRows, bookingBody, createAndLogin, createService, futureDate, setSetting } from "./helpers.ts";

// Jobs here skip the deposit, so an approved booking lands straight in the pool.
beforeAll(async () => {
  await setSetting("DEPOSIT_PERCENTAGE", "0");
});

afterAll(async () => {
  await setSetting("DEPOSIT_PERCENTAGE", "30");
});

interface JobOptions {
  eventInDays?: number;
  start?: string;
  end?: string;
}

async function createAvailableJob(options: JobOptions = {}) {
  const customer = await createAndLogin("CUSTOMER");
  const manager = await createAndLogin("MANAGER");
  const { serviceId } = await createService({ price: "5000.00", pricingType: "FIXED" });
  const body = bookingBody(serviceId, {
    eventDate: futureDate(options.eventInDays ?? 30),
    preferredStartTime: options.start ?? "09:00",
    preferredEndTime: options.end ?? "13:00",
  });
  const bookingId = (await customer.agent.post("/api/bookings").send(body)).body.bookingId as number;
  await manager.agent.post(`/api/bookings/${bookingId}/approve`);
  const row = await queryOne<{ TransactionID: number; TransactionStatus: string }>(
    getPool(),
    "SELECT TransactionID, TransactionStatus FROM SERVICE_TRANSACTIONS WHERE BookingID = ?",
    [bookingId],
  );
  expect(row?.TransactionStatus).toBe("AVAILABLE");
  return { customer, manager, bookingId, jobId: row!.TransactionID };
}

async function jobState(jobId: number) {
  return (await queryOne<{
    TransactionStatus: string;
    EmployeeID: number | null;
    WorkStartedAt: Date | null;
  }>(
    getPool(),
    "SELECT TransactionStatus, EmployeeID, WorkStartedAt FROM SERVICE_TRANSACTIONS WHERE TransactionID = ?",
    [jobId],
  ))!;
}

async function claimActions(jobId: number) {
  const rows = await queryRows<{ ActionType: string }>(
    getPool(),
    "SELECT ActionType FROM TRANSACTION_CLAIM_HISTORY WHERE TransactionID = ? ORDER BY ClaimID",
    [jobId],
  );
  return rows.map((row) => row.ActionType);
}

describe("the job pool", () => {
  it("lists available jobs for employees and managers, without money", async () => {
    const { jobId, manager } = await createAvailableJob();
    const employee = await createAndLogin("EMPLOYEE");
    const customer = await createAndLogin("CUSTOMER");

    const pool = await employee.agent.get("/api/jobs/pool");
    const managerPool = await manager.agent.get("/api/jobs/pool");
    const denied = await customer.agent.get("/api/jobs/pool");
    const detail = await employee.agent.get(`/api/jobs/${jobId}`);

    const listed = pool.body.find((row: { TransactionID: number }) => row.TransactionID === jobId);
    expect(listed).toMatchObject({ EventLocation: "Tagaytay", EventType: "Wedding" });
    expect(listed.AgreedPrice).toBeUndefined();
    expect(managerPool.status).toBe(200);
    expect(denied.status).toBe(403);
    expect(detail.body.contact).toBeNull();
  });
});

describe("claiming", () => {
  it("lets exactly one of two employees win the same job", async () => {
    const { jobId } = await createAvailableJob();
    const first = await createAndLogin("EMPLOYEE");
    const second = await createAndLogin("EMPLOYEE");

    const results = await Promise.all([
      first.agent.post(`/api/jobs/${jobId}/claim`),
      second.agent.post(`/api/jobs/${jobId}/claim`),
    ]);

    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = results[0]!.status === 200 ? first : second;
    expect(await jobState(jobId)).toMatchObject({
      TransactionStatus: "CLAIMED",
      EmployeeID: winner.employeeId,
    });
    expect(await claimActions(jobId)).toEqual(["CLAIM"]);
  });

  it("refuses a job that overlaps one the employee holds, but allows back-to-back jobs", async () => {
    const morning = await createAvailableJob({ eventInDays: 50, start: "09:00", end: "12:00" });
    const overlapping = await createAvailableJob({ eventInDays: 50, start: "11:00", end: "14:00" });
    const afternoon = await createAvailableJob({ eventInDays: 50, start: "12:00", end: "15:00" });
    const employee = await createAndLogin("EMPLOYEE");

    await employee.agent.post(`/api/jobs/${morning.jobId}/claim`);
    const clash = await employee.agent.post(`/api/jobs/${overlapping.jobId}/claim`);
    const adjacent = await employee.agent.post(`/api/jobs/${afternoon.jobId}/claim`);

    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe("SCHEDULE_OVERLAP");
    expect(adjacent.status).toBe(200);
  });

  it("needs an active employee profile, even for a manager", async () => {
    const { jobId } = await createAvailableJob();
    const managerWithoutProfile = await createAndLogin("MANAGER");
    const managerWithProfile = await createAndLogin("MANAGER", { withEmployeeProfile: true });

    const refused = await managerWithoutProfile.agent.post(`/api/jobs/${jobId}/claim`);
    const allowed = await managerWithProfile.agent.post(`/api/jobs/${jobId}/claim`);

    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("NO_EMPLOYEE_PROFILE");
    expect(allowed.status).toBe(200);
  });
});

describe("releasing", () => {
  it("returns a claimed job to the pool with a reason", async () => {
    const { jobId } = await createAvailableJob();
    const employee = await createAndLogin("EMPLOYEE");
    await employee.agent.post(`/api/jobs/${jobId}/claim`);

    const noReason = await employee.agent.post(`/api/jobs/${jobId}/release`).send({});
    const released = await employee.agent
      .post(`/api/jobs/${jobId}/release`)
      .send({ reason: "Family emergency" });

    expect(noReason.status).toBe(400);
    expect(released.status).toBe(200);
    expect(await jobState(jobId)).toMatchObject({ TransactionStatus: "AVAILABLE", EmployeeID: null });
    expect(await claimActions(jobId)).toEqual(["CLAIM", "RELEASE"]);
  });

  it("refuses a release inside the cutoff before the shoot, and someone else's job", async () => {
    const { jobId, bookingId } = await createAvailableJob();
    const employee = await createAndLogin("EMPLOYEE");
    const other = await createAndLogin("EMPLOYEE");
    await employee.agent.post(`/api/jobs/${jobId}/claim`);

    const foreign = await other.agent.post(`/api/jobs/${jobId}/release`).send({ reason: "Not mine" });
    await execute(getPool(), "UPDATE BOOKINGS SET EventDate = ? WHERE BookingID = ?", [
      futureDate(1),
      bookingId,
    ]);
    await setSetting("JOB_RELEASE_CUTOFF_HOURS", "72");
    const late = await employee.agent.post(`/api/jobs/${jobId}/release`).send({ reason: "Too late" });
    await setSetting("JOB_RELEASE_CUTOFF_HOURS", "24");

    expect(foreign.status).toBe(404);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("RELEASE_CUTOFF");
  });
});

describe("status updates", () => {
  it("moves forward one step at a time and sets WorkStartedAt", async () => {
    const { jobId } = await createAvailableJob();
    const employee = await createAndLogin("EMPLOYEE");
    await employee.agent.post(`/api/jobs/${jobId}/claim`);

    const skip = await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "POST_PROCESSING" });
    const start = await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "IN_PROGRESS" });
    const backwards = await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "IN_PROGRESS" });
    const post = await employee.agent.post(`/api/jobs/${jobId}/status`).send({ status: "POST_PROCESSING" });
    const ready = await employee.agent
      .post(`/api/jobs/${jobId}/status`)
      .send({ status: "READY_FOR_DELIVERY" });
    const released = await employee.agent
      .post(`/api/jobs/${jobId}/release`)
      .send({ reason: "Already started" });

    expect(skip.status).toBe(409);
    expect(start.status).toBe(200);
    expect(backwards.status).toBe(409);
    expect(post.status).toBe(200);
    expect(ready.status).toBe(400);
    expect(released.status).toBe(409);
    const state = await jobState(jobId);
    expect(state.TransactionStatus).toBe("POST_PROCESSING");
    expect(state.WorkStartedAt).not.toBeNull();
    const history = await queryRows<{ NewStatus: string }>(
      getPool(),
      "SELECT NewStatus FROM SERVICE_STATUS_HISTORY WHERE TransactionID = ? ORDER BY StatusHistoryID",
      [jobId],
    );
    expect(history.map((row) => row.NewStatus)).toEqual([
      "AWAITING_DEPOSIT",
      "AVAILABLE",
      "CLAIMED",
      "IN_PROGRESS",
      "POST_PROCESSING",
    ]);
  });

  it("does not let an employee update someone else's job", async () => {
    const { jobId } = await createAvailableJob();
    const owner = await createAndLogin("EMPLOYEE");
    const other = await createAndLogin("EMPLOYEE");
    await owner.agent.post(`/api/jobs/${jobId}/claim`);

    const response = await other.agent.post(`/api/jobs/${jobId}/status`).send({ status: "IN_PROGRESS" });
    const detail = await other.agent.get(`/api/jobs/${jobId}`);
    const ownDetail = await owner.agent.get(`/api/jobs/${jobId}`);

    expect(response.status).toBe(404);
    expect(detail.status).toBe(404);
    expect(ownDetail.body.contact.Email).toBeTruthy();
    expect((await jobState(jobId)).TransactionStatus).toBe("CLAIMED");
  });
});

describe("manager intervention", () => {
  it("assigns, reassigns and removes with reasons, history and audit", async () => {
    const { jobId, manager } = await createAvailableJob();
    const first = await createAndLogin("EMPLOYEE");
    const second = await createAndLogin("EMPLOYEE");

    const noReason = await manager.agent
      .post(`/api/jobs/${jobId}/assign`)
      .send({ employeeId: first.employeeId });
    await manager.agent
      .post(`/api/jobs/${jobId}/assign`)
      .send({ employeeId: first.employeeId, reason: "Best fit" });
    await first.agent.post(`/api/jobs/${jobId}/status`).send({ status: "IN_PROGRESS" });
    await manager.agent
      .post(`/api/jobs/${jobId}/assign`)
      .send({ employeeId: second.employeeId, reason: "First is sick" });
    const afterReassign = await jobState(jobId);
    await manager.agent.post(`/api/jobs/${jobId}/remove`).send({ reason: "Customer asked for another" });

    expect(noReason.status).toBe(400);
    expect(afterReassign).toMatchObject({ TransactionStatus: "IN_PROGRESS", EmployeeID: second.employeeId });
    expect(await jobState(jobId)).toMatchObject({ TransactionStatus: "AVAILABLE", EmployeeID: null });
    expect(await claimActions(jobId)).toEqual([
      "MANAGER_ASSIGN",
      "MANAGER_REMOVE",
      "MANAGER_ASSIGN",
      "MANAGER_REMOVE",
    ]);
    expect((await auditRows("SERVICE_TRANSACTIONS", "MANAGER_ASSIGN", jobId)).length).toBe(2);
    expect((await auditRows("SERVICE_TRANSACTIONS", "MANAGER_REMOVE", jobId)).length).toBe(2);
  });

  it("applies the overlap check to assignment and refuses employees for it", async () => {
    const held = await createAvailableJob({ eventInDays: 60, start: "10:00", end: "12:00" });
    const target = await createAvailableJob({ eventInDays: 60, start: "11:00", end: "13:00" });
    const employee = await createAndLogin("EMPLOYEE");
    await employee.agent.post(`/api/jobs/${held.jobId}/claim`);

    const clash = await target.manager.agent
      .post(`/api/jobs/${target.jobId}/assign`)
      .send({ employeeId: employee.employeeId, reason: "Try" });
    const asEmployee = await employee.agent
      .post(`/api/jobs/${target.jobId}/assign`)
      .send({ employeeId: employee.employeeId, reason: "Self" });

    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe("SCHEDULE_OVERLAP");
    expect(asEmployee.status).toBe(403);
  });

  it("refuses to assign an inactive employee", async () => {
    const { jobId, manager } = await createAvailableJob();
    const employee = await createAndLogin("EMPLOYEE");
    await execute(getPool(), "UPDATE EMPLOYEES SET IsActive = FALSE WHERE EmployeeID = ?", [
      employee.employeeId,
    ]);

    const response = await manager.agent
      .post(`/api/jobs/${jobId}/assign`)
      .send({ employeeId: employee.employeeId, reason: "x" });

    expect(response.status).toBe(404);
  });
});
