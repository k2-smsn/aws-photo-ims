import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getConfig } from "../../config/env.ts";
import type { EmailMessage } from "./types.ts";

// Writes each email as one JSON file in EMAIL_OUTBOX_DIR, so browser tests running in another process can read
// the links it contains. File names start with the time, so sorting them gives the order of sending.
export async function sendWithFile(message: EmailMessage): Promise<void> {
  const folder = outboxFolder();
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, fileName()), JSON.stringify(stampMessage(message)), "utf8");
}

function outboxFolder(): string {
  const folder = getConfig().EMAIL_OUTBOX_DIR;
  if (!folder) throw new Error("EMAIL_OUTBOX_DIR is required when EMAIL_DRIVER is file");
  return resolve(process.cwd(), folder);
}

function fileName(): string {
  return `${Date.now()}-${randomUUID()}.json`;
}

function stampMessage(message: EmailMessage): EmailMessage & { sentAt: string } {
  return { ...message, sentAt: new Date().toISOString() };
}
