import type { Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { getConfig } from "../config/env.ts";

// LOGIN SESSIONS
// A session is a signed JWT in an httpOnly cookie, so page scripts cannot read it. It lasts 8 hours and there is
// no refresh token. SameSite=Lax keeps other sites from sending it with their form posts.

export const SESSION_COOKIE = "session";
const SESSION_HOURS = 8;

export async function startSession(res: Response, userId: number): Promise<void> {
  const token = await signSessionToken(userId);
  res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_HOURS * 3600 * 1000));
}

export function endSession(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions(undefined));
}

// Returns the user ID of a valid session, or null when the cookie is missing, expired or forged.
export async function readSession(req: Request): Promise<number | null> {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) return null;
  return verifySessionToken(token);
}

async function signSessionToken(userId: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(secretKey());
}

async function verifySessionToken(token: string): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    const userId = Number(payload.sub);
    return Number.isInteger(userId) && userId > 0 ? userId : null;
  } catch {
    return null;
  }
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getConfig().JWT_SECRET);
}

function cookieOptions(maxAge: number | undefined) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: getConfig().NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}
