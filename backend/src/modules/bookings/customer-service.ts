import type { Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { changeBookingStatus, recordBookingStatus } from "../../lib/booking-status.ts";
import { notifyPermissionHolders } from "../../lib/notify.ts";
import { getNumberSetting } from "../../lib/settings.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { findService } from "../catalog/repo.ts";
import { createTransactionWithInvoice } from "../transactions/create-transaction.ts";
import { lockOwnBooking, requireStatus } from "./access.ts";
import {
  findQuotation,
  isQuotationExpired,
  recordCustomerResponse,
  supersedeOpenVersions,
  type QuotationRow,
} from "./quotation-repo.ts";
import {
  bookingHasTransaction,
  insertBooking,
  setQuotedPrice,
  updateSchedule,
  type NewBooking,
} from "./repo.ts";
import {
  closeProposal,
  findPendingProposal,
  isProposalExpired,
  withdrawPendingProposals,
  type ProposalRow,
} from "./schedule-repo.ts";

// CUSTOMER BOOKING ACTIONS

export interface BookingRequest {
  bookingType: "CATALOG" | "CUSTOM";
  serviceId: number | null;
  customRequestDescription: string | null;
  eventType: string;
  eventDate: string;
  preferredStartTime: string;
  preferredEndTime: string;
  eventLocation: string;
  participantCount: number | null;
  customerInstructions: string | null;
}

export async function createBooking(auth: AuthContext, request: BookingRequest): Promise<number> {
  const customerId = requireCustomer(auth);
  return withTransaction(async (connection) => {
    const booking = await buildNewBooking(connection, customerId, request);
    const bookingId = await insertBooking(connection, booking);
    await recordBookingStatus(connection, bookingId, null, "PENDING_REVIEW", auth.userId, null);
    await notifyPermissionHolders(connection, "booking.review", {
      title: `New booking request #${bookingId}`,
      message: `${auth.fullName ?? auth.email} requested ${booking.serviceNameSnapshot ?? "a custom service"} for ${booking.eventDate}.`,
      type: "BOOKING_CREATED",
    });
    return bookingId;
  });
}

// A booking can be withdrawn until it has a transaction; afterwards a cancellation request is needed.
export async function withdrawBooking(auth: AuthContext, bookingId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockOwnBooking(connection, auth, bookingId);
    requireStatus(booking, "PENDING_REVIEW", "SCHEDULE_PROPOSED", "AWAITING_QUOTATION", "QUOTATION_SENT");
    await assertNoTransaction(connection, bookingId);
    await withdrawPendingProposals(connection, bookingId);
    await changeBookingStatus(connection, {
      bookingId,
      from: booking.BookingStatus,
      to: "CANCELLED",
      userId: auth.userId,
      reason: "Withdrawn by the customer",
    });
    await notifyPermissionHolders(connection, "booking.review", {
      title: `Booking #${bookingId} withdrawn`,
      message: `The customer withdrew booking #${bookingId}.`,
      type: "BOOKING_WITHDRAWN",
    });
  });
}

export async function respondToSchedule(
  auth: AuthContext,
  bookingId: number,
  accept: boolean,
): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockOwnBooking(connection, auth, bookingId);
    requireStatus(booking, "SCHEDULE_PROPOSED");
    const proposal = await requireLiveProposal(connection, bookingId);
    if (accept) await applyProposal(connection, proposal);
    await closeProposal(connection, proposal.ScheduleHistoryID, accept ? "ACCEPTED" : "REJECTED");
    await changeBookingStatus(connection, {
      bookingId,
      from: "SCHEDULE_PROPOSED",
      to: "PENDING_REVIEW",
      userId: auth.userId,
      reason: accept ? "Customer accepted the proposed schedule" : "Customer rejected the proposed schedule",
    });
    await notifyPermissionHolders(connection, "booking.review", {
      title: `Schedule ${accept ? "accepted" : "rejected"} for booking #${bookingId}`,
      message: `The customer ${accept ? "accepted" : "rejected"} the proposed schedule of booking #${bookingId}.`,
      type: "SCHEDULE_RESPONSE",
    });
  });
}

export async function respondToQuotation(
  auth: AuthContext,
  bookingId: number,
  quotationId: number,
  accept: boolean,
  reason: string | null,
): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockOwnBooking(connection, auth, bookingId);
    requireStatus(booking, "QUOTATION_SENT");
    const quotation = await requireLiveQuotation(connection, bookingId, quotationId);
    if (accept) await acceptQuotation(connection, auth.userId, quotation);
    else await rejectQuotation(connection, auth.userId, quotation, reason);
    await notifyPermissionHolders(connection, "quotation.manage", {
      title: `Quotation ${quotation.QuotationNumber} ${accept ? "accepted" : "rejected"}`,
      message: `The customer ${accept ? "accepted" : "rejected"} quotation ${quotation.QuotationNumber} for booking #${bookingId}.${reason ? ` Reason: ${reason}` : ""}`,
      type: "QUOTATION_RESPONSE",
    });
  });
}

