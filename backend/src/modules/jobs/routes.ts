import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams } from "../../middleware/validate.ts";
import { claimJob, releaseJob } from "./claim-service.ts";
import { getJobDetail } from "./detail.ts";
import { assignJob, removeFromJob } from "./manager-service.ts";
import { listActiveEmployees, listEmployeeJobs, listPool } from "./repo.ts";
import { requireOwnEmployeeProfile } from "./rules.ts";
import { advanceJob } from "./status-service.ts";

// JOB ROUTES
export const jobsRouter = Router();
jobsRouter.use(requireAuth);

const reasonSchema = z.object({ reason: requiredText(500) });
const statusSchema = z.object({
  status: z.enum(["IN_PROGRESS", "POST_PROCESSING"]),
  note: optionalText(500),
});
const assignSchema = z.object({ employeeId: z.coerce.number().int().positive(), reason: requiredText(500) });

jobsRouter.get("/pool", requirePermission("job.view.pool"), async (_req, res) => {
  res.json(await listPool(getPool()));
});

jobsRouter.get("/mine", requirePermission("job.claim", "job.update.own"), async (req, res) => {
  res.json(await listEmployeeJobs(getPool(), requireOwnEmployeeProfile(getAuth(req))));
});

jobsRouter.get("/employees", requirePermission("job.intervene"), async (_req, res) => {
  res.json(await listActiveEmployees(getPool()));
});

jobsRouter.get(
  "/:id",
  requirePermission("job.view.pool", "job.update.own", "job.intervene", "transaction.manage"),
  async (req, res) => {
    res.json(await getJobDetail(getAuth(req), parseParams(req, idParamSchema).id));
  },
);

jobsRouter.post("/:id/claim", requirePermission("job.claim"), async (req, res) => {
  await claimJob(getAuth(req), parseParams(req, idParamSchema).id);
  res.json({ message: "Job claimed" });
});

jobsRouter.post("/:id/release", requirePermission("job.claim"), async (req, res) => {
  await releaseJob(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, reasonSchema).reason);
  res.json({ message: "Job released" });
});

jobsRouter.post("/:id/status", requirePermission("job.update.own"), async (req, res) => {
  const { status, note } = parseBody(req, statusSchema);
  await advanceJob(getAuth(req), parseParams(req, idParamSchema).id, status, note);
  res.json({ message: "Status updated" });
});

jobsRouter.post("/:id/assign", requirePermission("job.intervene"), async (req, res) => {
  const { employeeId, reason } = parseBody(req, assignSchema);
  await assignJob(getAuth(req), parseParams(req, idParamSchema).id, employeeId, reason);
  res.json({ message: "Employee assigned" });
});

jobsRouter.post("/:id/remove", requirePermission("job.intervene"), async (req, res) => {
  await removeFromJob(getAuth(req), parseParams(req, idParamSchema).id, parseBody(req, reasonSchema).reason);
  res.json({ message: "Employee removed" });
});
