import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { AppError } from "../../lib/app-error.ts";
import { moneySchema } from "../../lib/money.ts";
import { idParamSchema, optionalText, requiredText } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseBody, parseParams, parseQuery } from "../../middleware/validate.ts";
import { findService, listCategories, listServices } from "./repo.ts";
import {
  changeCategoryActive,
  changeServiceActive,
  createCategory,
  createService,
  editCategory,
  editService,
} from "./service.ts";

// CATALOG ROUTES
// `/api/catalog` is public and shows only what customers may book. `/api/services` is the manager's view of
// everything, including inactive entries.

export const publicCatalogRouter = Router();
export const manageCatalogRouter = Router();
manageCatalogRouter.use(requireAuth, requirePermission("service.manage"));

const categorySchema = z.object({ categoryName: requiredText(100), description: optionalText(500) });
const serviceSchema = z.object({
  categoryId: z.coerce.number().int().positive(),
  serviceName: requiredText(150),
  description: optionalText(5000),
  basePrice: moneySchema,
  pricingType: z.enum(["FIXED", "STARTING_AT"]),
});
const statusSchema = z.object({ isActive: z.boolean() });
const categoryFilterSchema = z.object({ categoryId: z.coerce.number().int().positive().optional() });

// Every visitor sees the same public catalog, so CloudFront keeps a copy for a minute (`s-maxage`) and answers
// from the edge location nearest the visitor instead of the API server. Browsers check again each time
// (`max-age=0`), so a manager's edit shows everywhere within a minute. The error handler replaces this header
// with `no-store`, so a 404 or a failed lookup is never kept at the edge.
publicCatalogRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
  next();
});

publicCatalogRouter.get("/categories", async (_req, res) => {
  res.json(await listCategories(getPool(), true));
});

publicCatalogRouter.get("/services", async (req, res) => {
  const { categoryId } = parseQuery(req, categoryFilterSchema);
  res.json(await listServices(getPool(), { activeOnly: true, categoryId }));
});

publicCatalogRouter.get("/services/:id", async (req, res) => {
  const service = await findService(getPool(), parseParams(req, idParamSchema).id);
  if (!service || !service.IsActive || !service.CategoryActive) {
    throw new AppError(404, "NOT_FOUND", "Service not found");
  }
  res.json(service);
});

manageCatalogRouter.get("/categories", async (_req, res) => {
  res.json(await listCategories(getPool(), false));
});

manageCatalogRouter.post("/categories", async (req, res) => {
  const categoryId = await createCategory(getAuth(req).userId, parseBody(req, categorySchema));
  res.status(201).json({ categoryId });
});

manageCatalogRouter.put("/categories/:id", async (req, res) => {
  await editCategory(getAuth(req).userId, parseParams(req, idParamSchema).id, parseBody(req, categorySchema));
  res.json({ message: "Category saved" });
});

manageCatalogRouter.patch("/categories/:id/status", async (req, res) => {
  const { isActive } = parseBody(req, statusSchema);
  await changeCategoryActive(getAuth(req).userId, parseParams(req, idParamSchema).id, isActive);
  res.json({ message: isActive ? "Category activated" : "Category deactivated" });
});

manageCatalogRouter.get("/", async (req, res) => {
  const { categoryId } = parseQuery(req, categoryFilterSchema);
  res.json(await listServices(getPool(), { activeOnly: false, categoryId }));
});

manageCatalogRouter.post("/", async (req, res) => {
  const serviceId = await createService(getAuth(req).userId, parseBody(req, serviceSchema));
  res.status(201).json({ serviceId });
});

manageCatalogRouter.put("/:id", async (req, res) => {
  await editService(getAuth(req).userId, parseParams(req, idParamSchema).id, parseBody(req, serviceSchema));
  res.json({ message: "Service saved" });
});

manageCatalogRouter.patch("/:id/status", async (req, res) => {
  const { isActive } = parseBody(req, statusSchema);
  await changeServiceActive(getAuth(req).userId, parseParams(req, idParamSchema).id, isActive);
  res.json({ message: isActive ? "Service activated" : "Service deactivated" });
});
