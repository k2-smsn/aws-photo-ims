import { getConfig } from "../../config/env.ts";
import type { EmailMessage } from "./types.ts";

// Prints the email in the terminal. During tests the email is kept in `testOutbox` instead, so a test can read
// the link it contains.
export const testOutbox: EmailMessage[] = [];

export async function sendWithConsole(message: EmailMessage): Promise<void> {
  if (getConfig().NODE_ENV === "test") {
    testOutbox.push(message);
    return;
  }
  console.log(formatForTerminal(message));
}

function formatForTerminal(message: EmailMessage): string {
  const replyTo = message.replyTo ? `Reply-To: ${message.replyTo}\n` : "";
  return `\nEMAIL to ${message.to}\n${replyTo}Subject: ${message.subject}\n\n${message.text}\n`;
}
