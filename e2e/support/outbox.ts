import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { TARGETS, outboxDir, type Target } from "./env.ts";

// EMAIL OUTBOX
// The test API writes every email as a JSON file (`EMAIL_DRIVER=file`), so a test can wait for one and open the
// link inside it, the way a person would from their inbox.

export interface Email {
  to: string;
  subject: string;
  text: string;
  sentAt: string;
}

// Waits until the address has received `count` emails whose subject matches, and returns the latest of them.
export async function waitForEmail(
  to: string,
  subject: string | RegExp,
  options: { count?: number; target?: Target } = {},
): Promise<Email> {
  const count = options.count ?? 1;
  const target = options.target ?? TARGETS.main;
  let found: Email[] = [];
  await expect
    .poll(async () => (found = await emailsTo(to, subject, target)).length, {
      message: `email "${subject}" to ${to}`,
      timeout: 15_000,
    })
    .toBeGreaterThanOrEqual(count);
  return found[found.length - 1]!;
}

// Every matching email to the address, oldest first.
export async function emailsTo(to: string, subject: string | RegExp, target: Target = TARGETS.main) {
  const all = await readOutbox(target);
  return all.filter((email) => email.to === to && matches(email.subject, subject));
}

export function linkIn(email: Email): string {
  const link = email.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`No link in the email "${email.subject}" to ${email.to}`);
  return link;
}

export function tokenIn(email: Email): string {
  const token = new URL(linkIn(email)).searchParams.get("token");
  if (!token) throw new Error(`No token in the email "${email.subject}" to ${email.to}`);
  return token;
}

async function readOutbox(target: Target): Promise<Email[]> {
  const folder = outboxDir(target);
  const names = (await readdir(folder).catch(() => [] as string[])).filter((name) => name.endsWith(".json"));
  const emails = await Promise.all(names.sort().map((name) => readFile(join(folder, name), "utf8")));
  return emails.map((text) => JSON.parse(text) as Email);
}

function matches(subject: string, wanted: string | RegExp): boolean {
  return typeof wanted === "string" ? subject.includes(wanted) : wanted.test(subject);
}
