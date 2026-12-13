import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { acknowledgeDelivery, getDownloadLink, listVisibleJobDeliveries } from "./access-service.ts";
import { listCustomerDeliveries, listDeliveryQueue } from "./repo.ts";
import { releaseDelivery, requestRevision } from "./review-service.ts";
import { createUploadTicket, submitDelivery } from "./submit-service.ts";

// DELIVERY ROUTES
// Submissions hang off the job (`/api/jobs/:id/...`); review, download and acknowledgement use `/api/deliveries`.
export const jobDeliveriesRouter = Router();
export const deliveriesRouter = Router();
jobDeliveriesRouter.use(requireAuth);
deliveriesRouter.use(requireAuth);

const uploadSchema = z.object({
  fileName: z.string().trim().min(5).max(200),
  size: z.number().int().positive(),
});
const submitSchema = z.union([
  z.object({ storageKey: z.string().min(1).max(500) }).strict(),
  z.object({ deliveryUrl: z.url({ protocol: /^https?$/ }).max(1000) }).strict(),
]);
const releaseSchema = z.object({ override: z.boolean().default(false), reason: optionalText(500) });
const revisionSchema = z.object({ reason: requiredText(500) });
const queueSchema = z.object({
  status: z.enum(["SUBMITTED", "REVISION_REQUESTED", "RELEASED", "ACKNOWLEDGED", "REPLACED"]).optional(),
});

jobDeliveriesRouter.post(
  "/:id/delivery-upload",
  requirePermission("delivery.submit.own"),
  async (req, res) => {
    const { fileName, size } = parseBody(req, uploadSchema);
    res.json(await createUploadTicket(getAuth(req), parseParams(req, idParamSchema).id, fileName, size));
  },
);

jobDeliveriesRouter.post("/:id/deliveries", requirePermission("delivery.submit.own"), async (req, res) => {
  const deliveryId = await submitDelivery(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    parseBody(req, submitSchema),
  );
  res.status(201).json({ deliveryId });
});

jobDeliveriesRouter.get(
  "/:id/deliveries",
  requirePermission("delivery.submit.own", "delivery.review", "job.intervene"),
  async (req, res) => {
    res.json(await listVisibleJobDeliveries(getAuth(req), parseParams(req, idParamSchema).id));
  },
);

deliveriesRouter.get("/mine", requirePermission("delivery.view.own"), async (req, res) => {
  res.json(await listCustomerDeliveries(getPool(), getAuth(req).customerId ?? -1));
});

deliveriesRouter.get("/", requirePermission("delivery.review"), async (req, res) => {
  res.json(await listDeliveryQueue(getPool(), parseQuery(req, queueSchema).status));
});

deliveriesRouter.get("/:id/download", async (req, res) => {
  res.json(await getDownloadLink(getAuth(req), parseParams(req, idParamSchema).id));
});

deliveriesRouter.post("/:id/acknowledge", requirePermission("delivery.view.own"), async (req, res) => {
  await acknowledgeDelivery(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Thank you for confirming" });
});

deliveriesRouter.post("/:id/revision", requirePermission("delivery.review"), async (req, res) => {
  await requestRevision(
    getAuth(req),
    parseParams(req, idParamSchema).id,
    parseBody(req, revisionSchema).reason,
  );
  res.json({ message: "Revision requested" });
});

deliveriesRouter.post("/:id/release", requirePermission("delivery.review"), async (req, res) => {
  await releaseDelivery(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, releaseSchema));
  res.json({ message: "Delivery released" });
});
