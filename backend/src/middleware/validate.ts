import type { Request } from "express";
import type { z } from "zod";

// REQUEST VALIDATION
// Route handlers read the body, query and route parameters only through these functions, so every input is
// checked by a zod schema before use. A failed check becomes a 400 response through the error handler.

export function parseBody<S extends z.ZodType>(req: Request, schema: S): z.infer<S> {
  return schema.parse(req.body ?? {});
}

export function parseQuery<S extends z.ZodType>(req: Request, schema: S): z.infer<S> {
  return schema.parse(req.query);
}

export function parseParams<S extends z.ZodType>(req: Request, schema: S): z.infer<S> {
  return schema.parse(req.params);
}
