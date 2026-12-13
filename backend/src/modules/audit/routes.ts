import { Router } from "express";
import { z } from "zod";
import { getPool } from "../../db/pool.ts";
import { queryOne, queryRows } from "../../db/query.ts";
import { dateOnlySchema } from "../../lib/schemas.ts";
import { getAuth, requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseQuery } from "../../middleware/validate.ts";
import { toUtcBounds } from "../reports/range.ts";

// AUDIT LOG VIEWER
// `audit.view.all` sees every record. `audit.view.business` sees only the business tables, so account, role and
// settings changes and logins stay with administrators.

export const BUSINESS_ENTITIES = [
  "BOOKINGS",
  "QUOTATIONS",
  "SERVICES",
  "SERVICE_CATEGORIES",
  "SERVICE_TRANSACTIONS",
  "INVOICES",
  "PAYMENTS",
  "PAYMENT_TICKETS",
  "CANCELLATION_REQUESTS",
  "REFUND_TICKETS",
  "REFUNDS",
  "DELIVERIES",
];

export const auditRouter = Router();
auditRouter.use(requireAuth, requirePermission("audit.view.all", "audit.view.business"));

const filterSchema = z.object({
  entity: z
    .string()
    .regex(/^[A-Z_]{1,60}$/)
    .optional(),
  action: z
    .string()
    .regex(/^[A-Z_]{1,40}$/)
    .optional(),
  recordId: z.coerce.number().int().positive().optional(),
  email: z.string().trim().max(254).optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});

const PAGE_SIZE = 50;

auditRouter.get("/", async (req, res) => {
  const filter = parseQuery(req, filterSchema);
  const allowed = getAuth(req).permissions.has("audit.view.all") ? null : BUSINESS_ENTITIES;
  const where = buildWhere(filter, allowed);
  const rows = await queryRows(
    getPool(),
    `SELECT a.LogID, a.UserID, u.Email, a.EntityName, a.RecordID, a.ActionType, a.OldValues, a.NewValues, a.Reason, a.CreatedAt
     FROM AUDIT_LOGS a LEFT JOIN USER_ACCOUNTS u ON u.UserID = a.UserID
     WHERE ${where.sql} ORDER BY a.LogID DESC LIMIT ? OFFSET ?`,
    [...where.params, PAGE_SIZE, (filter.page - 1) * PAGE_SIZE],
  );
  const count = await queryOne<{ total: number }>(
    getPool(),
    `SELECT COUNT(*) AS total FROM AUDIT_LOGS a LEFT JOIN USER_ACCOUNTS u ON u.UserID = a.UserID WHERE ${where.sql}`,
    where.params,
  );
  res.json({
    rows,
    total: Number(count?.total ?? 0),
    page: filter.page,
    pageSize: PAGE_SIZE,
    entities: allowed,
  });
});

// Only fixed SQL fragments are joined; every value goes in as a parameter.
function buildWhere(
  filter: z.infer<typeof filterSchema>,
  allowed: string[] | null,
): { sql: string; params: (string | number)[] } {
  const parts: string[] = ["1 = 1"];
  const params: (string | number)[] = [];
  if (allowed) {
    parts.push(`a.EntityName IN (${allowed.map(() => "?").join(", ")})`);
    params.push(...allowed);
  }
  const add = (sql: string, value: string | number | undefined) => {
    if (value === undefined || value === "") return;
    parts.push(sql);
    params.push(value);
  };
  add("a.EntityName = ?", filter.entity);
  add("a.ActionType = ?", filter.action);
  add("a.RecordID = ?", filter.recordId);
  add("u.Email = ?", filter.email);
  if (filter.from || filter.to) {
    const bounds = toUtcBounds({ from: filter.from ?? "2000-01-01", to: filter.to ?? "2999-12-31" });
    add("a.CreatedAt >= ?", bounds.start);
    add("a.CreatedAt < ?", bounds.end);
  }
  return { sql: parts.join(" AND "), params };
}
