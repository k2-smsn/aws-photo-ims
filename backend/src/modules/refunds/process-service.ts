import { getConfig } from "../../config/env.ts";
import { getPool } from "../../db/pool.ts";
import { execute, isDuplicateKeyError, type Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { toCentavos } from "../../lib/money.ts";
import { notifyUser } from "../../lib/notify.ts";
import { createRefund } from "../../lib/paymongo.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import type { RefundTicketRow } from "./repo.ts";
import { lockTicketWithPayment, requireTicketStatus } from "./ticket-service.ts";

// PROCESSING A REFUND
// An approved ticket gets one REFUNDS row; the original PAYMENTS row and the invoice's AmountPaid never change.
// Cash needs the receipt number of the hand-over. Online payments are refunded through PayMongo only when
// PAYMONGO_REFUNDS_ENABLED is true; otherwise the refund is recorded as a simulated test refund. A real refund is
// reserved as PENDING before PayMongo is called, so it cannot be sent twice. A FAILED one can be tried again, or the
// money can be handed over in cash instead, which turns the same REFUNDS row into a cash refund with its receipt.

export interface ProcessRequest {
  receiptNumber: string | null;
  inCash: boolean;
}

export async function processRefund(
  auth: AuthContext,
  ticketId: number,
  request: ProcessRequest,
): Promise<number> {
  const prepared = await withTransaction((connection) => prepareRefund(connection, auth, ticketId, request));
  if (!prepared.callProvider) return prepared.refundId;
  return sendToPaymongo(auth, prepared.ticket, prepared.refundId);
}

interface PreparedRefund {
  refundId: number;
  ticket: RefundTicketRow;
  callProvider: boolean;
}

async function prepareRefund(
  db: Db,
  auth: AuthContext,
  ticketId: number,
  request: ProcessRequest,
): Promise<PreparedRefund> {
  const ticket = await lockTicketWithPayment(db, ticketId);
  requireTicketStatus(ticket, "APPROVED");
  if (ticket.RefundID !== null && ticket.RefundStatus !== "FAILED") {
    throw new AppError(409, "ALREADY_REFUNDED", "This ticket already has a refund");
  }
  if (ticket.PaymentMethod === "CASH")
    return {
      refundId: await recordCash(db, auth, ticket, request.receiptNumber),
      ticket,
      callProvider: false,
    };
  if (request.inCash)
    return {
      refundId: await recordCashInstead(db, auth, ticket, request.receiptNumber),
      ticket,
      callProvider: false,
    };
  if (!getConfig().PAYMONGO_REFUNDS_ENABLED)
    return { refundId: await recordSimulated(db, auth, ticket), ticket, callProvider: false };
  return { refundId: await reservePending(db, auth, ticket), ticket, callProvider: true };
}

async function recordCash(
  db: Db,
  auth: AuthContext,
  ticket: RefundTicketRow,
  receiptNumber: string | null,
): Promise<number> {
  if (!receiptNumber)
    throw new AppError(400, "RECEIPT_REQUIRED", "Enter the receipt number of the cash hand-over");
  const refundId = await insertRefund(db, auth, ticket, "CASH", "SUCCEEDED", receiptNumber);
  await finish(db, auth, ticket, refundId, receiptNumber);
  return refundId;
}

async function recordCashInstead(
  db: Db,
  auth: AuthContext,
  ticket: RefundTicketRow,
  receiptNumber: string | null,
): Promise<number> {
  if (ticket.RefundID === null || ticket.RefundStatus !== "FAILED")
    throw new AppError(409, "REFUND_NOT_FAILED", "Only a failed online refund can be paid out in cash");
  if (!receiptNumber)
    throw new AppError(400, "RECEIPT_REQUIRED", "Enter the receipt number of the cash hand-over");
  await switchToCash(db, auth, ticket.RefundID, receiptNumber);
  await finish(db, auth, ticket, ticket.RefundID, receiptNumber);
  return ticket.RefundID;
}

async function switchToCash(
  db: Db,
  auth: AuthContext,
  refundId: number,
  receiptNumber: string,
): Promise<void> {
  try {
    await execute(
      db,
      `UPDATE REFUNDS SET RefundMethod = 'CASH', RefundStatus = 'SUCCEEDED', RefundReference = ?,
         ProcessedByUserID = ?, ProcessedAt = NOW() WHERE RefundID = ?`,
      [receiptNumber, auth.userId, refundId],
    );
  } catch (error) {
    throw asDuplicateRefund(error);
  }
}

async function recordSimulated(db: Db, auth: AuthContext, ticket: RefundTicketRow): Promise<number> {
  const refundId = await insertRefund(db, auth, ticket, "PAYMONGO", "SUCCEEDED", null);
  const reference = `TEST-REFUND-${refundId}`;
  await execute(db, "UPDATE REFUNDS SET RefundReference = ? WHERE RefundID = ?", [reference, refundId]);
  await finish(db, auth, ticket, refundId, reference);
  return refundId;
}

async function reservePending(db: Db, auth: AuthContext, ticket: RefundTicketRow): Promise<number> {
  if (ticket.RefundID !== null) {
    await execute(
      db,
      "UPDATE REFUNDS SET RefundStatus = 'PENDING', ProcessedByUserID = ? WHERE RefundID = ?",
      [auth.userId, ticket.RefundID],
    );
    return ticket.RefundID;
  }
  return insertRefund(db, auth, ticket, "PAYMONGO", "PENDING", null);
}

async function sendToPaymongo(auth: AuthContext, ticket: RefundTicketRow, refundId: number): Promise<number> {
  try {
    const refund = await createRefund(
      ticket.PaymentReference ?? "",
      toCentavos(ticket.RequestedAmount),
      `Refund ticket ${ticket.RefundTicketID}`,
    );
    const status = refund.status === "succeeded" ? "SUCCEEDED" : "PENDING";
    await withTransaction(async (connection) => {
      await execute(
        connection,
        "UPDATE REFUNDS SET RefundStatus = ?, RefundReference = ?, ProcessedAt = NOW() WHERE RefundID = ?",
        [status, refund.id, refundId],
      );
      await finish(connection, auth, ticket, refundId, refund.id);
    });
  } catch (error) {
    await execute(getPool(), "UPDATE REFUNDS SET RefundStatus = 'FAILED' WHERE RefundID = ?", [refundId]);
    throw error;
  }
  return refundId;
}

async function insertRefund(
  db: Db,
  auth: AuthContext,
  ticket: RefundTicketRow,
  method: "CASH" | "PAYMONGO",
  status: "SUCCEEDED" | "PENDING",
  reference: string | null,
): Promise<number> {
  try {
    const result = await execute(
      db,
      `INSERT INTO REFUNDS (RefundTicketID, ProcessedByUserID, RefundMethod, RefundAmount, RefundReference, RefundStatus, ProcessedAt)
       VALUES (?, ?, ?, ?, ?, ?, IF(? = 'SUCCEEDED', NOW(), NULL))`,
      [ticket.RefundTicketID, auth.userId, method, ticket.RequestedAmount, reference, status, status],
    );
    return result.insertId;
  } catch (error) {
    throw asDuplicateRefund(error);
  }
}

async function finish(
  db: Db,
  auth: AuthContext,
  ticket: RefundTicketRow,
  refundId: number,
  reference: string,
): Promise<void> {
  await writeAudit(db, {
    userId: auth.userId,
    entityName: "REFUNDS",
    recordId: refundId,
    actionType: "REFUND",
    newValues: {
      ticketId: ticket.RefundTicketID,
      paymentId: ticket.PaymentID,
      amount: ticket.RequestedAmount,
      reference,
    },
  });
  await notifyUser(db, ticket.CustomerUserID, {
    title: "Refund processed",
    message: `PHP ${ticket.RequestedAmount} was refunded (reference ${reference}).`,
    type: "REFUND",
  });
}

function asDuplicateRefund(error: unknown): unknown {
  if (!isDuplicateKeyError(error)) return error;
  return new AppError(409, "DUPLICATE_REFUND", "This ticket or receipt number already has a refund");
}
