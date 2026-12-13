import type { Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { changeBookingStatus } from "../../lib/booking-status.ts";
import { fromCentavos, toCentavos } from "../../lib/money.ts";
import { notifyUser } from "../../lib/notify.ts";
import { assignQuotationNumber, placeholderNumber } from "../../lib/numbering.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import { lockBooking, requireStatus } from "./access.ts";
import {
  findQuotation,
  insertQuotation,
  insertQuotationItems,
  markQuotationSent,
  nextVersionNumber,
  supersedeOpenVersions,
  type QuotationItemInput,
} from "./quotation-repo.ts";

// QUOTATIONS
// A manager prepares a quotation as a draft and sends it. Each draft is a new version; the previous draft becomes
// SUPERSEDED, so earlier versions stay on record. The total is the sum of the item subtotals, counted in centavos.

export interface CreatedQuotation {
  quotationId: number;
  quotationNumber: string;
  totalAmount: string;
}

export async function createQuotation(
  userId: number,
  bookingId: number,
  items: QuotationItemInput[],
): Promise<CreatedQuotation> {
  return withTransaction(async (connection) => {
    const booking = await lockBooking(connection, bookingId);
    requireStatus(booking, "AWAITING_QUOTATION");
    const totalAmount = totalOf(items);
    const quotationId = await insertDraft(connection, userId, bookingId, totalAmount);
    await insertQuotationItems(connection, quotationId, items);
    await supersedeOpenVersions(connection, bookingId, quotationId);
    const quotationNumber = await assignQuotationNumber(connection, quotationId);
    await writeAudit(connection, {
      userId,
      entityName: "QUOTATIONS",
      recordId: quotationId,
      actionType: "CREATE",
      newValues: { bookingId, quotationNumber, totalAmount, items },
    });
    return { quotationId, quotationNumber, totalAmount };
  });
}

export async function sendQuotation(userId: number, quotationId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const quotation = await lockDraft(connection, quotationId);
    const booking = await lockBooking(connection, quotation.BookingID);
    requireStatus(booking, "AWAITING_QUOTATION");
    await markQuotationSent(
      connection,
      quotationId,
      await getNumberSetting(connection, "QUOTATION_VALIDITY_DAYS"),
    );
    await changeBookingStatus(connection, {
      bookingId: booking.BookingID,
      from: "AWAITING_QUOTATION",
      to: "QUOTATION_SENT",
      userId,
      reason: `Quotation ${quotation.QuotationNumber} sent`,
    });
    await writeAudit(connection, {
      userId,
      entityName: "QUOTATIONS",
      recordId: quotationId,
      actionType: "SEND",
    });
    await notifyUser(connection, booking.CustomerUserID, {
      title: `Quotation ${quotation.QuotationNumber} for booking #${booking.BookingID}`,
      message: `Your quotation ${quotation.QuotationNumber} totals PHP ${quotation.TotalAmount}. Please review and accept or reject it.`,
      type: "QUOTATION_SENT",
    });
  });
}

function totalOf(items: QuotationItemInput[]): string {
  const centavos = items.reduce((sum, item) => sum + item.quantity * toCentavos(item.unitPrice), 0);
  if (centavos > toCentavos("99999999.99"))
    throw new AppError(400, "TOTAL_TOO_LARGE", "The total is too large");
  return fromCentavos(centavos);
}

async function insertDraft(db: Db, userId: number, bookingId: number, totalAmount: string): Promise<number> {
  return insertQuotation(db, {
    bookingId,
    preparedByUserId: userId,
    number: placeholderNumber(),
    version: await nextVersionNumber(db, bookingId),
    total: totalAmount,
  });
}

async function lockDraft(db: Db, quotationId: number) {
  const quotation = await findQuotation(db, quotationId, true);
  if (!quotation) throw new AppError(404, "NOT_FOUND", "Quotation not found");
  if (quotation.QuotationStatus !== "DRAFT")
    throw new AppError(409, "INVALID_STATE", "Only a draft can be sent");
  return quotation;
}
