import { execFileSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";

// READ-ONLY CHECK OF THE DEPLOYED SITE
// Opens the CloudFront site in Firefox and only reads: the home page, the health check, a deep link and the login
// page. It never logs in, books or pays, so it is safe to run against the live stack at any time. The address comes
// from `E2E_AWS_URL`, or from the `site_url` output of the Terraform state on this machine.

export default defineConfig({
  testDir: "tests-aws",
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { ...devices["Desktop Firefox"], baseURL: siteUrl(), trace: "retain-on-failure" },
});

function siteUrl(): string {
  if (process.env.E2E_AWS_URL) return process.env.E2E_AWS_URL;
  try {
    return execFileSync("terraform", ["-chdir=../infra/terraform", "output", "-raw", "site_url"], {
      encoding: "utf8",
    }).trim();
  } catch {
    throw new Error(
      "Set E2E_AWS_URL to the CloudFront address, or run from a machine with the Terraform state",
    );
  }
}
