import { Router } from "express";
import { z } from "zod";
import {
  dateOnlySchema,
  emailSchema,
  idParamSchema,
  optionalText,
  requiredText,
  optionalPhoneSchema,
} from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { approveRequest, cancelRequest, listRequests, rejectRequest, submitRequest } from "./service.ts";

// Managers submit and follow their own requests; administrators process all of them.
export const employeeRequestsRouter = Router();
employeeRequestsRouter.use(requireAuth);

const submitSchema = z.object({
  fullName: requiredText(150),
  email: emailSchema,
  phoneNumber: optionalPhoneSchema,
  requestNote: optionalText(500),
});
const statusQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional(),
});
const approveSchema = z.object({
  jobTitle: optionalText(80),
  hiredAt: dateOnlySchema.nullish().transform((value) => value ?? null),
  adminNote: optionalText(500),
});
const rejectSchema = z.object({ adminNote: requiredText(500) });

employeeRequestsRouter.post("/", requirePermission("employee.request"), async (req, res) => {
  const requestId = await submitRequest(getAuth(req).userId, parseBody(req, submitSchema));
  res.status(201).json({ requestId });
});

employeeRequestsRouter.get("/mine", requirePermission("employee.request"), async (req, res) => {
  const { status } = parseQuery(req, statusQuerySchema);
  res.json(await listRequests({ status, requestedBy: getAuth(req).userId }));
});

employeeRequestsRouter.post("/:id/cancel", requirePermission("employee.request"), async (req, res) => {
  await cancelRequest(getAuth(req).userId, parseParams(req, idParamSchema).id);
  res.json({ message: "Request cancelled" });
});

employeeRequestsRouter.get("/", requirePermission("employee.request.process"), async (req, res) => {
  res.json(await listRequests(parseQuery(req, statusQuerySchema)));
});

employeeRequestsRouter.post(
  "/:id/approve",
  requirePermission("employee.request.process"),
  async (req, res) => {
    const { id } = parseParams(req, idParamSchema);
    const employeeId = await approveRequest(getAuth(req).userId, id, parseBody(req, approveSchema));
    res.json({ employeeId });
  },
);

employeeRequestsRouter.post(
  "/:id/reject",
  requirePermission("employee.request.process"),
  async (req, res) => {
    const { id } = parseParams(req, idParamSchema);
    await rejectRequest(getAuth(req).userId, id, parseBody(req, rejectSchema).adminNote);
    res.json({ message: "Request rejected" });
  },
);
