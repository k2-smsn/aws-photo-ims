import { Router, type Request } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import {
  emailSchema,
  optionalText,
  passwordSchema,
  requiredText,
  optionalPhoneSchema,
} from "../../lib/schemas.ts";
import { endSession, startSession } from "../../lib/session.ts";
import { findAuth, getAuth, requireAuth } from "../../middleware/auth.ts";
import { loadAuthContext } from "../../middleware/auth-context.ts";
import { createRateLimiter } from "../../middleware/rate-limit.ts";
import { parseBody } from "../../middleware/validate.ts";
import { getMe, updateCustomerProfile } from "./me.ts";
import {
  changePassword,
  logIn,
  registerCustomer,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  verifyEmail,
} from "./service.ts";

// AUTH ROUTES
// Answers to resend and forgot-password requests are the same whether or not the email has an account, so the
// endpoints cannot be used to find out who is registered. A password change starts a fresh session on the device
// that made it, while every other session of the account ends.

export const authRouter = Router();

// Ten attempts per address and email in fifteen minutes.
export const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: (req: Request) => `${req.ip}|${String(req.body?.email ?? "").toLowerCase()}`,
});

// Emails cost money and can annoy people, so sending is limited per address.
export const emailLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  key: (req: Request) => `${req.ip}|${String(req.body?.email ?? "").toLowerCase()}`,
});

// Links from emails carry long random tokens, so only guessing needs a limit: twenty failed tries per address in
// fifteen minutes. Working links do not count.
export const tokenLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  key: (req: Request) => req.ip ?? "unknown",
  failuresOnly: true,
});

const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: requiredText(150),
  phoneNumber: optionalPhoneSchema,
  address: optionalText(255),
});
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) });
const emailOnlySchema = z.object({ email: emailSchema });
const tokenSchema = z.object({ token: z.string().min(10).max(200) });
const resetSchema = z.object({ token: z.string().min(10).max(200), password: passwordSchema });
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});
const profileSchema = z.object({
  fullName: requiredText(150),
  phoneNumber: optionalPhoneSchema,
  address: optionalText(255),
});
const SAME_ANSWER = { message: "If the email belongs to an account, a message is on its way." };

authRouter.post("/register", emailLimiter.middleware, async (req, res) => {
  await registerCustomer(parseBody(req, registerSchema));
  res.status(201).json({ message: "Account created. Check your email for the verification link." });
});

authRouter.post("/verify-email", tokenLimiter.middleware, async (req, res) => {
  await verifyEmail(parseBody(req, tokenSchema).token);
  res.json({ message: "Email verified. You can now log in." });
});

authRouter.post("/resend-verification", emailLimiter.middleware, async (req, res) => {
  await resendVerification(parseBody(req, emailOnlySchema).email);
  res.json(SAME_ANSWER);
});

authRouter.post("/login", loginLimiter.middleware, async (req, res) => {
  const { email, password } = parseBody(req, loginSchema);
  const user = await logIn(email, password);
  const session = await startSession(res, user.userId, user.passwordHash);
  const auth = await loadAuthContext(getPool(), session);
  res.json(await getMe(getPool(), auth!));
});

authRouter.post("/logout", (_req, res) => {
  endSession(res);
  res.json({ message: "Logged out" });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  res.json(await getMe(getPool(), getAuth(req)));
});

// The page asks this on every load. A visitor gets 200 with `me: null` instead of a 401, so the browser
// console shows no failed request for someone who is simply not logged in.
authRouter.get("/session", async (req, res) => {
  const auth = await findAuth(req);
  res.json({ me: auth ? await getMe(getPool(), auth) : null });
});

authRouter.post("/forgot-password", emailLimiter.middleware, async (req, res) => {
  await requestPasswordReset(parseBody(req, emailOnlySchema).email);
  res.json(SAME_ANSWER);
});

authRouter.post("/reset-password", tokenLimiter.middleware, async (req, res) => {
  const { token, password } = parseBody(req, resetSchema);
  await resetPassword(token, password);
  res.json({ message: "Password saved. You can now log in." });
});

authRouter.post("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = parseBody(req, changePasswordSchema);
  const userId = getAuth(req).userId;
  const passwordHash = await changePassword(userId, currentPassword, newPassword);
  await startSession(res, userId, passwordHash);
  res.json({ message: "Password changed" });
});

authRouter.put("/profile", requireAuth, async (req, res) => {
  await updateCustomerProfile(getAuth(req), parseBody(req, profileSchema));
  res.json(await getMe(getPool(), getAuth(req)));
});
