import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { queryOne } from "../src/db/query.ts";
import {
  api,
  auditRows,
  countRows,
  createAndLogin,
  lastEmailSentTo,
  lastTokenSentTo,
  loginAs,
  uniqueEmail,
} from "./helpers.ts";

describe("access control", () => {
  it("requires a login for admin routes", async () => {
    const response = await api().get("/api/admin/accounts");

    expect(response.status).toBe(401);
  });

  it("keeps customers, employees and managers out of admin routes", async () => {
    for (const role of ["CUSTOMER", "EMPLOYEE", "MANAGER"]) {
      const { agent } = await createAndLogin(role);
      const responses = await Promise.all([
        agent.get("/api/admin/accounts"),
        agent.get("/api/admin/roles"),
        agent.get("/api/admin/settings"),
        agent.get("/api/employee-requests"),
      ]);
      expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    }
  });

  it("lets an admin list accounts", async () => {
    const { agent } = await createAndLogin("ADMIN");

    const response = await agent.get("/api/admin/accounts").query({ role: "ADMIN" });

    expect(response.status).toBe(200);
    expect(response.body.every((row: { RoleName: string }) => row.RoleName === "ADMIN")).toBe(true);
  });
});

describe("employee account requests", () => {
  async function submit(managerAgent: Awaited<ReturnType<typeof createAndLogin>>["agent"], email: string) {
    return managerAgent
      .post("/api/employee-requests")
      .send({ fullName: "Ben Reyes", email, phoneNumber: "09171234567", requestNote: "Second shooter" });
  }

  it("creates exactly one account and one employee profile on approval, with audit rows", async () => {
    const manager = await createAndLogin("MANAGER");
    const admin = await createAndLogin("ADMIN");
    const email = uniqueEmail("new-employee");
    const submitted = await submit(manager.agent, email);
    const requestId = submitted.body.requestId as number;

    const approved = await admin.agent
      .post(`/api/employee-requests/${requestId}/approve`)
      .send({ jobTitle: "Photographer", hiredAt: "2026-12-01" });

    expect(submitted.status).toBe(201);
    expect(approved.status).toBe(200);
    expect(await countRows("SELECT COUNT(*) AS total FROM USER_ACCOUNTS WHERE Email = ?", [email])).toBe(1);
    expect(
      await countRows(
        "SELECT COUNT(*) AS total FROM EMPLOYEES e JOIN USER_ACCOUNTS u ON u.UserID = e.UserID WHERE u.Email = ?",
        [email],
      ),
    ).toBe(1);
    const request = await queryOne<{
      RequestStatus: string;
      CreatedEmployeeID: number;
      ProcessedByUserID: number;
    }>(getPool(), "SELECT * FROM EMPLOYEE_ACCOUNT_REQUESTS WHERE EmployeeAccountRequestID = ?", [requestId]);
    expect(request).toMatchObject({
      RequestStatus: "APPROVED",
      CreatedEmployeeID: approved.body.employeeId,
      ProcessedByUserID: admin.userId,
    });
    const account = await queryOne<{ CreatedByUserID: number; EmailVerifiedAt: Date | null }>(
      getPool(),
      "SELECT CreatedByUserID, EmailVerifiedAt FROM USER_ACCOUNTS WHERE Email = ?",
      [email],
    );
    expect(account?.CreatedByUserID).toBe(admin.userId);
    expect(account?.EmailVerifiedAt).toBeNull();
    expect((await auditRows("EMPLOYEE_ACCOUNT_REQUESTS", "APPROVE", requestId)).length).toBe(1);
    expect((await auditRows("EMPLOYEE_ACCOUNT_REQUESTS", "CREATE", requestId)).length).toBe(1);
  });

  it("lets the new employee set a password from the email, which also verifies the address", async () => {
    const manager = await createAndLogin("MANAGER");
    const admin = await createAndLogin("ADMIN");
    const email = uniqueEmail("set-password");
    const { body } = await submit(manager.agent, email);
    await admin.agent.post(`/api/employee-requests/${body.requestId}/approve`).send({});

    const reset = await api()
      .post("/api/auth/reset-password")
      .send({ token: lastTokenSentTo(email), password: "EmployeePass1" });
    const agent = await loginAs({ email }, "EmployeePass1");
    const me = await agent.get("/api/auth/me");

    expect(reset.status).toBe(200);
    expect(me.body.user.role).toBe("EMPLOYEE");
    expect(me.body.employee.FullName).toBe("Ben Reyes");
    expect(me.body.permissions).toContain("job.claim");
  });

  it("cannot approve the same request twice", async () => {
    const manager = await createAndLogin("MANAGER");
    const admin = await createAndLogin("ADMIN");
    const { body } = await submit(manager.agent, uniqueEmail("twice"));
    await admin.agent.post(`/api/employee-requests/${body.requestId}/approve`).send({});

    const second = await admin.agent.post(`/api/employee-requests/${body.requestId}/approve`).send({});

    expect(second.status).toBe(409);
  });

  it("rejects a request with a required note and audits it", async () => {
    const manager = await createAndLogin("MANAGER");
    const admin = await createAndLogin("ADMIN");
    const { body } = await submit(manager.agent, uniqueEmail("reject"));

    const noNote = await admin.agent.post(`/api/employee-requests/${body.requestId}/reject`).send({});
    const rejected = await admin.agent
      .post(`/api/employee-requests/${body.requestId}/reject`)
      .send({ adminNote: "No budget this quarter" });

    expect(noNote.status).toBe(400);
    expect(rejected.status).toBe(200);
    expect((await auditRows("EMPLOYEE_ACCOUNT_REQUESTS", "REJECT", body.requestId)).length).toBe(1);
  });

  it("refuses a request for an email that already has an account", async () => {
    const manager = await createAndLogin("MANAGER");
    const existing = await createAndLogin("CUSTOMER");

    const response = await submit(manager.agent, existing.email);

    expect(response.status).toBe(409);
  });

  it("does not let a manager approve, and only shows a manager their own requests", async () => {
    const manager = await createAndLogin("MANAGER");
    const otherManager = await createAndLogin("MANAGER");
    const { body } = await submit(manager.agent, uniqueEmail("own"));

    const approve = await manager.agent.post(`/api/employee-requests/${body.requestId}/approve`).send({});
    const othersList = await otherManager.agent.get("/api/employee-requests/mine");
    const cancelOthers = await otherManager.agent.post(`/api/employee-requests/${body.requestId}/cancel`);
    const cancelOwn = await manager.agent.post(`/api/employee-requests/${body.requestId}/cancel`);

    expect(approve.status).toBe(403);
    expect(
      othersList.body.some(
        (row: { EmployeeAccountRequestID: number }) => row.EmployeeAccountRequestID === body.requestId,
      ),
    ).toBe(false);
    expect(cancelOthers.status).toBe(404);
    expect(cancelOwn.status).toBe(200);
  });
});

