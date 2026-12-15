import { getConfig } from "../../config/env.ts";
import { brandMessage } from "./brand-message.ts";
import { sendWithConsole } from "./console-driver.ts";
import { sendWithFile } from "./file-driver.ts";
import { sendWithSes } from "./ses-driver.ts";
import type { EmailMessage } from "./types.ts";

// OUTGOING EMAIL
// `EMAIL_DRIVER=console` prints each email in the backend terminal, `file` writes it to EMAIL_OUTBOX_DIR for the
// browser tests, and `ses` sends it through Amazon SES. A failed send is logged and does not undo the action that
// caused it, because every emailed link can be requested again. Every email is signed with the business name and
// answers go to the support address, both from SYSTEM_CONFIGURATIONS.

export type { EmailMessage } from "./types.ts";

export async function sendEmail(message: EmailMessage): Promise<void> {
  try {
    await pickDriver()(await brandMessage(message));
  } catch (error) {
    console.error(`Email to ${message.to} failed`, error);
  }
}

type EmailDriver = (message: EmailMessage) => Promise<void>;

const DRIVERS: Record<"console" | "file" | "ses", EmailDriver> = {
  console: sendWithConsole,
  file: sendWithFile,
  ses: sendWithSes,
};

function pickDriver(): EmailDriver {
  return DRIVERS[getConfig().EMAIL_DRIVER];
}
