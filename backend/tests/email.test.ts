import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getConfig } from "../src/config/env.ts";
import { sendWithFile } from "../src/lib/email/file-driver.ts";

// The file driver is what the browser tests read their verification and reset links from.
describe("file email driver", () => {
  const folder = () => getConfig().EMAIL_OUTBOX_DIR;

  beforeEach(async () => {
    await rm(folder(), { recursive: true, force: true });
  });

  it("writes each email as a JSON file with its recipient, subject and text", async () => {
    await sendWithFile({ to: "ella@example.com", subject: "Verify", text: "Open http://x/verify?token=abc" });

    const files = await readdir(folder());
    expect(files).toHaveLength(1);
    const saved = JSON.parse(await readFile(join(folder(), files[0]!), "utf8"));
    expect(saved).toMatchObject({
      to: "ella@example.com",
      subject: "Verify",
      text: "Open http://x/verify?token=abc",
    });
    expect(Date.parse(saved.sentAt)).not.toBeNaN();
  });

  it("names the files so that sorting them gives the order of sending", async () => {
    await sendWithFile({ to: "a@example.com", subject: "First", text: "1" });
    await new Promise((done) => setTimeout(done, 5));
    await sendWithFile({ to: "a@example.com", subject: "Second", text: "2" });

    const files = (await readdir(folder())).sort();
    const subjects = await Promise.all(
      files.map(async (name) => JSON.parse(await readFile(join(folder(), name), "utf8")).subject),
    );
    expect(subjects).toEqual(["First", "Second"]);
  });
});
