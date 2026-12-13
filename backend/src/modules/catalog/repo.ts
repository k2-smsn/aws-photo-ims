import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";

// CATALOG RECORDS

export interface CategoryRow {
  CategoryID: number;
  CategoryName: string;
  Description: string | null;
  IsActive: boolean;
}

export interface ServiceRow {
  ServiceID: number;
  CategoryID: number;
  CategoryName: string;
  CategoryActive: boolean;
  ServiceName: string;
  Description: string | null;
  BasePrice: string;
  PricingType: "FIXED" | "STARTING_AT";
  IsActive: boolean;
  CreatedAt: Date;
  UpdatedAt: Date;
}

export interface CategoryInput {
  categoryName: string;
  description: string | null;
}

export interface ServiceInput {
  categoryId: number;
  serviceName: string;
  description: string | null;
  basePrice: string;
  pricingType: "FIXED" | "STARTING_AT";
}

const SERVICE_SELECT = `
  SELECT s.ServiceID, s.CategoryID, c.CategoryName, c.IsActive AS CategoryActive, s.ServiceName, s.Description,
         s.BasePrice, s.PricingType, s.IsActive, s.CreatedAt, s.UpdatedAt
  FROM SERVICES s JOIN SERVICE_CATEGORIES c ON c.CategoryID = s.CategoryID`;

export async function listCategories(db: Db, activeOnly: boolean): Promise<CategoryRow[]> {
  const rows = await queryRows<CategoryRow>(
    db,
    `SELECT CategoryID, CategoryName, Description, IsActive FROM SERVICE_CATEGORIES
     WHERE (? = FALSE OR IsActive = TRUE) ORDER BY CategoryName`,
    [activeOnly],
  );
  return rows.map(toCategory);
}

export async function findCategory(
  db: Db,
  categoryId: number,
  lock = false,
): Promise<CategoryRow | undefined> {
  const row = await queryOne<CategoryRow>(
    db,
    `SELECT CategoryID, CategoryName, Description, IsActive FROM SERVICE_CATEGORIES WHERE CategoryID = ?
     ${lock ? "FOR UPDATE" : ""}`,
    [categoryId],
  );
  return row && toCategory(row);
}

export async function insertCategory(db: Db, input: CategoryInput): Promise<number> {
  const result = await execute(
    db,
    "INSERT INTO SERVICE_CATEGORIES (CategoryName, Description) VALUES (?, ?)",
    [input.categoryName, input.description],
  );
  return result.insertId;
}

export async function updateCategory(db: Db, categoryId: number, input: CategoryInput): Promise<void> {
  await execute(db, "UPDATE SERVICE_CATEGORIES SET CategoryName = ?, Description = ? WHERE CategoryID = ?", [
    input.categoryName,
    input.description,
    categoryId,
  ]);
}

export async function setCategoryActive(db: Db, categoryId: number, isActive: boolean): Promise<void> {
  await execute(db, "UPDATE SERVICE_CATEGORIES SET IsActive = ? WHERE CategoryID = ?", [
    isActive,
    categoryId,
  ]);
}

// The public catalog shows a service only while both the service and its category are active.
export async function listServices(
  db: Db,
  filter: { activeOnly: boolean; categoryId?: number },
): Promise<ServiceRow[]> {
  const rows = await queryRows<ServiceRow>(
    db,
    `${SERVICE_SELECT}
     WHERE (? = FALSE OR (s.IsActive = TRUE AND c.IsActive = TRUE)) AND (? IS NULL OR s.CategoryID = ?)
     ORDER BY c.CategoryName, s.ServiceName`,
    [filter.activeOnly, filter.categoryId ?? null, filter.categoryId ?? null],
  );
  return rows.map(toService);
}

export async function findService(db: Db, serviceId: number, lock = false): Promise<ServiceRow | undefined> {
  const row = await queryOne<ServiceRow>(
    db,
    `${SERVICE_SELECT} WHERE s.ServiceID = ? ${lock ? "FOR UPDATE" : ""}`,
    [serviceId],
  );
  return row && toService(row);
}

export async function insertService(db: Db, input: ServiceInput): Promise<number> {
  const result = await execute(
    db,
    "INSERT INTO SERVICES (CategoryID, ServiceName, Description, BasePrice, PricingType) VALUES (?, ?, ?, ?, ?)",
    [input.categoryId, input.serviceName, input.description, input.basePrice, input.pricingType],
  );
  return result.insertId;
}

export async function updateService(db: Db, serviceId: number, input: ServiceInput): Promise<void> {
  await execute(
    db,
    `UPDATE SERVICES SET CategoryID = ?, ServiceName = ?, Description = ?, BasePrice = ?, PricingType = ?
     WHERE ServiceID = ?`,
    [input.categoryId, input.serviceName, input.description, input.basePrice, input.pricingType, serviceId],
  );
}

export async function setServiceActive(db: Db, serviceId: number, isActive: boolean): Promise<void> {
  await execute(db, "UPDATE SERVICES SET IsActive = ? WHERE ServiceID = ?", [isActive, serviceId]);
}

function toCategory(row: CategoryRow): CategoryRow {
  return { ...row, IsActive: Boolean(row.IsActive) };
}

function toService(row: ServiceRow): ServiceRow {
  return { ...row, IsActive: Boolean(row.IsActive), CategoryActive: Boolean(row.CategoryActive) };
}
