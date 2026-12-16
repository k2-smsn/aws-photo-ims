import type { Request, RequestHandler } from "express";
import { getConfig } from "../config/env.ts";
import { AppError } from "../lib/app-error.ts";

// CROSS-SITE REQUEST CHECK
// A request that changes something must come from the app's own pages. Browsers say where a request started in
// `Sec-Fetch-Site`, and older browsers at least send `Origin`, so a page on another site, such as a copy of this
// one, cannot make a visitor's browser post to the API. Requests with neither header, such as PayMongo's webhook
// or a script, carry no visitor's cookie and pass. The session cookie's SameSite rule is the second line.

export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!isSafeMethod(req.method) && startedElsewhere(req)) throw crossSiteRequest();
  next();
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
}

// `same-origin` is the app itself and `none` is the person typing an address. Anything else started on another
// site, including a sibling subdomain.
function startedElsewhere(req: Request): boolean {
  const fetchSite = req.header("Sec-Fetch-Site");
  if (fetchSite) return fetchSite !== "same-origin" && fetchSite !== "none";
  const origin = req.header("Origin");
  return origin !== undefined && origin !== appOrigin();
}

function appOrigin(): string {
  return new URL(getConfig().APP_URL).origin;
}

function crossSiteRequest(): AppError {
  return new AppError(403, "CROSS_SITE_REQUEST", "This request must come from the app's own pages");
}