function requireCustomer(auth: AuthContext): number {
  if (auth.customerId === null) throw new AppError(403, "NOT_A_CUSTOMER", "Only customers can book");
  return auth.customerId;
}

async function buildNewBooking(db: Db, customerId: number, request: BookingRequest): Promise<NewBooking> {
  const snapshot =
    request.bookingType === "CATALOG" ? await serviceSnapshot(db, request.serviceId) : EMPTY_SNAPSHOT;
  return {
    customerId,
    serviceId: request.bookingType === "CATALOG" ? request.serviceId : null,
    bookingType: request.bookingType,
    customRequestDescription: request.customRequestDescription,
    eventType: request.eventType,
    eventDate: request.eventDate,
    preferredStartTime: request.preferredStartTime,
    preferredEndTime: request.preferredEndTime,
    eventLocation: request.eventLocation,
    participantCount: request.participantCount,
    customerInstructions: request.customerInstructions,
    ...snapshot,
  };
}

const EMPTY_SNAPSHOT = {
  serviceNameSnapshot: null,
  serviceDescriptionSnapshot: null,
  servicePriceSnapshot: null,
};

// The booking keeps the catalog entry as it is now, so later catalog edits never change it.
async function serviceSnapshot(db: Db, serviceId: number | null) {
  const service = serviceId === null ? undefined : await findService(db, serviceId);
  if (!service || !service.IsActive || !service.CategoryActive) {
    throw new AppError(400, "SERVICE_UNAVAILABLE", "This service is not available for booking");
  }
  return {
    serviceNameSnapshot: service.ServiceName,
    serviceDescriptionSnapshot: service.Description,
    servicePriceSnapshot: service.BasePrice,
  };
}

async function assertNoTransaction(db: Db, bookingId: number): Promise<void> {
  if (await bookingHasTransaction(db, bookingId)) {
    throw new AppError(
      409,
      "HAS_TRANSACTION",
      "This booking already has a transaction; request a cancellation",
    );
  }
}

async function requireLiveProposal(db: Db, bookingId: number): Promise<ProposalRow> {
  const proposal = await findPendingProposal(db, bookingId);
  if (!proposal) throw new AppError(409, "NO_PROPOSAL", "There is no pending schedule proposal");
  const lifetimeHours = await getNumberSetting(db, "SCHEDULE_PROPOSAL_EXPIRY_HOURS");
  if (await isProposalExpired(db, proposal.ScheduleHistoryID, lifetimeHours)) {
    throw new AppError(409, "PROPOSAL_EXPIRED", "This schedule proposal has expired");
  }
  return proposal;
}

async function applyProposal(db: Db, proposal: ProposalRow): Promise<void> {
  await updateSchedule(db, proposal.BookingID, {
    eventDate: proposal.ProposedEventDate,
    startTime: proposal.ProposedStartTime,
    endTime: proposal.ProposedEndTime,
  });
}

async function requireLiveQuotation(db: Db, bookingId: number, quotationId: number): Promise<QuotationRow> {
  const quotation = await findQuotation(db, quotationId, true);
  if (!quotation || quotation.BookingID !== bookingId || quotation.QuotationStatus !== "SENT") {
    throw new AppError(404, "NOT_FOUND", "There is no open quotation with this number");
  }
  if (await isQuotationExpired(db, quotationId)) {
    throw new AppError(409, "QUOTATION_EXPIRED", "This quotation has expired");
  }
  return quotation;
}

async function acceptQuotation(db: Db, userId: number, quotation: QuotationRow): Promise<void> {
  await recordCustomerResponse(db, quotation.QuotationID, "ACCEPTED");
  await supersedeOpenVersions(db, quotation.BookingID, quotation.QuotationID);
  await setQuotedPrice(db, quotation.BookingID, quotation.TotalAmount);
  await createTransactionWithInvoice(
    db,
    quotation.BookingID,
    "QUOTATION_SENT",
    quotation.TotalAmount,
    userId,
  );
}

async function rejectQuotation(
  db: Db,
  userId: number,
  quotation: QuotationRow,
  reason: string | null,
): Promise<void> {
  await recordCustomerResponse(db, quotation.QuotationID, "REJECTED");
  await changeBookingStatus(db, {
    bookingId: quotation.BookingID,
    from: "QUOTATION_SENT",
    to: "AWAITING_QUOTATION",
    userId,
    reason: reason ? `Quotation rejected: ${reason}` : "Quotation rejected",
  });
}
