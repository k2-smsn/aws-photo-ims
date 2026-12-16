import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { getConfig } from "../config/env.ts";

// LOGIN SESSIONS
// A session is a signed JWT in an httpOnly cookie, so page scripts cannot read it. It lasts 8 hours and there is
// no refresh token. SameSite=Lax keeps other sites from sending it with their form posts.
// The token also carries a password stamp, a short keyed hash of the account's PasswordHash. A new password changes
// the stamp, so changing or resetting a password ends every session that was started with the old one.
// Over HTTPS the cookie is named `__Host-session`. Browsers keep a `__Host-` cookie only when it is Secure, has
// path `/` and names no domain, so no other site or subdomain can plant a session of its own in its place. Local
// development runs over plain HTTP and uses the name `session`.

export function sessionCookieName(): string {
  return usesSecureCookie() ? "__Host-session" : "session";
}
const SESSION_HOURS = 8;
const STAMP_LENGTH = 16;

export interface Session {
  userId: number;
  passwordStamp: string;
}

export async function startSession(res: Response, userId: number, passwordHash: string): Promise<Session> {
  const session = { userId, passwordStamp: passwordStamp(passwordHash) };
  const token = await signSessionToken(session);
  res.cookie(sessionCookieName(), token, cookieOptions(SESSION_HOURS * 3600 * 1000));
  return session;
}

export function endSession(res: Response): void {
  res.clearCookie(sessionCookieName(), cookieOptions(undefined));
}

// Returns the session of a valid cookie, or null when the cookie is missing, expired or forged.
export async function readSession(req: Request): Promise<Session | null> {
  const token = readCookie(req.headers.cookie, sessionCookieName());
  if (!token) return null;
  return verifySessionToken(token);
}

// Keyed with the JWT secret, so the stamp in a readable token says nothing about the password hash.
export function passwordStamp(passwordHash: string): string {
  return createHmac("sha256", getConfig().JWT_SECRET)
    .update(passwordHash)
    .digest("base64url")
    .slice(0, STAMP_LENGTH);
}

async function signSessionToken(session: Session): Promise<string> {
  return new SignJWT({ pwd: session.passwordStamp })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(session.userId))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(secretKey());
}

async function verifySessionToken(token: string): Promise<Session | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    return toSession(payload.sub, payload.pwd);
  } catch {
    return null;
  }
}

function toSession(subject: unknown, stamp: unknown): Session | null {
  const userId = Number(subject);
  if (!Number.isInteger(userId) || userId <= 0 || typeof stamp !== "string") return null;
  return { userId, passwordStamp: stamp };
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getConfig().JWT_SECRET);
}

function cookieOptions(maxAge: number | undefined) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: usesSecureCookie(),
    path: "/",
    maxAge,
  };
}

function usesSecureCookie(): boolean {
  return getConfig().NODE_ENV === "production";
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}
