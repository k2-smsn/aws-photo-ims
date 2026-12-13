import { z } from "zod";
import { execute, queryOne, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";

// SETTINGS ADMINISTRATION
// Each setting has its own rule, so a typo cannot set the deposit to 300 percent or a link lifetime to zero.
// Settings are created by `database/seed.sql`; the API only changes existing ones.

export async function updateSetting(adminUserId: number, key: string, rawValue: string): Promise<void> {
  const value = validateSettingValue(key, rawValue);
  await withTransaction(async (connection) => {
    const oldValue = await lockSettingValue(connection, key);
    await saveSetting(connection, key, value, adminUserId);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "SYSTEM_CONFIGURATIONS",
      recordId: null,
      actionType: "UPDATE",
      oldValues: { key, value: oldValue },
      newValues: { key, value },
    });
  });
}

const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Use a whole number")
    .refine((value) => Number(value) >= min && Number(value) <= max, `Use a number from ${min} to ${max}`);

const SETTING_RULES: Record<string, z.ZodType<string>> = {
  DEPOSIT_PERCENTAGE: wholeNumber(0, 100),
  PAYMENT_DEADLINE_HOURS: wholeNumber(1, 720),
  QUOTATION_VALIDITY_DAYS: wholeNumber(1, 90),
  SCHEDULE_PROPOSAL_EXPIRY_HOURS: wholeNumber(1, 720),
  DOWNLOAD_LINK_EXPIRY_MINUTES: wholeNumber(1, 10080),
  MAX_UPLOAD_SIZE_MB: wholeNumber(1, 5120),
  JOB_RELEASE_CUTOFF_HOURS: wholeNumber(0, 720),
  CHECKOUT_EXPIRY_MINUTES: wholeNumber(5, 1440),
  EMAIL_VERIFICATION_EXPIRY_HOURS: wholeNumber(1, 720),
  PASSWORD_RESET_EXPIRY_HOURS: wholeNumber(1, 72),
  STAFF_SET_PASSWORD_EXPIRY_HOURS: wholeNumber(1, 720),
  BUSINESS_NAME: z.string().trim().min(1).max(100),
  SUPPORT_EMAIL: z.string().trim().pipe(z.email()),
};

const DEFAULT_RULE = z.string().trim().min(1).max(1000);

function validateSettingValue(key: string, rawValue: string): string {
  const result = (SETTING_RULES[key] ?? DEFAULT_RULE).safeParse(rawValue);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", result.error.issues[0]?.message ?? "Invalid value");
  }
  return result.data;
}

async function lockSettingValue(db: Db, key: string): Promise<string> {
  const row = await queryOne<{ ConfigValue: string }>(
    db,
    "SELECT ConfigValue FROM SYSTEM_CONFIGURATIONS WHERE ConfigKey = ? FOR UPDATE",
    [key],
  );
  if (!row) throw new AppError(404, "NOT_FOUND", "Unknown setting");
  return row.ConfigValue;
}

async function saveSetting(db: Db, key: string, value: string, adminUserId: number): Promise<void> {
  await execute(
    db,
    "UPDATE SYSTEM_CONFIGURATIONS SET ConfigValue = ?, UpdatedByUserID = ? WHERE ConfigKey = ?",
    [value, adminUserId, key],
  );
}
