import { Router } from "express";
import { getPool } from "../../db/pool.ts";
import { AppError } from "../../lib/app-error.ts";

// `GET /api/health` reports whether the API is up and can reach the database.
export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  await checkDatabase();
  res.json({ status: "ok", database: "ok" });
});

async function checkDatabase(): Promise<void> {
  try {
    await getPool().query("SELECT 1");
  } catch {
    throw new AppError(503, "DATABASE_UNAVAILABLE", "The database cannot be reached");
  }
}
