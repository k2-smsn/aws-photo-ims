import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { positiveMoneySchema } from "../../lib/money.ts";
import { idParamSchema, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { processRefund } from "./process-service.ts";
import { listRefundTickets } from "./repo.ts";
import { requestRefund, reviewRefund, withdrawRefund } from "./ticket-service.ts";

// REFUND ROUTES
export const refundTicketsRouter = Router();
refundTicketsRouter.use(requireAuth);

const requestSchema = z.object({
  transactionId: z.number().int().positive(),
  paymentId: z.number().int().positive(),
  amount: positiveMoneySchema,
  reason: requiredText(1000),
});
const reviewSchema = z.object({ reviewReason: requiredText(1000) });
const processSchema = z.object({
  receiptNumber: z.string().trim().min(1).max(100).nullish(),
  inCash: z.boolean().default(false),
});
const filterSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"]).optional(),
});

refundTicketsRouter.post("/", requirePermission("refund.create.own"), async (req, res) => {
  res.status(201).json({ ticketId: await requestRefund(getAuth(req), parseBody(req, requestSchema)) });
});

refundTicketsRouter.get("/mine", requirePermission("refund.create.own"), async (req, res) => {
  res.json(await listRefundTickets(getPool(), { customerId: getAuth(req).customerId ?? -1 }));
});

refundTicketsRouter.get("/", requirePermission("refund.review"), async (req, res) => {
  res.json(await listRefundTickets(getPool(), parseQuery(req, filterSchema)));
});

refundTicketsRouter.post("/:id/withdraw", requirePermission("refund.create.own"), async (req, res) => {
  await withdrawRefund(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Refund request withdrawn" });
});

refundTicketsRouter.post("/:id/approve", requirePermission("refund.review"), async (req, res) => {
  await reviewRefund(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    "APPROVED",
    parseBody(req, reviewSchema).reviewReason,
  );
  res.json({ message: "Refund approved" });
});

refundTicketsRouter.post("/:id/reject", requirePermission("refund.review"), async (req, res) => {
  await reviewRefund(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    "REJECTED",
    parseBody(req, reviewSchema).reviewReason,
  );
  res.json({ message: "Refund rejected" });
});

refundTicketsRouter.post("/:id/process", requirePermission("refund.review"), async (req, res) => {
  const { receiptNumber, inCash } = parseBody(req, processSchema);
  res.json({
    refundId: await processRefund(getAuth(req), parseParams(req, idParamSchema).id, {
      receiptNumber: receiptNumber ?? null,
      inCash,
    }),
  });
});
