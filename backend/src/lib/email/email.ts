import { getConfig } from "../../config/env.ts";
import { sendWithConsole } from "./console-driver.ts";
import { sendWithSes } from "./ses-driver.ts";
import type { EmailMessage } from "./types.ts";

// OUTGOING EMAIL
// `EMAIL_DRIVER=console` prints each email in the backend terminal; `ses` sends it through Amazon SES. A failed
// send is logged and does not undo the action that caused it, because every emailed link can be requested again.

export type { EmailMessage } from "./types.ts";

export async function sendEmail(message: EmailMessage): Promise<void> {
  try {
    await pickDriver()(message);
  } catch (error) {
    console.error(`Email to ${message.to} failed`, error);
  }
}

function pickDriver(): (message: EmailMessage) => Promise<void> {
  return getConfig().EMAIL_DRIVER === "ses" ? sendWithSes : sendWithConsole;
}
