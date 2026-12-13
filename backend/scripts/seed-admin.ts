import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { getConfig, loadEnvFile } from "../src/config/env.ts";
import { closePool } from "../src/db/pool.ts";
import { execute } from "../src/db/query.ts";
import { withTransaction } from "../src/db/transaction.ts";
import { writeAudit } from "../src/lib/audit.ts";
import { hashPassword } from "../src/lib/passwords.ts";
import { emailSchema, passwordSchema } from "../src/lib/schemas.ts";
import { emailExists, insertUser } from "../src/modules/accounts/repo.ts";

// `npm run seed:admin -- --email admin@example.com --password <secret>` creates the first ADMIN account, already
// verified. The values may also come from ADMIN_EMAIL and ADMIN_PASSWORD. It refuses an email that exists.
export async function main(): Promise<void> {
  loadEnvFile(resolve(process.cwd(), ".env"));
  getConfig();
  const { email, password } = readInput();
  const passwordHash = await hashPassword(password);
  const userId = await createAdmin(email, passwordHash);
  console.log(`Created ADMIN account ${email} (UserID ${userId})`);
}

const inputSchema = z.object({ email: emailSchema, password: passwordSchema });

function readInput(): z.infer<typeof inputSchema> {
  const { values } = parseArgs({ options: { email: { type: "string" }, password: { type: "string" } } });
  return inputSchema.parse({
    email: values.email ?? process.env.ADMIN_EMAIL,
    password: values.password ?? process.env.ADMIN_PASSWORD,
  });
}

async function createAdmin(email: string, passwordHash: string): Promise<number> {
  return withTransaction(async (connection) => {
    if (await emailExists(connection, email)) throw new Error(`An account with ${email} already exists`);
    const userId = await insertUser(connection, "ADMIN", email, passwordHash, null);
    await execute(connection, "UPDATE USER_ACCOUNTS SET EmailVerifiedAt = NOW() WHERE UserID = ?", [userId]);
    await writeAudit(connection, {
      userId: null,
      entityName: "USER_ACCOUNTS",
      recordId: userId,
      actionType: "CREATE",
      newValues: { email, role: "ADMIN" },
      reason: "First administrator created by the seed:admin script",
    });
    return userId;
  });
}

try {
  await main();
} finally {
  await closePool();
}
