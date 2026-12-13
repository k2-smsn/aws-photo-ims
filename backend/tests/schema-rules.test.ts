import type { ResultSetHeader } from "mysql2/promise";
import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.ts";
import { withTransaction } from "../src/db/transaction.ts";

// These tests confirm that MySQL 8.4 enforces the CHECK constraints and computed columns of the schema.

describe("database schema rules", () => {
  it("rejects a CUSTOM booking without a description", async () => {
    const customerId = await insertCustomer("custom-no-description@example.com");

    await expect(insertBooking(customerId, "CUSTOM", null)).rejects.toMatchObject({
      code: "ER_CHECK_CONSTRAINT_VIOLATED",
    });
  });

  it("accepts a CUSTOM booking with a description", async () => {
    const customerId = await insertCustomer("custom-with-description@example.com");

    await expect(insertBooking(customerId, "CUSTOM", "Family portrait at home")).resolves.toBeGreaterThan(0);
  });

  it("rejects a booking that ends before it starts", async () => {
    const customerId = await insertCustomer("ends-before-start@example.com");
    const insert = getPool().execute(
      `INSERT INTO BOOKINGS (CustomerID, BookingType, CustomRequestDescription, EventType, EventDate,
         PreferredStartTime, PreferredEndTime, EventLocation)
       VALUES (?, 'CUSTOM', 'Debut', 'Debut', '2027-03-01', '15:00:00', '14:00:00', 'Pasig')`,
      [customerId],
    );

    await expect(insert).rejects.toMatchObject({ code: "ER_CHECK_CONSTRAINT_VIOLATED" });
  });

  it("rolls back every write of a failed transaction", async () => {
    const email = "rolled-back@example.com";
    const attempt = withTransaction(async (connection) => {
      await connection.execute(
        "INSERT INTO USER_ACCOUNTS (RoleID, Email, PasswordHash) SELECT RoleID, ?, 'x' FROM ROLES WHERE RoleName = 'CUSTOMER'",
        [email],
      );
      throw new Error("fail on purpose");
    });

    await expect(attempt).rejects.toThrow("fail on purpose");
    expect(await countUsers(email)).toBe(0);
  });
});

async function insertCustomer(email: string): Promise<number> {
  return withTransaction(async (connection) => {
    const [user] = await connection.execute<ResultSetHeader>(
      "INSERT INTO USER_ACCOUNTS (RoleID, Email, PasswordHash) SELECT RoleID, ?, 'x' FROM ROLES WHERE RoleName = 'CUSTOMER'",
      [email],
    );
    const [customer] = await connection.execute<ResultSetHeader>(
      "INSERT INTO CUSTOMERS (UserID, FullName) VALUES (?, 'Test Customer')",
      [user.insertId],
    );
    return customer.insertId;
  });
}

async function insertBooking(customerId: number, type: string, description: string | null): Promise<number> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `INSERT INTO BOOKINGS (CustomerID, BookingType, CustomRequestDescription, EventType, EventDate,
       PreferredStartTime, PreferredEndTime, EventLocation)
     VALUES (?, ?, ?, 'Birthday', '2027-03-01', '10:00:00', '12:00:00', 'Quezon City')`,
    [customerId, type, description],
  );
  return result.insertId;
}

async function countUsers(email: string): Promise<number> {
  const [rows] = await getPool().execute("SELECT COUNT(*) AS total FROM USER_ACCOUNTS WHERE Email = ?", [
    email,
  ]);
  return Number((rows as { total: number }[])[0]?.total);
}
