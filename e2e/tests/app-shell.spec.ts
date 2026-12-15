import { expect, test } from "../support/fixtures.ts";

// The app shell, the health check and unknown pages.
test.describe("App shell", () => {
  test("home page shows the studio and an online system status", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Someone Photography" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Book a photographer for your next event" }),
    ).toBeVisible();
    await expect(page.getByText("System status: online")).toBeVisible();
  });

  // The browser logs every failed request in red in DevTools, so a visitor's page load must not get any.
  test("a visitor's page load makes no failed API request", async ({ page }) => {
    const failed: string[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/") && response.status() >= 400) {
        failed.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto("/");
    await expect(page.getByText("System status: online")).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
    expect(failed).toEqual([]);
  });

  test("status shows offline when the API does not answer", async ({ page }) => {
    await page.route("**/api/health", (route) => route.abort());
    await page.goto("/");
    await expect(page.getByText("System status: offline")).toBeVisible();
  });

  test("an unknown page shows Page not found with a link home", async ({ page }) => {
    await page.goto("/some-unknown-page");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.getByRole("link", { name: "Back to the home page" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("the health endpoint reports the API and database as ok", async ({ request, baseURL }) => {
    const response = await request.get(`${baseURL}/api/health`);
    expect(await response.json()).toEqual({ status: "ok", database: "ok" });
  });
});
