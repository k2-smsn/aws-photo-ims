import { Router, type Response } from "express";
import { requireAuth, requirePermission } from "../../middleware/auth.ts";
import { parseQuery } from "../../middleware/validate.ts";
import { bookingsCsv, revenueCsv } from "./csv.ts";
import { getDashboard } from "./dashboard.ts";
import { rangeQuerySchema, resolveRange, type DateRange } from "./range.ts";

// REPORT ROUTES
export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePermission("report.view"));

reportsRouter.get("/dashboard", async (req, res) => {
  res.json(await getDashboard(resolveRange(parseQuery(req, rangeQuerySchema))));
});

reportsRouter.get("/revenue.csv", async (req, res) => {
  const range = resolveRange(parseQuery(req, rangeQuerySchema));
  sendCsv(res, `revenue-${range.from}-to-${range.to}.csv`, await revenueCsv(range));
});

reportsRouter.get("/bookings.csv", async (req, res) => {
  const range: DateRange = resolveRange(parseQuery(req, rangeQuerySchema));
  sendCsv(res, `bookings-${range.from}-to-${range.to}.csv`, await bookingsCsv(range));
});

// Lets spreadsheet programs on Windows read the file as UTF-8, so names such as Peñafrancia show correctly.
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

function sendCsv(res: Response, fileName: string, csv: string): void {
  res.type("text/csv; charset=utf-8").attachment(fileName).send(`${BYTE_ORDER_MARK}${csv}`);
}
