import { Router } from "express";
import { z } from "zod";
import { idParamSchema, optionalText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams } from "../../middleware/validate.ts";
import { listFeedback, submitFeedback } from "./service.ts";

// FEEDBACK ROUTES
// Feedback is given on a transaction (`POST /api/transactions/:id/feedback`); lists use `/api/feedback`.
export const transactionFeedbackRouter = Router();
export const feedbackRouter = Router();
transactionFeedbackRouter.use(requireAuth);
feedbackRouter.use(requireAuth);

const feedbackSchema = z.object({ rating: z.number().int().min(1).max(5), comment: optionalText(2000) });

transactionFeedbackRouter.post(
  "/:id/feedback",
  requirePermission("feedback.create.own"),
  async (req, res) => {
    const { rating, comment } = parseBody(req, feedbackSchema);
    res
      .status(201)
      .json({
        feedbackId: await submitFeedback(getAuth(req), parseParams(req, idParamSchema).id, rating, comment),
      });
  },
);

feedbackRouter.get("/mine", requirePermission("feedback.create.own"), async (req, res) => {
  res.json(await listFeedback({ customerId: getAuth(req).customerId ?? -1 }));
});

feedbackRouter.get("/", requirePermission("report.view", "support.manage"), async (_req, res) => {
  res.json(await listFeedback({}));
});
