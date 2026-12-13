import { getPool } from "../../db/pool.ts";
import { execute, isDuplicateKeyError, queryOne, queryRows, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { PERMISSION_CATALOG } from "../../lib/permissions.ts";

// ROLE PERMISSIONS
// Roles are fixed; their permission codes are not. A grant or removal takes effect on the next request of every
// account with that role. Permission rows are configuration rather than business records, so removing one
// deletes the row and the audit trail keeps what was removed.

export interface RoleWithPermissions {
  RoleID: number;
  RoleName: string;
  Description: string | null;
  permissions: { code: string; description: string | null }[];
}

export async function listRoles(): Promise<RoleWithPermissions[]> {
  const roles = await queryRows<Omit<RoleWithPermissions, "permissions">>(
    getPool(),
    "SELECT RoleID, RoleName, Description FROM ROLES ORDER BY RoleID",
  );
  const permissions = await queryRows<{ RoleID: number; PermissionCode: string; Description: string | null }>(
    getPool(),
    "SELECT RoleID, PermissionCode, Description FROM ROLE_PERMISSIONS ORDER BY PermissionCode",
  );
  return roles.map((role) => attachPermissions(role, permissions));
}

export async function grantPermission(adminUserId: number, roleId: number, code: string): Promise<void> {
  assertKnownCode(code);
  await withTransaction(async (connection) => {
    const role = await findRole(connection, roleId);
    await insertPermission(connection, roleId, code);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "ROLE_PERMISSIONS",
      recordId: roleId,
      actionType: "PERMISSION_GRANT",
      newValues: { role: role.RoleName, code },
    });
  });
}

export async function revokePermission(adminUserId: number, roleId: number, code: string): Promise<void> {
  await withTransaction(async (connection) => {
    const role = await findRole(connection, roleId);
    assertNotAdminLockout(role.RoleName, code);
    await deletePermission(connection, roleId, code);
    await writeAudit(connection, {
      userId: adminUserId,
      entityName: "ROLE_PERMISSIONS",
      recordId: roleId,
      actionType: "PERMISSION_REVOKE",
      oldValues: { role: role.RoleName, code },
    });
  });
}

function attachPermissions(
  role: Omit<RoleWithPermissions, "permissions">,
  rows: { RoleID: number; PermissionCode: string; Description: string | null }[],
): RoleWithPermissions {
  const permissions = rows
    .filter((row) => row.RoleID === role.RoleID)
    .map((row) => ({ code: row.PermissionCode, description: row.Description }));
  return { ...role, permissions };
}

function assertKnownCode(code: string): void {
  if (!(code in PERMISSION_CATALOG)) throw new AppError(400, "UNKNOWN_PERMISSION", "Unknown permission code");
}

async function findRole(db: Db, roleId: number): Promise<{ RoleID: number; RoleName: string }> {
  const role = await queryOne<{ RoleID: number; RoleName: string }>(
    db,
    "SELECT RoleID, RoleName FROM ROLES WHERE RoleID = ?",
    [roleId],
  );
  if (!role) throw new AppError(404, "NOT_FOUND", "Role not found");
  return role;
}

async function insertPermission(db: Db, roleId: number, code: string): Promise<void> {
  try {
    await execute(db, "INSERT INTO ROLE_PERMISSIONS (RoleID, PermissionCode, Description) VALUES (?, ?, ?)", [
      roleId,
      code,
      PERMISSION_CATALOG[code] ?? null,
    ]);
  } catch (error) {
    if (isDuplicateKeyError(error))
      throw new AppError(409, "ALREADY_GRANTED", "The role already has this permission");
    throw error;
  }
}

// Without these two codes on ADMIN nobody could undo the change from the admin pages.
function assertNotAdminLockout(roleName: string, code: string): void {
  if (roleName === "ADMIN" && (code === "role.manage" || code === "account.manage")) {
    throw new AppError(400, "ADMIN_LOCKOUT", "The ADMIN role must keep this permission");
  }
}

async function deletePermission(db: Db, roleId: number, code: string): Promise<void> {
  const result = await execute(db, "DELETE FROM ROLE_PERMISSIONS WHERE RoleID = ? AND PermissionCode = ?", [
    roleId,
    code,
  ]);
  if (result.affectedRows === 0)
    throw new AppError(404, "NOT_FOUND", "The role does not have this permission");
}
