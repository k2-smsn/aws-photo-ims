import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { listCancellations } from "./repo.ts";
import { requestCancellation, withdrawCancellation } from "./request-service.ts";
import { approveCancellation, rejectCancellation } from "./review-service.ts";

// CANCELLATION ROUTES
// A request is made on its transaction (`POST /api/transactions/:id/cancellations`); the rest use
// `/api/cancellations`.
export const transactionCancellationsRouter = Router();
export const cancellationsRouter = Router();
transactionCancellationsRouter.use(requireAuth);
cancellationsRouter.use(requireAuth);

const requestSchema = z.object({ reason: requiredText(1000) });
const approveSchema = z.object({ reviewReason: optionalText(1000) });
const rejectSchema = z.object({ reviewReason: requiredText(1000) });
const filterSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"]).optional(),
});

transactionCancellationsRouter.post(
  "/:id/cancellations",
  requirePermission("cancellation.create.own"),
  async (req, res) => {
    const requestId = await requestCancellation(
      getAuth(req),
      parseParams(req, idParamSchema).id,
      parseBody(req, requestSchema).reason,
    );
    res.status(201).json({ requestId });
  },
);

cancellationsRouter.get("/mine", requirePermission("cancellation.create.own"), async (req, res) => {
  res.json(await listCancellations(getPool(), { customerId: getAuth(req).customerId ?? -1 }));
});

cancellationsRouter.get("/", requirePermission("cancellation.review"), async (req, res) => {
  res.json(await listCancellations(getPool(), parseQuery(req, filterSchema)));
});

cancellationsRouter.post("/:id/withdraw", requirePermission("cancellation.create.own"), async (req, res) => {
  await withdrawCancellation(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Request withdrawn" });
});

cancellationsRouter.post("/:id/approve", requirePermission("cancellation.review"), async (req, res) => {
  await approveCancellation(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    parseBody(req, approveSchema).reviewReason,
  );
  res.json({ message: "Cancellation approved" });
});

cancellationsRouter.post("/:id/reject", requirePermission("cancellation.review"), async (req, res) => {
  await rejectCancellation(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    parseBody(req, rejectSchema).reviewReason,
  );
  res.json({ message: "Cancellation rejected" });
});