describe("account administration", () => {
  it("creates a manager with an employee profile and emails a set-password link", async () => {
    const admin = await createAndLogin("ADMIN");
    const email = uniqueEmail("manager");

    const response = await admin.agent
      .post("/api/admin/managers")
      .send({ email, employeeProfile: { fullName: "Carla Lim", jobTitle: "Studio Manager" } });

    expect(response.status).toBe(201);
    expect(
      await countRows("SELECT COUNT(*) AS total FROM EMPLOYEES WHERE UserID = ?", [response.body.userId]),
    ).toBe(1);
    expect(lastTokenSentTo(email)).toBeTruthy();
    expect((await auditRows("USER_ACCOUNTS", "CREATE", response.body.userId)).length).toBe(1);
  });

  it("adds an employee profile to a manager once, and never to a customer", async () => {
    const admin = await createAndLogin("ADMIN");
    const manager = await createAndLogin("MANAGER");
    const customer = await createAndLogin("CUSTOMER");
    const profile = { fullName: "Dino Manager", jobTitle: "Lead" };

    const added = await admin.agent
      .post(`/api/admin/accounts/${manager.userId}/employee-profile`)
      .send(profile);
    const again = await admin.agent
      .post(`/api/admin/accounts/${manager.userId}/employee-profile`)
      .send(profile);
    const forCustomer = await admin.agent
      .post(`/api/admin/accounts/${customer.userId}/employee-profile`)
      .send(profile);

    expect(added.status).toBe(201);
    expect(again.status).toBe(409);
    expect(forCustomer.status).toBe(400);
    expect((await auditRows("EMPLOYEES", "CREATE", added.body.employeeId)).length).toBe(1);
    const me = await manager.agent.get("/api/auth/me");
    expect(me.body.employee.EmployeeID).toBe(added.body.employeeId);
  });

  it("deactivates and reactivates an account with audit rows", async () => {
    const admin = await createAndLogin("ADMIN");
    const customer = await createAndLogin("CUSTOMER");

    const off = await admin.agent
      .patch(`/api/admin/accounts/${customer.userId}/status`)
      .send({ isActive: false, reason: "Spam" });
    const blocked = await customer.agent.get("/api/auth/me");
    const on = await admin.agent
      .patch(`/api/admin/accounts/${customer.userId}/status`)
      .send({ isActive: true });

    expect(off.status).toBe(200);
    expect(blocked.status).toBe(401);
    expect(on.status).toBe(200);
    expect((await auditRows("USER_ACCOUNTS", "DEACTIVATE", customer.userId))[0]?.Reason).toBe("Spam");
    expect((await auditRows("USER_ACCOUNTS", "ACTIVATE", customer.userId)).length).toBe(1);
  });

  it("does not let an admin deactivate their own account", async () => {
    const admin = await createAndLogin("ADMIN");

    const response = await admin.agent
      .patch(`/api/admin/accounts/${admin.userId}/status`)
      .send({ isActive: false });

    expect(response.status).toBe(400);
  });

  it("deactivates an employee profile, which removes it from the session", async () => {
    const admin = await createAndLogin("ADMIN");
    const employee = await createAndLogin("EMPLOYEE");

    const response = await admin.agent
      .patch(`/api/admin/employees/${employee.employeeId}/status`)
      .send({ isActive: false, reason: "On leave" });
    const me = await employee.agent.get("/api/auth/me");

    expect(response.status).toBe(200);
    expect(me.body.employee.IsActive).toBe(false);
    expect((await auditRows("EMPLOYEES", "DEACTIVATE", employee.employeeId!)).length).toBe(1);
  });
});

