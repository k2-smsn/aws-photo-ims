import type { Db } from "../db/query.ts";
import { execute } from "../db/query.ts";

// AUDIT TRAIL
// Sensitive actions write one AUDIT_LOGS row, inside the same database transaction as the change itself, so the
// record exists exactly when the change does. UserID is NULL for system actions and failed logins.

export interface AuditEntry {
  userId: number | null;
  entityName: string;
  recordId: number | null;
  actionType: string;
  oldValues?: unknown;
  newValues?: unknown;
  reason?: string | null;
}

export async function writeAudit(db: Db, entry: AuditEntry): Promise<void> {
  await execute(
    db,
    `INSERT INTO AUDIT_LOGS (UserID, EntityName, RecordID, ActionType, OldValues, NewValues, Reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.userId,
      entry.entityName,
      entry.recordId,
      entry.actionType,
      toJson(entry.oldValues),
      toJson(entry.newValues),
      entry.reason ?? null,
    ],
  );
}

function toJson(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}
