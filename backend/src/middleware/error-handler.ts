import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/app-error.ts";

// JSON ERROR RESPONSES
// Every error leaves the API as `{ error: { code, message, details } }`. Unexpected errors are logged and
// reported as a plain 500, so internal details never reach the client. An error is never stored by CloudFront or
// the browser, even on a route that marked its answer cacheable before it failed.

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const appError = toAppError(error);
  logUnexpected(error, appError);
  res.setHeader("Cache-Control", "no-store");
  res.status(appError.status).json({ error: toBody(appError) });
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`));
};

interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return fromZodError(error);
  if (isBodyParserError(error))
    return new AppError(400, "INVALID_JSON", "The request body is not valid JSON");
  if (isTooLarge(error)) return new AppError(413, "PAYLOAD_TOO_LARGE", "The request body is too large");
  return new AppError(500, "INTERNAL_ERROR", "Something went wrong");
}

function fromZodError(error: ZodError): AppError {
  const details = error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  return new AppError(400, "VALIDATION_ERROR", "The request has invalid fields", details);
}

function isBodyParserError(error: unknown): boolean {
  return error instanceof SyntaxError && "body" in error;
}

// The JSON parser refuses a body over its limit with this type, before any route runs.
function isTooLarge(error: unknown): boolean {
  return (error as { type?: unknown } | null)?.type === "entity.too.large";
}

function logUnexpected(original: unknown, appError: AppError): void {
  if (appError.status < 500) return;
  console.error(original);
}

function toBody(appError: AppError): ErrorBody {
  const body: ErrorBody = { code: appError.code, message: appError.message };
  if (appError.details !== undefined) body.details = appError.details;
  return body;
}
