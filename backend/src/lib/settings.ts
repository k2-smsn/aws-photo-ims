import type { Db } from "../db/query.ts";
import { queryOne, queryRows } from "../db/query.ts";
import { AppError } from "./app-error.ts";

// SYSTEM SETTINGS
// Business settings, such as the deposit percent and link lifetimes, are read from SYSTEM_CONFIGURATIONS on
// every use, so a change by an administrator applies at once.

export interface SettingRow {
  ConfigKey: string;
  ConfigValue: string;
  Description: string | null;
  UpdatedByUserID: number | null;
  UpdatedAt: Date;
}

export async function getSetting(db: Db, key: string): Promise<string> {
  const row = await queryOne<SettingRow>(
    db,
    "SELECT ConfigValue FROM SYSTEM_CONFIGURATIONS WHERE ConfigKey = ?",
    [key],
  );
  if (!row) throw new AppError(500, "SETTING_MISSING", `The setting ${key} is missing`);
  return row.ConfigValue;
}

export async function getNumberSetting(db: Db, key: string): Promise<number> {
  return parseNumberSetting(key, await getSetting(db, key));
}

export interface BusinessProfile {
  name: string;
  supportEmail: string;
}

// The studio's name and support address, shown on invoices and in every email.
export async function getBusinessProfile(db: Db): Promise<BusinessProfile> {
  const name = await getSetting(db, "BUSINESS_NAME");
  const supportEmail = await getSetting(db, "SUPPORT_EMAIL");
  return { name, supportEmail };
}

export async function listSettings(db: Db): Promise<SettingRow[]> {
  return queryRows<SettingRow>(
    db,
    "SELECT ConfigKey, ConfigValue, Description, UpdatedByUserID, UpdatedAt FROM SYSTEM_CONFIGURATIONS ORDER BY ConfigKey",
  );
}

function parseNumberSetting(key: string, value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed))
    throw new AppError(500, "SETTING_INVALID", `The setting ${key} is not a number`);
  return parsed;
}
