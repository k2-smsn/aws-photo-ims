import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { getConfig } from "../config/env.ts";

// PASSWORD HASHING
// Passwords are stored as bcrypt hashes. Staff accounts start with the hash of a random secret nobody knows, so
// they cannot log in until their owner sets a password through the emailed link.

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, cost());
}

export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? (await dummyHash()));
  return hash !== undefined && matches;
}

export async function unusablePasswordHash(): Promise<string> {
  return hashPassword(randomBytes(32).toString("hex"));
}

// Called when the server starts, so the first login with an unknown email does not pay for making the dummy hash
// and take twice as long as a wrong password.
export function prepareDummyHash(): void {
  void dummyHash();
}

let cachedDummyHash: Promise<string> | undefined;

// Tests use the lowest cost so the suite stays fast; every other environment uses cost 12.
function cost(): number {
  return getConfig().NODE_ENV === "test" ? 4 : 12;
}

// A real hash of a random value, so an unknown email takes as long to reject as a wrong password.
function dummyHash(): Promise<string> {
  cachedDummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return cachedDummyHash;
}
