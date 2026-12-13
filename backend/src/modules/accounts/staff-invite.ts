import type { Db } from "../../db/query.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { issueToken } from "../../lib/tokens.ts";
import { insertPasswordResetToken } from "./repo.ts";

// A new staff account gets a password reset token instead of a password. Using it sets the password and
// verifies the email address, because only the owner of the address can open the link.
export async function issueSetPasswordToken(db: Db, userId: number): Promise<string> {
  const lifetimeHours = await getNumberSetting(db, "STAFF_SET_PASSWORD_EXPIRY_HOURS");
  const { token, tokenHash } = issueToken();
  await insertPasswordResetToken(db, userId, tokenHash, lifetimeHours);
  return token;
}
