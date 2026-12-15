import type { Request, RequestHandler } from "express";
import { getPool } from "../db/pool.ts";
import { AppError } from "../lib/app-error.ts";
import { readSession } from "../lib/session.ts";
import { loadAuthContext, type AuthContext } from "./auth-context.ts";

// AUTHENTICATION AND PERMISSIONS
// `requireAuth` loads the account on every request, so a deactivated account, a removed permission or a new
// password takes effect at once. `requirePermission` checks permission codes from ROLE_PERMISSIONS, never role names.

export type { AuthContext } from "./auth-context.ts";

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
  }
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const context = await findAuth(req);
  if (!context) throw notLoggedIn();
  req.auth = context;
  next();
};

// Returns null for a visitor or a session that no longer counts, for routes that answer both.
export async function findAuth(req: Request): Promise<AuthContext | null> {
  const session = await readSession(req);
  if (session === null) return null;
  return loadAuthContext(getPool(), session);
}

// Passes when the account holds at least one of the given codes.
export function requirePermission(...codes: string[]): RequestHandler {
  return (req, _res, next) => {
    const auth = getAuth(req);
    if (!codes.some((code) => auth.permissions.has(code))) throw forbidden();
    next();
  };
}

export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw notLoggedIn();
  return req.auth;
}

export function hasPermission(auth: AuthContext, code: string): boolean {
  return auth.permissions.has(code);
}

function notLoggedIn(): AppError {
  return new AppError(401, "NOT_AUTHENTICATED", "Please log in");
}

function forbidden(): AppError {
  return new AppError(403, "FORBIDDEN", "You do not have permission for this action");
}
