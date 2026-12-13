import { expect, test } from "@playwright/test";

// The deployed site answers over HTTPS, the API behind CloudFront reaches the database, and the single-page app
// loads on a deep link. Nothing here writes to the live database.
test.describe("deployed site, read only", () => {
  test("the home page loads over HTTPS and reports the system online", async ({ page, baseURL }) => {
    expect(baseURL).toMatch(/^https:\/\//);
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Book a photographer for your next event" }),
    ).toBeVisible();
    await expect(page.getByText("System status: online")).toBeVisible();
  });

  test("the health check reports the API and the database as ok", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({ status: "ok", database: "ok" });
  });

  test("a deep link loads the app instead of a CloudFront error", async ({ page }) => {
    const response = await page.goto("/services");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
  });

  test("the login page renders its form", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
  });

  test("an unknown API route answers with a JSON 404", async ({ request }) => {
    const response = await request.get("/api/does-not-exist");
    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
  });
});
