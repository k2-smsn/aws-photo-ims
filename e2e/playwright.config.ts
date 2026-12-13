import { defineConfig, devices } from "@playwright/test";
import { TARGETS, apiUrl, webUrl, type Target, type TargetName } from "./support/env.ts";
import type { TestOptions } from "./support/fixtures.ts";

// BROWSER TESTS
// One spec per part of `docs/MANUAL_CHECKLIST.md`, in Firefox. Playwright starts two API and Vite pairs with
// their own databases: `checklist` runs the parts against an empty studio, `demo` runs the role tour against the
// demo data. Specs share a database and the minute scheduler, so they run one at a time.
// `playwright.aws.config.ts` holds the read-only check of the deployed site. `E2E_REUSE=1` keeps using test
// servers that are already running, which saves the start-up while writing tests.

const REUSE = process.env.E2E_REUSE === "1";

export default defineConfig<TestOptions>({
  testDir: "tests",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    ...devices["Desktop Firefox"],
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    project("checklist", "main", /part(0\d|1[01])-.*\.spec\.ts/),
    project("demo", "demo", /part12-.*\.spec\.ts/),
  ],
  webServer: [...servers(TARGETS.main), ...servers(TARGETS.demo)],
});

function project(name: string, target: TargetName, testMatch: RegExp) {
  return { name, testMatch, use: { baseURL: webUrl(TARGETS[target]), target } };
}

function servers(target: Target) {
  return [
    {
      command: `node scripts/start-api.mjs ${target.name}`,
      url: `${apiUrl(target)}/api/health`,
      timeout: 240_000,
      reuseExistingServer: REUSE,
      stdout: "ignore" as const,
      stderr: "pipe" as const,
    },
    {
      command: `npx vite --port ${target.webPort} --strictPort --bypass-lock`,
      cwd: "../frontend",
      url: webUrl(target),
      timeout: 60_000,
      reuseExistingServer: REUSE,
      env: { API_PROXY_TARGET: apiUrl(target) },
    },
  ];
}
