import type { Db } from "../../db/query.ts";
import { execute, queryOne } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import type { AuthContext } from "../../middleware/auth.ts";

// THE LOGGED-IN ACCOUNT
// `GET /api/auth/me` gives the frontend everything it needs to choose pages and menus: the role, the permission
// codes and the profiles the account has.

export interface MeResponse {
  user: { userId: number; email: string; role: string; fullName: string | null };
  permissions: string[];
  customer: CustomerProfile | null;
  employee: EmployeeProfile | null;
}

export interface CustomerProfileInput {
  fullName: string;
  phoneNumber: string | null;
  address: string | null;
}

export async function getMe(db: Db, auth: AuthContext): Promise<MeResponse> {
  const customer = await findCustomerProfile(db, auth.userId);
  const employee = await findEmployeeProfile(db, auth.userId);
  return {
    user: {
      userId: auth.userId,
      email: auth.email,
      role: auth.roleName,
      fullName: customer?.FullName ?? employee?.FullName ?? null,
    },
    permissions: [...auth.permissions].sort(),
    customer: customer ?? null,
    employee: employee ? { ...employee, IsActive: Boolean(employee.IsActive) } : null,
  };
}

export async function updateCustomerProfile(auth: AuthContext, input: CustomerProfileInput): Promise<void> {
  const customerId = requireCustomer(auth);
  await withTransaction(async (connection) => {
    const before = await findCustomerProfile(connection, auth.userId);
    await execute(
      connection,
      "UPDATE CUSTOMERS SET FullName = ?, PhoneNumber = ?, Address = ? WHERE CustomerID = ?",
      [input.fullName, input.phoneNumber, input.address, customerId],
    );
    await writeAudit(connection, {
      userId: auth.userId,
      entityName: "CUSTOMERS",
      recordId: customerId,
      actionType: "UPDATE",
      oldValues: before,
      newValues: input,
    });
  });
}

interface CustomerProfile {
  CustomerID: number;
  FullName: string;
  PhoneNumber: string | null;
  Address: string | null;
}

interface EmployeeProfile {
  EmployeeID: number;
  FullName: string;
  PhoneNumber: string | null;
  JobTitle: string | null;
  IsActive: number | boolean;
  HiredAt: string | null;
}

async function findCustomerProfile(db: Db, userId: number): Promise<CustomerProfile | undefined> {
  return queryOne<CustomerProfile>(
    db,
    "SELECT CustomerID, FullName, PhoneNumber, Address FROM CUSTOMERS WHERE UserID = ?",
    [userId],
  );
}

async function findEmployeeProfile(db: Db, userId: number): Promise<EmployeeProfile | undefined> {
  return queryOne<EmployeeProfile>(
    db,
    "SELECT EmployeeID, FullName, PhoneNumber, JobTitle, IsActive, HiredAt FROM EMPLOYEES WHERE UserID = ?",
    [userId],
  );
}

function requireCustomer(auth: AuthContext): number {
  if (auth.customerId === null) throw new AppError(403, "NOT_A_CUSTOMER", "Only customers have this profile");
  return auth.customerId;
}
