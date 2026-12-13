import type { RequestHandler } from "express";

// Prints one line per request when the response finishes: method, path, status and time taken.
export const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => console.log(formatLine(req.method, req.originalUrl, res.statusCode, startedAt)));
  next();
};

function formatLine(method: string, url: string, status: number, startedAt: bigint): string {
  return `${method} ${url} ${status} ${elapsedMilliseconds(startedAt)}ms`;
}

function elapsedMilliseconds(startedAt: bigint): string {
  return (Number(process.hrtime.bigint() - startedAt) / 1e6).toFixed(1);
}
