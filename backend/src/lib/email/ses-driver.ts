import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { getConfig } from "../../config/env.ts";
import type { EmailMessage } from "./types.ts";

// Sends through Amazon SES with the EC2 instance role, so no AWS keys live in the application. While SES is in
// its sandbox it only delivers to verified addresses.
export async function sendWithSes(message: EmailMessage): Promise<void> {
  await client().send(buildCommand(message));
}

let cachedClient: SESv2Client | undefined;

function client(): SESv2Client {
  cachedClient ??= new SESv2Client({ region: getConfig().AWS_REGION });
  return cachedClient;
}

function buildCommand(message: EmailMessage): SendEmailCommand {
  return new SendEmailCommand({
    FromEmailAddress: getConfig().EMAIL_FROM,
    Destination: { ToAddresses: [message.to] },
    ReplyToAddresses: message.replyTo ? [message.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: message.subject, Charset: "UTF-8" },
        Body: { Text: { Data: message.text, Charset: "UTF-8" } },
      },
    },
  });
}
