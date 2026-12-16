import { getConfig } from "../config/env.ts";
import { createRateLimiter } from "./rate-limit.ts";

// REQUESTS PER CLIENT ADDRESS
// A ceiling on every API call from one address, far above what a person clicking through the app sends, so one
// client cannot flood the server. The busiest page with the notification bell sends a few requests a minute.
// Stricter limits on login, email and token routes sit on top of this one.
export const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: () => getConfig().API_REQUESTS_PER_MINUTE,
  key: (req) => req.ip ?? "unknown",
});
