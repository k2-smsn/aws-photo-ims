import { isDuplicateKeyError, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import {
  findCategory,
  findService,
  insertCategory,
  insertService,
  setCategoryActive,
  setServiceActive,
  updateCategory,
  updateService,
  type CategoryInput,
  type CategoryRow,
  type ServiceInput,
  type ServiceRow,
} from "./repo.ts";

// CATALOG MANAGEMENT
// Services and categories are never deleted. Deactivating hides them from the public catalog, while bookings
// keep their own copy of the name, description and price taken at booking time.

export async function createCategory(userId: number, input: CategoryInput): Promise<number> {
  return withTransaction(async (connection) => {
    const categoryId = await insertCategoryOrRejectDuplicate(connection, input);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICE_CATEGORIES",
      recordId: categoryId,
      actionType: "CREATE",
      newValues: input,
    });
    return categoryId;
  });
}

export async function editCategory(userId: number, categoryId: number, input: CategoryInput): Promise<void> {
  await withTransaction(async (connection) => {
    const before = await requireCategory(connection, categoryId);
    await updateCategoryOrRejectDuplicate(connection, categoryId, input);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICE_CATEGORIES",
      recordId: categoryId,
      actionType: "UPDATE",
      oldValues: { categoryName: before.CategoryName, description: before.Description },
      newValues: input,
    });
  });
}

export async function changeCategoryActive(
  userId: number,
  categoryId: number,
  isActive: boolean,
): Promise<void> {
  await withTransaction(async (connection) => {
    const before = await requireCategory(connection, categoryId);
    await setCategoryActive(connection, categoryId, isActive);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICE_CATEGORIES",
      recordId: categoryId,
      actionType: isActive ? "ACTIVATE" : "DEACTIVATE",
      oldValues: { isActive: before.IsActive },
      newValues: { isActive },
    });
  });
}

export async function createService(userId: number, input: ServiceInput): Promise<number> {
  return withTransaction(async (connection) => {
    await requireCategory(connection, input.categoryId);
    const serviceId = await insertService(connection, input);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICES",
      recordId: serviceId,
      actionType: "CREATE",
      newValues: input,
    });
    return serviceId;
  });
}

// A changed price is audited as PRICE_CHANGE with the old and new values, because prices are sensitive.
export async function editService(userId: number, serviceId: number, input: ServiceInput): Promise<void> {
  await withTransaction(async (connection) => {
    const before = await requireService(connection, serviceId);
    await requireCategory(connection, input.categoryId);
    await updateService(connection, serviceId, input);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICES",
      recordId: serviceId,
      actionType: isPriceChange(before, input) ? "PRICE_CHANGE" : "UPDATE",
      oldValues: snapshotOf(before),
      newValues: input,
    });
  });
}

export async function changeServiceActive(
  userId: number,
  serviceId: number,
  isActive: boolean,
): Promise<void> {
  await withTransaction(async (connection) => {
    const before = await requireService(connection, serviceId);
    await setServiceActive(connection, serviceId, isActive);
    await writeAudit(connection, {
      userId,
      entityName: "SERVICES",
      recordId: serviceId,
      actionType: isActive ? "ACTIVATE" : "DEACTIVATE",
      oldValues: { isActive: before.IsActive },
      newValues: { isActive },
    });
  });
}

async function insertCategoryOrRejectDuplicate(db: Db, input: CategoryInput): Promise<number> {
  try {
    return await insertCategory(db, input);
  } catch (error) {
    throw duplicateCategoryOr(error);
  }
}

async function updateCategoryOrRejectDuplicate(
  db: Db,
  categoryId: number,
  input: CategoryInput,
): Promise<void> {
  try {
    await updateCategory(db, categoryId, input);
  } catch (error) {
    throw duplicateCategoryOr(error);
  }
}

function duplicateCategoryOr(error: unknown): unknown {
  return isDuplicateKeyError(error)
    ? new AppError(409, "CATEGORY_EXISTS", "A category with this name already exists")
    : error;
}

async function requireCategory(db: Db, categoryId: number): Promise<CategoryRow> {
  const category = await findCategory(db, categoryId, true);
  if (!category) throw new AppError(404, "NOT_FOUND", "Category not found");
  return category;
}

async function requireService(db: Db, serviceId: number): Promise<ServiceRow> {
  const service = await findService(db, serviceId, true);
  if (!service) throw new AppError(404, "NOT_FOUND", "Service not found");
  return service;
}

function isPriceChange(before: ServiceRow, input: ServiceInput): boolean {
  return before.BasePrice !== input.basePrice || before.PricingType !== input.pricingType;
}

function snapshotOf(service: ServiceRow): ServiceInput {
  return {
    categoryId: service.CategoryID,
    serviceName: service.ServiceName,
    description: service.Description,
    basePrice: service.BasePrice,
    pricingType: service.PricingType,
  };
}
