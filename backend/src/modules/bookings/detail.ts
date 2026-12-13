import { queryOne, type Db } from "../../db/query.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { isBookingStaff, loadVisibleBooking } from "./access.ts";
import {
  listQuotationItems,
  listQuotations,
  type QuotationItemRow,
  type QuotationRow,
} from "./quotation-repo.ts";
import { listStatusHistory, type BookingRow, type StatusHistoryRow } from "./repo.ts";
import { listProposals, type ProposalRow } from "./schedule-repo.ts";
import { findTransactionByBooking, type TransactionRow } from "../transactions/repo.ts";

// BOOKING DETAIL
// One answer with the booking, its status history, its schedule proposals, its quotations with items, and its
// transaction and feedback once they exist.
// Customers do not see drafts, because a draft is still being prepared.

export interface BookingDetail {
  booking: BookingRow;
  statusHistory: StatusHistoryRow[];
  proposals: ProposalRow[];
  quotations: (QuotationRow & { items: QuotationItemRow[] })[];
  transaction: TransactionRow | null;
  feedback: { Rating: number; Comment: string | null; SubmittedAt: Date } | null;
}

export async function getBookingDetail(db: Db, auth: AuthContext, bookingId: number): Promise<BookingDetail> {
  const booking = await loadVisibleBooking(db, auth, bookingId);
  const statusHistory = await listStatusHistory(db, bookingId);
  const proposals = await listProposals(db, bookingId);
  const quotations = await quotationsWithItems(db, bookingId, isBookingStaff(auth));
  const transaction = (await findTransactionByBooking(db, bookingId)) ?? null;
  const feedback = transaction ? await findFeedback(db, transaction.TransactionID) : null;
  return { booking, statusHistory, proposals, quotations, transaction, feedback };
}

async function findFeedback(db: Db, transactionId: number) {
  const row = await queryOne<{ Rating: number; Comment: string | null; SubmittedAt: Date }>(
    db,
    "SELECT Rating, Comment, SubmittedAt FROM CUSTOMER_FEEDBACK WHERE TransactionID = ?",
    [transactionId],
  );
  return row ?? null;
}

async function quotationsWithItems(db: Db, bookingId: number, includeDrafts: boolean) {
  const all = await listQuotations(db, bookingId);
  const visible = includeDrafts ? all : all.filter((quotation) => quotation.QuotationStatus !== "DRAFT");
  const items = await listQuotationItems(
    db,
    visible.map((quotation) => quotation.QuotationID),
  );
  return visible.map((quotation) => ({
    ...quotation,
    items: items.filter((item) => item.QuotationID === quotation.QuotationID),
  }));
}
