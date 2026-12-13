import { getConfig } from "../../config/env.ts";
import { sendEmail } from "../../lib/email/email.ts";

// ACCOUNT EMAILS
// Each email carries a link to a frontend page that posts the token back to the API.

export async function sendVerificationEmail(to: string, token: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Verify your email address",
    text: `Welcome! Open this link to verify your email address and activate your account:\n\n${link("/verify-email", token)}\n\nIf you did not register, ignore this email.`,
  });
}

export async function sendPasswordResetEmail(to: string, token: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Reset your password",
    text: `Open this link to choose a new password:\n\n${link("/reset-password", token)}\n\nIf you did not ask for this, ignore this email.`,
  });
}

export async function sendSetPasswordEmail(to: string, token: string, roleName: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Your staff account is ready",
    text: `A ${roleName.toLowerCase()} account was created for you. Open this link to set your password:\n\n${link("/reset-password", token)}`,
  });
}

function link(path: string, token: string): string {
  return `${getConfig().APP_URL}${path}?token=${encodeURIComponent(token)}`;
}
