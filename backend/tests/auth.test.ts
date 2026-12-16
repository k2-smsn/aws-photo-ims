import { describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { getConfig } from "../src/config/env.ts";
import { getPool } from "../src/db/pool.ts";
import { execute } from "../src/db/query.ts";
import {
  TEST_PASSWORD,
  api,
  auditRows,
  countRows,
  createUser,
  emailsSentTo,
  lastTokenSentTo,
  loginAs,
  newAgent,
  uniqueEmail,
} from "./helpers.ts";

function registration(email: string) {
  return {
    email,
    password: TEST_PASSWORD,
    fullName: "Ana Santos",
    phoneNumber: "09171234567",
    address: "Makati",
  };
}

describe("customer registration", () => {
  it("creates one account and one customer profile, audits it and emails a verification link", async () => {
    const email = uniqueEmail("register");

    const response = await api().post("/api/auth/register").send(registration(email));

    expect(response.status).toBe(201);
    expect(await countRows("SELECT COUNT(*) AS total FROM USER_ACCOUNTS WHERE Email = ?", [email])).toBe(1);
    expect(
      await countRows(
        "SELECT COUNT(*) AS total FROM CUSTOMERS c JOIN USER_ACCOUNTS u ON u.UserID = c.UserID WHERE u.Email = ?",
        [email],
      ),
    ).toBe(1);
    const audits = await auditRows("USER_ACCOUNTS", "CREATE");
    expect(audits.some((row) => JSON.stringify(row.NewValues).includes(email))).toBe(true);
    expect(emailsSentTo(email)).toBe(1);
  });

  it("stores only the hash of the verification token", async () => {
    const email = uniqueEmail("hash");
    await api().post("/api/auth/register").send(registration(email));
    const token = lastTokenSentTo(email);

    expect(
      await countRows("SELECT COUNT(*) AS total FROM EMAIL_VERIFICATION_TOKENS WHERE TokenHash = ?", [token]),
    ).toBe(0);
  });

  it("rejects a duplicate email, even in different letter case", async () => {
    const email = uniqueEmail("duplicate");
    await api().post("/api/auth/register").send(registration(email));

    const response = await api().post("/api/auth/register").send(registration(email.toUpperCase()));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("rejects invalid input with field details", async () => {
    const response = await api()
      .post("/api/auth/register")
      .send({ email: "not-an-email", password: "short" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.details.map((item: { path: string }) => item.path)).toEqual(
      expect.arrayContaining(["email", "password", "fullName"]),
    );
  });
});

describe("email verification and login", () => {
  it("blocks login until the email is verified, then allows it", async () => {
    const email = uniqueEmail("verify");
    await api().post("/api/auth/register").send(registration(email));

    const blocked = await api().post("/api/auth/login").send({ email, password: TEST_PASSWORD });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("EMAIL_NOT_VERIFIED");

    const verified = await api()
      .post("/api/auth/verify-email")
      .send({ token: lastTokenSentTo(email) });
    expect(verified.status).toBe(200);

    const agent = newAgent();
    const login = await agent.post("/api/auth/login").send({ email, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.headers["set-cookie"]?.[0]).toMatch(/session=.+HttpOnly/i);
    expect(login.body.user.role).toBe("CUSTOMER");
    expect(login.body.permissions).toContain("booking.create.own");
    expect(login.body.customer.FullName).toBe("Ana Santos");

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it("does not accept a verification link twice", async () => {
    const email = uniqueEmail("twice");
    await api().post("/api/auth/register").send(registration(email));
    const token = lastTokenSentTo(email);
    await api().post("/api/auth/verify-email").send({ token });

    const second = await api().post("/api/auth/verify-email").send({ token });

    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe("INVALID_LINK");
  });

  it("does not accept an expired verification link", async () => {
    const email = uniqueEmail("expired");
    await api().post("/api/auth/register").send(registration(email));
    await execute(
      getPool(),
      `UPDATE EMAIL_VERIFICATION_TOKENS t JOIN USER_ACCOUNTS u ON u.UserID = t.UserID
       SET t.ExpiresAt = NOW() - INTERVAL 1 MINUTE WHERE u.Email = ?`,
      [email],
    );

    const response = await api()
      .post("/api/auth/verify-email")
      .send({ token: lastTokenSentTo(email) });

    expect(response.status).toBe(400);
  });

  it("resends a verification link to an unverified customer", async () => {
    const email = uniqueEmail("resend");
    await api().post("/api/auth/register").send(registration(email));

    const response = await api().post("/api/auth/resend-verification").send({ email });

    expect(response.status).toBe(200);
    expect(emailsSentTo(email)).toBe(2);
  });

  it("audits a successful login with the user and a failed one without", async () => {
    const user = await createUser("CUSTOMER");
    await loginAs(user);
    const failed = await api()
      .post("/api/auth/login")
      .send({ email: user.email, password: "WrongPassword1" });

    expect(failed.status).toBe(401);
    expect((await auditRows("USER_ACCOUNTS", "LOGIN", user.userId)).length).toBe(1);
    const failures = await auditRows("USER_ACCOUNTS", "LOGIN_FAILED");
    const mine = failures.filter((row) => JSON.stringify(row.NewValues).includes(user.email));
    expect(mine.length).toBe(1);
    expect(mine[0]?.UserID).toBeNull();
  });

  it("gives the same answer for an unknown email and a wrong password", async () => {
    const user = await createUser("CUSTOMER");

    const unknown = await api()
      .post("/api/auth/login")
      .send({ email: uniqueEmail("nobody"), password: TEST_PASSWORD });
    const wrong = await api().post("/api/auth/login").send({ email: user.email, password: "WrongPassword1" });

    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it("refuses an inactive account", async () => {
    const user = await createUser("CUSTOMER", { active: false });

    const response = await api().post("/api/auth/login").send({ email: user.email, password: TEST_PASSWORD });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ACCOUNT_INACTIVE");
  });

  it("answers the session check with 200 for a visitor and the account when logged in", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);

    const visitor = await api().get("/api/auth/session");
    const forged = await api().get("/api/auth/session").set("Cookie", "session=not.a.real.token");
    const loggedIn = await agent.get("/api/auth/session");

    expect(visitor.status).toBe(200);
    expect(visitor.body).toEqual({ me: null });
    expect(forged.status).toBe(200);
    expect(forged.body).toEqual({ me: null });
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body.me.user.email).toBe(user.email);
  });

  it("ends an open session as soon as the account is deactivated", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);
    await execute(getPool(), "UPDATE USER_ACCOUNTS SET IsActive = FALSE WHERE UserID = ?", [user.userId]);

    const me = await agent.get("/api/auth/me");

    expect(me.status).toBe(401);
  });

  it("rejects a forged session cookie", async () => {
    const response = await api().get("/api/auth/me").set("Cookie", "session=not.a.real.token");

    expect(response.status).toBe(401);
  });

  it("logs out by clearing the cookie", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);

    await agent.post("/api/auth/logout");
    const me = await agent.get("/api/auth/me");

    expect(me.status).toBe(401);
  });

  it("limits repeated login attempts", async () => {
    const email = uniqueEmail("limited");
    const attempts = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      attempts.push((await api().post("/api/auth/login").send({ email, password: "WrongPassword1" })).status);
    }

    expect(attempts.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(attempts[10]).toBe(429);
  });
});

describe("password reset", () => {
  it("resets the password with a single-use link", async () => {
    const user = await createUser("CUSTOMER");
    await api().post("/api/auth/forgot-password").send({ email: user.email });
    const token = lastTokenSentTo(user.email);

    const reset = await api().post("/api/auth/reset-password").send({ token, password: "BrandNewPass9" });
    const reused = await api().post("/api/auth/reset-password").send({ token, password: "AnotherPass9" });

    expect(reset.status).toBe(200);
    expect(reused.status).toBe(400);
    await expect(loginAs(user, "BrandNewPass9")).resolves.toBeDefined();
    expect((await auditRows("USER_ACCOUNTS", "PASSWORD_RESET", user.userId)).length).toBe(1);
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const email = uniqueEmail("unknown");

    const response = await api().post("/api/auth/forgot-password").send({ email });

    expect(response.status).toBe(200);
    expect(emailsSentTo(email)).toBe(0);
  });

  it("changes the password when the current one is right", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);

    const wrong = await agent
      .post("/api/auth/change-password")
      .send({ currentPassword: "nope", newPassword: "Changed123" });
    const right = await agent
      .post("/api/auth/change-password")
      .send({ currentPassword: TEST_PASSWORD, newPassword: "Changed123" });

    expect(wrong.status).toBe(400);
    expect(right.status).toBe(200);
    await expect(loginAs(user, "Changed123")).resolves.toBeDefined();
  });

  it("ends other sessions on a password change but keeps the device that made it", async () => {
    const user = await createUser("CUSTOMER");
    const changer = await loginAs(user);
    const otherDevice = await loginAs(user);

    const change = await changer
      .post("/api/auth/change-password")
      .send({ currentPassword: TEST_PASSWORD, newPassword: "Changed123" });

    expect(change.status).toBe(200);
    expect((await otherDevice.get("/api/auth/me")).status).toBe(401);
    expect((await changer.get("/api/auth/me")).status).toBe(200);
  });

  it("ends every session when the password is reset", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);
    await api().post("/api/auth/forgot-password").send({ email: user.email });
    const token = lastTokenSentTo(user.email);

    const reset = await api().post("/api/auth/reset-password").send({ token, password: "BrandNewPass9" });

    expect(reset.status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("refuses a session token without a password stamp", async () => {
    const user = await createUser("CUSTOMER");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(user.userId))
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(getConfig().JWT_SECRET));

    const me = await api().get("/api/auth/me").set("Cookie", `session=${token}`);

    expect(me.status).toBe(401);
  });
});

describe("customer profile", () => {
  it("updates the customer's own profile and audits it", async () => {
    const user = await createUser("CUSTOMER");
    const agent = await loginAs(user);

    const response = await agent
      .put("/api/auth/profile")
      .send({ fullName: "Maria Cruz", phoneNumber: "09181234567", address: "" });

    expect(response.status).toBe(200);
    expect(response.body.customer).toMatchObject({
      FullName: "Maria Cruz",
      PhoneNumber: "09181234567",
      Address: null,
    });
    expect((await auditRows("CUSTOMERS", "UPDATE", user.customerId!)).length).toBe(1);
  });

  it("refuses the customer profile to staff", async () => {
    const user = await createUser("EMPLOYEE");
    const agent = await loginAs(user);

    const response = await agent.put("/api/auth/profile").send({ fullName: "Staff" });

    expect(response.status).toBe(403);
  });
});
