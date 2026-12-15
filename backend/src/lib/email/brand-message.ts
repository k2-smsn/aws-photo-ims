import { getPool } from "../../db/pool.ts";
import { getBusinessProfile, type BusinessProfile } from "../settings.ts";
import type { EmailMessage } from "./types.ts";

// Signs the email with the business name and sends replies to the support address, read on every send so a change
// on the settings page applies to the next email.
export async function brandMessage(message: EmailMessage): Promise<EmailMessage> {
  const business = await getBusinessProfile(getPool());
  return { ...message, text: addSignOff(message.text, business), replyTo: business.supportEmail };
}

function addSignOff(text: string, business: BusinessProfile): string {
  return `${text}\n\n${business.name}\nQuestions? Reply to this email or write to ${business.supportEmail}.`;
}
