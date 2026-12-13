import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/app-error.ts";

// RATE LIMITING
// A fixed window counter kept in memory. That is enough for one API server; several servers would need a
// shared store. The key decides what is counted, such as the client address and the email of a login.

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  key: (req: Request) => string;
}

export interface RateLimiter {
  middleware: RequestHandler;
  reset: () => void;
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const hits = new Map<string, Window>();
  const middleware: RequestHandler = (req, _res, next) => {
    const count = countHit(hits, options.key(req), options.windowMs);
    if (count > options.max) throw tooManyRequests();
    next();
  };
  return { middleware, reset: () => hits.clear() };
}

interface Window {
  startedAt: number;
  count: number;
}

const PRUNE_ABOVE = 10000;

function countHit(hits: Map<string, Window>, key: string, windowMs: number): number {
  const now = Date.now();
  if (hits.size > PRUNE_ABOVE) pruneExpired(hits, now, windowMs);
  const current = hits.get(key);
  const window = current && now - current.startedAt < windowMs ? current : { startedAt: now, count: 0 };
  window.count += 1;
  hits.set(key, window);
  return window.count;
}

function tooManyRequests(): AppError {
  return new AppError(
    429,
    "TOO_MANY_REQUESTS",
    "Too many attempts. Please wait a few minutes and try again.",
  );
}

function pruneExpired(hits: Map<string, Window>, now: number, windowMs: number): void {
  for (const [key, window] of hits) {
    if (now - window.startedAt >= windowMs) hits.delete(key);
  }
}
