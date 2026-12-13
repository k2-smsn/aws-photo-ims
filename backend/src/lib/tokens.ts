import { createHash, randomBytes } from "node:crypto";

// EMAILED TOKENS
// Links for email verification and password resets carry a random 32-byte token. Only its SHA-256 hash is
// stored, so a leaked database cannot be used to take over accounts.

export interface IssuedToken {
  token: string;
  tokenHash: string;
}

export function issueToken(): IssuedToken {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
