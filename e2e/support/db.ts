import { createConnection } from "mysql2/promise";
import { TARGETS, databaseSettings, type Target } from "./env.ts";

// DIRECT DATABASE ACCESS
// Only for steps the checklist itself does in SQL, such as moving a deposit deadline into the past. Values go in
// as parameters, never into the query text.

export async function execute(
  sql: string,
  values: (string | number)[],
  target: Target = TARGETS.main,
): Promise<void> {
  const connection = await createConnection({
    ...databaseSettings(target),
    ssl: { rejectUnauthorized: false },
  });
  try {
    await connection.execute(sql, values);
  } finally {
    await connection.end();
  }
}
