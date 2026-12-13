import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { idParamSchema, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { TRANSACTION_STAFF_PERMISSIONS } from "./access.ts";
import { listTransactions } from "./repo.ts";
import { getInvoiceDetail, getTransactionDetail, voidInvoice } from "./service.ts";

// TRANSACTION AND INVOICE ROUTES
export const transactionsRouter = Router();
export const invoicesRouter = Router();
transactionsRouter.use(requireAuth);
invoicesRouter.use(requireAuth);

const filterSchema = z.object({
  status: z
    .string()
    .regex(/^[A-Z_]{1,30}$/)
    .optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
});
const voidSchema = z.object({ reason: requiredText(500) });

transactionsRouter.get("/mine", requirePermission("booking.view.own"), async (req, res) => {
  const { status } = parseQuery(req, filterSchema);
  res.json(await listTransactions(getPool(), { customerId: getAuth(req).customerId ?? -1, status }));
});

transactionsRouter.get("/", requirePermission(...TRANSACTION_STAFF_PERMISSIONS), async (req, res) => {
  res.json(await listTransactions(getPool(), parseQuery(req, filterSchema)));
});

transactionsRouter.get("/:id", async (req, res) => {
  res.json(await getTransactionDetail(getPool(), getAuth(req), parseParams(req, idParamSchema).id));
});

invoicesRouter.get("/:id", async (req, res) => {
  res.json(await getInvoiceDetail(getPool(), getAuth(req), parseParams(req, idParamSchema).id));
});

invoicesRouter.post("/:id/void", requirePermission("invoice.manage"), async (req, res) => {
  await voidInvoice(
    getAuth(req).userId,
    parseParams(req, idParamSchema).id,
    parseBody(req, voidSchema).reason,
  );
  res.json({ message: "Invoice voided" });
});
