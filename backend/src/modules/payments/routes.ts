import { Router } from "express";
import { z } from "zod";
import { getConfig } from "../../config/env.ts";
import { getPool } from "../../db/pool.ts";
import { queryOne } from "../../db/query.ts";
import { AppError } from "../../lib/app-error.ts";
import { positiveMoneySchema } from "../../lib/money.ts";
import { usesFakePaymongo } from "../../lib/paymongo.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import {
  acceptTicket,
  cancelTicket,
  listTickets,
  openTicket,
  rejectTicket,
  resolveTicket,
} from "./cash-service.ts";
import { getOwnPaymentStatus, recordPaidCheckout, startCheckout } from "./online-service.ts";

// PAYMENT ROUTES
export const invoicePaymentsRouter = Router();
export const paymentsRouter = Router();
export const paymentTicketsRouter = Router();
invoicePaymentsRouter.use(requireAuth);
paymentsRouter.use(requireAuth);
paymentTicketsRouter.use(requireAuth);

const checkoutSchema = z.object({ type: z.enum(["deposit", "balance"]) });
const ticketSchema = z.object({ amount: positiveMoneySchema, note: optionalText(1000) });
const resolveSchema = z.object({ receiptNumber: z.string().trim().min(1).max(100) });
const rejectSchema = z.object({ reason: requiredText(500) });
const ticketFilterSchema = z.object({
  status: z.enum(["OPEN", "ACCEPTED", "RESOLVED", "REJECTED", "CANCELLED"]).optional(),
});

invoicePaymentsRouter.post("/:id/checkout", requirePermission("payment.create.own"), async (req, res) => {
  const { type } = parseBody(req, checkoutSchema);
  res.status(201).json(await startCheckout(getAuth(req), parseParams(req, idParamSchema).id, type));
});

invoicePaymentsRouter.post(
  "/:id/payment-tickets",
  requirePermission("payment.create.own"),
  async (req, res) => {
    const { amount, note } = parseBody(req, ticketSchema);
    const ticketId = await openTicket(getAuth(req), parseParams(req, idParamSchema).id, amount, note);
    res.status(201).json({ ticketId });
  },
);

paymentsRouter.get("/:id", requirePermission("payment.create.own"), async (req, res) => {
  res.json(await getOwnPaymentStatus(getAuth(req), parseParams(req, idParamSchema).id));
});

// Development only, with the fake PayMongo driver: plays the part of PayMongo's webhook for the fake checkout
// page. It goes through the same handler as the real webhook.
paymentsRouter.post("/:id/simulate-paid", requirePermission("payment.create.own"), async (req, res) => {
  if (getConfig().NODE_ENV === "production" || !usesFakePaymongo())
    throw new AppError(404, "NOT_FOUND", "Not available");
  const status = await getOwnPaymentStatus(getAuth(req), parseParams(req, idParamSchema).id);
  const row = await queryOne<{ ProviderCheckoutID: string | null }>(
    getPool(),
    "SELECT ProviderCheckoutID FROM PAYMENTS WHERE PaymentID = ?",
    [status.PaymentID],
  );
  const outcome = await recordPaidCheckout({
    checkoutSessionId: row?.ProviderCheckoutID ?? "",
    metadataPaymentId: status.PaymentID,
    providerPaymentId: `pay_fake_${status.PaymentID}_${Date.now().toString(36)}`,
    amountCentavos: Math.round(Number(status.PaymentAmount) * 100),
  });
  res.json({ outcome });
});

paymentTicketsRouter.get("/mine", requirePermission("payment.create.own"), async (req, res) => {
  res.json(
    await listTickets({ customerId: getAuth(req).customerId ?? -1, ...parseQuery(req, ticketFilterSchema) }),
  );
});

paymentTicketsRouter.get("/", requirePermission("payticket.handle"), async (req, res) => {
  res.json(await listTickets(parseQuery(req, ticketFilterSchema)));
});

paymentTicketsRouter.post("/:id/cancel", requirePermission("payment.create.own"), async (req, res) => {
  await cancelTicket(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Ticket cancelled" });
});

paymentTicketsRouter.post("/:id/accept", requirePermission("payticket.handle"), async (req, res) => {
  await acceptTicket(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Ticket accepted" });
});

paymentTicketsRouter.post("/:id/resolve", requirePermission("payticket.handle"), async (req, res) => {
  const { receiptNumber } = parseBody(req, resolveSchema);
  const paymentId = await resolveTicket(getAuth(req), parseParams(req, idParamSchema).id, receiptNumber);
  res.json({ paymentId });
});

paymentTicketsRouter.post("/:id/reject", requirePermission("payticket.handle"), async (req, res) => {
  await rejectTicket(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, rejectSchema).reason);
  res.json({ message: "Ticket rejected" });
});