describe("role permissions", () => {
  it("grants and removes a permission with audit rows, taking effect at once", async () => {
    const admin = await createAndLogin("ADMIN");
    const employee = await createAndLogin("EMPLOYEE");
    const roles = await admin.agent.get("/api/admin/roles");
    const employeeRole = roles.body.roles.find((role: { RoleName: string }) => role.RoleName === "EMPLOYEE");

    const granted = await admin.agent
      .post(`/api/admin/roles/${employeeRole.RoleID}/permissions`)
      .send({ code: "report.view" });
    const withIt = await employee.agent.get("/api/auth/me");
    const revoked = await admin.agent.delete(
      `/api/admin/roles/${employeeRole.RoleID}/permissions/report.view`,
    );
    const withoutIt = await employee.agent.get("/api/auth/me");

    expect(granted.status).toBe(201);
    expect(withIt.body.permissions).toContain("report.view");
    expect(revoked.status).toBe(200);
    expect(withoutIt.body.permissions).not.toContain("report.view");
    expect(
      (await auditRows("ROLE_PERMISSIONS", "PERMISSION_GRANT", employeeRole.RoleID)).length,
    ).toBeGreaterThan(0);
    expect(
      (await auditRows("ROLE_PERMISSIONS", "PERMISSION_REVOKE", employeeRole.RoleID)).length,
    ).toBeGreaterThan(0);
  });

  it("refuses unknown codes and refuses to lock the ADMIN role out", async () => {
    const admin = await createAndLogin("ADMIN");
    const roles = await admin.agent.get("/api/admin/roles");
    const adminRole = roles.body.roles.find((role: { RoleName: string }) => role.RoleName === "ADMIN");

    const unknown = await admin.agent
      .post(`/api/admin/roles/${adminRole.RoleID}/permissions`)
      .send({ code: "fly.away" });
    const lockout = await admin.agent.delete(`/api/admin/roles/${adminRole.RoleID}/permissions/role.manage`);

    expect(unknown.status).toBe(400);
    expect(lockout.status).toBe(400);
  });
});

describe("system settings", () => {
  it("updates a setting with audit and refuses values outside its rule", async () => {
    const admin = await createAndLogin("ADMIN");

    const tooHigh = await admin.agent.put("/api/admin/settings/DEPOSIT_PERCENTAGE").send({ value: "150" });
    const notNumber = await admin.agent.put("/api/admin/settings/DEPOSIT_PERCENTAGE").send({ value: "abc" });
    const saved = await admin.agent.put("/api/admin/settings/DEPOSIT_PERCENTAGE").send({ value: "40" });
    const list = await admin.agent.get("/api/admin/settings");
    await admin.agent.put("/api/admin/settings/DEPOSIT_PERCENTAGE").send({ value: "30" });

    expect(tooHigh.status).toBe(400);
    expect(notNumber.status).toBe(400);
    expect(saved.status).toBe(200);
    expect(
      list.body.find((row: { ConfigKey: string }) => row.ConfigKey === "DEPOSIT_PERCENTAGE").ConfigValue,
    ).toBe("40");
    const audits = await auditRows("SYSTEM_CONFIGURATIONS", "UPDATE");
    expect(audits.some((row) => JSON.stringify(row.NewValues).includes('"40"'))).toBe(true);
  });

  it("signs emails with the business name and sends replies to the support address", async () => {
    const admin = await createAndLogin("ADMIN");
    const customer = await createAndLogin("CUSTOMER");
    const before = await admin.agent.get("/api/admin/settings");
    const original = (key: string) =>
      before.body.find((row: { ConfigKey: string }) => row.ConfigKey === key).ConfigValue;

    await admin.agent.put("/api/admin/settings/BUSINESS_NAME").send({ value: "Lens and Light" });
    await admin.agent.put("/api/admin/settings/SUPPORT_EMAIL").send({ value: "help@lens.example.com" });
    await api().post("/api/auth/forgot-password").send({ email: customer.email });
    await admin.agent.put("/api/admin/settings/BUSINESS_NAME").send({ value: original("BUSINESS_NAME") });
    await admin.agent.put("/api/admin/settings/SUPPORT_EMAIL").send({ value: original("SUPPORT_EMAIL") });

    const email = lastEmailSentTo(customer.email);
    expect(email.text).toContain(
      "\n\nLens and Light\nQuestions? Reply to this email or write to help@lens.example.com.",
    );
    expect(email.replyTo).toBe("help@lens.example.com");
  });

  it("refuses unknown settings", async () => {
    const admin = await createAndLogin("ADMIN");

    const response = await admin.agent.put("/api/admin/settings/NOT_A_SETTING").send({ value: "1" });

    expect(response.status).toBe(404);
  });
});
