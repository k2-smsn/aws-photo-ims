import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/app-error.ts";

// RATE LIMITING
// A fixed window counter kept in memory. That is enough for one API server; several servers would need a
// shared store. The key decides what is counted, such as the client address and the email of a login.

export interface RateLimitOptions {
  windowMs: number;
  // A number, or a function for a limit read from settings that load after this module.
  max: number | (() => number);
  key: (req: Request) => string;
  // Counts only answers that failed, for routes where a success needs no limit but guessing does.
  failuresOnly?: boolean;
}

export interface RateLimiter {
  middleware: RequestHandler;
  reset: () => void;
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const hits = new Map<string, Window>();
  const middleware = options.failuresOnly ? countFailures(hits, options) : countEvery(hits, options);
  return { middleware, reset: () => hits.clear() };
}

function countEvery(hits: Map<string, Window>, options: RateLimitOptions): RequestHandler {
  return (req, _res, next) => {
    const count = countHit(hits, options.key(req), options.windowMs);
    if (count > maxOf(options)) throw tooManyRequests();
    next();
  };
}

// Refuses a client that has used up its failures in the window. A successful answer leaves the count alone.
function countFailures(hits: Map<string, Window>, options: RateLimitOptions): RequestHandler {
  return (req, res, next) => {
    const key = options.key(req);
    if (currentCount(hits, key, options.windowMs) >= maxOf(options)) throw tooManyRequests();
    res.on("finish", () => {
      if (res.statusCode >= 400) countHit(hits, key, options.windowMs);
    });
    next();
  };
}

function currentCount(hits: Map<string, Window>, key: string, windowMs: number): number {
  const current = hits.get(key);
  return current && Date.now() - current.startedAt < windowMs ? current.count : 0;
}

function maxOf(options: RateLimitOptions): number {
  return typeof options.max === "function" ? options.max() : options.max;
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
