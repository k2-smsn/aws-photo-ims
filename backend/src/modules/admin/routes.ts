import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { PERMISSION_CATALOG } from "../../lib/permissions.ts";
import {
  dateOnlySchema,
  emailSchema,
  idParamSchema,
  optionalText,
  requiredText,
  optionalPhoneSchema,
} from "../../lib/schemas.ts";
import { listSettings } from "../../lib/settings.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import {
  addEmployeeProfile,
  createManager,
  listAccounts,
  setAccountActive,
  setEmployeeActive,
} from "./accounts-service.ts";
import { grantPermission, listRoles, revokePermission } from "./roles-service.ts";
import { updateSetting } from "./settings-service.ts";

// ADMIN ROUTES
export const adminRouter = Router();
adminRouter.use(requireAuth);

const employeeProfileSchema = z.object({
  fullName: requiredText(150),
  phoneNumber: optionalPhoneSchema,
  jobTitle: optionalText(80),
  hiredAt: dateOnlySchema.nullish().transform((value) => value ?? null),
});
const accountQuerySchema = z.object({
  role: z.enum(["CUSTOMER", "EMPLOYEE", "MANAGER", "ADMIN"]).optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
});
const createManagerSchema = z.object({
  email: emailSchema,
  employeeProfile: employeeProfileSchema.nullish(),
});
const statusSchema = z.object({ isActive: z.boolean(), reason: optionalText(500) });
const permissionSchema = z.object({ code: z.string().min(1).max(60) });
const permissionParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  code: z.string().min(1).max(60),
});
const settingParamsSchema = z.object({ key: z.string().regex(/^[A-Z_]{1,100}$/) });
const settingSchema = z.object({ value: z.string().max(1000) });

adminRouter.get("/accounts", requirePermission("account.manage"), async (req, res) => {
  res.json(await listAccounts(parseQuery(req, accountQuerySchema)));
});

adminRouter.post("/managers", requirePermission("account.manage"), async (req, res) => {
  const { email, employeeProfile } = parseBody(req, createManagerSchema);
  const userId = await createManager(getAuth(req).userId, email, employeeProfile ?? null);
  res.status(201).json({ userId });
});

adminRouter.patch("/accounts/:id/status", requirePermission("account.manage"), async (req, res) => {
  const { isActive, reason } = parseBody(req, statusSchema);
  await setAccountActive(getAuth(req).userId, parseParams(req, idParamSchema).id, isActive, reason);
  res.json({ message: isActive ? "Account activated" : "Account deactivated" });
});

adminRouter.patch("/employees/:id/status", requirePermission("account.manage"), async (req, res) => {
  const { isActive, reason } = parseBody(req, statusSchema);
  await setEmployeeActive(getAuth(req).userId, parseParams(req, idParamSchema).id, isActive, reason);
  res.json({ message: isActive ? "Employee profile activated" : "Employee profile deactivated" });
});

adminRouter.post("/accounts/:id/employee-profile", requirePermission("account.manage"), async (req, res) => {
  const { id } = parseParams(req, idParamSchema);
  const employeeId = await addEmployeeProfile(getAuth(req).userId, id, parseBody(req, employeeProfileSchema));
  res.status(201).json({ employeeId });
});

adminRouter.get("/roles", requirePermission("role.manage"), async (_req, res) => {
  res.json({ roles: await listRoles(), catalog: PERMISSION_CATALOG });
});

adminRouter.post("/roles/:id/permissions", requirePermission("role.manage"), async (req, res) => {
  const { id } = parseParams(req, idParamSchema);
  await grantPermission(getAuth(req).userId, id, parseBody(req, permissionSchema).code);
  res.status(201).json({ message: "Permission granted" });
});

adminRouter.delete("/roles/:id/permissions/:code", requirePermission("role.manage"), async (req, res) => {
  const { id, code } = parseParams(req, permissionParamsSchema);
  await revokePermission(getAuth(req).userId, id, code);
  res.json({ message: "Permission removed" });
});

adminRouter.get("/settings", requirePermission("config.manage"), async (_req, res) => {
  res.json(await listSettings(getPool()));
});

adminRouter.put("/settings/:key", requirePermission("config.manage"), async (req, res) => {
  const { key } = parseParams(req, settingParamsSchema);
  await updateSetting(getAuth(req).userId, key, parseBody(req, settingSchema).value);
  res.json({ message: "Setting saved" });
});
