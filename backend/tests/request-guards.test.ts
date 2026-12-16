import { describe, expect, it } from "vitest";
import { TEST_PASSWORD, api, createAndLogin, createService, uniqueEmail } from "./helpers.ts";

// REQUEST GUARDS
// Checks that apply to every request before any route runs: where a request came from, how many arrive from one
// address, the headers on every answer, and the shape of text a form may send.

function registration(overrides: Record<string, unknown> = {}) {
  return {
    email: uniqueEmail("guard"),
    password: TEST_PASSWORD,
    fullName: "Ana Santos",
    phoneNumber: "09171234567",
    ...overrides,
  };
}

describe("cross-site requests", () => {
  it("refuses a change a browser started on another site", async () => {
    const response = await api()
      .post("/api/auth/register")
      .set("Sec-Fetch-Site", "cross-site")
      .send(registration());

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CROSS_SITE_REQUEST");
  });

  it("refuses a change from a sibling subdomain", async () => {
    const response = await api().post("/api/auth/logout").set("Sec-Fetch-Site", "same-site");

    expect(response.status).toBe(403);
  });

  it("refuses a change whose Origin is another site when the browser sends no Sec-Fetch-Site", async () => {
    const response = await api().post("/api/auth/logout").set("Origin", "https://copy-of-the-site.example");

    expect(response.status).toBe(403);
  });

  it("accepts a change from the app's own pages", async () => {
    const fromFetchSite = await api().post("/api/auth/logout").set("Sec-Fetch-Site", "same-origin");
    const fromOrigin = await api().post("/api/auth/logout").set("Origin", "http://localhost:5173");

    expect(fromFetchSite.status).toBe(200);
    expect(fromOrigin.status).toBe(200);
  });

  it("accepts a request with neither header, such as a server calling the API", async () => {
    const response = await api().post("/api/auth/logout");

    expect(response.status).toBe(200);
  });

  it("lets another site read public pages", async () => {
    const response = await api().get("/api/catalog/categories").set("Sec-Fetch-Site", "cross-site");

    expect(response.status).toBe(200);
  });

  it("still lets PayMongo's webhook through, which is judged by its signature instead", async () => {
    const response = await api()
      .post("/api/webhooks/paymongo")
      .set("Sec-Fetch-Site", "cross-site")
      .set("Content-Type", "application/json")
      .send("{}");

    expect(response.body.error.code).toBe("INVALID_SIGNATURE");
  });
});

describe("request limits", () => {
  it("answers 429 once one address sends more than 300 requests in a minute", async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 301; index++) statuses.push((await api().get("/api/health")).status);

    expect(statuses.slice(0, 300).every((status) => status === 200)).toBe(true);
    expect(statuses[300]).toBe(429);
  });

  it("stops guessing email link tokens after twenty failures, while working links never count", async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 21; index++) {
      const response = await api()
        .post("/api/auth/verify-email")
        .send({ token: `not-a-token-${index}` });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 20).every((status) => status === 400 || status === 404)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe("answer headers", () => {
  it("turns off browser features the app never uses", async () => {
    const response = await api().get("/api/health");

    expect(response.headers["permissions-policy"]).toContain("camera=()");
  });

  it("lets CloudFront cache the public catalog for a minute but never a signed-in answer", async () => {
    await createService();
    const { agent: manager } = await createAndLogin("MANAGER");

    const publicList = await api().get("/api/catalog/services");
    const managerList = await manager.get("/api/services");

    expect(publicList.headers["cache-control"]).toBe("public, max-age=0, s-maxage=60");
    expect(managerList.headers["cache-control"]).toBeUndefined();
  });

  it("never lets CloudFront cache a catalog error", async () => {
    const missing = await api().get("/api/catalog/services/999999");
    const invalid = await api().get("/api/catalog/services?categoryId=abc");

    expect(missing.status).toBe(404);
    expect(missing.headers["cache-control"]).toBe("no-store");
    expect(invalid.status).toBe(400);
    expect(invalid.headers["cache-control"]).toBe("no-store");
  });
});

describe("form text", () => {
  it("refuses a phone number that is not digits and separators", async () => {
    const letters = await api()
      .post("/api/auth/register")
      .send(registration({ phoneNumber: "call me" }));
    const tooShort = await api()
      .post("/api/auth/register")
      .send(registration({ phoneNumber: "0917" }));

    expect(letters.status).toBe(400);
    expect(tooShort.status).toBe(400);
  });

  it("accepts local and international phone formats", async () => {
    const local = await api()
      .post("/api/auth/register")
      .send(registration({ phoneNumber: "0917 123 4567" }));
    const international = await api()
      .post("/api/auth/register")
      .send(registration({ phoneNumber: "+63 (917) 123-4567" }));

    expect(local.status).toBe(201);
    expect(international.status).toBe(201);
  });

  it("refuses hidden control characters but keeps line breaks", async () => {
    const nullByte = await api()
      .post("/api/auth/register")
      .send(registration({ fullName: "Ana\u0000Santos" }));
    const { agent: customer } = await createAndLogin("CUSTOMER");
    const multiline = await customer
      .put("/api/auth/profile")
      .send({ fullName: "Ana Santos", address: "Unit 4\nMakati" });

    expect(nullByte.status).toBe(400);
    expect(multiline.status).toBe(200);
  });
});
